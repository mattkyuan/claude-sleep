# Plan: a simpler review page (2026-12-18)

Status: proposed, not built. Decided with Matt on 2026-12-18: the 3D map stays, as a separate page. Written before building, from three outside reviews of the page (Fable, Astra, Sol; their reports are private), each given the code and 8 screenshots of the demo.

## Why

The page does too many things at once, and its defaults let large changes through unread:
- **Changes arrive ticked.** Every planned move is checked (`lib/review.mjs:138`), so a first visit on the author's folder read "Apply 360 moves". Drafts arrive ticked unless a number or path went missing (`lib/review.mjs:202`), collapsed to counts. That is how 74 merges were approved without being read.
- **"Facts kept 100%" overclaims.** The check covers numbers, dates, versions and paths, not rules or meaning (`lib/review.mjs:228`). The real failure in the author's merges was widened rules, which it cannot see.
- **The file that matters is the hardest to reach.** MEMORY.md is the one memory file Claude reads every session, and its size grew 24% unnoticed. Tighten MEMORY.md sat at the bottom of the page and failed when the `claude` command was signed out.
- **Two ways to see everything.** Split, Text and Map views, a 3D map with four steps and Play, five tiles and a rail all repeat the same counts. Split squeezes the text, where every decision is made, into half the screen.

The evals found no change in how well Claude answers after sleep. The page's job is narrower than its layout suggests.

## The one job

Help the user approve a small, readable change to what Claude reads, starting with MEMORY.md, without approving anything unread.

## The page after this plan, top to bottom

1. **Header:** project picker, days of usage on record, one line saying nothing has happened yet.
2. **MEMORY.md:** tokens and lines, growth since sleep first measured it (highlighted when it grew), and **Suggest changes** as the page's one primary button. When the `claude` command is signed out, the sign-in line sits here, beside the button that needs it.
3. **Proposed index changes:** each before and after, each unticked.
4. **Merge repeated lessons:** the topics of unused feedback memories, each with **Draft this topic**; **All topics** is a smaller link. Drafted topics open to each draft beside its sources, each with an unticked **Approve** and one **Request changes** (a note, then Claude redoes it).
5. **Unused project notes** (today's Archive): collapsed, unticked, each with its evidence, its link edits in its own detail, and **Always keep**.
6. **History:** Undo last step, put back a moved file, and a link to the 3D map.
7. **Bar:** what is selected, and Apply.

Removed from the page: the tiles, the rail, the view switch and Split, the Consolidate section, the separate Link edits section, Take back as its own section, Pick topics as its own list, and the Save note button. Nothing is removed from the command line.

## Decisions taken here

Where the reviewers split, this plan picks:
- **One topic at a time by default** (Astra, Sol), with All topics still offered. Smaller batches are easier to read, and the author's one large batch was not read.
- **Notes and redo become one action** (Fable, Sol). Redo already saves the note (`lib/review.mjs:399`).
- **Take back joins History** (Astra, Sol), so undo and put back sit together.
- **Queued-only moves leave the page.** A feedback memory moves to `consolidate/` when its merge is applied, which Apply already does (`sleep.mjs:811-812`). The command line's `archive --apply` still queues as before.

**The 3D map stays, as a separate page** (Matt, 2026-12-18). It is linked from History and shows the folder now and as the default plan would leave it, with no shared selection. It keeps sleep in step with harness-map (`docs/design.md:11`). Removing it, with `vendor/graph3d.mjs` and about 400 lines of map code, was the other option.

## Slices

Each slice ships alone, with tests that fail without it and a mutation check of each new guard.

- **S0. Sign-in (built, uncommitted).** `/auth`, `/login`, `/login-code`; MEMORY.md first in the rail and its own tile. S2 moves the sign-in line into the MEMORY.md card and removes the tile.
- **S1. Defaults and wording.** Moves, drafts and index changes start unticked; Move all per group stays. "Facts kept" becomes "Numbers and paths kept", with a line saying meaning is not checked. The bar reads "Nothing selected" until something is ticked. Text is the only view. Small, and safe to ship before the rest.
- **S2. MEMORY.md first, one layout.** Remove the tiles, rail, view switch and side pane. The MEMORY.md card as above. `/map` becomes a page of its own (map only, no selection sync), linked from History. `sleep report` and its weekly run flag MEMORY.md growth (check `index-growth`): a warning once it has grown by both 100 tokens and 10% since sleep first measured it, long before the 3,000-token budget.
- **S3. Merge repeated lessons.** Replace the Consolidate and Merge drafts sections and Pick topics with one section: topics, Draft this topic, drafts beside sources, Approve, Request changes. The server's `/apply-all` is unchanged.
- **S4. Unused project notes and History.** Archive collapsed and unticked, link edits inside each row, Take back and Undo in History.
- **S5. Docs.** README (screenshot, the page section, the `3D map` row), `skills/sleep/SKILL.md`, `docs/design.md` (rules 9 to 11 rewritten: the map is a separate view), and the demo.

## Verification

- `node --test` on CI for macOS and Linux after every slice.
- Browser check on the demo and on a scratch copy of the author's folder, at desktop and 390px: first visit has nothing ticked; the MEMORY.md card is visible without scrolling; a draft can be read, approved and applied, then undone; signed out, Suggest changes shows the sign-in line.
- After S5, the same three reviewers look at the new screenshots with the same brief, and any part they would still cut is listed in this plan's result.

## Result (2026-12-18)

S0 to S5 shipped. A second review by the same three models, on new screenshots, agreed the page now opens on MEMORY.md, starts with nothing ticked and keeps the map apart. They still found five things, all fixed in one more commit:

- One tick approved a whole topic. Each draft is now approved on its own.
- Sources were cut at 40 lines and archive notes at 14. Both show in full.
- Tiles and bars repeated the size four times. One sentence replaces them, and a dropped fact leads it.
- Ticks were lost on any reload, so Request changes on one draft cleared the others. They now survive a reload, and Apply clears them. The map opens in a new tab.
- Stop keeping ticked the move, and Keep all only unticked. Stop keeping now leaves the move unticked, and Keep all is Untick all.

Also fixed: the index Apply reloads the page so Undo shows; MEMORY.md growth is highlighted only past the report's 100 tokens and 10%.

Left as they are, by choice:

- `archive --apply` from chat still moves the whole plan after one question.
- Move all stays.
- `schedule --mode archive` stays opt-in.
- `/apply` and `/merge` stay on the server, though the page no longer calls them; removing them is a follow-up.
