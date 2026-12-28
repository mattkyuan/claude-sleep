// Tests for the retrieval eval: the guard refuses reads outside the arm, a refused call still counts, questions that
// give themselves away are caught, and a value counts as found only when memory returned it.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { ROOT, mem } from "./helpers.mjs";
import { ASK, problems, score, summary } from "../eval/find.mjs";
import { REFUSED } from "../eval/paths.mjs";

const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "sleep-find-")));

test("the guard refuses a read or search outside the arm, and anything it cannot check", () => {
  const t = tmp(), memDir = path.join(t, "it's mem"), cwd = path.join(t, "work");
  for (const d of [memDir, cwd, path.join(t, "other")]) fs.mkdirSync(d);
  fs.symlinkSync(path.join(t, "other"), path.join(cwd, "link"));
  const ask = (input) => spawnSync(process.execPath, [path.join(ROOT, "eval", "guard.mjs"), memDir, cwd], { input, encoding: "utf8" }).stdout;
  const call = (tool_name, tool_input) => ask(JSON.stringify({ tool_name, tool_input }));
  const denied = (out) => out && JSON.parse(out).hookSpecificOutput.permissionDecision === "deny";
  for (const [n, i] of [["Read", { file_path: path.join(memDir, "a.md") }], ["Grep", { pattern: "x", path: memDir }], ["Grep", { pattern: "x" }], ["Glob", { pattern: "**/*.md" }]]) assert.equal(call(n, i), "", `${n} inside`);
  for (const [n, i] of [["Read", { file_path: path.join(t, "other", "a.md") }], ["Grep", { pattern: "x", path: t }], ["Glob", { pattern: `${t}/**/*.md` }], ["Grep", { pattern: "x", path: path.join(cwd, "link") }], ["Read", { file_path: "../other/a.md" }], ["Bash", { command: "ls" }]]) assert.ok(denied(call(n, i)), `${n} ${JSON.stringify(i)}`);
  assert.ok(denied(ask("not json")) && denied(ask("{}")));
});

test("the guard lets a read follow a link to the archive beside memory, and still refuses the logs next to it", () => {
  const t = tmp(), key = path.join(t, "key"), memDir = path.join(key, "memory"), cwd = path.join(t, "work"), arc = path.join(key, "sleep", "archive");
  for (const d of [memDir, cwd, arc]) fs.mkdirSync(d, { recursive: true });
  const denied = (tool_name, tool_input, args) => /deny/.test(spawnSync(process.execPath, [path.join(ROOT, "eval", "guard.mjs"), ...args], { input: JSON.stringify({ tool_name, tool_input }), encoding: "utf8" }).stdout);
  const link = `${memDir}/../sleep/archive/a.md`, all = [memDir, cwd, arc];
  assert.deepEqual([denied("Read", { file_path: link }, all), denied("Grep", { pattern: "x", path: arc }, all)], [false, false]);
  assert.ok(denied("Read", { file_path: link }, [memDir, cwd]), "an arm with no archive beside it");
  for (const p of [`${memDir}/../log.jsonl`, `${arc}/../moves.json`]) assert.ok(denied("Read", { file_path: p }, all), p);
  for (const p of [key, path.join(key, "sleep")]) assert.ok(denied("Grep", { pattern: "x", path: p }, all), p);
});

const SRC = mem("cache_window", "project", "How long the edge cache holds a page", "The edge cache holds a page for 417 seconds.");
const texts = new Map([["cache_window.md", SRC], ["hub.md", "- [Cache](cache_window.md): purge rules for pages\n"], ["MEMORY.md", "- [Hub](hub.md)\n"]]);
const good = { id: "q1", kind: "fact", source: "cache_window.md", must: ["\\b417\\b"], prompt: `After how many seconds does a stored page expire at the edge? ${ASK}` };

test("a question that gives itself away, or whose value is always loaded, is refused", () => {
  const bad = (change, why, t = texts, ix = [texts.get("MEMORY.md")]) => assert.match(problems({ ...good, ...change }, t, ix).join("; "), why);
  assert.deepEqual(problems(good, texts, [texts.get("MEMORY.md")]), []);
  bad({ must: ["\\b418\\b"] }, /not in its source/);
  bad({ must: ["x?"] }, /matches anything/);
  bad({ must: ["417", "page"] }, /exactly one/);
  bad({}, /always loaded/, texts, ["", "holds 417"]);
  bad({ prompt: `Is it 417 seconds? ${ASK}` }, /its own answer/);
  bad({ prompt: "How many seconds?" }, /does not end/);
  bad({ prompt: `What does cache_window say? ${ASK}` }, /names its source/);
  bad({ prompt: `What is the cache window? ${ASK}` }, /names its source/);
  bad({ prompt: `For how long does the Edge cache holds? ${ASK}` }, /shares "the edge cache"/);
  bad({ prompt: `What do the purge rules for old entries say? ${ASK}` }, /shares "purge rules for"/);
  bad({ prompt: `Where do slow pages go first? ${ASK}` }, /shares "slow pages go"/, new Map([...texts, ["note.md", "Slow pages go stale, see [[cache_window|here]]."]]));
  bad({ prompt: `The cache holds a page until when? ${ASK}` }, /quotes "cache holds a"/, new Map([["cache_window.md", SRC.replace("How long the edge cache holds a page", "Expiry")]]));
  bad({ source: "gone.md" }, /not in the arm/);
  assert.deepEqual(problems({ ...good, prompt: `Who stores a page for longer? ${ASK}` }, texts, [""]), [], "a shared run of small words");
});

const use = (id, name) => ({ id, name, input: {} });
const result = (id, content, is_error = false) => ({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content, is_error }] } });

test("found needs the value in the answer and in text memory returned, not in what the tools add", () => {
  const one = (answer, tools, events) => score({ answer, tools }, events, good);
  const read = [use("a", "Glob"), use("b", "Read")];
  const r = one("417 seconds", read, [result("a", "cache.md"), result("b", [{ type: "text", text: "     3\tholds a page for 417 seconds" }])]);
  assert.deepEqual([r.found, r.cost, r.calls], [true, 2, 2]);
  assert.equal(one("417", [], []).found, false, "a guess is not a find");
  assert.deepEqual([one("no idea", read, [result("b", "417 seconds")]).found, one("no idea", read, [result("b", "417 seconds")]).seen], [false, true]);
  assert.equal(one("417", [use("b", "Read")], [result("b", "   417\tsome other line")]).found, false, "a line number");
  assert.equal(one("417", [use("b", "Read")], [result("b", "<system-reminder>This memory is 417 days old.</system-reminder>x")]).found, false, "a reminder");
  assert.equal(one("417", [use("b", "Grep")], [result("b", "/m/a.md:417:other text")]).found, false, "a grep line number");
  assert.equal(one("417", [use("b", "Grep")], [result("b", "/m/a.md:3:for 417 seconds")]).found, true);
  assert.equal(one("417", [use("b", "Glob")], [result("b", "notes 417 x")]).found, false, "a listing");
  assert.equal(one("417", [use("b", "Read")], [result("b", "417", true)]).found, false, "an error");
  const at = (name, input, text) => { const s = one("417", [{ id: "b", name, input }], [result("b", text)]); return [s.found, s.live]; };
  assert.deepEqual(at("Read", { file_path: "/m/memory-archive/a.md" }, "417"), [true, false], "a retired original");
  assert.deepEqual(at("Read", { file_path: "/m/a.md" }, "417"), [true, true]);
  assert.deepEqual(at("Grep", { path: "/m" }, "/m/memory-archive/a.md:3:417\n/m/b.md:4:other"), [true, false]);
  assert.deepEqual(at("Grep", { path: "/m" }, "/m/memory-archive/a.md:3:417\n/m/b.md:4:417"), [true, true]);
  assert.deepEqual(at("Grep", { path: "/m/memory-archive" }, "417"), [true, false]);
});

test("the summary leaves out void answers and counts questions always and never found", () => {
  const row = (probe, found, status = "ok") => ({ probe, status, found, right: found, seen: found, calls: 2, cost: found ? 2 : null, tokens: 10, refused: 0 });
  const s = summary([row("a", true), row("a", true), row("b", false), row("b", false), row("c", true), row("c", false), row("c", true, "void")]);
  assert.deepEqual([s.calls, s.dropped, s.found, s.always, s.never, s.probes, s.cost], [6, 1, 0.5, 1, 1, 3, 2]);
});

test("check, run and report work together, and a call the guard refused does not void the answer", () => {
  const t = tmp(), dir = path.join(t, "eval"), A = path.join(t, "A"), C = path.join(t, "C"), home = path.join(t, "home"), config = path.join(t, "config");
  for (const d of [dir, A, C, home, config]) fs.mkdirSync(d);
  for (const [n, x] of texts) { fs.writeFileSync(path.join(A, n), x); const to = path.join(C, n === "cache_window.md" ? "memory-archive" : ".", n); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, x); }
  fs.writeFileSync(path.join(dir, "probes.json"), JSON.stringify({ probes: [good, { ...good, id: "q2" }] }));
  const env = { ...process.env, HOME: home, SLEEP_CLAUDE: path.join(ROOT, "tests", "fake-eval-claude.mjs"), SLEEP_EVAL_PASS_ENV: "FAKE_FIND,FAKE_REFUSED", FAKE_FIND: "cache_window.md", FAKE_REFUSED: `${REFUSED}` };
  const node = (f, args, e = env) => spawnSync(process.execPath, [path.join(ROOT, "eval", f), ...args], { encoding: "utf8", env: e });
  const c = node("find.mjs", ["check", "--dir", dir, "--arm", `A=${A}`, "--arm", `C=${C}`]);
  assert.equal(c.status, 0, c.stdout + c.stderr);
  assert.match(c.stdout, /q1: lost fact, no live file in arm C/);
  assert.equal(node("run.mjs", ["freeze", "--dir", dir]).status, 0);
  const run = (more, e) => node("run.mjs", ["run", "--dir", dir, "--model", "sonnet", "--config", config, "--work", path.join(t, "work"), "--arm", `A=${A}`, "--repeats", "2", ...more], e);
  assert.match(run(["--shard", "1/2"]).stderr, /without --shard/);
  assert.equal(run(["--limit", "1"]).status, 0);
  assert.match(run(["--shard", "1/2"]).stdout, /\[1\/1\] A q1 #2/);
  assert.match(run(["--shard", "2/2"]).stdout, /\[2\/2\] A q2 #2/);
  const recs = fs.readdirSync(path.join(dir, "runs", "A")).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(fs.readFileSync(path.join(dir, "runs", "A", f), "utf8")));
  assert.deepEqual([recs.length, recs.every((r) => r.status === "ok" && r.refused === 1)], [4, true]);
  const rep = node("find.mjs", ["report", "--dir", dir]);
  assert.match(rep.stdout, /\| A \| all \| 2 \| 4 \| 100% \| 100% \| 100% \| 0% \| 2\.0 \|/);
});

test("an arm made from a folder with sleep/archive beside it brings the archive, and a find there is not a live one", () => {
  const t = tmp(), dir = path.join(t, "eval"), F = path.join(t, "F", "memory"), arc = path.join(t, "F", "sleep", "archive"), home = path.join(t, "home"), config = path.join(t, "config");
  for (const d of [dir, F, arc, home, config]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(F, "MEMORY.md"), "- [Hub](hub.md)\n"); fs.writeFileSync(path.join(arc, "cache_window.md"), SRC);
  fs.writeFileSync(path.join(dir, "probes.json"), JSON.stringify({ probes: [good] }));
  const env = { ...process.env, HOME: home, SLEEP_CLAUDE: path.join(ROOT, "tests", "fake-eval-claude.mjs") };
  const node = (...args) => spawnSync(process.execPath, [path.join(ROOT, "eval", "run.mjs"), ...args], { encoding: "utf8", env });
  node("freeze", "--dir", dir);
  const run = () => node("run", "--dir", dir, "--model", "sonnet", "--config", config, "--work", path.join(t, "work"), "--arm", `F=${F}`, "--repeats", "1");
  assert.equal(run().status, 0);
  const [a] = JSON.parse(fs.readFileSync(path.join(dir, "arms.json"), "utf8")).arms;
  const copy = path.join(a.memDir, "..", "sleep", "archive", "cache_window.md");
  assert.equal(fs.readFileSync(copy, "utf8"), SRC);
  fs.appendFileSync(copy, "changed\n");
  assert.match(run().stderr, /changed since the run started/);
  const rec = { answer: "417", tools: [{ id: "1", name: "Read", input: { file_path: copy } }] };
  const s = score(rec, [{ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "1", content: SRC }] } }], good);
  assert.deepEqual([s.found, s.live], [true, false]);
});
