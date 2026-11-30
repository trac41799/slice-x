import test from "node:test";
import assert from "node:assert/strict";
import { summarizeMetrics } from "../../../scripts/session-stats.mjs";

const entries = [
  { tool: "bash", sessionID: "s1", reduced: true, tokensBefore: 1000, tokensAfter: 400, saved: 600 },
  { tool: "read", sessionID: "s1", reduced: false, tokensBefore: 200, tokensAfter: 200, saved: 0 },
  { tool: "bash", sessionID: "s2", reduced: true, tokensBefore: 900, tokensAfter: 300, saved: 600 },
  { savedTokens: 50, rawTokens: 100, viewTokens: 50 },
  { event: "compacting", sessionID: "s1" },
  { event: "compacted", sessionID: "s1" },
];

test("per-session tool savings and hit rate", () => {
  const summary = summarizeMetrics(entries, { session: "s1" });
  assert.equal(summary.calls, 2);
  assert.equal(summary.reduced, 1);
  assert.equal(summary.hitRate, 0.5);
  assert.equal(summary.before, 1200);
  assert.equal(summary.after, 600);
  assert.equal(summary.saved, 600);
  assert.equal(summary.savedPct, 0.5);
  assert.equal(summary.byTool.bash.calls, 1);
  assert.equal(summary.byTool.bash.saved, 600);
  assert.equal(summary.byTool.read.calls, 1);
  assert.equal(summary.contextSaved, 50);
  assert.equal(summary.compactionStarts, 1);
  assert.equal(summary.compactions, 1);
});

test("all sessions merge, and the context-policy saving is separate", () => {
  const summary = summarizeMetrics(entries);
  assert.equal(summary.calls, 3);
  assert.equal(summary.reduced, 2);
  assert.equal(summary.saved, 1200);
  assert.equal(summary.contextSaved, 50);
  assert.equal(summary.contextPct, 0.5);
  assert.equal(summary.compactions, 1);
});

test("compaction events honour the session filter", () => {
  const summary = summarizeMetrics(entries, { session: "s2" });
  assert.equal(summary.compactionStarts, 0);
  assert.equal(summary.compactions, 0);
});
