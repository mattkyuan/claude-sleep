// Tests for `sleep report`: inventory, usage by content, the ledger, checks and candidates.
// Every fixture lives in a temp folder that stands in for ~/.claude, so nothing real is read or written.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { key, mem, fixture, standard, ALPHA, BETA, GAMMA, DELTA, EPS, ZETA } from "./helpers.mjs";

test("usage counts a file whose text came back, whatever command was used", () => {
  const fx = fixture(); standard(fx);
  fx.session([{ tool: "Bash", input: { command: "cat alpha.md" }, result: `---\nname: alpha\n---\n\n${ALPHA}\n` }]);
  fx.session([{ tool: "Read", input: { file_path: path.join(fx.memDir, "beta.md") }, result: `<system-reminder>This memory is 3 days old.</system-reminder>\n1\t---\n6\t\n7\t${BETA}\n` }]);
  fx.session([{ tool: "Grep", input: { pattern: "flaky" }, result: `${path.join(fx.memDir, "gamma.md")}:7:${GAMMA}` }]);
  fx.session([{ tool: "Bash", input: { command: "python3 -c 'print(open(x).read())'" }, result: [{ type: "text", text: `${DELTA}\n` }] }]);
  const r = fx.report();
  const used = Object.fromEntries(r.files.map((f) => [f.name, f.usage.sessions]));
  assert.equal(used["alpha.md"], 1, "cat");
  assert.equal(used["beta.md"], 1, "Read with line numbers");
  assert.equal(used["gamma.md"], 1, "grep content output");
  assert.equal(used["delta.md"], 1, "array result from a script");
  assert.equal(used["eps.md"], 0);
});

test("a memory the harness attaches on its own counts as use", () => {
  const fx = fixture(); standard(fx);
  const at = new Date().toISOString();
  fs.writeFileSync(path.join(fx.pdir, "recall.jsonl"), JSON.stringify({ type: "attachment", timestamp: at, attachment: { type: "relevant_memories", memories: [{ path: "eps.md", content: `---\nname: eps\n---\n${EPS}` }] } }) + "\n");
  assert.equal(fx.report().files.find((f) => f.name === "eps.md").usage.sessions, 1);
});

test("an old copy of MEMORY.md loaded at session start is not use of the files its lines moved to", () => {
  const fx = fixture(); standard(fx);
  const at = new Date().toISOString();
  // Before a tidy-up, GAMMA's line sat in the index; now it lives in gamma.md. The session only loaded the index.
  const files = [{ path: path.join(fx.memDir, "MEMORY.md"), type: "AutoMem", content: `# Index\n${GAMMA}\n` }];
  fs.writeFileSync(path.join(fx.pdir, "start.jsonl"), JSON.stringify({ type: "attachment", timestamp: at, attachment: { type: "instructions", files } }) + "\n");
  assert.equal(fx.report().files.find((f) => f.name === "gamma.md").usage.sessions, 0);
});

test("a memory that quotes tool output is not used just because the tool printed that output", () => {
  const fx = fixture(); standard(fx);
  const out = "ERROR tests/smoke_test.py::test_collect_everything\n!!!!!!!!!! stopping after 1 failures !!!!!!!!!!\n122 passed, 49 skipped, 5 warnings, 1 error in 175.14s";
  fx.write("trap.md", mem("trap", "project", "pytest -x trap", `The run printed:\n${out}\nThe collection error silently caps every run that uses the stop-on-first-failure flag.`));
  fx.session([{ tool: "Bash", input: { command: "pytest -x" }, result: out }]);
  assert.equal(fx.report().files.find((f) => f.name === "trap.md").usage.sessions, 0);
  fx.session([{ tool: "Bash", input: { command: "cat trap.md" }, result: fs.readFileSync(path.join(fx.memDir, "trap.md"), "utf8") }]);
  assert.equal(fx.report().files.find((f) => f.name === "trap.md").usage.sessions, 1);
});

test("one quoted error line is not use; two lines, or one line from a command that names the file, is", () => {
  const fx = fixture(); standard(fx);
  const err = "failed to run git: fatal: 'main' is already used by worktree at /tmp/x";
  const how = "Run the merge from the primary checkout so the local branch can be updated afterwards.";
  fx.write("merge.md", mem("merge", "project", "gh merge from a worktree", `The merge printed:\n${err}\n${how}`));
  fx.session([{ tool: "Bash", input: { command: "gh pr merge 12" }, result: err }]);
  assert.equal(fx.report().files.find((f) => f.name === "merge.md").usage.sessions, 0, "error output alone");
  fx.session([{ tool: "Bash", input: { command: "grep -h primary merge.md" }, result: how }]);
  assert.equal(fx.report().files.find((f) => f.name === "merge.md").usage.sessions, 1, "a command naming the file");
  fx.session([{ tool: "Bash", input: { command: "cat $M/x" }, result: `${err}\n${how}` }]);
  assert.equal(fx.report().files.find((f) => f.name === "merge.md").usage.sessions, 2, "two lines");
});

test("reading memory into a file elsewhere is use, not upkeep", () => {
  const fx = fixture(); standard(fx);
  fx.session([{ tool: "Bash", input: { command: `cat ${fx.memDir}/eps.md > /tmp/eps-copy.txt; cat /tmp/eps-copy.txt` }, result: EPS }]);
  const r = fx.report();
  assert.equal(r.usage.upkeepSessions, 0);
  assert.equal(r.files.find((f) => f.name === "eps.md").usage.sessions, 1);
});

test("logs from a different project whose folder name starts the same are not read", () => {
  const fx = fixture(); standard(fx);
  const other = path.join(fx.claude, "projects", key(fx.project) + "--other");
  fs.mkdirSync(other, { recursive: true });
  fx.session([{ tool: "Bash", input: { command: "cat eps.md" }, result: EPS }], { dir: other });
  assert.equal(fx.report().files.find((f) => f.name === "eps.md").usage.sessions, 0);
  const wt = path.join(fx.claude, "projects", key(fx.project) + "--claude-worktrees-feature-x");
  fs.mkdirSync(wt, { recursive: true });
  fx.session([{ tool: "Bash", input: { command: "cat eps.md" }, result: EPS }], { dir: wt });
  assert.equal(fx.report().files.find((f) => f.name === "eps.md").usage.sessions, 1);
});

test("a use with no timestamp still blocks archiving", () => {
  const fx = fixture(); standard(fx);
  fx.session([{ tool: "Bash", input: { command: "cat beta.md" }, result: BETA }], { ageDays: 70 });
  fs.writeFileSync(path.join(fx.pdir, "notime.jsonl"), [
    JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "cat eps.md" } }] } }),
    JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: EPS }] } }),
  ].join("\n") + "\n");
  assert.ok(!fx.report(["--days", "60"]).candidates.some((c) => c.name === "eps.md"));
});

test("a pipe in a description does not break the report tables", () => {
  const fx = fixture(); standard(fx);
  fx.write("pi|pe.md", mem("pipe", "project", "a | b", "A body line that is long enough to be recognized by the scanner."));
  fx.session([{ tool: "Bash", input: { command: "cat beta.md" }, result: BETA }], { ageDays: 70 });
  const out = path.join(fx.claude, "reports");
  assert.equal(fx.run(["report", "--project", fx.project, "--state", fx.state, "--out", out, "--days", "60"]).status, 0);
  const md = fs.readFileSync(path.join(out, fs.readdirSync(out).find((f) => f.endsWith(".md"))), "utf8");
  const row = md.split("\n").find((l) => l.startsWith("| `pi"));
  assert.ok(row, "pi|pe.md is listed in a table");
  assert.equal(row.split(/(?<!\\)\|/).length, 7, row);
});

test("run from a Claude Code worktree, it reads the main checkout's memory", () => {
  const fx = fixture(); standard(fx);
  const wt = path.join(fx.project, ".claude", "worktrees", "feature-x");
  fs.mkdirSync(wt, { recursive: true });
  const r = fx.run(["report", "--project", wt, "--state", fx.state, "--json"]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).memDir, fx.memDir);
});

test("a command that names a memory file by its path and gets output back used it, even when the output is too short to recognize", () => {
  const fx = fixture(); standard(fx);
  const p = (n) => path.join(fx.memDir, n);
  fx.session([{ tool: "Bash", input: { command: `grep -hoE "proj_[a-z]+" ${p("alpha.md")}` }, result: "proj_abcdef" }]);
  fx.session([{ tool: "Bash", input: { command: `sed -n 7p ${p("beta.md").replace(os.homedir(), "~")}` }, result: "staging" }]);
  fx.session([{ tool: "Grep", input: { pattern: "retry", path: p("gamma.md") }, result: "wrapper" }]);
  // Not reads: a listing, an empty result, an error, a search that found nothing.
  fx.session([{ tool: "Bash", input: { command: `ls -l ${p("delta.md")}` }, result: `-rw-r--r-- 1 me staff 120 ${p("delta.md")}` }]);
  fx.session([{ tool: "Bash", input: { command: `grep -c nothing ${p("eps.md")}` }, result: "" }]);
  fx.session([{ tool: "Bash", input: { command: `cat ${p("zeta.md")}` }, result: "cat: no such file", isError: true }]);
  fx.session([{ tool: "Grep", input: { pattern: "x", path: p("eps.md") }, result: "No matches found" }]);
  fx.session([{ tool: "Bash", input: { command: `grep -ho zz ${p("eps.md")}` }, result: "(Bash completed with no output)" }]);
  const used = Object.fromEntries(fx.report().files.map((f) => [f.name, f.usage.sessions]));
  assert.deepEqual([used["alpha.md"], used["beta.md"], used["gamma.md"]], [1, 1, 1], "grep -o, sed -n through ~, Grep on one file");
  assert.deepEqual([used["delta.md"], used["eps.md"], used["zeta.md"]], [0, 0, 0], "ls, empty, error, no match");
});

test("a listing of file names is not use", () => {
  const fx = fixture(); standard(fx);
  fx.session([{ tool: "Bash", input: { command: "ls" }, result: "alpha.md\nbeta.md\neps.md\nzeta.md" }]);
  const r = fx.report();
  assert.ok(r.files.every((f) => f.usage.sessions === 0));
});

test("a session that writes memory still counts what it read, except the files it wrote", () => {
  const fx = fixture(); standard(fx);
  fx.session([
    { tool: "Bash", input: { command: "cat eps.md" }, result: EPS },
    { tool: "Edit", input: { file_path: path.join(fx.memDir, "zeta.md"), old_string: "a", new_string: "b" }, result: ZETA },
  ]);
  fx.session([
    { tool: "Bash", input: { command: "cat beta.md" }, result: BETA },
    { tool: "Bash", input: { command: `sed -i '' 's/x/y/' ${fx.memDir}/alpha.md` }, result: "" },
  ]);
  fx.session([
    { tool: "Bash", input: { command: "cat gamma.md" }, result: GAMMA },
    { tool: "Bash", input: { command: `echo "- note" >> ${fx.memDir}/MEMORY.md` }, result: "" },
  ]);
  fx.session([
    { tool: "Bash", input: { command: "cat delta.md" }, result: DELTA },
    { tool: "Bash", input: { command: `M=${fx.memDir}; printf 'x' > "$M/new.md"` }, result: "" },
  ]);
  // Reading a file to edit it is not use of it.
  fx.session([
    { tool: "Read", input: { file_path: path.join(fx.memDir, "alpha.md") }, result: ALPHA },
    { tool: "Write", input: { file_path: path.join(fx.memDir, "alpha.md"), content: "x" }, result: "ok" },
  ]);
  const r = fx.report();
  const used = Object.fromEntries(r.files.map((f) => [f.name, f.usage.sessions]));
  assert.deepEqual([used["eps.md"], used["beta.md"], used["gamma.md"], used["delta.md"]], [1, 1, 1, 1], "reads beside a write count");
  assert.deepEqual([used["zeta.md"], used["alpha.md"]], [0, 0], "a file the session wrote");
  assert.equal(r.usage.upkeepSessions, 0);
});

test("only the target of a shell write is a file the session wrote, not every memory file the command names", () => {
  const fx = fixture(); standard(fx);
  fx.session([
    { tool: "Bash", input: { command: `cat ${fx.memDir}/eps.md` }, result: EPS },
    { tool: "Bash", input: { command: `cp ${fx.memDir}/eps.md /tmp/eps-copy.md` }, result: "" },
  ]);
  fx.session([
    { tool: "Bash", input: { command: `cat ${fx.memDir}/beta.md > ${fx.memDir}/beta2.md` }, result: "" },
    { tool: "Read", input: { file_path: path.join(fx.memDir, "beta.md") }, result: BETA },
  ]);
  fx.session([
    { tool: "Bash", input: { command: `cat ${fx.memDir}/gamma.md && sed -i '' 's/x/y/' ${fx.memDir}/gamma.md` }, result: GAMMA },
  ]);
  fx.session([
    { tool: "Read", input: { file_path: path.join(fx.memDir, "delta.md") }, result: DELTA },
    { tool: "Edit", input: { file_path: `${fx.memDir}/../elsewhere/delta.md`, old_string: "a", new_string: "b" }, result: "ok" },
  ]);
  fx.session([
    { tool: "Read", input: { file_path: path.join(fx.memDir, "zeta.md") }, result: ZETA },
    { tool: "Bash", input: { command: `M=${fx.memDir}; printf 'x' > "$M/zeta.md"` }, result: "" },
  ]);
  fx.session([
    { tool: "Read", input: { file_path: path.join(fx.memDir, "alpha.md") }, result: ALPHA },
    { tool: "Bash", input: { command: `echo more | tee -a ${fx.memDir}/alpha.md` }, result: "more" },
  ]);
  const used = Object.fromEntries(fx.report().files.map((f) => [f.name, f.usage.sessions]));
  assert.equal(used["zeta.md"], 0, "a redirect into zeta.md writes it");
  assert.equal(used["alpha.md"], 0, "tee into alpha.md writes it");
  assert.equal(used["eps.md"], 1, "cp out of memory reads, does not write, eps.md");
  assert.equal(used["beta.md"], 1, "a redirect writes beta2.md, not beta.md");
  assert.equal(used["gamma.md"], 0, "sed -i edits gamma.md in place");
  assert.equal(used["delta.md"], 1, "an edit outside the memory folder is not a write of delta.md");
});

test("a session that runs sleep, or rewrites 10 or more memory files, is a tidy-up and counts nothing", () => {
  const fx = fixture(); standard(fx);
  const edits = (n) => Array.from({ length: n }, (_, i) => ({ tool: "Edit", input: { file_path: path.join(fx.memDir, `x${i}.md`), old_string: "a", new_string: "b" }, result: "ok" }));
  fx.session([{ tool: "Bash", input: { command: "cat eps.md" }, result: EPS }, { tool: "Bash", input: { command: "node ~/tools/claude-sleep/sleep.mjs report" }, result: "833 memory files" }]);
  fx.session([{ tool: "Bash", input: { command: "cat beta.md" }, result: BETA }, ...edits(10)]);
  fx.session([{ tool: "Bash", input: { command: "cat gamma.md" }, result: GAMMA }, ...edits(9)]);
  const r = fx.report();
  const used = Object.fromEntries(r.files.map((f) => [f.name, f.usage.sessions]));
  assert.equal(used["eps.md"], 0, "ran sleep");
  assert.equal(used["beta.md"], 0, "10 files rewritten");
  assert.equal(used["gamma.md"], 1, "9 files rewritten is still ordinary work");
  assert.equal(r.usage.upkeepSessions, 2);
});

test("a ledger entry from the old upkeep rule is rescanned while its log exists, and kept as it was once the log is gone", () => {
  const fx = fixture(); standard(fx);
  const { file } = fx.session([
    { tool: "Bash", input: { command: "cat eps.md" }, result: EPS },
    { tool: "Edit", input: { file_path: path.join(fx.memDir, "zeta.md"), old_string: "a", new_string: "b" }, result: ZETA },
  ], { ageDays: 5 });
  fx.report();
  const lf = path.join(fx.state, "ledger.json");
  const old = () => { const l = JSON.parse(fs.readFileSync(lf, "utf8")); for (const s of Object.values(l.sessions)) { for (const k of Object.keys(s)) if (!["first", "last"].includes(k)) delete s[k]; Object.assign(s, { upkeep: true, hits: {} }); } fs.writeFileSync(lf, JSON.stringify(l)); };
  old();
  let r = fx.report();
  assert.equal(r.files.find((f) => f.name === "eps.md").usage.sessions, 1, "rescanned under the new rule");
  assert.equal(r.usage.upkeepSessions, 0);
  old(); fs.rmSync(file);
  r = fx.report();
  assert.equal(r.files.find((f) => f.name === "eps.md").usage.sessions, 0, "no log: the old entry stands");
  assert.equal(r.usage.upkeepSessions, 1);
});

test("lines behind a bare line number are use, and a memory line that starts like one still matches", () => {
  const fx = fixture();
  const a = ["The cache key leaves out the region on purpose here", "Purge the edge copy before the origin copy every time"];
  const b = ["2026-08-01: the importer dropped every row with a comma", "2026-08-02: the exporter kept every row with a comma"];
  fx.write("MEMORY.md", "# Memory\n");
  fx.write("alpha.md", mem("alpha", "project", "a", a.join("\n")));
  fx.write("beta.md", mem("beta", "project", "b", b.join("\n")));
  fx.write("gamma.md", mem("gamma", "project", "c", "Nobody ever reads this one line about tidy gardens\nNor this other line about very tidy gardens"));
  fx.session([{ tool: "Bash", input: { command: 'cd mem && grep -hn -A1 cache "$f"' }, result: `12:${a[0]}\n13-${a[1]}` }]);
  fx.session([{ tool: "Bash", input: { command: "cat $f" }, result: b.join("\n") }]);
  const used = Object.fromEntries(fx.report().files.map((f) => [f.name, f.usage.sessions]));
  assert.deepEqual([used["alpha.md"], used["beta.md"], used["gamma.md"]], [1, 1, 0]);
});

test("a ledger entry from the last rule keeps its exclusions once its log is gone", () => {
  const fx = fixture();
  fx.write("MEMORY.md", "# Memory\n");
  fx.write("alpha.md", mem("alpha", "project", "a", "The cache key leaves out the region on purpose here\nPurge the edge copy before the origin copy every time"));
  const { file } = fx.session([{ tool: "Read", input: { file_path: path.join(fx.memDir, "alpha.md") }, result: "The cache key leaves out the region on purpose here\nPurge the edge copy before the origin copy every time" }, { tool: "Write", input: { file_path: path.join(fx.memDir, "alpha.md") }, result: "ok" }]);
  const sessions = () => fx.report().files.find((f) => f.name === "alpha.md").usage.sessions;
  assert.equal(sessions(), 0);
  const lf = path.join(fx.state, "ledger.json"), l = JSON.parse(fs.readFileSync(lf, "utf8"));
  for (const s of Object.values(l.sessions)) s.rule = 2;
  fs.writeFileSync(lf, JSON.stringify(l));
  fs.rmSync(file);
  assert.equal(sessions(), 0);
});

test("a subagent's reads count for its parent session", () => {
  const fx = fixture(); standard(fx);
  fx.session([{ tool: "Bash", input: { command: "cat eps.md" }, result: EPS }], { sub: "agent-1" });
  const r = fx.report();
  assert.equal(r.files.find((f) => f.name === "eps.md").usage.sessions, 1);
});

test("a file with no line long enough to recognize is no data, never unused", () => {
  const fx = fixture(); standard(fx);
  fx.write("tiny.md", mem("tiny", "project", "Tiny", "short"));
  const r = fx.report();
  assert.equal(r.files.find((f) => f.name === "tiny.md").usage.status, "no data");
  assert.equal(r.files.find((f) => f.name === "eps.md").usage.status, "unused");
});

test("the ledger keeps use after the session log is deleted", () => {
  const fx = fixture(); standard(fx);
  const { file } = fx.session([{ tool: "Bash", input: { command: "cat alpha.md" }, result: ALPHA }], { ageDays: 5 });
  const first = fx.report();
  const last = first.files.find((f) => f.name === "alpha.md").usage.lastUsed;
  assert.ok(last);
  fs.rmSync(file);
  const second = fx.report();
  assert.equal(second.files.find((f) => f.name === "alpha.md").usage.lastUsed, last);
  assert.equal(second.files.find((f) => f.name === "alpha.md").usage.sessions, 1);
});

test("nothing is a candidate until usage history covers the window", () => {
  const fx = fixture(); standard(fx);
  fx.session([{ tool: "Bash", input: { command: "cat alpha.md" }, result: ALPHA }], { ageDays: 10 });
  const r = fx.report(["--days", "60"]);
  assert.equal(r.candidates.length, 0);
  assert.match(r.candidatesNote, /covers 10 days/);
});

test("candidates are unused, expirable, unprotected and old enough", () => {
  const fx = fixture(); standard(fx);
  fx.write("fresh.md", mem("fresh", "project", "Written yesterday", "Fresh memory written yesterday about the release checklist."), 1);
  fx.session([{ tool: "Bash", input: { command: "cat beta.md" }, result: BETA }], { ageDays: 70 });
  fx.session([{ tool: "Bash", input: { command: "cat delta.md" }, result: DELTA }], { ageDays: 3 });
  const names = fx.report(["--days", "60"]).candidates.map((c) => c.name).sort();
  // alpha: linked from MEMORY.md. beta: last used 70 days ago. delta: used 3 days ago. zeta: feedback.
  // hub_ops: reference. fresh: edited a day ago. gamma: unused, linked only from a hub.
  assert.deepEqual(names, ["beta.md", "eps.md", "gamma.md"]);
});

test("unused feedback memories are never archived but are queued for consolidation", () => {
  const fx = fixture(); standard(fx);
  fx.write("old_lesson.md", mem("old_lesson", "feedback", "An old lesson", "An old lesson about retrying the flaky upload step twice before giving up."));
  fx.write("new_lesson.md", mem("new_lesson", "feedback", "A new lesson", "A new lesson about pinning the browser version in the end to end tests."), 1);
  fx.session([{ tool: "Bash", input: { command: "cat beta.md" }, result: BETA }], { ageDays: 70 });
  const r = fx.report(["--days", "60"]);
  const cand = r.candidates.map((c) => c.name), queue = r.consolidate.map((c) => c.name).sort();
  assert.ok(!cand.includes("old_lesson.md") && !cand.includes("zeta.md"));
  // zeta: unused feedback. old_lesson: unused feedback. new_lesson: created yesterday.
  assert.deepEqual(queue, ["old_lesson.md", "zeta.md"]);
});

test("age is when a file was created, so a tidy-up that edits every file does not reset it", { skip: process.platform !== "darwin" && "needs file creation times" }, () => {
  const fx = fixture(); standard(fx);
  // Created 90 days ago, then rewritten today: still old enough to be a candidate.
  const f = path.join(fx.memDir, "eps.md");
  fs.writeFileSync(f, mem("eps", "project", "Old payment flow, tidied", EPS));
  fs.utimesSync(f, new Date(), new Date());
  fx.session([{ tool: "Bash", input: { command: "cat beta.md" }, result: BETA }], { ageDays: 70 });
  assert.ok(fx.report(["--days", "60"]).candidates.some((c) => c.name === "eps.md"));
});

test("a project memory that a feedback memory links to is kept", () => {
  const fx = fixture(); standard(fx);
  fx.write("zeta.md", mem("zeta", "feedback", "Frontend reviewers", `${ZETA}\nSee [[eps]].`));
  fx.session([{ tool: "Bash", input: { command: "cat beta.md" }, result: BETA }], { ageDays: 70 });
  const names = fx.report(["--days", "60"]).candidates.map((c) => c.name);
  assert.ok(!names.includes("eps.md"));
  assert.ok(names.includes("gamma.md"));
});

test("checks catch an index past the cap, broken links and long descriptions", () => {
  const fx = fixture(); standard(fx);
  const long = Array.from({ length: 210 }, (_, i) => `- line ${i}`).join("\n");
  fx.write("MEMORY.md", `- [Gone](missing.md)\n${long}\n`, 1);
  fx.write("wordy.md", mem("wordy", "project", "x".repeat(200), "A body line that is long enough to be recognized later on."));
  const r = fx.report();
  const by = Object.fromEntries(r.checks.map((c) => [c.id, c]));
  assert.equal(by["index-cap"].status, "fail");
  assert.equal(by["index-links"].status, "fail");
  assert.deepEqual(by["index-links"].files, ["missing.md"]);
  assert.equal(by["description-length"].status, "warn");
  assert.ok(by["description-length"].files.includes("wordy.md"));
  assert.ok(r.index.truncatedLines > 0);
});

test("report writes markdown and json and never touches the memory folder", () => {
  const fx = fixture(); standard(fx);
  fx.session([{ tool: "Bash", input: { command: "cat alpha.md" }, result: ALPHA }]);
  const hash = () => {
    const h = crypto.createHash("sha256");
    for (const f of fs.readdirSync(fx.memDir).sort()) { const p = path.join(fx.memDir, f); h.update(f); h.update(fs.readFileSync(p)); h.update(String(fs.statSync(p).mtimeMs)); }
    return h.digest("hex");
  };
  const before = hash();
  const out = path.join(fx.claude, "reports");
  const r = fx.run(["report", "--project", fx.project, "--state", fx.state, "--out", out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(hash(), before);
  const files = fs.readdirSync(out).sort();
  assert.equal(files.length, 2);
  assert.match(files[0], /^\d{4}-\d{2}-\d{2}.*\.json$/);
  const md = fs.readFileSync(path.join(out, files[1]), "utf8");
  for (const h of ["## Summary", "## Checks", "## Usage", "## Archive candidates"]) assert.ok(md.includes(h), h);
  assert.ok(!md.includes("\u2014"), "no em dashes");
});

test("a session that runs sleep is upkeep: reading queued memories to merge them is not use", () => {
  const fx = fixture(); standard(fx);
  fx.session([
    { tool: "Bash", input: { command: 'node "/plugins/sleep/sleep.mjs" queue --json' }, result: "{}" },
    { tool: "Read", input: { file_path: path.join(fx.memDir, "zeta.md") }, result: ZETA },
  ]);
  const r = fx.report();
  assert.equal(r.files.find((f) => f.name === "zeta.md").usage.sessions, 0);
  assert.equal(r.usage.upkeepSessions, 1);
});

test("the report warns when MEMORY.md has grown by 100 tokens and 10% since sleep first measured it, not for a little", () => {
  const fx = fixture(); standard(fx);
  const first = fx.report(); // records the first measurement
  const by = (r) => Object.fromEntries(r.checks.map((c) => [c.id, c]));
  assert.equal(by(first)["index-growth"].status, "pass");
  assert.match(by(first)["index-growth"].detail, /First measurement/);
  const base = fs.readFileSync(path.join(fx.memDir, "MEMORY.md"), "utf8");
  fx.write("MEMORY.md", base + "- one more short line\n", 1);
  const small = by(fx.report())["index-growth"];
  assert.equal(small.status, "pass", small.detail);
  assert.match(small.detail, /up \d+ \(\d+%\) since \d{4}-\d{2}-\d{2}/);
  fx.write("MEMORY.md", base + Array.from({ length: 20 }, (_, i) => `- [Note ${i}](alpha.md): a longer line that adds up quickly`).join("\n") + "\n", 1);
  const big = by(fx.report())["index-growth"];
  assert.equal(big.status, "warn", big.detail);
  assert.match(big.detail, /Tighten it on the review page/);
});

test("on a large MEMORY.md, 100 tokens is not enough: growth must also pass 10%", async () => {
  const { checks, DEFAULTS } = await import("../lib/checks.mjs");
  const mem0 = (tokens) => ({ index: { tokens, lines: 40, bytes: tokens * 4, truncatedLines: 0, links: [] }, files: [] });
  const use = { status: () => "unknown", of: () => ({ sessions: 0, last: null }) };
  const growth = (now) => checks(mem0(now), use, { ...DEFAULTS, indexSince: { at: "2026-11-16", tokens: 2000 } }).find((c) => c.id === "index-growth");
  assert.equal(growth(2150).status, "pass", "150 tokens is 7.5%");
  assert.equal(growth(2250).status, "warn", "250 tokens is 12.5%");
  assert.equal(growth(1500).status, "pass", "shrinking never warns");
});
