import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  createDashboardServer,
  readJsonl,
  summarizeMetrics,
} from "../../../scripts/slicex-gui.mjs";
import { opencodeGuiCommand } from "../../../scripts/install-harness.mjs";

function records() {
  return [
    { ts: "2026-12-01T00:00:00.000Z", sessionID: "ses_1", tool: "bash", reduced: true, tokensBefore: 1000, tokensAfter: 200, saved: 800 },
    { ts: "2026-12-01T00:00:01.000Z", sessionID: "ses_1", tool: "read", reduced: false, tokensBefore: 100, tokensAfter: 100, saved: 0 },
    { ts: "2026-12-01T00:00:02.000Z", sessionID: "ses_1", hook: "system.transform", before: 5000, after: 5000 },
    { ts: "2026-12-01T00:00:03.000Z", sessionID: "ses_1", hook: "messages.transform", turn: 1, beforeTokens: 20000, afterTotalTokens: 12000, budgetTokens: 16000, overBudget: false, boundary: false, prefixHash: "abc" },
    { ts: "2026-12-01T00:00:04.000Z", sessionID: "ses_1", hook: "messages.transform", turn: 2, beforeTokens: 30000, afterTotalTokens: 17000, budgetTokens: 16000, overBudget: true, boundary: true, prefixHash: "def" },
  ];
}

test("summarizeMetrics groups tool savings and budget turns", () => {
  const summary = summarizeMetrics(records(), { budgetTokens: 16000 });
  assert.equal(summary.tool.calls, 2);
  assert.equal(summary.tool.reduced, 1);
  assert.equal(summary.tool.saved, 800);
  assert.ok(summary.tool.savedPercent > 72 && summary.tool.savedPercent < 73);
  assert.equal(summary.budget.turns, 2);
  assert.equal(summary.budget.overBudget, 1);
  assert.equal(summary.budget.boundaries, 1);
  assert.equal(summary.budget.maxAfterTotal, 17000);
  assert.equal(summary.budget.headroom, -1000);
  assert.equal(summary.sessions.length, 1);
  assert.equal(summary.sessions[0].toolSaved, 800);
});

test("summarizeMetrics reads provider steps from a log", () => {
  const log = [
    JSON.stringify({ type: "step_finish", part: { tokens: { input: 100, output: 10, reasoning: 0, cache: { read: 0, write: 0 } } } }),
    JSON.stringify({ type: "step_finish", part: { tokens: { input: 200, output: 20, reasoning: 0, cache: { read: 0, write: 0 } } } }),
  ].join("\n");
  const summary = summarizeMetrics(records(), { logText: log, budgetTokens: 16000 });
  assert.equal(summary.steps.steps, 2);
  assert.equal(summary.steps.total, 330);
  assert.equal(summary.steps.context.p50, 100);
  assert.equal(summary.steps.context.p95, 200);
});

test("the optional OpenCode GUI command points at the dashboard", () => {
  const text = opencodeGuiCommand();
  assert.match(text, /slicex-gui\.mjs/);
  assert.match(text, /--detach/);
  assert.match(text, /read-only/i);
});

test("the dashboard serves a read-only summary and the page", async () => {
  const dir = mkdtempSync(join(tmpdir(), "slicex-gui-"));
  let running = null;
  try {
    mkdirSync(join(dir, ".slicex"), { recursive: true });
    writeFileSync(join(dir, ".slicex", "metrics.jsonl"), records().map((record) => JSON.stringify(record)).join("\n") + "\n");
    running = await createDashboardServer({ dir, port: 0 });
    const summaryResponse = await fetch(`${running.url}/api/summary`);
    assert.equal(summaryResponse.status, 200);
    const summary = await summaryResponse.json();
    assert.equal(summary.tool.saved, 800);
    assert.equal(summary.budget.overBudget, 1);
    assert.equal(summary.budgetRows.length, 2);
    const page = await fetch(running.url);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /slice-x dashboard/);
    assert.ok(readJsonl(join(dir, ".slicex", "metrics.jsonl")).length === 5);
  } finally {
    if (running) await running.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
