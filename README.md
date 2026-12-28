<p align="center"><img src="docs/brand/icon.svg" width="112" alt=""></p>
<h1 align="center">claude-sleep</h1>
<p align="center"><em>keep what your coding agent remembers small and sharp</em></p>

<p align="center">
  <img src="https://img.shields.io/badge/node-%E2%89%A518-f2a65a" alt="node 18 or later">
  <img src="https://img.shields.io/badge/dependencies-none-6cc4a1" alt="no dependencies">
  <img src="https://img.shields.io/badge/runs-locally-b48ce8" alt="runs locally">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-7d8cff" alt="MIT license"></a>
</p>

claude-sleep reads **Claude Code's memory folder** against **your session logs** to see which memories the agent actually uses, so you can:

- See which memory files get read, and which nothing has touched in 60 days.
- Archive stale project notes, and have Claude merge repeated lessons into fewer files, once you approve them.
- Take any step back: every change is a git commit in the memory folder.

On the author's own folder of 836 memory files, Claude merged 175 unused ones into 78. That made the files Claude reads first 2% smaller, so expect a tidier folder, not a faster agent. The numbers, including a mistake that led to the `open:` rule, are in [How well it works](#how-well-it-works).

![Demo review page: MEMORY.md first, then merge drafts beside the memories they replace](docs/screenshot.jpg)

## Set it up

**With Claude Code (the usual way),** install the plugin, which adds the `/sleep` skill:

```text
/plugin marketplace add mattkyuan/claude-sleep
/plugin install sleep@mattkyuan
```

Then run `/sleep` in any project for a report. No memory file moves until you say so.

**With Codex, or without installing a plugin,** paste this into a Claude Code or Codex session started in the project whose memory you want to check:

```text
Clone https://github.com/mattkyuan/claude-sleep to ~/tools/claude-sleep (or git pull), then run:
node ~/tools/claude-sleep/sleep.mjs report --project "$PWD"
Show me its summary line and the report it writes. Do not move or change any memory file.
```

- **Review page, where you pick moves and merges:** ask for `node ~/tools/claude-sleep/sleep.mjs open --project "$PWD"`. It starts the page in the background, opens it in your browser and returns at once, so it works from Codex too. The address holds a private key and is never printed; `sleep.mjs open --stop` stops it, or it stops by itself after 2 hours unused.
- **Draft this topic** and **Tighten MEMORY.md** on the page run `claude -p`, so they need Claude Code installed and signed in, even when you started from Codex. The `claude` command signs in separately from the Claude desktop app; when it is signed out, the page says so and offers **Sign in**, which starts `claude auth login` in your browser. Sleep never sees your password.
- **Codex:** cloning needs network access and writing to `~/tools` is outside the project, so Codex may ask you to approve both.
- **Windows:** `~` is not expanded for `node` in PowerShell, so ask the agent to use the full path of your home folder.

The same marketplace has [claude-harness-map](https://github.com/mattkyuan/claude-harness-map), a 3D map of what Claude Code loads into context: `/plugin install harness-map@mattkyuan`.

Requires Node 18 or later and git. Tested on macOS and Linux; Windows is untested (the memory folder names and scheduling there are unverified). On Linux a file's age is its creation time where the filesystem records one, and its last edit otherwise.

## Try it on a made-up folder

```bash
node examples/demo.mjs
```

This builds a memory folder for an invented recipe app, with session logs, in your temp folder, and prints two commands: a report, and the review page with a canned stand-in for Claude, so Consolidate runs offline and costs nothing. Your own `~/.claude` is not touched. The screenshot above is this demo.

## Where memories go

Every memory file is in one of three places, the three floors of the map:

- **Keep:** memory Claude reads as usual.
- **Consolidate:** unused feedback, still searchable, waiting to be merged into fewer, sharper memories.
- **Archive:** kept outside the memory folder, in `sleep/archive/` beside it, so a search of memory reads the live files and not a retired original. Unused project memories and merged originals go here, and any file can be put back.

## Safety

- Everything runs on your machine. Nothing is sent anywhere except what you ask Claude to merge or tighten, through your own `claude` command on your Claude plan. No dependencies.
- No memory file changes until you apply it. The one exception is a schedule you set to `--mode archive`, which applies moves by itself.
- Before every change, sleep commits the memory folder as it is to its own git history. After it, sleep commits only the files it changed, and `sleep undo` takes back the whole step. The archive is outside that history, so sleep records what each step changed there; if you edited an archived file since, undo saves your version under `sleep/recovered/`.
- If sleep is killed part way through a change, the next command that changes memory, or `sleep recover`, puts every file back first. Edits made since are kept; where one clashes, your version stays and the old text is saved under `sleep/recovered/`. This covers a killed process or an error, not a power cut.
- Only one sleep command changes a memory folder at a time. Claude Code does not take that lock, so avoid applying while another session is writing memory.
- Files are moved, never deleted, unless you set `--purge-after`. Feedback memories are never purged.
- When sleep asks Claude to merge, Claude gets no tools; the server checks every draft before writing it.

## Use the skill

| Ask | What happens |
|---|---|
| `/sleep` | A report: what's used, what fails a check, what could move |
| `/sleep archive` | Shows the moves, then moves them once you agree |
| `/sleep consolidate` | Merges queued lessons one topic at a time; you approve each merged memory |
| `/sleep restore <file>` | Puts a moved file back |
| `/sleep keep <file>` | Never moves a file, and puts it back first if sleep moved it |
| `/sleep undo` | Takes back sleep's last step |
| `/sleep schedule` | Runs sleep on its own, weekly by default and report only |
| `/sleep stats` | How well sleep is doing over time |

## Merge with Claude

On the served page (`sleep open`), **Merge repeated lessons** lists the unused feedback memories by topic. **Draft this topic** runs `claude -p` with no tools, no MCP servers and nothing saved, in an empty folder, on that topic: batches of up to 10, 3 at a time, on your Claude plan. **Draft all topics** does every topic. The page shows progress per topic and a Stop button, and you can close the tab. Claude reads a memory once: a later run sends only memories it has not read, or that changed since.

The server checks every draft before writing it: a safe name, at least 2 sources from the batch, and a count of the PR and issue numbers, dates, versions and paths its sources hold that it kept. The result shows memories and size before and after, then each draft open beside the memories it replaces, with **Approve** and **Request changes** (a note, then Claude redoes it). Nothing starts ticked. A draft is flagged when it dropped one of those facts, or when a source changed since Claude read it. The check does not cover rules or meaning, so read each draft before you tick it. Nothing changes until Apply: it merges each approved draft, archives its sources, points their links at it, and commits.

**Tighten MEMORY.md**, at the top of the page with the index's size and how much it has grown since sleep first measured it, asks Claude for line changes to the index: move a closed topic's line to a hub MEMORY.md links, or shorten a line. The server refuses a change unless the old line is in MEMORY.md exactly, every file MEMORY.md links stays reachable from it or a hub it links, it adds no em dash, and the index stays within 200 lines and 25 KB. The page says which files lose the index's protection from archiving. Apply runs `index-apply`, one commit.

**Undo last step** on the page, or `sleep undo`, takes back the last thing sleep did; one Apply counts as one step, moves and merges together. It reverts those commits in the memory folder and puts sleep's own records back (the moves list, and a draft a merge used up, ready to apply again), so a later run sees the folder as it was. If you edited the same lines since, it refuses and changes nothing.

## Run the command line directly

```bash
node sleep.mjs report --project ~/code/my-project
```

```bash
node sleep.mjs archive --project ~/code/my-project
```

```bash
node sleep.mjs archive --apply --project ~/code/my-project
```

| Command | What it does |
|---|---|
| `report` | Inventory, usage, checks, what could move, and moved files that were read again. Leaves memory unchanged; it updates sleep's own usage records. |
| `archive` | Shows what would move. With `--apply`, moves it. |
| `move-archive [--apply]` | For a folder an older sleep tidied: moves the files it archived in `memory/memory-archive/` out to `sleep/archive/`, links and all. Files other people or tools put there stay, and are listed. |
| `restore <file>` | Puts a moved file back where it was, links and all. `--all` restores every moved file; to take back a merge, use `undo`. |
| `keep <file> [--off]` | Never move this file, for work that is waiting its turn. If sleep already moved it, it goes back first, links and all. `--off` lets sleep decide again; with no file, lists what you keep. On the served page: **Always keep**, or **Put back and keep** under Take back. |
| `undo [--list]` | Takes back sleep's last step (one Apply from the page is one step): reverts its commits and puts the moves list and any used-up draft back. `--list` shows the steps, newest first. |
| `recover` | Puts back a change that was interrupted part way. The next command that changes memory does this by itself. |
| `queue` | What is in Consolidate, grouped by the hub that links to each memory |
| `merged --into <file> <queued>...` | Records a merge the skill wrote: archives the sources and points their links at the merged file |
| `index-apply --changes <file.json>` | Applies line changes to MEMORY.md (and lines added to its hubs) that the served page proposed, after checking them again, in one commit |
| `review --serve [--port N]` | The same page on 127.0.0.1, where you decide, top to bottom: MEMORY.md, merges by topic, then unused project notes (collapsed, each with the links that change). Nothing starts ticked; one Apply archives the ticked notes and merges the approved drafts. History at the bottom puts files back. A picker at the top switches to any other project with memory. The address carries a private key; every action is checked against sleep's own plan and runs the command line, so it is committed and can be undone. |
| `open [--stop]` | Start the served page in the background, or reuse it, and open it in your browser. It stops by itself after 2 hours unused. See "Merge with Claude" above. |
| 3D map | A page of its own, linked from History on the served page. It draws every memory file on its floor (MEMORY.md, Keep, Consolidate, Archive) with its links, in four steps: the folder now, the moves, Claude's drafts clustered by topic beside the files they replace, and the folder if the whole plan were applied. Click a sphere to see its file. Read only: the ticks on the review page decide what Apply does. |
| `projects [--json]` | Every project with memory, with its folder and file count. Memory is per project, so this is the way to find the others. |
| `review [--open]` | A local page with every proposed move, its evidence, each link edit as before and after, and merge drafts beside their sources. Changes nothing. An `archive` dry run writes one too. |
| `stats` | Memory size over time, and sleep's error rates: files restored, or read again, after it archived or queued them |

| Flag | What it does |
|---|---|
| `--project DIR` | The project whose memory to read (default: the current folder) |
| `--key KEY` | The same, by its folder name under `~/.claude/projects`, as `projects` lists it |
| `--days N` | How long a file must go unused before it moves (default 60) |
| `--apply` | Actually move files |
| `--purge-after N` | Delete archived files that nothing has read for N days since they were archived (default: never) |
| `--only FILE` | archive: move only the planned files named in FILE, a JSON list (what the served page sends); no purge |
| `--out DIR`, `--state DIR` | Where reports and sleep's own records go (default: `sleep/` next to the memory folder) |
| `--json` | Print the result as json instead of writing a report |

## What moves where

| Memory | Unused for the window | Where it goes |
|---|---|---|
| `project` | Yes, and nothing protected links to it | `sleep/archive/`, beside the memory folder |
| `feedback` | Yes | `memory/consolidate/`, to be merged. Once merged, the original goes to the archive. Never purged |
| `user`, anything MEMORY.md links to | Never moves | |

Two things override the table. A memory with an `open:` line in its frontmatter, such as `open: "#12 template not designed yet"`, never moves while the line is there: unused is not the same as finished. A file you chose to keep (`sleep keep <file>`) never moves either.

- Links to a moved file are rewritten, not deleted, so a line that lists several memories keeps its context.
- A queued file that no merge takes stays in `consolidate/`, still searchable, for as long as you like. If the agent reads it there, the next report lists it with the command that puts it back.
- One line in MEMORY.md tells the agent to look in Archive and Consolidate only after the main files turn up nothing.
- Before changing anything, sleep commits the memory folder to its own git history, then commits again after.

## Schedule it

```bash
node sleep.mjs schedule --every weekly --day mon --at 09:00
```

- `--every` is `daily`, `weekly` or `monthly`; `--day` is a weekday, or a day of the month from 1 to 28.
- `--mode report` (the default) leaves memory unchanged. `--mode archive` runs `archive --apply` each time. Merging never runs on a schedule.
- On macOS this installs a launchd job; elsewhere it prints a crontab line to add. `schedule` alone shows what is set, and `schedule --off` removes it.
- Settings live in `sleep/config.json` next to the memory folder. `days` (the window) and `purgeAfterDays` there apply to every run; a flag on the command line wins.

## What counts as use

A file is used in a session when its text comes back in a tool result, whatever command fetched it (Read, cat, grep, a script). A single quoted error line doesn't count unless the command named the file. A command that names a memory file by its path and gets any output back counts too, even when the output is too short to recognize (a `grep -o` pulling one value); a listing (`ls`, `find`), an error or an empty result does not. In a chain of commands, the output may have come from another part of it, so this errs toward counting use, which keeps a file out of the archive. Reading a file in order to edit it is not use of it, so a session's reads of the files it wrote do not count; its other reads do. Sessions that run sleep, or rewrite 10 or more memory files at once, are tidy-ups and are left out entirely. Claude Code deletes session logs after 30 days, so sleep keeps its own ledger, and nothing moves until that ledger covers the full window.

## Sleep and auto-dream

Claude Code has its own memory consolidation, auto-dream. It runs in the background and rewrites the memory folder by itself. Sleep shows the evidence first, asks before each change unless you schedule it to archive, and can undo every one.

| | sleep | auto-dream |
|---|---|---|
| Available | Now, to anyone | Rolled out by Anthropic per account, behind a server flag |
| Runs | When you run `/sleep`, or on a schedule you set | By itself, after 24 hours and a few sessions since its last pass |
| Decides by | Which memory files the agent actually read, counted from session logs | Claude's reading of recent sessions |
| Before a change | A report and a review page; asks each time, unless scheduled to archive | Writes directly |
| Unused files | Moved to `sleep/archive/`, still readable | Edited, merged or deleted in place |
| Merges | Drafted by Claude, shown beside their sources, applied only if you tick them | Made by Claude |
| Undo | Every change is a git commit: `undo`, `restore <file>` | None found |
| Cost | Counting and moving use no model; only merges do | A Claude run each pass |

The auto-dream column was read from Claude Code 2.1.330's own code on 2026-11-23 and may change. No pass was ever seen running: auto-dream was off for the account sleep was built on, so the two have not been compared on the same folder ([plan](docs/plans/2026-11-19-auto-dream-arm.md), parked). If both are on, auto-dream may rewrite files sleep has queued to move or merge.

## How well it works

Every command appends a line to `sleep/stats.jsonl`. `sleep stats` turns that into a trend and two error rates, one for archived files and one for queued files: a file you restored, or one the agent read again where sleep had put it, counts as a mistake. A move that hurt without anyone noticing is not counted. It can't tell whether the agent got better; only fewer repeated mistakes would show that.

To check whether Claude still applies its memory after a run, `eval/` holds a before-and-after harness: task prompts run with `claude -p` on your subscription against scratch copies of the memory folder, scored by blind judges against bars fixed in advance. Probes hold memory content, so keep them in `out/eval/`, which git ignores.

Result so far, on one real memory folder of about 800 files, with Sonnet:

- **No regression found.** On 12 tasks that each needed a fact sleep had merged into another file, Claude passed 25.0% of 120 answers before sleep and 25.8% after: +0.8 points, 95% interval -11.7 to +12.5. No merged fact was lost from the files.
- **The limit:** Claude almost never opened the file holding the fact, in either arm (0 and 1 reads of 120), so retrieval of merged files was barely tested. The run detected no harm on these tasks, and could have missed a drop of up to about 12 points. It does not show that merged memories are easier to find.
- **Finding was already easy.** Told to check its memory, Claude found the fact in 186 of 189 tries (63 questions) in the folder before sleep, so a tidy-up had almost nothing to improve ([pilot](docs/plans/2026-12-03-retrieval-eval.md)).
- **After sleep, Claude often read the old original instead of the merged memory.** Same questions, before and after (378 calls): Claude answered right in 92% and 97% of tries on merged facts, but found the fact in a live file in 92% and 81%. In 23 of 141 tries it used the archived original, because a search covers the archive too. So a fix made only to a merged memory can be missed. With the archive taken out of the folder, Claude found 95% from the merged memories, no large drop from before sleep (+2.8 points, 95% interval -2.8 to +9.9) ([result](docs/plans/2026-12-03-retrieval-eval.md)). That is why the archive now sits outside the memory folder. On the layout `move-archive` makes, Claude found 96.5% in live files (+4.3 points against before sleep, interval 0.0 to +9.2). One folder and one model, and Claude was told to check memory, so this rules out a large harm rather than showing a benefit.

On the author's live folder, December 2026 (836 files, 106 days of logs):

- **Archiving was wrong 12 times out of 12.** The first 12 project memories sleep archived had gone 60 days unused, and every one recorded unfinished work. All 12 went back the next day. Since then a memory with an `open:` line never moves, and in that folder nothing is left to archive.
- **Merging kept the instructions and widened some.** Claude checked the 78 merges against their 175 originals. Of 914 instructions, 2 were gone and 34 had changed, and 41 new ones had appeared, mostly a rule from one case written as a rule for every case. Two other models reviewed the 41 merges involved: none needed undoing, and 9 got a small fix. Read a draft before you tick it.
- **It saved little space.** The files Claude reads first went from 836 to 740 and got 2% smaller. With the originals kept in the archive, the whole folder grew 15%.

Details, the bars and both runs of the eval: [docs/plans/2026-11-17-eval.md](docs/plans/2026-11-17-eval.md).

## License

MIT
