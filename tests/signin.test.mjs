// Tests for signing in from the served page, and for MEMORY.md coming first on it. The page never sees a password:
// Sign in starts `claude auth login`, which finishes in the browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fixture, standard, serve } from "./helpers.mjs";

const FAKE = path.join(path.dirname(fileURLToPath(import.meta.url)), "fake-claude.mjs");

function setup() {
  const fx = fixture(); standard(fx);
  fx.session([{ tool: "Bash", input: { command: "ls" }, result: "x" }], { ageDays: 70 });
  const flags = ["--project", fx.project, "--state", fx.state, "--days", "60"];
  return { fx, flags, auth: path.join(fx.claude, "signed-in") };
}
const body = (r) => JSON.parse(r.body);
async function until(fn, ms = 5000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((ok) => setTimeout(ok, 100))) if (await fn()) return true;
  return false;
}
async function page({ req, token }) {
  const cookie = (await req("GET", `/?token=${token}`)).headers["set-cookie"][0].split(";")[0];
  return (await req("GET", "/", { headers: { Cookie: cookie } })).body;
}

test("the page can tell whether Claude Code is signed in", async (t) => {
  const { fx, flags, auth } = setup();
  const s = await serve(t, flags, fx, { SLEEP_CLAUDE: FAKE, FAKE_AUTH_FILE: auth });
  assert.deepEqual(body(await s.act("/auth", {})), { signedIn: false });
  fs.writeFileSync(auth, "x");
  assert.deepEqual(body(await s.act("/auth", {})), { signedIn: true });
  const s2 = await serve(t, flags, fx, { SLEEP_CLAUDE: FAKE, FAKE_AUTH_FILE: auth, FAKE_STATUS_EXIT: "1" });
  assert.deepEqual(body(await s2.act("/auth", {})), { signedIn: true }, "a non-zero exit with readable JSON still counts");
  const s3 = await serve(t, flags, fx, { SLEEP_CLAUDE: path.join(fx.claude, "no-such-claude") });
  const r = body(await s3.act("/auth", {}));
  assert.equal(r.signedIn, null);
  assert.match(r.why, /not installed/);
});

test("Sign in starts claude auth login, returns its sign-in address, and the page sees it finish", async (t) => {
  const { fx, flags, auth } = setup();
  const args = path.join(fx.claude, "login-args.json");
  const s = await serve(t, flags, fx, { SLEEP_CLAUDE: FAKE, FAKE_AUTH_FILE: auth, FAKE_LOGIN_MS: "600", FAKE_LOGIN_ARGS: args });
  const r = await s.act("/login", {});
  assert.equal(r.status, 200, r.body);
  assert.equal(body(r).url, "https://claude.ai/oauth/authorize?code=true&state=s");
  assert.deepEqual(JSON.parse(fs.readFileSync(args, "utf8")), ["auth", "login"], "no email, no other flags");
  assert.ok(await until(async () => body(await s.act("/auth", {})).signedIn === true), "signed in once the browser step finishes");
  assert.match(body(await s.act("/login", {})).message, /already signed in/);
});

test("a code pasted on the page reaches claude auth login, and only a sign-in address from Anthropic is passed on", async (t) => {
  const { fx, flags, auth } = setup();
  const s = await serve(t, flags, fx, { SLEEP_CLAUDE: FAKE, FAKE_AUTH_FILE: auth });
  const early = await s.act("/login-code", { code: "good-code" });
  assert.equal(early.status, 400);
  assert.match(body(early).error, /No sign-in is running/);
  await s.act("/login", {});
  assert.equal((await s.act("/login-code", { code: "two\nlines" })).status, 400);
  assert.equal((await s.act("/login-code", { code: "good-code" })).status, 200);
  assert.ok(await until(async () => body(await s.act("/auth", {})).signedIn === true));
  const s2 = await serve(t, flags, fx, { SLEEP_CLAUDE: FAKE, FAKE_AUTH_FILE: path.join(fx.claude, "other"), FAKE_LOGIN_URL: "https://claude.ai.evil.example/oauth" });
  const r = body(await s2.act("/login", {}));
  assert.equal(r.url, null);
  assert.match(r.message, /browser/);
});

test("MEMORY.md comes first: its box opens the page, with its growth highlighted and the sign-in line inside it", async (t) => {
  const { fx, flags } = setup();
  fs.mkdirSync(fx.state, { recursive: true });
  const stats = (tokens) => fs.writeFileSync(path.join(fx.state, "stats.jsonl"), JSON.stringify({ at: "2026-11-16T09:00:00.000Z", cmd: "report", files: { main: 1, consolidate: 0, archive: 0 }, indexTokens: tokens }) + "\n");
  fx.write("MEMORY.md", "# Index\n- [Alpha](alpha.md): deploys\n- [Hub](hub_ops.md): ops\n" + Array.from({ length: 30 }, (_, i) => `- note ${i}: a line about something that matters on every turn`).join("\n") + "\n", 1);
  stats(5);
  const s = await serve(t, flags, fx, { SLEEP_CLAUDE: FAKE });
  const html = await page(s);
  assert.match(html, /<span class="grew">up [\d,]+ tokens since 2026-11-16<\/span>/, "past the report's 100 tokens and 10%");
  const now = Number(/About ([\d,]+) tokens/.exec(html)[1].replace(/,/g, ""));
  stats(now - 20);
  assert.match(await page(s), /<span class="">up 20 tokens since 2026-11-16<\/span>/, "a little growth is not highlighted");
  stats(now - 90);
  assert.match(await page(s), /<span class="">up 90 tokens since 2026-11-16<\/span>/, "over 10% but under 100 tokens is not highlighted");
  assert.match(html, /<main>\s*<section id="index">/, "nothing comes between the header and the MEMORY.md box");
  assert.doesNotMatch(html, /class="tiles?|class="rail"/);
  const box = html.slice(html.indexOf('<section id="index">'), html.indexOf('id="signin" hidden'));
  assert.ok(box.length > 0 && !box.includes("</section>"), "the sign-in line sits in the MEMORY.md box");
  const order = ["id=\"index\"", "id=\"merge\"", "id=\"moves-archive\""].map((x) => html.indexOf(x));
  assert.ok(order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1])), `section order ${order}`);
});

test("an empty Apply is refused and moves nothing", async (t) => {
  const { fx, flags } = setup();
  const s = await serve(t, flags, fx, { SLEEP_CLAUDE: FAKE });
  const before = fs.readdirSync(fx.memDir).sort();
  for (const b of [{}, { moves: [], drafts: [] }]) {
    const r = await s.act("/apply-all", b);
    assert.equal(r.status, 400);
    assert.match(body(r).error, /Pick at least one move or merge/);
  }
  assert.deepEqual(fs.readdirSync(fx.memDir).sort(), before);
});

test("nothing starts ticked: a first visit offers moves, but selects none", async (t) => {
  const { fx, flags } = setup();
  const s = await serve(t, flags, fx, { SLEEP_CLAUDE: FAKE });
  const html = await page(s);
  assert.match(html, /data-pick value="[^"]+" data-kind="(archive|consolidate)">/, "the fixture plans moves");
  assert.doesNotMatch(html, /data-pick value="[^"]+" data-kind="[^"]+" checked/);
});

test("unused project notes start collapsed, each row shows its own link edits, and History holds put back and the map", async (t) => {
  const { fx, flags } = setup();
  fx.write("hub_ops.md", "---\nname: hub_ops\ndescription: Ops hub\nmetadata:\n  type: reference\n---\n\n- [Beta](beta.md)\n- [Eps](eps.md)\n- [[gamma]]\n");
  const s = await serve(t, flags, fx, { SLEEP_CLAUDE: FAKE });
  const html = await page(s);
  assert.match(html, /<h2><span class="dot archive"><\/span>Unused project notes<\/h2>/);
  assert.match(html, /<details class="group" id="archive-group"><summary>/, "collapsed: no open attribute");
  const row = /<div class="row" data-node="beta\.md">[\s\S]*?<\/details>/.exec(html)?.[0] || "";
  assert.match(row, /Links that change when it moves:[\s\S]*hub_ops\.md, line \d+<\/div><div class="d">− [^<]*beta\.md/);
  assert.doesNotMatch(row, /\[\[gamma\]\]|eps\.md/, "another file's link line is not in this row");
  assert.match(html, /<div class="row" data-node="eps\.md">[\s\S]*?Links that change[\s\S]*?− - \[Eps\]\(eps\.md\)/);
  const g = /<div class="row" data-node="gamma\.md">[\s\S]*?<\/details>/.exec(html)?.[0] || "";
  assert.doesNotMatch(html, /id="links"|id="back"|>Take back</);
  assert.match(html, /<section id="history"><h2>History<\/h2>/);
  assert.ok(html.indexOf('id="moves-archive"') < html.indexOf('id="history"'));
});
