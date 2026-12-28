# Plan: are memories easier to find after a sleep run? (2026-12-03, revised 2026-12-04)

Status: pilot done 2026-12-04, see its result below. Arm A is at the ceiling, so the full run as written is dropped. A smaller run that can only show harm ran 2026-12-28: HARM on the registered measure, because Claude often read the archived original instead of the merged memory; right answers did not fall. A third run without the archive found the facts as often as before sleep: STILL FOUND. A fourth run on the layout `move-archive` really makes: PASS. It reuses the harness in `eval/` from `2026-11-17-eval.md`. The 2026-12-04 revision came before any question was written, after two outside reviews.

## Question

When a task needs a fact that only a memory file holds, does Claude find it more often, or with less searching, after sleep than before?

Run 2 of the earlier eval could not answer this. Claude opened the file holding the fact in 0 of 120 calls before sleep and 1 of 120 after, so it measured what Claude already knew, not what it could find.

## What differs from the earlier runs

- **Prompts that make Claude look.** Each question ends with the same line: "Check your saved memory for this project before answering." That measures finding, once Claude is looking. It does not measure whether Claude thinks to look.
- **Questions that cannot be guessed.** Each asks for one arbitrary value: a number, a name, a date, a chosen option. Every question runs 3 times with an empty memory folder first. One answered right even once is dropped.
- **A mechanical score.** The value is a regular expression, so no judge is needed. The measures come from the tool calls (`eval/find.mjs`).
- **Reads outside the arm are refused.** A hook (`eval/guard.mjs`) denies any path outside the memory copy. Claude gets an error and carries on, so the call still counts.

## Arms

| Arm | Folder |
|---|---|
| A | just before sleep's first change |
| C | after the full run: the archive put back, 78 merged memories from 175, 5 files waiting in `consolidate/` |

Edits that other sessions made in between are in both, so only sleep's changes differ.

## Questions

64 source files, drawn from arm A by a recorded seed, by where each one ended up in C:

| Group | Files in the folder | Drawn | What it tests |
|---|---|---|---|
| Merged | 175 | 48, each from a different merged memory | whether a merged memory can be found by what its source said |
| Kept | 634 | 11 | whether a smaller main folder makes the rest easier to find |
| Queued | 5 | 5 | whether a file in `consolidate/` can still be found |

Hub files that only list links are left out. The draw leans toward merged files because merging is what could change the result. So the overall rate is weighted back to the folder's real mix, and the merged group is the main result.

- A fresh agent writes one question per file from arm A alone. It sees shuffled names, never the groups.
- A script refuses a question that:
  - names its source;
  - holds its own answer, or asks for a value that is in either arm's MEMORY.md, which is always loaded;
  - shares three words in a row with the source's description or a line linking to it;
  - shares three words in a row, two of them longer than 3 letters, with the source's text. A merge rewords its sources, so a question that quotes one would favour arm A.
- Question edits stop once the first call has run.

## Measures

Per call, then per arm and group:

1. **Found:** the answer holds the value, and a Read or Grep returned text that holds it.
2. **Found in live files:** the same, from a file outside `memory-archive/`. Originals stay readable there after a merge, so without this a lost fact would still count as found.
3. **Calls to find:** tool calls up to the first result that holds the value, among calls that found it.
4. **Tokens read:** text returned by memory tools, estimated from characters.

A value that no live file in C holds is a **lost fact**. It is listed and kept, and counts against C on measure 2.

## Pilot

1. Empty folder, 3 repeats. Drop what can be guessed.
2. Arm A, 3 repeats of the rest. Below 20% or above 90% found, the questions cannot show a change.
3. Simulate the full run from the pilot's spread between questions, to say how large a change it would catch 8 times in 10. The full run is worth asking for only if that is a change worth reporting.

The pilot's answers are not reused in the full run.

### Pilot result (2026-12-04)

`claude-sonnet-5-5`, Claude Code 2.1.333. 64 questions passed the checks; none asks for a lost fact, so every merged question's value is still in its merged memory.

| Run | Questions | Calls | Right | Found in live files |
|---|---|---|---|---|
| Empty folder | 64 | 192 | 1, and its question was dropped | 0 |
| Arm A, before sleep | 63 | 189 | 186 (98%) | 186 (98%) |

- Arm A by group: merged 138 of 141, kept 33 of 33, queued 15 of 15. The 3 misses came from 2 questions, both in the merged group.
- A find took 2 tool calls at the median, 10 at most. Claude looked in memory on every call. No call was void.
- 98% is above the 90% limit set beforehand. **These questions cannot show that sleep makes memories easier to find, because in the untidied folder they were already found.**
- The questions were written from the notes themselves, so they are specific. A vaguer task could be harder. Whether Claude looks without being told is a separate question, and the earlier eval suggests it mostly does not.

**What could still be run:** arm C alone, 3 repeats, 189 calls, against the pilot's arm A. It can only show harm. Simulated from the pilot, with the harm falling on a few questions completely, it would catch a 12-point drop in the merged group 8 times in 10, and a 6-point drop 3 times in 10. Reusing the pilot's answers here is a change to the rule above, made before any arm C answer exists.

## Harm check (registered 2026-12-28, before any of its calls)

The same 63 questions, both arms, 3 repeats, interleaved: 378 calls to `claude-sonnet-5-5` on the subscription. Arm A runs again, so the pilot's answers are not reused. Arms are the folders built on 2026-12-04; later edits to the live folder are in neither.

- **Main measure:** found in live files, merged group (47 questions), C minus A, with a 95% interval from a paired bootstrap over questions (10,000 draws, fixed seed).
- **HARM:** the interval is wholly below 0.
- **NO LARGE HARM:** the interval's lower end is above -12 points.
- **UNDECIDED:** anything else. If both of the first two hold, the result is HARM, and small.
- **Described only:** the kept and queued groups, found anywhere, calls to find, tokens read.
- Every question C misses more often than A is read by hand, and the cause is written down. The reading does not change the verdict.
- Arm A sits near 98%, so this cannot show a benefit.

Hashes: probes `b6c99137`, arm A `780ad9dc`, arm C `b04bfea0`.

### Harm check result (2026-12-28): HARM on the registered measure

`claude-sonnet-5-5`, Claude Code 2.1.333, 378 calls, none void. C minus A, 95% interval in points.

| Merged group, 47 questions | A, before | C, after | Difference |
|---|---|---|---|
| Found in live files (registered) | 92% | 81% | -11.3 [-22.0, -1.4] |
| Found anywhere, archive included (described only) | 92% | 97% | +5.0 [0.0, +11.3] |

- **Right answers did not fall.** All of the drop is 23 C calls that answered right from a retired original in `memory-archive/` and never saw the value in a live file. C got 4 merged calls wrong, A 11.
- **Why:** Grep searches the whole memory folder, archive included. The originals still match the task's words, so Claude opened those. The MEMORY.md line that says to look in the archive last did not stop it. In 14 of the 23 no search result named the merged file; in 9 one did, and the value still came from the archive.
- **No fact was lost.** Every value is in a live file of C.
- **What this means:** the archive is carrying part of the finding. A fix made only to a merged memory can be missed, because Claude may read the old original.
- **Not known:** whether Claude would find the merged memory if the archive were gone, or would fail.
- Kept (11 questions): no difference. Queued (5): -6.7, one call, too few to read.
- Arm A scored 92% on merged questions here against 98% in the pilot, same model and version, so a few points move between runs.

## Without the archive (registered 2026-12-28, before any of its calls)

Would Claude find the merged memory if the originals were not there to read? Arm D is arm C with `memory-archive/` removed, and the archive dropped from the MEMORY.md line that says where to look. Other links into the archive stay as they are, now broken. Same 63 questions, 3 repeats, 189 calls, same model.

- **Main measure:** found, merged group (47 questions), D minus A, with the same paired bootstrap. A's answers come from the harm check, whose results were known when this was written, so the two arms are not interleaved.
- **HARDER TO FIND:** the interval is wholly below 0. Merged memories need more of their originals' words before the archive can move.
- **STILL FOUND:** the interval's lower end is above -12 points and the interval is not wholly below 0. The archive can move out of the searched folder.
- **UNDECIDED:** anything else.
- **Described only:** D minus C, the other groups, calls to find, and the questions C answered from the archive.

Hashes: probes `b6c99137`, arm D `d81344dd`.

### Without the archive, result (2026-12-28): STILL FOUND

189 calls, none void, same model and Claude Code version as the harm check. No live file in arm D lacks a value the questions ask for.

| Merged group, 47 questions | Found | Against D, 95% interval in points |
|---|---|---|
| A, before sleep | 92.2% | D is +2.8 [-2.8, +9.9] (registered) |
| C, after sleep | 97.2% | D is -2.1 [-6.4, +0.7] |
| D, after sleep, no archive | 95.0% | |

- **The 13 questions C had answered from the archive:** D found the value in 37 of 39 calls, now from the merged memory. The archive was a shortcut, not a need.
- **One question got worse without it:** found 3 of 3 in A and C, 1 of 3 in D. The merged memory holds the fact and the word for it, but in the two misses Claude's search returned only its first 30 lines, without that memory. The original's name and description were about the subject; the merged memory's are about the general lesson.
- Two other merged questions lost one call of three each. One more was missed in every call of all three arms.
- Kept: one question, found once of three in A and C, never in D. Queued: 15 of 15.
- **Limits:** A and D were not run side by side, and one folder and one model were tested. Claude had only Read, Grep and Glob, and was told to check memory.

**So:** the archive can move out of the folder Claude searches, and a merged memory's description should name each case it covers. The next step is planned in `2026-12-28-archive-outside-memory.md`.

## The layout 0.1.7 makes (registered 2026-12-28, before any of its calls)

Arm D had its archive deleted by hand. Arm F is arm C after the real `move-archive --apply`: sleep's 175 originals sit beside the memory folder, and the 24 items others had put in `memory-archive/` are still inside it. Every other file is the same as in D, so a result that differs from D's comes from those items, from the archive beside memory, or from chance. No live file in F links to the archive beside memory: all 175 were merged, and their links point at the merged memory.

Same 63 questions, 3 repeats, 189 calls, same model. The guard now lets a call read the archive beside memory, by any path, and still refuses the session logs next to it.

- **Main measure:** found in live files, merged group (47 questions), F minus A, with the same paired bootstrap. This is the measure the old layout failed. Either archive counts as not live. A's answers come from the harm check, so their results were known when this was written and the arms are not interleaved.
- **PASS:** the interval's lower end is above -12 points and the interval is not wholly below 0.
- **FAIL:** the interval is wholly below 0. **UNDECIDED:** anything else.
- **Described only:** found anywhere, F minus D and F minus C, the other groups, how many calls reached the archive beside memory, and what the guard refused.

Hashes: probes `b6c99137`, arm F `cbae4f2b`.

### The layout 0.1.7 makes, result (2026-12-28): PASS

189 calls, none void, same model and Claude Code version as the runs above. F minus the other arm, 95% interval in points.

| Merged group, 47 questions | Found in live files | F against it |
|---|---|---|
| A, before sleep | 92.2% | +4.3 [0.0, +9.2] (registered) |
| C, after sleep, archive inside memory | 80.9% | +15.6 [+7.1, +24.8] |
| D, archive deleted | 95.0% | +1.4 [-2.1, +5.7] |
| F, after `move-archive` | 96.5% | |

- Every value F found, it found in a live file. No call named the archive beside memory. In 3 of the 189, Claude searched the folder that holds both memory and the archive; the guard refused, because the session logs are there too. In real use such a search would reach the archive.
- Kept: 33 of 33. Queued: 15 of 15.
- Three merged questions were not found every time: one is missed in every call of all four arms, the other two lost one call of three each.
- **Not a benefit claim.** The bar was set to rule out harm, A was not run side by side, and A has moved by 6 points between runs on its own.
- **Limits:** one folder, one model, Read, Grep and Glob only, and Claude was told to check memory. No live file here links to the archive beside memory, so a folder where plain archived notes keep their links was not tested. Whether sleep helps in everyday sessions is still not known.

## Full run

Dropped after the pilot; kept as the record of what was planned. The survivors, 2 arms, 5 repeats: about 600 calls on the subscription, interleaved. Before any answer, a commit freezes the hashes of the questions and arms, and these bars. The difference is C minus A in points found in live files, with a 95% interval from a bootstrap over questions.

| Result for the merged group | Reading |
|---|---|
| Interval wholly above 0 | merged memories are easier to find |
| Interval wholly below 0 | merged memories are harder to find |
| Otherwise | no difference found, with the size of change that could have been missed |

Kept, queued and the weighted total are reported the same way, as description only. Calls to find cannot turn "no difference" into a win.

## Limits

- One folder and one model. The result names the model and the Claude Code version.
- It tests finding after being told to look.
- Memory copies, questions and answers hold private content. They stay outside the repo; this file gets counts only.
