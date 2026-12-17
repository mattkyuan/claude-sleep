// The 3D map page (/map on the served review): its markup, its styles, and the module script that mounts the 3D
// view (lib/mapview.mjs). Sister to harness-map's map. Served only, from 127.0.0.1: the 3D library is the vendored
// copy in vendor/graph3d.mjs, and the page loads nothing from anywhere else. It shows the folder now and as the
// whole plan would leave it; every decision is made on the review page, which works without it.
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// JSON inside a <script> block: escape anything that could close it or start markup.
export const safeJson = (v) => JSON.stringify(v).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

// The review page's policy: its own nonce-tagged script only. The header carries frame-ancestors; a <meta> policy
// cannot, so the page copy leaves it out.
export const pageCsp = (nonce, meta = false) => `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'${meta ? "" : "; frame-ancestors 'none'"}`;
// The map page's policy: its own nonce-tagged scripts, and modules from this address only.
export const mapCsp = (nonce, meta = false) => `default-src 'none'; style-src 'unsafe-inline'; script-src 'self' 'nonce-${nonce}'; connect-src 'self'; img-src 'self' data: blob:; base-uri 'none'; form-action 'none'${meta ? "" : "; frame-ancestors 'none'"}`;

const LEGEND = [["#5d6577", "Keep: read as usual"], ["#b48ce8", "Consolidate: to be merged"], ["#c9785a", "Archive: retained, not typically accessed"], ["#56b4e9", "merged memory Claude drafted"], ["#e69f00", "draft flagged and left out"]];

const CSS = `
:root{color-scheme:dark;--bg:#0d0f14;--panel:#161a22e6;--text:#e6e8ee;--muted:#a3abbd;--faint:#7b8396;--line:#2a3040;--chip:#ffffff0d;--accent:#f2a65a;--accentInk:#1a1206}
*{box-sizing:border-box}html,body{margin:0;height:100%;background:var(--bg);color:var(--text);font:13px/1.45 ui-sans-serif,system-ui,-apple-system,sans-serif}
.pane{position:fixed;inset:0;display:flex;flex-direction:column}
.phead{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;padding:8px 10px;border-bottom:1px solid var(--line)}
.phead .seg{display:inline-flex;border:1px solid var(--line);border-radius:9px;overflow:hidden}
.phead .seg button,.phead .btn{font:inherit;font-size:12px;color:var(--text);background:transparent;border:0;padding:4px 9px;cursor:pointer;text-decoration:none}
.phead .btn{border:1px solid var(--line);border-radius:8px;background:var(--chip)}
.phead .seg button[aria-pressed="true"]{background:var(--accent);color:var(--accentInk);font-weight:650}
.phead h1{font-size:14px;margin:0 6px 0 0}
.scene{position:relative;flex:1;min-height:0}
.pinfo{border-top:1px solid var(--line);padding:8px 12px 10px;max-height:40%;overflow:auto}
.pinfo b{font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.06em}.pinfo p{margin:4px 0;color:var(--muted)}
.pinfo table{border-collapse:collapse;font-variant-numeric:tabular-nums}.pinfo td{padding:1px 10px 1px 0}.pinfo td.n{text-align:right;color:var(--faint)}.pinfo td.n.on{color:var(--text);font-weight:650}
.legend{display:flex;flex-wrap:wrap;gap:2px 12px;margin-top:6px;color:var(--muted)}.legend span{display:inline-flex;align-items:center;gap:6px}.legend i{width:9px;height:9px;border-radius:50%;display:inline-block}
.card{margin-top:6px;padding:6px 8px;border:1px solid var(--line);border-radius:8px}.card code{color:var(--text)}
.pfail{padding:16px;color:var(--muted)}
.tip{font:12px/1.45 ui-sans-serif,system-ui,sans-serif;max-width:300px;white-space:normal}.tip b{font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
`;

// The page's module: mounts the map, and shows a card for a clicked sphere. Built with DOM calls and textContent.
const MODULE = `
const G = JSON.parse(document.getElementById("graph").textContent);
const pane = document.getElementById("pane");
const SAYS = { stays: "Stays where it is.", archive: "The plan moves it to Archive.", queue: "The plan moves it to Consolidate.", merged: "Merges into ", new: "A merged memory Claude drafted.", held: "A draft with a warning: the plan leaves it out until you tick it on the review page." };
function pick(id) {
  const d = G.nodes.find((x) => x.id === id); if (!d) return;
  const box = document.createElement("div"); box.className = "card";
  const name = document.createElement("code"); name.textContent = d.id;
  const what = document.createElement("p"); what.textContent = (d.description ? d.description + " " : "") + (d.status === "merged" ? SAYS.merged + d.into + "." : SAYS[d.status] || "");
  box.append(name, what); pane.querySelector("[data-card]").replaceChildren(box);
}
try {
  const { mountMap } = await import("/lib/mapview.mjs");
  window.sleepMap = mountMap(pane, G, { onPick: pick });
} catch (e) {
  const p = document.createElement("p"); p.className = "pfail";
  p.textContent = "The 3D map could not start here (" + (e && e.message || e) + "). The review page works without it.";
  pane.querySelector("[data-scene]").replaceChildren(p);
}
`;

// project: the key the review page was opened for, so Back returns to the same project.
export function mapPageHtml({ nonce, project, graph }) {
  const n = String(nonce).replace(/[^A-Za-z0-9+/=_-]/g, "");
  const back = `/?project=${encodeURIComponent(project ?? "")}`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${mapCsp(n, true)}">
<title>Sleep: memory map</title><style>${CSS}</style></head><body>
<main class="pane" id="pane" aria-label="3D memory map">
<div class="phead"><h1>Memory map</h1><a class="btn" href="${esc(back)}">Back to the review</a><span class="seg" role="group" aria-label="Step"><button data-s="0">1 Now</button><button data-s="1">2 Moves</button><button data-s="2">3 Drafts</button><button data-s="3">4 If applied</button></span><button class="btn" data-play>Play</button></div>
<div class="scene" data-scene role="img" aria-label="Memory files on four floors: MEMORY.md, Keep, Consolidate, Archive"></div>
<div class="pinfo"><b data-title></b><p data-say></p><table data-counts></table><div class="legend">${LEGEND.map(([c, t]) => `<span><i style="background:${c}"></i>${t}</span>`).join("")}</div><div data-card></div>
<p class="legend">This shows the whole plan: every planned move and every draft without a warning. What you tick on the review page decides what Apply does. Click a sphere to see its file. Drag to turn, scroll to zoom.</p></div>
</main>
<script type="application/json" id="graph">${safeJson(graph)}</script>
<script type="module" nonce="${n}">${MODULE}</script>
</body></html>
`;
}
