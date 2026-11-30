import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { writeTask, taskList } from "../src/fixtures.js";
import { parseRun, summarize, renderReport } from "../src/report.js";

const line = (type, part) => JSON.stringify({ type, part });

test("the fixture set has four tasks with needles", () => {
  const tasks = taskList();
  assert.equal(tasks.length, 4);
  for (const task of tasks) assert.ok(task.needle.length > 4);
});

test("a generated task is large enough to create context pressure", () => {
  const dir = mkdtempSync(join(tmpdir(), "slicex-fixture-"));
  try {
    writeTask(dir, "range");
    const spec = statSync(join(dir, "docs/spec.md")).size;
    const total = ["spec", "architecture", "operations", "history"]
      .map((name) => statSync(join(dir, `docs/${name}.md`)).size)
      .reduce((a, b) => a + b, 0);
    assert.ok(spec > 20000);
    assert.ok(total > 100000);
    assert.match(readFileSync(join(dir, "docs/spec.md"), "utf8"), /RANGE_INCLUSIVE_7/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("parseRun sums provider context tokens and output", () => {
  const stdout = [
    line("step_finish", { tokens: { input: 51000, output: 10, reasoning: 0, cache: { read: 1000, write: 0 } } }),
    line("tool_use", { tool: "read" }),
    line("step_finish", { tokens: { input: 200, output: 20, reasoning: 5, cache: { read: 52000, write: 0 } } }),
    JSON.stringify({ type: "text", part: { text: "DONE" } }),
  ].join("\n");
  const parsed = parseRun(stdout);
  assert.equal(parsed.contextTokens, 104200);
  assert.equal(parsed.inputTokens, 51200);
  assert.equal(parsed.cacheReadTokens, 53000);
  assert.equal(parsed.outputTokens, 30);
  assert.equal(parsed.reasoningTokens, 5);
  assert.equal(parsed.toolCalls, 1);
  assert.equal(parsed.steps, 2);
  assert.equal(parsed.finalText, "DONE");
  assert.equal(parsed.baselineTokens, 52000);
  assert.equal(parsed.fixedTokens, 104000);
  assert.equal(parsed.workingTokens, 200);
});

test("summarize reports acceptance and context per accepted task", () => {
  const results = [
    { task: "a", arm: "bare", accepted: true, contextTokens: 1000, outputTokens: 10, durationMs: 100, steps: 2, toolCalls: 1, needle: true },
    { task: "a", arm: "plugin", accepted: true, contextTokens: 700, outputTokens: 10, durationMs: 90, steps: 2, toolCalls: 1, needle: true },
    { task: "b", arm: "bare", accepted: false, contextTokens: 500, outputTokens: 5, durationMs: 50, steps: 1, toolCalls: 0, needle: false },
    { task: "b", arm: "plugin", accepted: true, contextTokens: 400, outputTokens: 5, durationMs: 60, steps: 1, toolCalls: 0, needle: true },
  ];
  const summary = summarize(results);
  assert.equal(summary.bare.tasks, 2);
  assert.equal(summary.bare.accepted, 1);
  assert.equal(summary.plugin.accepted, 2);
  assert.equal(summary.bare.contextTokens, 1500);
  assert.equal(summary.plugin.contextTokens, 1100);
  assert.equal(summary.contextReduction, (1500 - 1100) / 1500);
  assert.equal(summary.bare.workingTokens, 1500);
  assert.equal(summary.plugin.workingTokens, 1100);
  assert.equal(summary.nonInferior, true);
});

test("an L1 adapter report refuses the L2 Code Mode claim", () => {
  const text = renderReport({
    results: [
      { task: "a", arm: "bare", accepted: true, contextTokens: 1000, workingTokens: 100, fixedTokens: 900 },
      { task: "a", arm: "plugin", accepted: true, contextTokens: 700, workingTokens: 70, fixedTokens: 630 },
    ],
    model: "test/model",
    capabilities: { level: 1, label: "L1 — result reduction only", missing: ["tool-surface", "router"] },
  });
  assert.match(text, /Code Mode conformance: false/);
  assert.match(text, /No L2 total-token pass/);
});

test("the report states the decision, the totals, and the caveats", () => {
  const results = [
    { task: "a", arm: "bare", accepted: true, contextTokens: 1000, outputTokens: 10, durationMs: 100, steps: 2, toolCalls: 1, needle: true },
    { task: "a", arm: "plugin", accepted: true, contextTokens: 700, outputTokens: 10, durationMs: 90, steps: 2, toolCalls: 1, needle: true },
  ];
  const text = renderReport({ results, model: "test/model", generatedAt: "2026-11-30T00:00:00Z" });
  assert.match(text, /Pilot/);
  assert.match(text, /test\/model/);
  assert.match(text, /Context reduction/);
  assert.match(text, /working-set reduction/);
  assert.match(text, /directional/i);
  assert.match(text, /\| a \|/);
});
