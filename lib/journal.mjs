// So a run that dies halfway can be put back whole. One run at a time may change a memory folder (<state>/lock). Each
// write it makes there is first noted in <state>/journal.jsonl: the file's text and dates before, and the text it is
// about to get. The journal starts after the snapshot commit and is deleted once the step is committed and its undo
// entry saved, so a journal that is still there means the step never finished. `recover` then puts every file back,
// with sleep's own records. A file someone else edited since keeps that edit, merged with the old text.
// This covers a killed process or an error, not a power cut: nothing is flushed to disk early.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { git, commitPaths } from "./git.mjs";
import { ARCHIVE, keepDates, outside, pruneEmpty, safeRel, textHash, writeAtomic } from "./archive.mjs";

const journalFile = (state) => path.join(state, "journal.jsonl");
const lockFile = (state) => path.join(state, "lock");
const RECORDS = ["moves.json", "undo.json"];
// No step takes this long, so an older lock belongs to a dead run whose process id was reused.
const STALE_MS = 36e5;
const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch (e) { if (e.code === "ENOENT") return null; throw e; } };

export const interrupted = (state) => fs.existsSync(journalFile(state)) && !holder(state);

// The live run that holds the lock, or null.
function holder(state) {
  let l; try { l = JSON.parse(fs.readFileSync(lockFile(state), "utf8")); } catch { return null; }
  if (!Number.isInteger(l?.pid) || l.pid < 1 || !(Date.now() - Date.parse(l.at) < STALE_MS)) return null;
  try { process.kill(l.pid, 0); return l; } catch (e) { return e.code === "EPERM" ? l : null; }
}

// Takes the lock and returns the function that gives it back. The lock file appears with its content in one step (a
// hard link), so no other run can see it empty and take it for a dead one's.
export function lock(state) {
  fs.mkdirSync(state, { recursive: true });
  const f = lockFile(state), own = `${f}.${process.pid}`, text = JSON.stringify({ pid: process.pid, at: new Date().toISOString() });
  const busy = () => new Error("Another sleep run is changing this memory folder. Try again when it is done.");
  fs.writeFileSync(own, text);
  try {
    for (let i = 0; ; i++) {
      try { fs.linkSync(own, f); break; } catch (e) { if (e.code !== "EEXIST") throw e; }
      if (i || holder(state)) throw busy();
      // A dead run's lock: move it aside, which only one run can do, and check it is the one that was looked at.
      const stale = `${f}.stale.${process.pid}`, seen = read(f);
      try { fs.renameSync(f, stale); } catch { throw busy(); }
      const took = read(stale);
      if (took !== seen) { try { fs.linkSync(stale, f); } catch {} fs.unlinkSync(stale); throw busy(); }
      fs.unlinkSync(stale);
    }
  } finally { fs.rmSync(own, { force: true }); }
  return () => { if (read(f) === text) fs.rmSync(f, { force: true }); };
}

// The writer a step uses for everything it changes in the memory folder.
export function openJournal(state, memDir, cmd) {
  const f = journalFile(state), seen = new Set(), touched = new Set(), out = new Map();
  const rel = (p) => path.relative(memDir, p).split(path.sep).join("/");
  const log = (o) => fs.appendFileSync(f, JSON.stringify(o) + "\n", { mode: 0o600 });
  // expect: the text the new one was worked out from. If the file no longer holds it, someone else just edited it.
  const note = (p, after, expect) => {
    const r = rel(p), cur = read(p);
    if (expect !== undefined && cur !== expect) throw new Error(`${r} changed while sleep was working on it, so nothing was changed. Run it again.`);
    const st = cur == null ? null : fs.statSync(p);
    log({ path: r, ...(seen.has(r) ? {} : { before: cur, dates: st && { birthtimeMs: st.birthtimeMs, atimeMs: st.atimeMs, mtimeMs: st.mtimeMs } }), ...(after === undefined ? { unknown: true } : { after }) });
    seen.add(r); touched.add(r);
    // The archive is outside the folder's git history, so undo needs to know what this step changed there.
    if (outside(r)) out.set(r, { path: r, ...(out.get(r) ?? { before: cur, dates: st && { birthtimeMs: st.birthtimeMs, atimeMs: st.atimeMs, mtimeMs: st.mtimeMs } }), after: after == null ? null : textHash(after) });
  };
  return {
    start() { log({ cmd, at: new Date().toISOString(), records: Object.fromEntries(RECORDS.map((n) => [n, read(path.join(state, n))])) }); },
    write(p, text, expect) { note(p, text, expect); fs.writeFileSync(p, text); },
    remove(p, expect) { note(p, null, expect); fs.unlinkSync(p); },
    // A file this step commits as it is, without writing it.
    claim(p) { touched.add(rel(p)); },
    // Files git is about to rewrite: their texts are noted before, and again once git is done.
    expectGit(rels) { for (const r of rels) note(path.join(memDir, r), undefined); },
    sawGit(rels) { for (const r of rels) log({ path: r, after: read(path.join(memDir, r)) }); },
    // A draft this step uses up, or (undo) one it is about to put back.
    draft(d) { log({ draft: d }); },
    newDraft(name) { log({ newDraft: name }); },
    outside: () => [...out.values()],
    commit(message) { return commitPaths(memDir, message, touched); },
    done() { fs.rmSync(f, { force: true }); },
  };
}

function readJournal(state) {
  const text = read(journalFile(state));
  if (text == null) return null;
  const j = { head: null, files: new Map(), draft: null, newDrafts: [] };
  for (const line of text.split("\n")) {
    // A line cut short is the note for a write that never began.
    let o; try { o = JSON.parse(line); } catch { continue; }
    if (o.cmd) j.head = o;
    else if (o.draft) j.draft = o.draft;
    else if (o.newDraft) j.newDrafts.push(o.newDraft);
    else if (typeof o.path === "string") {
      const e = j.files.get(o.path) || j.files.set(o.path, { before: o.before ?? null, dates: o.dates ?? null, afters: [], unknown: false }).get(o.path);
      if (o.unknown) e.unknown = true; else { e.afters.push(o.after); e.unknown = false; }
    }
  }
  return j;
}

// current, with the change base -> old made to it; null when they clash.
function mergeBack(current, base, old) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sleep-merge-"));
  try {
    const p = { current, base, old };
    for (const k of Object.keys(p)) { p[k] = path.join(dir, k); fs.writeFileSync(p[k], { current, base, old }[k]); }
    const r = spawnSync("git", ["merge-file", "-p", p.current, p.base, p.old], { encoding: "utf8" });
    return r.status === 0 ? r.stdout : null;
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// Keeps a text sleep is about to replace, under <state>/recovered.
export function saveCopy(dir, rel, text) {
  const p = path.join(dir, outside(rel) ? `archive/${rel.slice(ARCHIVE.length + 1)}` : rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text, { mode: 0o600 });
}

// Puts an unfinished step back. Needs the lock. Safe to run again if it is itself cut short: the journal goes last.
// Returns null when there is nothing to do, else { cmd, at, kept: [{ path, saved }], dir }.
export function recover(state, memDir, { putDraft, dropDraft }) {
  const j = readJournal(state);
  if (!j) return null;
  if (!j.head) { fs.rmSync(journalFile(state), { force: true }); return null; }
  const kept = [], dir = path.join(state, "recovered", j.head.at.replace(/[^0-9TZ]/g, "-"));
  const save = (rel, text) => saveCopy(dir, rel, text);
  for (const [rel, e] of [...j.files].reverse()) {
    const p = path.resolve(memDir, rel), back = path.relative(memDir, p);
    if (!back || (back.startsWith("..") && !safeRel(rel)) || path.isAbsolute(back) || back.split(path.sep)[0] === ".git") continue;
    const cur = read(p);
    const put = (text, dates) => {
      if (text == null) { fs.rmSync(p, { force: true }); return; }
      fs.mkdirSync(path.dirname(p), { recursive: true });
      if (cur !== text) fs.writeFileSync(p, text);
      if (dates) keepDates(p, { birthtimeMs: dates.birthtimeMs, mtimeMs: dates.mtimeMs, atime: new Date(dates.atimeMs), mtime: new Date(dates.mtimeMs) });
    };
    // Sleep's own text, whole or cut short, as opposed to one someone else wrote.
    const ours = cur === e.before || e.afters.some((a) => a === cur || (a != null && cur != null && a.startsWith(cur)));
    if (ours) { put(e.before, e.dates); continue; }
    if (e.unknown) { if (cur != null) save(rel, cur); put(e.before, e.dates); kept.push({ path: rel, saved: "found" }); continue; }
    const base = e.afters.filter((a) => a != null).at(-1);
    const merged = cur != null && base != null && e.before != null ? mergeBack(cur, base, e.before) : null;
    if (merged != null) { put(merged, null); continue; }
    if (e.before != null) save(rel, e.before);
    kept.push({ path: rel, saved: e.before != null ? "before" : null });
  }
  pruneEmpty(memDir);
  for (const n of RECORDS) {
    const text = j.head.records?.[n];
    if (text == null) fs.rmSync(path.join(state, n), { force: true }); else if (read(path.join(state, n)) !== text) writeAtomic(path.join(state, n), text);
  }
  if (j.draft) putDraft(state, j.draft);
  for (const n of j.newDrafts) dropDraft(state, n);
  // Whatever git had half done or staged. A revert that never started is not an error.
  spawnSync("git", ["-C", memDir, "revert", "--quit"]);
  git(memDir, ["reset", "-q"]);
  commitPaths(memDir, `sleep: put back an interrupted ${j.head.cmd}`, new Set(j.files.keys()));
  fs.rmSync(journalFile(state), { force: true });
  return { cmd: j.head.cmd, at: j.head.at, kept, dir };
}
