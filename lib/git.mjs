// The memory folder's own git history: a snapshot before sleep changes anything and a commit after, so every
// run can be undone with git as well as with `sleep restore`. Commits are made as "sleep", with hooks and
// signing off, so they never pick up the user's identity or run the user's commit hooks.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const ID = ["-c", "user.name=sleep", "-c", "user.email=sleep@localhost", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null"];

export function git(dir, args) {
  const r = spawnSync("git", ["-C", dir, ...ID, ...args], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args[0]} failed in ${dir}: ${(r.stderr || "").trim()}`);
  return r.stdout.trim();
}

export function ensureRepo(dir) {
  if (!fs.existsSync(path.join(dir, ".git"))) git(dir, ["init", "-q"]);
}

// Commits everything in the folder; returns the short hash, or null when there was nothing to commit.
// `leave` names files to keep out of this commit (a merged memory waits for the commit that archives its sources).
export function commitAll(dir, message, leave = []) {
  git(dir, ["add", "-A", "--", ".", ...leave.map((p) => `:(exclude)${p}`)]);
  if (!git(dir, ["diff", "--cached", "--name-only"])) return null;
  git(dir, ["commit", "-q", "-m", message]);
  return git(dir, ["rev-parse", "--short", "HEAD"]);
}

// Commits only the named files (paths from the folder), so an edit another session made meanwhile is not recorded as
// sleep's, and undoing sleep's commit never takes it back. Ignored files are skipped, as commitAll skips them.
export function commitPaths(dir, message, rels) {
  const r = spawnSync("git", ["-C", dir, ...ID, "status", "--porcelain", "-z", "--untracked-files=all", "--no-renames"], { encoding: "utf8", maxBuffer: 256 << 20 });
  if (r.status !== 0) throw new Error(`git status failed in ${dir}: ${(r.stderr || "").trim()}`);
  const changed = r.stdout.split("\0").filter(Boolean).filter((l) => rels.has(l.slice(3)));
  if (!changed.length) return null;
  // The second letter is what is not staged yet; a revert has staged its own changes.
  const unstaged = changed.filter((l) => l[1] !== " ").map((l) => l.slice(3));
  const a = !unstaged.length ? { status: 0 } : spawnSync("git", ["-C", dir, ...ID, "--literal-pathspecs", "add", "-A", "--pathspec-from-file=-", "--pathspec-file-nul"], { encoding: "utf8", input: unstaged.join("\0") });
  if (a.status !== 0) throw new Error(`git add failed in ${dir}: ${(a.stderr || "").trim()}`);
  if (!git(dir, ["diff", "--cached", "--name-only"])) return null;
  git(dir, ["commit", "-q", "-m", message]);
  return git(dir, ["rev-parse", "--short", "HEAD"]);
}
