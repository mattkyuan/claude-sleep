// Tests for the 3D map, a page of its own on the served review: the graph it draws before and after the plan, its
// escaping, its security policy, and the modules it loads from 127.0.0.1 only. The review page loads none of it.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { mem, fixture, standard, serve, ROOT } from "./helpers.mjs";

function setup() {
  const fx = fixture(); standard(fx);
  fx.write("hub_ops.md", mem("hub_ops", "reference", "Ops hub", "- [Beta](beta.md) staging · [[gamma]] flaky · [Alpha](alpha.md)"));
  fx.write("eps.md", mem("eps", "project", "Old flow </script><b>x", "Epsilon explains the old payment flow that was replaced in March."));
  fx.write("theta.md", mem("theta", "feedback", "Slow suite", "Theta says to run the slow browser suite only on the merge queue."));
  fx.session([{ tool: "Bash", input: { command: "ls" }, result: "x" }], { ageDays: 70 });
  const flags = ["--project", fx.project, "--state", fx.state, "--days", "60"];
  return { fx, flags };
}

async function open(t, fx, flags) {
  const s = await serve(t, flags, fx);
  const cookie = (await s.req("GET", `/?token=${s.token}`)).headers["set-cookie"][0].split(";")[0];
  const get = (p) => s.req("GET", p, { headers: { Cookie: cookie } });
  // The map page for the project the review page shows.
  const map = async () => { const key = JSON.parse(/, P = ("[^"]*")/.exec((await get("/")).body)[1]); return get(`/map?project=${encodeURIComponent(key)}`); };
  return { ...s, get, map };
}
const graphOf = (html) => JSON.parse(/<script type="application\/json" id="graph">([\s\S]*?)<\/script>/.exec(html)[1]);

test("the map shows each memory on its floor before the plan and after it, with its links", async (t) => {
  const { fx, flags } = setup();
  // Queue theta first, then draft a merge of it, so the map has a queued file, a planned merge and a new draft.
  assert.equal(fx.run(["archive", "--apply", "--only", writeOnly(fx, ["theta.md"]), ...flags]).status, 0);
  fs.mkdirSync(path.join(fx.state, "drafts"), { recursive: true });
  fs.writeFileSync(path.join(fx.state, "drafts", "suites.md"), `---\nname: suites\ndescription: Suites\nsleep_sources: theta.md\nmetadata:\n  type: feedback\n---\n\nx\n`);
  const { get, map } = await open(t, fx, flags);
  const r = await map();
  assert.equal(r.status, 200);
  const g = graphOf(r.body);
  const node = (id) => g.nodes.find((n) => n.id === id);
  assert.deepEqual([node("MEMORY.md").before, node("MEMORY.md").after], ["index", "index"]);
  assert.deepEqual([node("alpha.md").before, node("alpha.md").after, node("alpha.md").status], ["memory", "memory", "stays"]);
  assert.deepEqual([node("beta.md").before, node("beta.md").after, node("beta.md").status], ["memory", "archive", "archive"]);
  assert.deepEqual([node("zeta.md").after, node("zeta.md").status], ["queue", "queue"]);
  assert.deepEqual([node("theta.md").before, node("theta.md").after, node("theta.md").status], ["queue", "archive", "merged"]);
  assert.deepEqual([node("suites.md").before, node("suites.md").after, node("suites.md").status], [null, "memory", "new"]);
  const has = (s, t, kind = "link") => g.links.some((l) => l.source === s && l.target === t && l.kind === kind);
  assert.ok(has("MEMORY.md", "alpha.md") && has("hub_ops.md", "beta.md") && has("hub_ops.md", "gamma.md"));
  assert.ok(has("theta.md", "suites.md", "merge"), "a merge links each source to its draft");
  assert.ok(!JSON.stringify(g).includes("Epsilon explains"), "no memory text in the map's data, only names and descriptions");
});

test("the map has four steps: drafts join their topic at step 3, and only drafts with no warning apply at step 4", async (t) => {
  const { fx, flags } = setup();
  fx.write("theta.md", mem("theta", "feedback", "Slow suite", "Theta says to run the slow browser suite on the merge queue, since #193."));
  fx.write("iota.md", mem("iota", "feedback", "Retry", "Iota says to retry a flaky browser test once, then quarantine it."));
  fx.write("kappa.md", mem("kappa", "feedback", "Lint", "Kappa says to run the linter on changed files before every push."));
  fx.write("lambda.md", mem("lambda", "feedback", "Format", "Lambda says the formatter must run with the pinned version in CI."));
  fx.write("hub_tests.md", mem("hub_tests", "reference", "Tests", "- [Theta](theta.md)\n- [Iota](iota.md)\n- [Kappa](kappa.md)\n- [Lambda](lambda.md)"));
  fx.write("MEMORY.md", "# Index\n- [Alpha](alpha.md): deploys\n- [Hub](hub_ops.md): ops\n- [Tests](hub_tests.md): tests\n", 1);
  const dir = path.join(fx.state, "drafts");
  fs.mkdirSync(dir, { recursive: true });
  const draft = (name, srcs) => fs.writeFileSync(path.join(dir, name), `---\nname: ${name.slice(0, -3)}\ndescription: x\nsleep_sources: ${srcs.join(", ")}\nmetadata:\n  type: feedback\n---\n\nMerged.\n`);
  draft("suites.md", ["theta.md", "iota.md"]); // drops #193: flagged
  draft("push.md", ["kappa.md", "lambda.md"]);
  fs.writeFileSync(path.join(fx.state, "drafts.json"), JSON.stringify({ "suites.md": { topic: "hub_tests.md", sources: {} }, "push.md": { topic: "hub_tests.md", sources: {} } }));
  const { map } = await open(t, fx, flags);
  const g = graphOf((await map()).body);
  const node = (id) => g.nodes.find((n) => n.id === id);
  assert.deepEqual(node("kappa.md").at, ["memory", "queue", "queue", "archive"]);
  assert.equal(node("kappa.md").topic, "hub_tests.md");
  assert.deepEqual([node("push.md").at, node("push.md").status], [[null, null, "queue", "memory"], "new"]);
  assert.deepEqual([node("suites.md").at, node("suites.md").status], [[null, null, "queue", null], "held"], "a flagged draft does not apply by default");
  assert.deepEqual([node("theta.md").at, node("theta.md").status], [["memory", "queue", "queue", "queue"], "queue"], "its sources stay in Consolidate");
  assert.deepEqual(node("beta.md").at, ["memory", "archive", "archive", "archive"]);
});

function writeOnly(fx, names) {
  const f = path.join(fx.state, "only-test.json");
  fs.mkdirSync(fx.state, { recursive: true });
  fs.writeFileSync(f, JSON.stringify(names));
  return f;
}

test("memory text cannot break out of the map's data", async (t) => {
  const { fx, flags } = setup();
  const { get, map } = await open(t, fx, flags);
  const r = await map();
  assert.equal((r.body.match(/<\/script/gi) || []).length, 2, "only the page's own two script blocks close");
  assert.equal(graphOf(r.body).nodes.find((n) => n.id === "eps.md").description, "Old flow </script><b>x", "and intact in the data");
});

test("the map runs only the page's own scripts and modules from this address, without eval", async (t) => {
  const { fx, flags } = setup();
  const { get, req, map } = await open(t, fx, flags);
  const r = await map();
  const csp = r.headers["content-security-policy"];
  assert.match(csp, /script-src 'self' 'nonce-[^']+'/);
  assert.match(csp, /connect-src 'self'/);
  assert.doesNotMatch(csp, /unsafe-eval|unsafe-inline'[^;]*script|https?:/);
  const meta = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(r.body)[1];
  assert.match(meta, /script-src 'self' 'nonce-/, "the page's own policy allows the modules too");
  assert.match(r.body, /import\("\/lib\/mapview\.mjs"\)/);
  for (const m of ["/lib/mapview.mjs", "/lib/steps.mjs"]) {
    const f = await get(m);
    assert.equal(f.status, 200, m);
    assert.match(f.headers["content-type"], /^text\/javascript/);
    assert.equal(f.body, fs.readFileSync(path.join(ROOT, m.slice(1)), "utf8"));
  }
  assert.match((await get("/lib/mapview.mjs")).body, /from "\/vendor\/graph3d\.mjs"/);
  for (const bad of ["/lib/review.mjs", "/lib/../sleep.mjs", "/lib/%2e%2e/sleep.mjs", "/lib/serve.mjs"]) assert.equal((await get(bad)).status, 404, bad);
  const lib = await get("/vendor/graph3d.mjs");
  assert.equal(lib.status, 200);
  assert.match(lib.headers["content-type"], /^text\/javascript/);
  const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
  assert.equal(sha(lib.body), sha(fs.readFileSync(path.join(ROOT, "vendor", "graph3d.mjs"), "utf8")));
  for (const bad of ["/vendor/../sleep.mjs", "/vendor/%2e%2e/sleep.mjs", "/vendor/LICENSES.md", "/vendor/entry.mjs"]) assert.equal((await get(bad)).status, 404, bad);
  assert.equal((await req("GET", "/lib/mapview.mjs")).status, 403, "the modules need the cookie");
});

test("the map is its own page, linked from the review page, which loads no map code and runs its one script only", async (t) => {
  const { fx, flags } = setup();
  const { get } = await open(t, fx, flags);
  assert.equal((await get("/map?project=nope")).status, 400);
  const r = await get("/");
  const key = JSON.parse(/, P = ("[^"]*")/.exec(r.body)[1]);
  assert.match(r.body, new RegExp(`<a class="maplink" target="_blank" rel="noopener" href="/map\\?project=${encodeURIComponent(key).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}">See the folder and the whole plan as a 3D map</a>`));
  assert.doesNotMatch(r.body, /data-view=|id="pane"|id="graph"|mapview|type="module"/);
  const csp = r.headers["content-security-policy"];
  assert.match(csp, /script-src 'nonce-[^' ]+'(;|$)/, "nonce only: no modules from this address");
  assert.doesNotMatch(csp, /script-src[^;]*'self'/);
  const meta = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(r.body)[1];
  assert.doesNotMatch(meta, /script-src[^;]*'self'/);
  const m = await get(`/map?project=${encodeURIComponent(key)}`);
  assert.equal(m.status, 200);
  assert.match(m.body, new RegExp(`<a class="btn" href="/\\?project=${encodeURIComponent(key).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}">Back to the review</a>`));
  assert.match(m.body, /4 If applied/);
});
