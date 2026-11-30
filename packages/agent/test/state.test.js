import test from "node:test";
import assert from "node:assert/strict";
import { createState, isTaskDone, recordChunk, renderPrompt, shouldStop } from "../src/state.js";

function chunk(overrides = {}) {
  return {
    toolCalls: [
      {
        tool: "read",
        input: { filePath: "packages/core/src/occupancy.ts" },
        output: "1: export function selectOccupancy() {}",
        status: "completed",
      },
    ],
    finalText: "NEXT: edit occupancy.ts",
    diff: "DIFF: +1 -1",
    ...overrides,
  };
}

test("state records actions, files, and the diff", () => {
  const state = createState({ task: "fix it", dir: "C:/repo" });
  recordChunk(state, chunk());
  assert.equal(state.chunk, 1);
  assert.ok(state.actions[0].startsWith("read"));
  assert.deepEqual([...state.files], ["packages/core/src/occupancy.ts"]);
  assert.match(state.diff, /\+1 -1/);
});

test("rendered prompt is self-contained and bounded", () => {
  const state = createState({ task: "fix occupancy", dir: "C:/repo" });
  recordChunk(state, chunk());
  const prompt = renderPrompt(state, { maxChars: 4000 });
  assert.match(prompt, /fix occupancy/);
  assert.match(prompt, /CURRENT DIFF/);
  assert.match(prompt, /LAST OBSERVATION/);
  assert.match(prompt, /TASK_DONE/);
  assert.ok(prompt.length <= 4000);
});

test("the lean prompt can omit duplicated rules and diff", () => {
  const state = createState({ task: "fix occupancy", dir: "C:/repo" });
  recordChunk(state, chunk());
  const prompt = renderPrompt(state, { rules: false, includeDiff: false });
  assert.match(prompt, /fix occupancy/);
  assert.match(prompt, /LAST OBSERVATION/);
  assert.doesNotMatch(prompt, /RULES:/);
  assert.doesNotMatch(prompt, /CURRENT DIFF/);
});

test("two empty chunks stop the loop", () => {
  const state = createState({ task: "x", dir: "C:/repo" });
  assert.equal(shouldStop(state, { maxChunks: 8 }), false);
  recordChunk(state, chunk({ toolCalls: [], finalText: "thinking" }));
  assert.equal(shouldStop(state, { maxChunks: 8 }), false);
  recordChunk(state, chunk({ toolCalls: [], finalText: "still thinking" }));
  assert.equal(shouldStop(state, { maxChunks: 8 }), true);
});

test("budget and done both stop", () => {
  const state = createState({ task: "x", dir: "C:/repo" });
  state.chunk = 8;
  assert.equal(shouldStop(state, { maxChunks: 8 }), true);
  const done = createState({ task: "x", dir: "C:/repo" });
  done.status = "done";
  assert.equal(shouldStop(done, { maxChunks: 8 }), true);
});

test("only a terminal marker counts as done", () => {
  assert.equal(isTaskDone("TASK_DONE"), true);
  assert.equal(isTaskDone("All green.\n\nTASK_DONE"), true);
  assert.equal(isTaskDone("Done."), true);
  assert.equal(isTaskDone("**TASK_DONE**"), true);
  assert.equal(isTaskDone("Applying the fix:TASK_DONE"), true);
  assert.equal(isTaskDone("Reply TASK_DONE once green."), false);
  assert.equal(isTaskDone("NEXT: run the tests, then DONE"), false);
  assert.equal(isTaskDone("I will reply DONE"), false);
  assert.equal(isTaskDone(""), false);
});
