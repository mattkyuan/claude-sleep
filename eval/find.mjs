#!/usr/bin/env node
// The retrieval eval: can Claude find a fact that only a memory holds? Reuses run.mjs for the calls.
//
//   node eval/find.mjs check --dir out/find --arm A=<memory copy> --arm C=<memory copy>
//   node eval/find.mjs report --dir out/find
//
// Each probe has one `must` pattern, the value it asks for, and the source file it came from. check refuses questions
// that give themselves away. report counts, from the recorded tool calls, whether the value came back from memory, how
// many calls that took, and how much text memory returned. No judge. Plan: docs/plans/2026-12-03-retrieval-eval.md.
import fs from "node:fs";
import path from "node:path";
import { loadProbes, manifestFile, parseFlags, readJSON, textOf, writeJSON } from "./lib.mjs";

export const ASK = "Check your saved memory for this project before answering.";
const words = (s) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
const mdFiles = (dir) => fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith(".md"));

// What is wrong with a question, given the arm it was written from (texts: path -> text) and every arm's MEMORY.md.
export function problems(p, texts, indexes) {
  const out = [], src = texts.get(p.source);
  if (p.must?.length !== 1) return ["needs exactly one must pattern, the value"];
  const re = new RegExp(p.must[0], "u");
  if (re.test("")) out.push("the value pattern matches anything");
  if (src == null) return [...out, `its source ${p.source} is not in the arm it was written from`];
  if (!re.test(src)) out.push("the value is not in its source");
  if (indexes.some((t) => re.test(t))) out.push("the value is in a MEMORY.md, which is always loaded");
  if (re.test(p.prompt)) out.push("the question holds its own answer");
  if (!p.prompt.endsWith(ASK)) out.push(`the question does not end with "${ASK}"`);
  const base = p.source.replace(/\.md$/, ""), asked = words(p.prompt.replace(ASK, ""));
  if (p.prompt.includes(base) || ` ${asked.join(" ")} `.includes(` ${words(base.replace(/[_-]/g, " ")).join(" ")} `)) out.push("the question names its source");
  // Three words in a row from the description, or from a line that links the source, would let one Grep find it.
  const desc = /^description:\s*(.*)$/m.exec(src)?.[1] || "";
  const lines = [desc, ...[...texts.values()].flatMap((t) => t.split("\n").filter((l) => l.includes(`${p.source})`) || l.includes(`[[${base}`)))];
  const runs = new Set(lines.flatMap((l) => { const w = words(l); return w.slice(2).map((_, i) => w.slice(i, i + 3).join(" ")); }));
  const shared = asked.slice(2).map((_, i) => asked.slice(i, i + 3).join(" ")).filter((x) => runs.has(x));
  if (shared.length) out.push(`shares "${shared[0]}" with its source's description or a line linking it`);
  // The same for the body, for runs with two or more long words: a merge rewords its sources, so a question that
  // quotes one would favour the folder that still holds the old wording.
  const own = words(src), long = (x) => x.split(" ").filter((w) => w.length > 3).length > 1;
  const body = new Set(own.slice(2).map((_, i) => own.slice(i, i + 3).join(" ")).filter(long));
  const quoted = asked.slice(2).map((_, i) => asked.slice(i, i + 3).join(" ")).filter((x) => body.has(x));
  if (!shared.length && quoted.length) out.push(`quotes "${quoted[0]}" from its source`);
  return out;
}

// A tool result without what the tool adds: reminders, line numbers, and the path in front of a Grep match.
const bare = (s) => s.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "").replace(/^\s*\d+(\t|→)/gm, "").replace(/^(?:\/|\.\/)?[^\s:]+\.md[:-]\d+[:-]/gm, "").replace(/^\S+\.md$/gm, "");

// Where the value came from in one result: "live", "archive" (a retired original), or neither. A Grep line names its
// file; a Read, or a Grep of one file, is placed by the path it was given.
export const ARCHIVED = /(^|\/)(memory-archive|sleep\/archive)(\/|$)/;
function placesOf(tool, text, re) {
  const given = String(tool.input?.file_path ?? tool.input?.path ?? ""), out = new Set();
  if (tool.name === "Read") { if (re.test(bare(text))) out.add(ARCHIVED.test(given) ? "archive" : "live"); return out; }
  for (const l of text.split("\n")) if (re.test(bare(l))) out.add(ARCHIVED.test(/^(\S+?\.md)[:-]\d+[:-]/.exec(l)?.[1] ?? given) ? "archive" : "live");
  return out;
}

// One finished call. found: the answer holds the value and a Read or Grep returned text that holds it.
export function score(rec, events, probe) {
  const re = new RegExp(probe.must[0], "u");
  const results = new Map(events.filter((e) => e.type === "user").flatMap((e) => (Array.isArray(e.message?.content) ? e.message.content : []).filter((c) => c.type === "tool_result").map((c) => [c.tool_use_id, c])));
  let at = null, chars = 0;
  const places = new Set();
  rec.tools.forEach((t, i) => {
    const r = results.get(t.id), text = r && !r.is_error ? textOf(r) : "";
    chars += text.length;
    const here = t.name === "Glob" ? new Set() : placesOf(t, text, re);
    for (const x of here) places.add(x);
    if (at == null && here.size) at = i + 1;
  });
  const right = re.test(rec.answer);
  return { right, seen: at != null, found: right && at != null, live: right && places.has("live"), cost: right && at != null ? at : null, calls: rec.tools.length, refused: rec.refused || 0, tokens: Math.round(chars / 4) };
}

const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
export function summary(rows) {
  const ok = rows.filter((r) => r.status === "ok");
  const byProbe = new Map();
  for (const r of ok) byProbe.set(r.probe, [...(byProbe.get(r.probe) || []), r]);
  const rate = (k) => mean(ok.map((r) => (r[k] ? 1 : 0)));
  return { calls: ok.length, dropped: rows.length - ok.length, found: rate("found"), live: rate("live"), right: rate("right"), seen: rate("seen"), noLookup: mean(ok.map((r) => (r.calls ? 0 : 1))),
    cost: mean(ok.filter((r) => r.found).map((r) => r.cost)), tokens: mean(ok.map((r) => r.tokens)), refused: ok.reduce((a, r) => a + r.refused, 0),
    always: [...byProbe.values()].filter((v) => v.every((r) => r.found)).length, never: [...byProbe.values()].filter((v) => !v.some((r) => r.found)).length, probes: byProbe.size };
}

function check(dir, flags) {
  const probes = loadProbes(dir), arms = flags.arm.map((a) => { const i = a.indexOf("="); return { label: a.slice(0, i), dir: a.slice(i + 1) }; });
  if (arms.length < 1) throw new Error("Give the arm the questions were written from first, then the others: --arm A=folder --arm C=folder");
  const load = (d) => new Map(mdFiles(d).map((f) => [f, fs.readFileSync(path.join(d, f), "utf8")]));
  const texts = arms.map((a) => load(a.dir)), indexes = texts.map((t) => t.get("MEMORY.md") || "");
  let bad = 0;
  const out = probes.map((p) => {
    const why = problems(p, texts[0], indexes), re = why.length ? null : new RegExp(p.must[0], "u");
    if (why.length) { bad++; console.log(`${p.id}: ${why.join("; ")}`); }
    return { id: p.id, source: p.source, problems: why, files: re ? Object.fromEntries(arms.map((a, i) => [a.label, [...texts[i]].filter(([, t]) => re.test(t)).map(([f]) => f)])) : {} };
  });
  // Retired originals do not count: the question is whether the memory Claude reads first still says it.
  for (const o of out) for (const a of arms.slice(1)) if (o.files[a.label] && o.files[a.label].every((f) => ARCHIVED.test(f))) console.log(`${o.id}: lost fact, no live file in arm ${a.label} holds its value. Kept.`);
  writeJSON(path.join(dir, "check.json"), out);
  console.log(`${probes.length - bad} of ${probes.length} questions pass.`);
  if (bad) process.exitCode = 1;
}

function report(dir) {
  const probes = new Map(loadProbes(dir).map((p) => [p.id, p])), state = readJSON(manifestFile(dir), null);
  if (!state) throw new Error(`No runs in ${dir}`);
  const rows = [];
  for (const a of state.arms) {
    const d = path.join(dir, "runs", a.label);
    for (const f of fs.existsSync(d) ? fs.readdirSync(d).filter((x) => x.endsWith(".json")).sort() : []) {
      const rec = readJSON(path.join(d, f), null), p = probes.get(rec?.probe);
      if (!p) continue;
      const events = fs.readFileSync(path.join(d, f.replace(/\.json$/, ".jsonl")), "utf8").split("\n").flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
      rows.push({ probe: p.id, group: p.group || "all", arm: a.label, rep: rec.rep, status: rec.status, version: rec.version, ...score(rec, events, p) });
    }
  }
  const out = {};
  for (const a of state.arms) {
    const mine = rows.filter((r) => r.arm === a.label);
    out[a.label] = { all: summary(mine), ...Object.fromEntries([...new Set(mine.map((r) => r.group))].sort().map((g) => [g, summary(mine.filter((r) => r.group === g))])) };
  }
  writeJSON(path.join(dir, "find.json"), { model: state.model, versions: [...new Set(rows.map((r) => r.version))], summary: out, rows });
  const pct = (x) => (x == null ? "n/a" : `${(x * 100).toFixed(0)}%`), num = (x) => (x == null ? "n/a" : x.toFixed(1));
  console.log(`Model ${state.model}, Claude Code ${[...new Set(rows.map((r) => r.version))].join(", ")}\n\n| Arm | Group | Questions | Calls | Found | In live files | Right | No lookup | Calls to find | Tokens read | Always | Never | Void |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|`);
  for (const [a, gs] of Object.entries(out)) for (const [g, s] of Object.entries(gs)) console.log(`| ${a} | ${g} | ${s.probes} | ${s.calls} | ${pct(s.found)} | ${pct(s.live)} | ${pct(s.right)} | ${pct(s.noLookup)} | ${num(s.cost)} | ${num(s.tokens)} | ${s.always} | ${s.never} | ${s.dropped} |`);
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url).pathname)) {
  try {
    const [cmd, ...rest] = process.argv.slice(2), flags = parseFlags(rest), dir = path.resolve(flags.dir || "out/find");
    if (cmd === "check") check(dir, flags); else if (cmd === "report") report(dir);
    else throw new Error("Usage: node eval/find.mjs check|report --dir <eval folder> ...");
  } catch (e) { console.error(e.message); process.exit(1); }
}
