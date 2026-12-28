// Tests for the consolidation support the /sleep skill uses: `sleep queue` and `sleep merged`.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { readMemory } from "../lib/memory.mjs";
import { memoryGraph } from "../lib/graph.mjs";
import { mem, fixture, standard, BETA, DELTA, ZETA } from "./helpers.mjs";

const THETA = "Theta says to run the slow browser suite only on the merge queue.";
const IOTA = "Iota says retry a flaky browser test once, then quarantine it.";
const KAPPA = "Kappa notes the support inbox is checked every weekday morning.";

// Three unused feedback memories: two filed under a testing hub, one under nothing.
function setup() {
  const fx = fixture(); standard(fx);
  fx.write("theta.md", mem("theta", "feedback", "Slow suite on merge queue", THETA));
  fx.write("iota.md", mem("iota", "feedback", "Retry flaky once", IOTA));
  fx.write("kappa.md", mem("kappa", "feedback", "Support inbox", `${KAPPA}\nSee [[theta]] and [[iota|the flaky rule]].`));
  fx.write("hub_testing.md", mem("hub_testing", "reference", "Testing hub", "- [slow suite](theta.md) · [flaky](iota.md)"));
  fx.write("MEMORY.md", "# Index\n- [Alpha](alpha.md): deploys\n- [Hub](hub_ops.md): ops\n- [Testing](hub_testing.md): tests\n", 1);
  fx.session([{ tool: "Bash", input: { command: "cat beta.md" }, result: BETA }], { ageDays: 70 });
  fx.session([{ tool: "Bash", input: { command: "cat delta.md" }, result: DELTA }], { ageDays: 3 });
  const cli = (args) => fx.run([...args, "--project", fx.project, "--state", fx.state, "--days", "60"]);
  const ok = (args) => { const r = cli(args); assert.equal(r.status, 0, r.stderr); return r; };
  ok(["archive", "--apply"]);
  const git = (...a) => spawnSync("git", ["-C", fx.memDir, ...a], { encoding: "utf8" }).stdout.trim();
  return { fx, cli, ok, git };
}

test("queue groups queued memories by the hub that links to them", () => {
  const { ok } = setup();
  const q = JSON.parse(ok(["queue", "--json"]).stdout);
  const byTopic = Object.fromEntries(q.topics.map((t) => [t.topic, t.files.map((f) => f.name).sort()]));
  assert.deepEqual(byTopic["hub_testing.md"], ["iota.md", "theta.md"]);
  assert.deepEqual(byTopic.unfiled, ["kappa.md", "zeta.md"]);
  const theta = q.topics.find((t) => t.topic === "hub_testing.md").files.find((f) => f.name === "theta.md");
  assert.equal(theta.rel, "consolidate/theta.md");
  assert.equal(theta.description, "Slow suite on merge queue");
});

// A related memory that links to one other is not a topic. Sleep used the linking file first by name, so on a folder
// with many "Related:" lines most queued memories ended up alone and were never drafted.
test("a memory is filed under the linking file with the most links, the same in the queue, on the page and on the map", () => {
  const { fx, ok } = setup();
  // First by name, and three links, but all to one memory.
  fx.write("a_note.md", mem("a_note", "user", "A note", "Related: [[theta]], [slow](theta.md), [[theta|again]]."));
  // As many links as the hub, so the name decides.
  fx.write("z_note.md", mem("z_note", "user", "Z note", "Related: [[theta]], [[iota]]."));
  // Links to files that are not there do not count.
  fx.write("c_note.md", mem("c_note", "user", "C note", "Related: [[theta]], [gone](gone1.md), [gone](gone2.md), [gone](gone3.md)."));
  // A file sleep archived is never a topic, however much it links to.
  fs.mkdirSync(path.join(fx.memDir, "../sleep/archive"), { recursive: true });
  fs.writeFileSync(path.join(fx.memDir, "../sleep/archive", "old_hub.md"), mem("old_hub", "project", "Old hub", "[[theta]] [[iota]] [[kappa]] [[alpha]] [[hub_ops]]"));
  // Planned, not queued yet: the same rule applies.
  fx.write("lambda.md", mem("lambda", "feedback", "Lambda", "Lambda says to pin the browser version used by the suite."));
  fx.write("b_note.md", mem("b_note", "user", "B note", "Related: [[lambda]]."));
  fx.write("hub_pins.md", mem("hub_pins", "reference", "Pins", "- [pin](lambda.md) · [Alpha](alpha.md)"));
  const q = JSON.parse(ok(["queue", "--json"]).stdout);
  const topic = (n) => q.topics.find((t) => t.files.some((f) => f.name === n))?.topic;
  assert.deepEqual([topic("theta.md"), topic("iota.md")], ["hub_testing.md", "hub_testing.md"]);
  const m = readMemory(fx.memDir, { archived: ["../sleep/archive/old_hub.md"] });
  assert.ok(m.files.find((f) => f.name === "theta.md").linkedFrom.includes("old_hub.md"), "the archived hub is read and links to theta");
  const g = memoryGraph({ mem: m, planned: [], drafts: [] });
  assert.equal(g.nodes.find((n) => n.id === "theta.md").hub, "hub_testing.md", "the map agrees");
  const html = fs.readFileSync(/Review: (.*)/.exec(ok(["review"]).stdout)[1], "utf8");
  const group = /<details class="group" data-merge-topic="[^"]*"><summary><span class="name">([^<]*)<\/span>(?:(?!<\/details><details class="group")[\s\S])*?lambda\.md/.exec(html);
  assert.equal(group?.[1], "hub_pins.md", "the page agrees");
});

test("merged archives the sources, points their links at the merged file, and commits", () => {
  const { fx, ok, git } = setup();
  fs.writeFileSync(path.join(fx.memDir, "browser_tests.md"), mem("browser_tests", "feedback", "Browser test rules", `${THETA}\n${IOTA}`));
  ok(["merged", "--into", "browser_tests.md", "theta.md", "iota.md"]);
  assert.ok(!fs.existsSync(path.join(fx.memDir, "consolidate", "theta.md")));
  assert.ok(fs.existsSync(path.join(fx.memDir, "../sleep/archive", "theta.md")));
  assert.ok(fs.existsSync(path.join(fx.memDir, "../sleep/archive", "iota.md")));
  assert.equal(fs.readFileSync(path.join(fx.memDir, "hub_testing.md"), "utf8").split("\n").find((l) => l.startsWith("- ")), "- [slow suite](browser_tests.md) · [flaky](browser_tests.md)");
  const moves = JSON.parse(fs.readFileSync(path.join(fx.state, "moves.json"), "utf8"));
  const merged = moves.filter((m) => m.kind === "merged");
  assert.deepEqual(merged.map((m) => [m.name, m.into, m.to]).sort(), [["iota.md", "browser_tests.md", "../sleep/archive/iota.md"], ["theta.md", "browser_tests.md", "../sleep/archive/theta.md"]]);
  // [[slug]] links follow the merge too; the label after | stays.
  assert.match(fs.readFileSync(path.join(fx.memDir, "consolidate", "kappa.md"), "utf8"), /See \[\[browser_tests\]\] and \[\[browser_tests\|the flaky rule\]\]\./);
  assert.match(git("log", "-1", "--format=%s"), /^sleep: merged 2 into browser_tests\.md$/);
  assert.equal(git("status", "--porcelain"), "");
  // The merged file is in the commit too, so reverting the commit undoes the whole merge.
  assert.match(git("show", "--stat", "--format=", "HEAD"), /browser_tests\.md/);
});

test("merged refuses a target that is missing, queued or archived, and a source that is not queued", () => {
  const { fx, cli } = setup();
  const before = fs.readFileSync(path.join(fx.memDir, "hub_testing.md"), "utf8");
  assert.match(cli(["merged", "--into", "nope.md", "theta.md"]).stderr, /Write the merged memory first/);
  assert.match(cli(["merged", "--into", "consolidate/kappa.md", "theta.md"]).stderr, /top of the memory folder/);
  fs.writeFileSync(path.join(fx.memDir, "browser_tests.md"), mem("browser_tests", "feedback", "Browser test rules", THETA));
  assert.match(cli(["merged", "--into", "browser_tests.md", "alpha.md"]).stderr, /not in the consolidation queue/);
  assert.match(cli(["merged", "--into", "browser_tests.md", "beta.md"]).stderr, /not in the consolidation queue/, "archived, not queued");
  assert.match(cli(["merged", "--into", "browser_tests.md"]).stderr, /Name the queued memories/);
  assert.equal(fs.readFileSync(path.join(fx.memDir, "hub_testing.md"), "utf8"), before);
  assert.ok(fs.existsSync(path.join(fx.memDir, "consolidate", "theta.md")));
});

test("after a merge the report sees the merged file as live and the sources as archived", () => {
  const { fx, ok } = setup();
  fs.writeFileSync(path.join(fx.memDir, "browser_tests.md"), mem("browser_tests", "feedback", "Browser test rules", `${THETA}\n${IOTA}`));
  ok(["merged", "--into", "browser_tests.md", "theta.md", "iota.md"]);
  const r = fx.report(["--days", "60"]);
  const area = (n) => r.files.find((f) => f.name === n)?.area;
  assert.equal(area("browser_tests.md"), "main");
  assert.equal(area("theta.md"), "archive");
  assert.equal(area("kappa.md"), "consolidate");
});

test("the plugin manifest, marketplace and skill are where Claude Code looks for them", () => {
  const root = path.dirname(path.dirname(new URL(import.meta.url).pathname));
  const plugin = JSON.parse(fs.readFileSync(path.join(root, ".claude-plugin", "plugin.json"), "utf8"));
  const market = JSON.parse(fs.readFileSync(path.join(root, ".claude-plugin", "marketplace.json"), "utf8"));
  assert.equal(plugin.name, "sleep");
  assert.equal(market.plugins[0].name, "sleep");
  assert.equal(market.plugins[0].source, "./");
  // The marketplace name is in every public install line (sleep@mattkyuan), so a rename breaks them.
  assert.equal(market.name, "mattkyuan");
  assert.deepEqual(market.plugins.map((p) => p.name), ["sleep", "harness-map"]);
  const skill = fs.readFileSync(path.join(root, "skills", "sleep", "SKILL.md"), "utf8");
  const fm = /^---\n([\s\S]*?)\n---\n/.exec(skill)[1];
  assert.match(fm, /^name: sleep$/m);
  assert.match(fm, /^description: .{40,}/m);
  // The skill runs the bundled CLI, never a copy somewhere else.
  assert.match(skill, /node "\$\{CLAUDE_PLUGIN_ROOT\}\/sleep\.mjs"/);
  // What runs without a prompt only reads or shows: no wildcard that could add a flag (--apply, --state, --out), no
  // command that changes memory or the schedule, and file writes only to merge drafts.
  const grants = [...fm.matchAll(/^  - (.+)$/gm)].map((m) => m[1]);
  const READ_ONLY = ["report", "archive", "queue --json", "review", "projects", "stats", "schedule", "undo --list", "open", "open --stop"];
  for (const g of grants) {
    assert.ok(!g.includes("*") || /^Edit\(~\/\.claude\/projects\/\*\*\/sleep\/drafts\/\*\*\)$/.test(g), `no wildcard outside the drafts folder: ${g}`);
    const bash = /^Bash\(node "\$\{CLAUDE_PLUGIN_ROOT\}\/sleep\.mjs" (.*)\)$/.exec(g);
    if (g.startsWith("Bash")) assert.ok(bash && READ_ONLY.includes(bash[1]), `only read-only commands run without a prompt: ${g}`);
    assert.ok(!/^(Write|Edit)$/.test(g), `no unscoped file writes: ${g}`);
  }
  assert.ok(!skill.includes("—"), "no em dashes");
});
