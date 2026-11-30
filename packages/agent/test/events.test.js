import test from "node:test";
import assert from "node:assert/strict";
import { addChunkMetrics, emptyMetrics, parseChunk } from "../src/events.js";

const lines = [
  {
    type: "step_finish",
    part: {
      tokens: { input: 7000, output: 50, reasoning: 100, cache: { read: 0, write: 0 } },
      cost: 0.001,
    },
  },
  {
    type: "tool_use",
    part: {
      tool: "read",
      state: {
        status: "completed",
        input: { filePath: "a.ts" },
        output: "<content>\n1: hello\n</content>",
      },
    },
  },
  {
    type: "step_finish",
    part: {
      tokens: { input: 400, output: 30, reasoning: 0, cache: { read: 6900, write: 0 } },
      cost: 0.0002,
    },
  },
  { type: "text", part: { text: "NEXT: edit a.ts" } },
  { type: "error", error: { data: { message: "boom" } } },
];

test("parseChunk sums the same context metric as the real eval", () => {
  const parsed = parseChunk(lines.map((line) => JSON.stringify(line)).join("\n"));
  assert.equal(parsed.steps, 2);
  assert.equal(parsed.contextTokens, 7000 + 7300);
  assert.equal(parsed.tokens.cacheRead, 6900);
  assert.equal(parsed.toolCalls.length, 1);
  assert.equal(parsed.toolCalls[0].tool, "read");
  assert.match(parsed.finalText, /NEXT/);
  assert.deepEqual(parsed.errors, ["boom"]);
});

test("parseChunk tolerates partial and malformed output", () => {
  const parsed = parseChunk('not json\n{"type":"step_finish"}\n{"type":"tool_use","part":{"tool":"bash"}}');
  assert.equal(parsed.steps, 0);
  assert.equal(parsed.toolCalls.length, 1);
  assert.equal(parsed.toolCalls[0].tool, "bash");
});

test("addChunkMetrics accumulates every call", () => {
  const total = emptyMetrics();
  const parsed = parseChunk(lines.map((line) => JSON.stringify(line)).join("\n"));
  addChunkMetrics(total, parsed);
  addChunkMetrics(total, parsed);
  assert.equal(total.contextTokens, (7000 + 7300) * 2);
  assert.equal(total.toolCalls, 2);
  assert.equal(total.steps, 4);
});
