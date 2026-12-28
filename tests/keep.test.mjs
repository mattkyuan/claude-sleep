// Tests for keeping a file: it leaves every plan for good, a file already moved goes back first, and the page can do both.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { mem, fixture, standard, serve, DELTA } from "./helpers.mjs";

function setup() {
  const fx = fixture(); standard(fx);
  fx.write("theta.md", mem("theta", "feedback", "Slow suite", "Theta says to run the slow browser suite only on the merge queue."));
  fx.session([{ tool: "Bash", input: { command: "cat delta.md" }, result: DELTA }], { ageDays: 70 });
  const flags = ["--project", fx.project, "--state", fx.state, "--days", "60"];
  const run = (args) => fx.run([...args, ...flags]);
  const ok = (args) => { const r = run(args); assert.equal(r.status, 0, r.stderr); return r; };
  const planned = () => { const r = JSON.parse(ok(["report", "--json"]).stdout); return [...r.candidates, ...r.consolidate].map((c) => c.name); };
  const exists = (rel) => fs.existsSync(path.join(fx.memDir, rel));
  const read = (rel) => fs.readFileSync(path.join(fx.memDir, rel), "utf8");
  return { fx, flags, run, ok, planned, exists, read };
}

test("a kept file leaves both plans until it is let go", () => {
  const { ok, planned, exists } = setup();
  assert.ok(planned().includes("eps.md") && planned().includes("zeta.md"));
  ok(["keep", "eps.md"]); ok(["keep", "zeta.md"]);
  assert.ok(!planned().includes("eps.md") && !planned().includes("zeta.md"));
  assert.deepEqual(JSON.parse(ok(["keep", "--json"]).stdout), ["eps.md", "zeta.md"]);
  ok(["archive", "--apply"]);
  assert.ok(exists("eps.md") && exists("zeta.md") && exists("../sleep/archive/beta.md"), "the rest still moves");
  ok(["keep", "eps.md", "--off"]);
  assert.ok(planned().includes("eps.md") && !planned().includes("zeta.md"));
});

test("keeping a moved file puts it back with its links, as a step undo can take back", () => {
  const { ok, planned, exists, read } = setup();
  const hub = read("hub_ops.md");
  ok(["archive", "--apply"]);
  assert.ok(exists("../sleep/archive/beta.md") && read("hub_ops.md") !== hub);
  ok(["keep", "beta.md"]);
  assert.ok(exists("beta.md") && !exists("../sleep/archive/beta.md"));
  assert.equal(read("hub_ops.md"), hub);
  assert.ok(!planned().includes("beta.md"));
  ok(["undo"]);
  assert.ok(exists("../sleep/archive/beta.md") && !exists("beta.md"));
});

test("a memory with an open: line never moves until the line goes or says no", () => {
  const { fx, planned } = setup();
  const body = "Epsilon explains the old payment flow that was replaced in March.";
  const withLine = (top, meta) => fx.write("eps.md", `---\nname: eps\ndescription: Old payment flow\n${top}metadata:\n  type: project\n${meta}---\n\n${body}\n`);
  for (const [top, meta, moves] of [["", '  open: "#12 template not designed yet"\n', false], ["open: No template yet\n", "", false], ["", "  open: none\n", true], ["", "  open:\n", true], ["", "", true]]) {
    withLine(top, meta);
    assert.equal(planned().includes("eps.md"), moves, top + meta);
  }
  fx.write("zeta.md", mem("zeta", "feedback", "Frontend reviewers", "Zeta lists the reviewers.").replace("  type: feedback", "  type: feedback\n  open: pick a new owner"));
  assert.ok(!planned().includes("zeta.md"), "feedback too");
});

test("keep refuses names that are not a memory, and letting go of one never kept", () => {
  const { fx, run } = setup();
  for (const bad of ["nope.md", "MEMORY.md", "../outside.md", "../sleep/archive/x.md"]) assert.equal(run(["keep", bad]).status, 1, bad);
  assert.equal(run(["keep", "eps.md", "--off"]).status, 1);
  assert.ok(!fs.existsSync(path.join(fx.state, "keep.json")), "nothing recorded");
});

test("the page keeps a planned file, puts back a moved one, and does not merge a kept source", async (t) => {
  const { fx, flags, ok, exists } = setup();
  fs.mkdirSync(fx.state, { recursive: true });
  const only = path.join(fx.state, "only.json"); fs.writeFileSync(only, JSON.stringify(["beta.md"]));
  ok(["archive", "--apply", "--only", only]);
  fs.mkdirSync(path.join(fx.state, "drafts"), { recursive: true });
  fs.writeFileSync(path.join(fx.state, "drafts", "both.md"), "---\nname: both\ndescription: Both\nsleep_sources: zeta.md, theta.md\nmetadata:\n  type: feedback\n---\n\nx\n");
  const { act, req, token } = await serve(t, flags, fx);
  const cookie = (await req("GET", `/?token=${token}`)).headers["set-cookie"][0].split(";")[0];
  const page = async () => (await req("GET", "/", { headers: { Cookie: cookie } })).body;
  assert.match(await page(), /data-keep="beta\.md" data-on="0" data-back>Put back and keep/);
  assert.match(await page(), /data-keep="eps\.md" data-on="0">Always keep/);

  for (const bad of ["--all", "../x.md", "", "nope.md"]) assert.equal((await act("/keep", { name: bad })).status, 400, bad);
  assert.equal((await act("/keep", { name: "beta.md" })).status, 200);
  assert.ok(exists("beta.md"));
  assert.equal((await act("/keep", { name: "zeta.md" })).status, 200);
  const html = await page();
  assert.match(html, /data-keep="zeta\.md" data-on="1">Stop keeping/);
  assert.match(html, /zeta\.md <span class="flag">you keep this one/);
  assert.doesNotMatch(html, /data-keep="zeta\.md" data-on="0">Always keep/, "a kept file is not offered to move");

  assert.equal((await act("/apply-all", { moves: [], drafts: ["both.md"] })).status, 200);
  let job; do { await new Promise((r) => setTimeout(r, 100)); job = JSON.parse((await act("/job", {})).body).job; } while (job.state === "running");
  assert.equal(job.results[0].ok, false);
  assert.ok(exists("zeta.md") && !exists("both.md"));

  assert.equal((await act("/keep", { name: "zeta.md", keep: false })).status, 200);
  assert.match(await page(), /data-keep="zeta\.md" data-on="0">Always keep/, "back among the memories to merge");
});
