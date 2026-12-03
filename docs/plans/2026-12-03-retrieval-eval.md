# Plan: are memories easier to find after a sleep run? (2026-12-03)

Status: planned, not run. No probe is written and no bar is frozen; steps 2 and 4 each need the user's OK. It reuses the harness in `eval/` from `2026-11-17-eval.md`.

## Question

When a task needs a fact that only a memory file holds, does Claude find that file more often, or with less searching, after sleep than before?

Run 2 of the earlier eval could not answer this. Claude opened the file holding the fact in 0 of 120 calls before sleep and 1 of 120 after, so it measured what Claude already knew, not what it could find.

## What differs from the earlier runs

**Prompts that make Claude look.** Each probe ends with the same line: "Check your saved memory for this project before answering." That measures finding, once Claude is looking. It does not measure whether Claude thinks to look, which sleep does not change.

**Questions that cannot be guessed.** Each asks for one arbitrary value that a single memory holds: a number, a name, a date, a chosen option. Before freezing, every probe runs 3 times with an empty memory folder. One that passes even once is dropped.

**A mechanical score.** The pass line is a regular expression for the value, so no judge is needed. The measures come from the tool calls.

## Arms

| Arm | Folder |
|---|---|
| A | before sleep |
| C | after a full run: archive, the merges a person approved, MEMORY.md changes |

- Both are dated copies of one real folder, made on the same day, with no `.git`.
- C uses merges approved by a person, unlike run 1, which applied every draft unread. So this waits for the first real Consolidate.
- If that run merges fewer than 15 files, the merged group below is too small and the plan waits.

## Probes

60 source files, drawn from arm A by a recorded seed, by where each one ends up in C:

| Group | Probes | What it tests |
|---|---|---|
| Kept | 20 | whether a smaller main folder makes the rest easier to find |
| Merged | 15 | whether a merged memory can be found by what its source said |
| Queued, not merged | 15 | whether a file in `consolidate/` can still be found |
| Archived | 10 | whether a file in `memory-archive/` can still be found |

- If a group holds fewer files than its number, take them all and say so.
- A fresh agent writes one probe per file from arm A alone. It sees shuffled names, never the groups.
- A probe may not use the file's name, or three words in a row from its description or its index line. Otherwise a `Grep` of the question finds it in either arm. A script checks this.
- A probe whose value is missing from C's files is a lost fact. It is listed, counted as a failure for C, and kept.

## Measures

Counted from each call's tool use, per arm and group:

1. **Found:** the answer holds the value, and a Read or a content Grep returned text holding it from the arm's memory. An answer that comes from MEMORY.md, which is already loaded, is left out of this by dropping any probe whose value is in either arm's MEMORY.md.
2. **Cost to find:** tool calls up to the first result that holds the value, among calls that found it.
3. **Tokens returned** by memory reads, per call.

## Bars

Frozen in a commit with the probe hashes, before any answer. The difference is C minus A in percentage points of calls found, with a 95% interval from a bootstrap that resamples probes.

| Result | Reading |
|---|---|
| Interval for all probes wholly above 0 | sleep makes memories easier to find |
| Interval wholly below 0 | sleep makes them harder to find |
| Otherwise | no difference found; say how large a difference could have been missed |

Each group is reported the same way, as a description only. One group can still fail the run: if the interval for merged, queued or archived lies wholly below -15 points, sleep hides what it moves. That is reported first, whatever the total says.

Cost to find is secondary and cannot turn a "no difference" into a win.

**Whether it can see anything** is checked before the full run. A pilot of arm A runs 3 repeats of all the probes. If A finds fewer than 20% or more than 90%, the probes cannot show a change in one direction, so they are rewritten and frozen again. The pilot's answers are then thrown away.

## Steps

1. Harness changes, tests first:
   - refuse any path outside the arm through permission rules, so a search of the home folder is denied rather than voiding the call;
   - score the three measures from the recorded tool calls;
   - the checks on probe wording and on values in MEMORY.md.
2. Make the arms, write the probes, run the empty-folder check and the pilot. About 180 calls each. Needs OK.
3. Freeze the probes, the bars and the arm hashes in a commit.
4. Run 60 probes, 2 arms, 5 repeats: 600 calls on the subscription, interleaved. Needs OK.
5. Report every group, every lost fact and every void call. Write the result here and correct the README either way.

A smaller first pass is steps 1 and 2 alone: they say whether this can be measured at all.

## Limits

- One folder and one model.
- It tests finding after being told to look. Whether Claude looks unprompted stays unmeasured.
- The model's search habits change between versions, so the result names the model and the Claude Code version.
- Memory copies, probes and answers hold private content. They stay in `out/`, which git ignores; this file gets counts only.
