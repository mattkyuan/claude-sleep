# Plan: keep the archive outside the memory folder (2026-12-28)

Status: proposed, not built.

## Why

Sleep moves merged originals to `memory/memory-archive/`, inside the folder Claude searches. In the [retrieval eval](2026-12-03-retrieval-eval.md), Claude answered from an archived original in 23 of 141 tries on merged facts, so a fix made only to the merged memory can be missed. The MEMORY.md line saying to look there last did not stop it. With the archive gone, Claude found 95% of merged facts, against 92% before sleep.

## Decision

New archived files go to `sleep/archive/`, in sleep's own folder next to the memory folder. The state folder already sits there so that a search of memory never hits it.

Not chosen:
- **An ignore file in the memory folder.** Claude's Grep tool may honor one, but plain `grep -r` does not, and recent sessions in the author's project searched only through Bash.
- **A hidden folder inside memory.** `grep -r` reads those too.
- **Deleting originals and relying on git.** `restore`, and reading an original by hand, would both need git.

`consolidate/` stays where it is: it holds the only copy of a lesson until it is merged.

## What changes

| Part | Today | After |
|---|---|---|
| Record in `moves.json` | `memory-archive/x.md` | `archive:x.md`, resolved to `sleep/archive/x.md`. Old records still resolve to the old folder, so both work |
| Move | Write and delete, both in one git commit | Write the copy first, then delete from memory in the commit. The copy itself is not in git; the commit before still holds the text |
| Links to an archived file | `memory-archive/x.md` | A relative path to `../sleep/archive/x.md` |
| `undo` | Git revert | Git revert, then remove the archive copy. If the copy was edited since, it goes to `sleep/recovered/` and undo says so |
| `restore`, `--purge-after` | In the memory folder | Same behavior on the new folder |
| `recover` | Ignores paths outside memory | Also puts back files in `sleep/archive/`, and nothing else outside memory |
| "Read again" counts | Paths under memory | Also paths under `sleep/archive/`, or the error rate would silently read 0 |
| MEMORY.md line | Names both folders | Names only `consolidate/`, as in the eval. Sleep's own old line is replaced |

The path check stays strict: a file name with no slash or `..`, in one of the known folders.

## Moving an existing archive

`sleep move-archive` lists what it would move; `--apply` moves it in one commit that `undo` takes back.

- It moves only files recorded in `moves.json`. Files someone else put in `memory-archive/` stay, and are listed.
- It stops, changing nothing, if a target name is taken by different text.
- Later steps come off first with `undo`, as today, so older merges can still be undone after it.
- It never runs by itself. `report` says when an old archive is still inside memory.

On the author's folder: 175 of sleep's files would move, no live file links to them, and 29 notes and 2 backup folders put there by hand would stay. **Those would still be searched.**

## Merge rule

One eval question got worse without the archive (3 of 3 before, 1 of 3 after). Its fact was in the merged memory. In the two misses, Claude's search returned only its first 30 lines and the merged memory was not among them. The original's name and description were about that subject; the merged memory's were about the general lesson.

Rule 4 in `docs/merge-rules.md` gains: when a merge covers several cases, the description names each case's subject. This rests on one question, so it is a rule for the writer, not a check on the page.

## Slices

Each is one commit with tests, and every guard is mutation-checked.

1. **S1, two locations.** One function turns a record into a path, and all code uses it. No behavior change.
2. **S2, write outside.** Archive, merge, restore, purge, undo and recover use the new folder. Tests: a run killed at each write recovers whole; undo and `restore --all` give back an identical folder, dates included; an edited archive copy survives undo; a record that names a path elsewhere is refused.
3. **S3, usage and the hint.** Reads in the new folder count, and the MEMORY.md line changes.
4. **S4, `move-archive`,** with its undo.
5. **S5, words.** The merge rule, README, best practices, `/sleep` skill, page and map text, demo.

## Before it touches a real folder

- Rehearse on a scratch copy of the author's folder: `move-archive --apply`, then `undo`, then compare every file and date. Then apply it again and undo two older merges.
- The real run and the release each need the user's OK.

## Limits

- A search of the whole project folder above memory still reaches the archive. A few eval calls searched that wide.
- A backup of only the memory folder no longer includes the archived copies, though its git history has their text.
- The eval used the Grep tool; recent live sessions use Bash. Both search the folder they are given.
