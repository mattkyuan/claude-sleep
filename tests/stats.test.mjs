// Tests for effectiveness tracking: every run appends to stats.jsonl, and `sleep stats` summarizes it.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fixture, standard, BETA, DELTA, GAMMA, ZETA } from "./helpers.mjs";

function setup() {
  const fx = fixture(); standard(fx);
  fx.session([{ tool: "Bash", input: { command: "cat beta.md" }, result: BETA }], { ageDays: 70 });
  fx.session([{ tool: "Bash", input: { command: "cat delta.md" }, result: DELTA }], { ageDays: 3 });
  const ok = (args) => { const r = fx.run([...args, "--project", fx.project, "--state", fx.state, "--days", "60"]); assert.equal(r.status, 0, r.stderr); return r; };
  const lines = () => fs.readFileSync(path.join(fx.state, "stats.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  return { fx, ok, lines };
}

test("each run that looks at or changes memory appends one line of stats", () => {
  const { ok, lines } = setup();
  ok(["report", "--json"]);
  ok(["archive", "--json"]);
  ok(["archive", "--apply", "--json"]);
  const l = lines();
  assert.deepEqual(l.map((x) => x.cmd), ["report", "archive (dry run)", "archive"]);
  const last = l[2];
  assert.equal(last.moved.archive, 3); // beta, gamma, eps
  assert.equal(last.moved.consolidate, 1); // zeta
  assert.deepEqual(last.files, { main: 3, consolidate: 1, archive: 3 }); // alpha, delta, hub_ops; MEMORY.md is not counted
  assert.ok(last.indexTokens > 0 && last.liveBytes > 0);
  assert.equal(typeof last.used, "number");
});

test("stats counts restores and archived files read again as sleep's mistakes", () => {
  const { fx, ok, lines } = setup();
  ok(["archive", "--apply", "--json"]);
  ok(["restore", "eps.md"]);
  // A later session reads gamma from the archive: a sign it should not have moved.
  fx.session([{ tool: "Bash", input: { command: "cat ../sleep/archive/gamma.md" }, result: GAMMA }], { ageDays: 0 });
  const s = JSON.parse(ok(["stats", "--json"]).stdout);
  assert.equal(s.archived, 3);
  assert.equal(s.restored, 1);
  assert.deepEqual(s.readAgain.map((r) => r.name), ["gamma.md"]);
  assert.equal(s.mistakeRate, 2 / 3);
  assert.equal(lines().at(-1).cmd, "stats");
});

test("a queued file read again is named in the report and counted apart from the archive's mistakes", () => {
  const { fx, ok } = setup();
  ok(["archive", "--apply", "--json"]);
  let s = JSON.parse(ok(["stats", "--json"]).stdout);
  assert.equal(s.queueMistakeRate, 0); assert.equal(s.waiting, 1);
  assert.deepEqual(JSON.parse(ok(["report", "--json"]).stdout).readAgain, []);
  fx.session([{ tool: "Bash", input: { command: "cat consolidate/zeta.md" }, result: ZETA }], { ageDays: 0 });
  s = JSON.parse(ok(["stats", "--json"]).stdout);
  assert.deepEqual(s.queueReadAgain.map((r) => r.name), ["zeta.md"]);
  assert.equal(s.queueMistakeRate, 1);
  assert.equal(s.mistakeRate, 0, "the archive's rate is its own");
  assert.match(ok(["stats"]).stdout, /Queued 1 .*read again while waiting 1.*mistake rate 100%/);
  const out = ok(["report"]).stdout, md = fs.readFileSync(/Report: (\S+)/.exec(out)[1], "utf8");
  assert.match(out, /1 moved file\(s\) read again/);
  assert.match(md, /## Read again after sleep moved them[\s\S]*`consolidate\/zeta\.md`[\s\S]*`sleep restore zeta\.md`/);
  // Back in the main folder, it is used, so it is not queued again, and it counts as one mistake, not two.
  ok(["restore", "zeta.md"]);
  s = JSON.parse(ok(["stats", "--json"]).stdout);
  assert.equal(s.queueMistakeRate, 1); assert.equal(s.waiting, 0);
  assert.ok(!JSON.parse(ok(["archive", "--json"]).stdout).moves.some((m) => m.name === "zeta.md"));
});

test("a merged file read again is to be compared with the merged memory, not restored", () => {
  const { fx, ok } = setup();
  ok(["archive", "--apply", "--json"]);
  fs.writeFileSync(path.join(fx.memDir, "zeta_rules.md"), "---\nname: zeta_rules\ndescription: merged\nmetadata:\n  type: feedback\n---\n\nMerged.\n");
  ok(["merged", "--into", "zeta_rules.md", "zeta.md"]);
  fx.session([{ tool: "Bash", input: { command: "cat ../sleep/archive/zeta.md" }, result: ZETA }], { ageDays: 0 });
  const md = fs.readFileSync(/Report: (\S+)/.exec(ok(["report"]).stdout)[1], "utf8");
  assert.match(md, /`\.\.\/sleep\/archive\/zeta\.md`[^\n]*compare with `zeta_rules\.md`/);
  assert.ok(!md.includes("sleep restore zeta.md"));
});

test("stats says how many queued files Claude read and left unmerged", () => {
  const { fx, ok } = setup();
  ok(["archive", "--apply", "--json"]);
  assert.equal(JSON.parse(ok(["stats", "--json"]).stdout).leftUnmerged, 0);
  fs.writeFileSync(path.join(fx.state, "read.json"), JSON.stringify({ "zeta.md": "whatever", "gone.md": "x" }));
  assert.equal(JSON.parse(ok(["stats", "--json"]).stdout).leftUnmerged, 1);
  fs.mkdirSync(path.join(fx.state, "drafts"), { recursive: true });
  fs.writeFileSync(path.join(fx.state, "drafts", "d.md"), "---\nname: d\nsleep_sources: zeta.md, x.md\n---\n\nbody\n");
  assert.equal(JSON.parse(ok(["stats", "--json"]).stdout).leftUnmerged, 0, "a draft waiting for approval names it");
});

test("stats with no history says so instead of failing", () => {
  const fx = fixture(); standard(fx);
  const r = fx.run(["stats", "--project", fx.project, "--state", fx.state, "--json"]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).runs, 1);
});

// A grep that pulls one word out is recognized by the file it names, so the archive's own path has to be known.
test("a short read of an archived file, by its full path, counts as read again", () => {
  const { fx, ok } = setup();
  ok(["archive", "--apply", "--json"]);
  fx.session([{ tool: "Bash", input: { command: `grep -o retry ${path.join(fx.pdir, "sleep", "archive", "gamma.md")}` }, result: "retry" }], { ageDays: 0 });
  assert.deepEqual(JSON.parse(ok(["stats", "--json"]).stdout).readAgain.map((r) => r.name), ["gamma.md"]);
});
