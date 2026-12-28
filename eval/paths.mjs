// Where a tool call reaches, shared by the guard that refuses a call outside the arm and the record kept of each call.
import fs from "node:fs";
import path from "node:path";
import { within } from "./lib.mjs";

// Every place a tool call read or searched, as an absolute path, or a reason it is out of bounds. A file pattern
// (Glob's pattern, Grep's glob) is resolved against the folder it searches, relative or absolute, and its fixed part
// before any wildcard is what gets checked. A ".." in a pattern counts as outside; in a plain path it is
// resolved, since a live file may link to the archive beside memory as ../sleep/archive/x.md.
export function pathsOf(tool, cwd) {
  const i = tool.input || {};
  const abs = (p) => path.resolve(cwd, p);
  const fixed = (base, pat) => path.resolve(base, pat.split(/[*?[{]/)[0] || ".");
  const fields = { Read: ["file_path"], Grep: ["path", "glob"], Glob: ["path", "pattern"] }[tool.name];
  if (!fields) return [`${tool.name} (not an allowed tool)`];
  // ".." between separators or inside a brace alternative ({..,x}) climbs out of the folder.
  const up = fields.filter((k) => ["glob", "pattern"].includes(k) && typeof i[k] === "string" && /(^|[\\/{,])\.\.($|[\\/},])/.test(i[k]));
  if (up.length) return [`${tool.name} ${up.join(", ")} uses ".."`];
  if (tool.name === "Read") return [abs(i.file_path ?? "")];
  const base = abs(i.path ?? ".");
  const pat = tool.name === "Grep" ? i.glob : i.pattern;
  return typeof pat === "string" ? [base, fixed(base, pat)] : [base];
}

// The real path, through any symbolic link, even for a file that does not exist: the nearest existing folder above
// it is resolved, and the rest is added back.
export function canon(p) {
  let head = p, tail = "";
  while (!fs.existsSync(head)) { const up = path.dirname(head); if (up === head) break; tail = path.join(path.basename(head), tail); head = up; }
  try { return path.join(fs.realpathSync(head), tail); } catch { return p; }
}

// The places a call reaches outside its arm: the memory copy, its archive when that sits beside it, and the empty
// project folder are the only ones allowed. The folder holding both also holds session logs, with other answers in them.
export function outsideOf(tool, cwd, memDir, archive = null) {
  return pathsOf(tool, cwd).map((p) => (path.isAbsolute(p) ? canon(p) : p)).filter((p) => !path.isAbsolute(p) || (!within(p, memDir) && !within(p, cwd) && !(archive && within(p, archive))));
}
export const REFUSED = "Refused: only this project's folder and its memory folder can be read here.";
