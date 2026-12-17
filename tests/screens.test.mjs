// Tests for the Consolidate screens: the start card says what a run would read, the job reports progress per topic,
// and the result groups drafts by topic with a tick each, unticking any draft with a warning.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mem, fixture, standard, serve } from "./helpers.mjs";

const FAKE = path.join(path.dirname(fileURLToPath(import.meta.url)), "fake-claude.mjs");
const WORDS = ["billing", "search", "upload", "export", "login", "sync", "backup", "invoice", "render", "import", "cache", "report"];

// hub_big links 12 unused feedback rules, hub_tests links theta (which cites #193) and iota.
function setup() {
  const fx = fixture(); standard(fx);
  const big = Array.from({ length: 12 }, (_, i) => `rule${String(i + 1).padStart(2, "0")}.md`);
  fx.write("MEMORY.md", "# Index\n- [Alpha](alpha.md): deploys\n- [Hub](hub_ops.md): ops\n- [Tests](hub_tests.md): tests\n- [Big](hub_big.md): big\n", 1);
  fx.write("hub_tests.md", mem("hub_tests", "reference", "Test hub", "- [Theta](theta.md)\n- [Iota](iota.md)"));
  fx.write("hub_big.md", mem("hub_big", "reference", "Big hub", big.map((f) => `- [${f}](${f})`).join("\n")));
  fx.write("theta.md", mem("theta", "feedback", "Slow suite", "Theta: run the slow suite on the merge queue, since #193."));
  fx.write("iota.md", mem("iota", "feedback", "Retry", "Iota: retry a flaky test once."));
  big.forEach((f, i) => fx.write(f, mem(f.slice(0, -3), "feedback", `Rule ${WORDS[i]}`, `The ${WORDS[i]} pipeline waits ${(i + 2) * 7} seconds before it retries a failed ${WORDS[(i + 5) % 12]} step.`)));
  fx.session([{ tool: "Bash", input: { command: "ls" }, result: "x" }], { ageDays: 70 });
  const flags = ["--project", fx.project, "--state", fx.state, "--days", "60"];
  return { fx, flags, env: (mode) => ({ SLEEP_CLAUDE: FAKE, FAKE_MODE: mode }) };
}
async function finish(act) {
  for (let i = 0; i < 300; i++) {
    const j = JSON.parse((await act("/job", {})).body).job;
    if (j && j.state !== "running") return j;
    await new Promise((ok) => setTimeout(ok, 50));
  }
  throw new Error("job did not finish");
}
async function page({ req, token }) {
  const cookie = (await req("GET", `/?token=${token}`)).headers["set-cookie"][0].split(";")[0];
  return (await req("GET", "/", { headers: { Cookie: cookie } })).body;
}
const ticked = (html, draft) => {
  const m = new RegExp(`data-include value="${draft.replace(/\./g, "\\.")}"(?: data-warn)?( checked)?>`).exec(html);
  assert.ok(m, `no include box for ${draft}`);
  return !!m[1];
};

test("Merge repeated lessons lists each topic with Draft this topic, and Draft all topics says what it would read; the file version has no buttons", async (t) => {
  const { fx, flags, env } = setup();
  const s = await serve(t, flags, fx, env("good"));
  const html = await page(s);
  assert.match(html, /<section id="merge"><h2><span class="dot draft"><\/span>Merge repeated lessons<\/h2>/);
  assert.match(html, /data-claude-topic="hub_big\.md">Draft this topic/);
  assert.match(html, /data-claude-topic="hub_tests\.md">Draft this topic/);
  assert.ok(html.indexOf('data-merge-topic="hub_big.md"') < html.indexOf('data-merge-topic="hub_tests.md"'), "largest topic first");
  assert.match(html, /data-consolidate>Draft all topics<\/button> <span class="count">14 memories in 2 topics, 3 batches of up to 10/);
  assert.doesNotMatch(html, /id="moves-queue"|Pick topics|data-kind="consolidate"/, "no separate Consolidate list, and nothing to tick until a draft exists");
  const file = fs.readFileSync(fx.run(["review", ...flags]).stdout.match(/Review: (\S+)/)[1], "utf8");
  assert.match(file, /data-merge-topic="hub_big\.md"/);
  assert.doesNotMatch(file, /data-claude|data-consolidate/);
});

test("the job reports progress per topic, and after the run the result groups drafts by topic", async (t) => {
  const { fx, flags, env } = setup();
  const s = await serve(t, flags, fx, env("good"));
  await s.act("/consolidate", {});
  const job = await finish(s.act);
  assert.deepEqual(job.progress.topics["hub_big.md"], { batches: 2, done: 2, running: 0, memories: 12, became: 2, failed: 0 });
  assert.deepEqual(job.progress.topics["hub_tests.md"], { batches: 1, done: 1, running: 0, memories: 2, became: 1, failed: 0 });
  const html = await page(s);
  assert.doesNotMatch(html, /data-consolidate>|data-claude-topic=/, "nothing left to read, so no draft buttons");
  assert.match(html, /data-sum>6 memories become 3, [^<]*<b class="warn">1 number, date, version or path dropped; check those drafts first\.<\/b>/, "6 sources became 3, and the dropped fact leads");
  assert.doesNotMatch(html, /class="totals"|class="bars"/, "one sentence, not tiles and bars");
  assert.match(html, /data-topic="hub_big\.md"[\s\S]*?<span class="num">4 → 2<\/span>/);
  assert.match(html, /data-topic="hub_tests\.md"[\s\S]*?<span class="num">2 → 1<\/span>/);
});

test("every draft starts unticked, and one that dropped a fact is flagged for checking", async (t) => {
  const { fx, flags, env } = setup();
  const s = await serve(t, flags, fx, env("good"));
  await s.act("/consolidate", {});
  await finish(s.act);
  const html = await page(s);
  const meta = JSON.parse(fs.readFileSync(path.join(fx.state, "drafts.json"), "utf8"));
  const tests = Object.keys(meta).find((d) => meta[d].topic === "hub_tests.md"), big = Object.keys(meta).find((d) => meta[d].topic === "hub_big.md");
  assert.equal(ticked(html, tests), false, "theta's #193 is missing from the draft");
  assert.match(html, /1 draft to check/);
  assert.equal(ticked(html, big), false, "a clean draft is not approved until you tick it");
  assert.match(html, /check those drafts first/);
  assert.match(html, /data-meaning>This check counts numbers, dates, versions and paths\. It does not check rules or meaning/);
  assert.match(html, new RegExp(`data-include value="${tests.replace(/\./g, "\\.")}" data-warn>`), "the flagged draft is skipped by its topic's tick");
  assert.doesNotMatch(html, new RegExp(`data-include value="${big.replace(/\./g, "\\.")}" data-warn>`));
  assert.doesNotMatch(html, /Facts kept/);
  assert.doesNotMatch(html, /data-topic-pick/, "no topic-wide approval: each draft is approved on its own");
});

test("a draft whose source changed since Claude read it says so", async (t) => {
  const { fx, flags, env } = setup();
  const s = await serve(t, flags, fx, env("good"));
  await s.act("/consolidate", {});
  await finish(s.act);
  const meta = JSON.parse(fs.readFileSync(path.join(fx.state, "drafts.json"), "utf8"));
  const big = Object.keys(meta).filter((d) => meta[d].topic === "hub_big.md").sort();
  const src = Object.keys(meta[big[0]].sources)[0];
  fs.appendFileSync(path.join(fx.memDir, src), "Edited after the draft.\n");
  const html = await page(s);
  assert.equal(ticked(html, big[0]), false);
  assert.match(html, new RegExp(`data-stale>${src.replace(".", "\\.")} changed since Claude read it`));
  assert.equal((html.match(/data-stale>/g) || []).length, 1, "only the draft whose source changed is flagged");
});
