# Design principles

These are the rules for sleep's review page, and for any UI sleep adds later.

1. **The page decides, the command line acts, Claude drafts.** The page records choices. Only the command line moves files. Claude only drafts merges, and rewrites a draft when you leave it a note. When the page asks Claude, Claude gets no tools: it answers with text, and the server checks each draft (a safe new name, sources from the batch it chose) before writing it.
2. **Nothing happens until you apply it, and the page says so.** A change takes two clicks. Every applied run is committed to the memory folder's own git history, and the page shows how to undo it.
3. **Every decision has its evidence beside it:** why the file was picked, when it was created, when it was last used, and in how many sessions.
4. **Decide in bulk, inspect in detail.** Groups have Move all and Keep all buttons, and any row opens to show the file or the change.
5. **Show changes as before and after.** Link edits are shown as removed and added lines, and each draft sits beside its sources.
6. **Private and local.** The pages run on 127.0.0.1 only and load nothing from outside: the 3D map's library is a vendored copy (`vendor/graph3d.mjs`, see `vendor/LICENSES.md`) served from the same address. The address carries a private key, and the server checks every request against its own plan, whatever the page sends. The project picker offers only projects the server found on disk, and every action names its project, so a tab left open on one project never acts on another. Memory text is always escaped.
7. **Sister to harness-map:** same palette, same type, same serve model, dark first, and the same 3D library and version (3d-force-graph 1.77.0, three 0.180.0), so the two can merge into one tool.
8. **Plain words.** Say what will happen, never that it "is being done". No em dashes.
9. **One column, one job at a time.** The page opens on MEMORY.md, the one file Claude reads every session, then merges by topic, then unused project notes, then History. Nothing starts ticked: a change is applied only when you chose it, after reading it.
10. **Say what a check covers.** The fact check counts numbers, dates, versions and paths, and the page says it does not check rules or meaning.
11. **The map is a separate page.** The 3D map (`/map`) shows the folder now and as the whole plan would leave it, drawn with `lib/steps.mjs`. It is never a control, and the review page works without it. Reduced motion turns off Play and camera easing.

The file version (`sleep review`) only shows: it has no scripts. The served review page runs one page script, tagged by the server with a fresh nonce on every load, and its policy allows nothing else. The map page runs its own nonce-tagged module, which loads `/lib/mapview.mjs`, `/lib/steps.mjs` and the vendored 3D library, all from the same address.
