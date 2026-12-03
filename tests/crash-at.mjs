// Preloaded into sleep by tests/journal.test.mjs (node --import). Kills the process, as a crash would, at the Nth
// change it makes under the fixture: a file write (CRASH_HOW=torn writes half of it first), a delete, a rename or a
// git command. CRASH_EDIT names a memory file that "another session" appends a line to at that moment instead.
import fs from "node:fs";
import cp from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
const at = Number(process.env.CRASH_AT || 0), how = process.env.CRASH_HOW || "before", root = process.env.CRASH_ROOT, edit = process.env.CRASH_EDIT;
let n = 0;
const real = { write: fs.writeFileSync, append: fs.appendFileSync };
const hit = (torn) => {
  if (how === "torn" && !torn) return;
  if (++n !== at) return;
  if (edit) { real.append(edit, "- Another session wrote this line.\n"); return; }
  if (how === "torn" && torn) torn();
  process.kill(process.pid, "SIGKILL");
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5000);
};
const mine = (p) => typeof p === "string" && p.startsWith(root);
for (const k of ["writeFileSync", "appendFileSync"]) {
  const orig = fs[k];
  fs[k] = (p, data, ...rest) => { if (mine(p)) hit(() => orig(p, String(data).slice(0, String(data).length >> 1), ...rest)); return orig(p, data, ...rest); };
}
for (const k of ["unlinkSync", "renameSync", "rmSync"]) { const orig = fs[k]; fs[k] = (p, ...rest) => { if (mine(p)) hit(); return orig(p, ...rest); }; }
const spawnSync = cp.spawnSync;
cp.spawnSync = (bin, ...rest) => { if (bin === "git") hit(); return spawnSync(bin, ...rest); };
syncBuiltinESMExports();
