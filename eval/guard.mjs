#!/usr/bin/env node
// A PreToolUse hook for the eval: refuses any Read, Grep or Glob that reaches outside the arm, so a search of the home
// folder gets an error and the call still counts. Run by claude as: node guard.mjs <memory copy> <project folder> [<archive beside memory>].
// Anything it cannot read or check is refused too.
import { outsideOf, REFUSED } from "./paths.mjs";

const [memDir, cwd, archive] = process.argv.slice(2);
let text = "";
process.stdin.on("data", (c) => (text += c)).on("end", () => {
  let bad = true;
  try { const e = JSON.parse(text); bad = outsideOf({ name: e.tool_name, input: e.tool_input }, cwd, memDir, archive).length > 0; } catch {}
  if (bad) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: REFUSED } }));
});
