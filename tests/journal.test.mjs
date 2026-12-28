// Tests for lib/journal.mjs: a run killed at any point is put back whole, two runs never change the folder at once, and
// what another session writes meanwhile is neither lost nor committed as sleep's.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { mem, fixture, standard, asOldLayout, ROOT, CLI, BETA, DELTA } from "./helpers.mjs";
import { openJournal } from "../lib/journal.mjs";

const PRELOAD = pathToFileURL(path.join(ROOT, "tests", "crash-at.mjs")).href;
// Each crash point costs about a second, so a plain run samples every fourth; CRASH_ALL=1 tries them all.
const STRIDE = process.env.CRASH_ALL ? 1 : 4;
const THETA = "Theta says to run the slow browser suite only on the merge queue.";
const IOTA = "Iota says retry a flaky browser test once, then quarantine it.";

function setup() {
  const fx = fixture(); standard(fx);
  fx.write("theta.md", mem("theta", "feedback", "Slow suite on merge queue", THETA));
  fx.write("iota.md", mem("iota", "feedback", "Retry flaky once", `${IOTA}\nSee [[theta]].`));
  fx.write("hub_testing.md", mem("hub_testing", "reference", "Testing hub", "- [slow suite](theta.md) · [flaky](iota.md)\n- [[theta]]"));
  fx.write("MEMORY.md", "# Index\n- [Alpha](alpha.md): deploys\n- [Hub](hub_ops.md): ops\n- [Testing](hub_testing.md): tests\n", 1);
  fx.session([{ tool: "Bash", input: { command: "cat beta.md" }, result: BETA }], { ageDays: 70 });
  fx.session([{ tool: "Bash", input: { command: "cat delta.md" }, result: DELTA }], { ageDays: 3 });
  const argv = (args) => [...args, "--project", fx.project, "--state", fx.state, "--days", "60"];
  const cli = (args, env) => fx.run(argv(args), env);
  const ok = (args) => { const r = cli(args); assert.equal(r.status, 0, r.stderr); return r; };
  const crash = (args, at, env = {}) => spawnSync(process.execPath, ["--import", PRELOAD, CLI, ...argv(args)], { encoding: "utf8", env: { ...process.env, CLAUDE_CONFIG_DIR: fx.claude, CRASH_AT: String(at), CRASH_ROOT: fx.claude, ...env } });
  const git = (...a) => spawnSync("git", ["-C", fx.memDir, ...a], { encoding: "utf8" }).stdout.trim();
  return { fx, cli, ok, crash, git };
}
const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };
// Everything that must match: each memory file's text and edit day, and sleep's records.
function world(fx) {
  const out = {};
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.name === ".git") continue; const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else out[path.relative(fx.memDir, p)] = `${fs.statSync(p).mtime.toISOString().slice(0, 10)}\n${read(p)}`; } };
  walk(fx.memDir);
  const arc = path.join(fx.memDir, "../sleep/archive");
  if (fs.existsSync(arc)) walk(arc);
  const state = {};
  for (const f of ["moves.json", "undo.json", "drafts.json", "notes.json", "drafts/browser_tests.md"]) {
    const t = read(path.join(fx.state, f));
    // Absent and empty records mean the same; times, hashes and run ids differ from run to run.
    state[f] = t == null || /^(\[\]|\{\})\s*$/.test(t) ? null : t.replace(/"(at|commit|run|mergedAt|restoredAt|undone|undoneBy)": "[^"]*"/g, '"$1"').replace(/"dates": \{[^}]*\}/g, '"dates"').replace(/"\{\\"kind[^\n]*/g, "");
  }
  return { files: out, state };
}

const draft = (fx) => {
  fs.mkdirSync(path.join(fx.state, "drafts"), { recursive: true });
  fs.writeFileSync(path.join(fx.state, "drafts", "browser_tests.md"), `---\nname: browser_tests\ndescription: merged\nsleep_sources: theta.md, iota.md\nmetadata:\n  type: feedback\n---\n\n${THETA}\n${IOTA}\n`);
  fs.writeFileSync(path.join(fx.state, "drafts.json"), JSON.stringify({ "browser_tests.md": { topic: "hub_testing.md", sources: {} } }, null, 2) + "\n");
  fs.writeFileSync(path.join(fx.state, "notes.json"), JSON.stringify({ "browser_tests.md": { note: "keep the numbers", at: "2026-01-01T00:00:00.000Z" } }, null, 2) + "\n");
};
const merge = ["merged", "--into", "browser_tests.md", "theta.md", "iota.md"];
const STEPS = {
  "archive --apply": { prep: () => {}, args: ["archive", "--apply"] },
  merged: { prep: ({ fx, ok }) => { ok(["archive", "--apply"]); draft(fx); }, args: merge },
  "restore --all": { prep: ({ ok }) => ok(["archive", "--apply"]), args: ["restore", "--all"] },
  "move-archive": { prep: ({ fx, ok }) => { ok(["archive", "--apply"]); asOldLayout(fx); }, args: ["move-archive", "--apply"] },
  undo: { prep: ({ fx, ok }) => { ok(["archive", "--apply"]); draft(fx); ok(merge); }, args: ["undo"] },
  "index-apply": { prep: ({ fx }) => fs.writeFileSync(path.join(fx.claude, "changes.json"), JSON.stringify([{ kind: "graduate", reason: "closed", hub: "hub_ops.md", old: "- [Alpha](alpha.md): deploys", new: "", add: "- [Alpha](alpha.md): deploys" }])), args: null },
};

for (const [name, step] of Object.entries(STEPS)) for (const how of ["before", "torn"]) {
  test(`${name} killed at any point (${how}) is either whole or put back whole`, { timeout: 600000 }, () => {
    const base = setup(); step.prep(base);
    const saved = fs.mkdtempSync(path.join(os.tmpdir(), "sleep-crash-"));
    fs.cpSync(base.fx.claude, saved, { recursive: true, preserveTimestamps: true });
    const reset = () => { fs.rmSync(base.fx.claude, { recursive: true, force: true }); fs.cpSync(saved, base.fx.claude, { recursive: true, preserveTimestamps: true }); };
    const args = step.args || ["index-apply", "--changes", path.join(base.fx.claude, "changes.json")];
    const before = world(base.fx);
    base.ok(args);
    const after = world(base.fx);
    assert.notDeepEqual(after, before);
    let putBack = 0, n = how === "torn" ? Math.min(3, STRIDE) : 1;
    for (; n < 400; n += STRIDE) {
      reset();
      const c = base.crash(args, n, { CRASH_HOW: how });
      if (c.signal !== "SIGKILL") { assert.equal(c.status, 0, c.stderr); break; }
      const r = base.ok(["recover"]);
      const now = world(base.fx);
      if (/Put back/.test(r.stdout)) { putBack++; assert.deepEqual(now, before, `killed at change ${n}`); }
      else assert.ok([before, after].some((w) => JSON.stringify(w) === JSON.stringify(now)), `killed at change ${n}: neither before nor after\n${JSON.stringify(now, null, 1)}`);
      assert.match(base.ok(["recover"]).stdout, /Nothing to recover/, "once is enough");
      if (fs.existsSync(path.join(base.fx.memDir, ".git")) && /Put back/.test(r.stdout)) assert.equal(base.git("diff", "--cached", "--name-only"), "", "nothing left staged");
    }
    assert.ok(putBack >= 1, `only ${putBack} of ${n} crashes were put back`);
    fs.rmSync(saved, { recursive: true, force: true });
  });
}

// The first change at which the folder is half moved: some file is in ../sleep/archive/ and moves.json is not written.
let half = 1;
function halfway(s, args = ["archive", "--apply"]) {
  for (let n = half; n < 200; n++) {
    s.crash(args, n);
    if (fs.existsSync(path.join(s.fx.memDir, "../sleep/archive")) && fs.existsSync(path.join(s.fx.memDir, "consolidate"))) return (half = n);
    s.ok(["recover"]);
  }
  throw new Error("never halfway");
}

test("an interrupted run: reading commands say so and change nothing, undo takes it back, another change puts it back first", () => {
  const s = setup(), before = world(s.fx); halfway(s);
  const half = world(s.fx).files;
  const r = s.cli(["report"]);
  assert.equal(r.status, 0, r.stderr); assert.match(r.stderr, /interrupted.*sleep recover/s);
  assert.deepEqual(world(s.fx).files, half, "report only tells");
  assert.match(s.ok(["undo"]).stdout, /Put back/);
  assert.deepEqual(world(s.fx), before);
  halfway(s);
  const again = s.ok(["archive", "--apply"]);
  assert.match(again.stdout + again.stderr, /Put back/);
  assert.equal(JSON.parse(read(path.join(s.fx.state, "moves.json"))).filter((m) => m.status === "active").length, fs.readdirSync(path.join(s.fx.memDir, "../sleep/archive")).length + fs.readdirSync(path.join(s.fx.memDir, "consolidate")).length, "every moved file has its record");
});

test("recover keeps what another session wrote after the crash", () => {
  const s = setup(); halfway(s);
  const index = path.join(s.fx.memDir, "MEMORY.md"), hub = path.join(s.fx.memDir, "hub_testing.md");
  fs.appendFileSync(index, "- [New](new.md): written since\n");
  fs.appendFileSync(hub, "\n\nA paragraph written since.\n");
  fs.writeFileSync(path.join(s.fx.memDir, "new.md"), mem("new", "project", "New", "Written since the crash."));
  const moved = fs.readdirSync(path.join(s.fx.memDir, "../sleep/archive"))[0];
  fs.appendFileSync(path.join(s.fx.memDir, "../sleep/archive", moved), "An edit to the moved copy.\n");
  const r = s.ok(["recover"]);
  assert.match(read(index), /written since/); assert.match(read(hub), /A paragraph written since/);
  assert.match(read(hub), /\(theta\.md\)/, "the links are back as well");
  assert.match(read(path.join(s.fx.memDir, "new.md")), /since the crash/);
  assert.ok(fs.existsSync(path.join(s.fx.memDir, moved)), "the original is back");
  assert.match(read(path.join(s.fx.memDir, "../sleep/archive", moved)), /An edit to the moved copy/, "the edited copy is kept");
  assert.match(r.stdout, new RegExp(`../sleep/archive/${moved}`), "and named");
});

test("a file made again where one is going back is kept, and the old text is saved beside sleep's records", () => {
  const s = setup(); halfway(s);
  const moved = fs.readdirSync(path.join(s.fx.memDir, "../sleep/archive")).find((f) => !fs.existsSync(path.join(s.fx.memDir, f)));
  assert.ok(moved);
  fs.writeFileSync(path.join(s.fx.memDir, moved), "A new memory under the old name.\n");
  const r = s.ok(["recover"]);
  assert.equal(read(path.join(s.fx.memDir, moved)), "A new memory under the old name.\n");
  const kept = /(\S+recovered\S+)/.exec(r.stdout)?.[1];
  assert.ok(kept, r.stdout); assert.match(read(path.join(kept, moved)), /^---\nname: /);
});

test("a second run is refused while one is changing the folder; a lock left by a dead run is not", () => {
  const s = setup();
  fs.mkdirSync(s.fx.state, { recursive: true });
  const lock = path.join(s.fx.state, "lock");
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }));
  for (const args of [["archive", "--apply"], ["restore", "--all"], ["undo"], ["recover"], merge]) {
    const r = s.cli(args); assert.equal(r.status, 1, args[0]); assert.match(r.stderr, /Another sleep run is changing/);
  }
  assert.equal(s.cli(["archive"]).status, 0, "a dry run changes nothing, so it needs no lock");
  assert.equal(JSON.parse(read(lock)).pid, process.pid, "the other run's lock is left alone");
  const dead = spawnSync(process.execPath, ["-e", ""]).pid;
  fs.writeFileSync(lock, JSON.stringify({ pid: dead, at: new Date().toISOString() }));
  s.ok(["archive", "--apply"]);
  assert.ok(!fs.existsSync(lock), "released");
});

test("a step's commit holds only what sleep wrote, so undo never takes back another session's edit", () => {
  let hits = 0;
  for (let n = 1; n < 80; n += STRIDE) {
    const s = setup(), other = path.join(s.fx.memDir, "delta.md");
    const r = s.crash(["archive", "--apply"], n, { CRASH_EDIT: other });
    assert.equal(r.status, 0, r.stderr);
    if (!/Another session/.test(read(other))) break;
    const sleeps = s.git("log", "--format=%H %s").split("\n").find((l) => /sleep: archived/.test(l)).split(" ")[0];
    assert.doesNotMatch(s.git("show", sleeps, "--", "delta.md"), /Another session/, `edit at change ${n}`);
    s.ok(["undo"]);
    assert.match(read(other), /Another session wrote this line/, `edit at change ${n}`);
    hits++;
  }
  assert.ok(hits > 3, `${hits}`);
});

test("a step that fails is put back at once", () => {
  const s = setup(); s.ok(["archive", "--apply"]); s.ok(["undo"]);
  const before = world(s.fx);
  // git can't commit while another git process holds the index: let the snapshot find nothing to do, then block it.
  const hook = path.join(s.fx.memDir, ".git", "refs", "heads");
  fs.chmodSync(hook, 0o500);
  const r = s.cli(["archive", "--apply"]);
  fs.chmodSync(hook, 0o755);
  assert.equal(r.status, 1, r.stdout);
  assert.deepEqual(world(s.fx).files, before.files);
  assert.match(s.ok(["recover"]).stdout, /Nothing to recover|Put back/);
  assert.deepEqual(world(s.fx), before);
});

test("a recovery that is itself killed, at any point, is finished by the next one", { timeout: 600000 }, () => {
  const s = setup(), before = world(s.fx);
  halfway(s);
  const saved = fs.mkdtempSync(path.join(os.tmpdir(), "sleep-crash-"));
  fs.cpSync(s.fx.claude, saved, { recursive: true, preserveTimestamps: true });
  let killed = 0;
  for (let n = 1; n < 400; n += STRIDE) {
    fs.rmSync(s.fx.claude, { recursive: true, force: true }); fs.cpSync(saved, s.fx.claude, { recursive: true, preserveTimestamps: true });
    const c = s.crash(["recover"], n);
    if (c.signal !== "SIGKILL") { assert.equal(c.status, 0, c.stderr); break; }
    killed++;
    s.ok(["recover"]);
    assert.deepEqual(world(s.fx), before, `recovery killed at change ${n}`);
  }
  assert.ok(killed >= 3, `only ${killed} recoveries were killed`);
  fs.rmSync(saved, { recursive: true, force: true });
});

test("a write or a delete worked out from text the file no longer holds is refused, and the file is left alone", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sleep-expect-")), memDir = path.join(dir, "memory"), state = path.join(dir, "sleep");
  fs.mkdirSync(memDir); fs.mkdirSync(state);
  const p = path.join(memDir, "a.md"); fs.writeFileSync(p, "someone else's text");
  const tx = openJournal(state, memDir, "archive"); tx.start();
  assert.throws(() => tx.write(p, "new", "old"), /a\.md changed while sleep was working/);
  assert.throws(() => tx.remove(p, "old"), /a\.md changed while sleep was working/);
  assert.equal(read(p), "someone else's text");
});

test("recover's commit leaves out what another session staged", () => {
  const s = setup();
  // Killed after the step's commit and before its undo entry, so putting it back needs a commit of its own.
  for (let n = half; ; n++) {
    assert.ok(n < 200, "never killed there");
    s.crash(["archive", "--apply"], n);
    if (/sleep: archived/.test(s.git("log", "--format=%s", "-1"))) break;
    s.ok(["recover"]);
  }
  s.fx.write("other.md", mem("other", "project", "Other", "Another session's note."));
  s.git("add", "other.md");
  assert.match(s.ok(["recover"]).stdout, /Put back/);
  assert.match(s.git("log", "--format=%s", "-1"), /put back an interrupted archive/);
  assert.equal(s.git("log", "--format=%H", "--", "other.md"), "");
  assert.match(read(path.join(s.fx.memDir, "other.md")), /Another session's note/);
});

test("recover follows a journal into the archive and nowhere else outside the memory folder", () => {
  const s = setup(); s.ok(["archive", "--apply"]);
  const target = path.join(s.fx.pdir, "precious.md"); fs.writeFileSync(target, "not sleep's\n");
  fs.writeFileSync(path.join(s.fx.state, "journal.jsonl"), [{ cmd: "archive", at: new Date().toISOString(), records: { "moves.json": read(path.join(s.fx.state, "moves.json")), "undo.json": read(path.join(s.fx.state, "undo.json")) } }, { path: "../precious.md", before: null, after: "not sleep's\n" }].map((x) => JSON.stringify(x) + "\n").join(""));
  assert.match(s.ok(["recover"]).stdout, /Put back/);
  assert.equal(read(target), "not sleep's\n");
});
