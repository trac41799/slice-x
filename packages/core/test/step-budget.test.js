import test from "node:test";
import assert from "node:assert/strict";
import {
  ContextRouter,
  StateStore,
  ToolSurface,
  estimateTokens,
} from "../src/index.js";

const EXECUTE_SCHEMA = {
  type: "object",
  properties: { code: { type: "string", description: "Code to run against the tool catalog." } },
  required: ["code"],
};

test("an L2 step stays inside the 8K assembled prompt budget", () => {
  const surface = new ToolSurface({ maxIndexTokens: 1000, maxEntries: 16 });
  for (let i = 0; i < 16; i += 1) {
    surface.register({
      name: `tool_${i}`,
      summary: `tool ${i} does one thing`,
      schema: { type: "object", properties: { x: { type: "string" } } },
      handler: async () => i,
    });
  }
  const router = new ContextRouter({ maxTokens: 2000 });
  for (let i = 0; i < 20; i += 1) {
    router.add({
      id: `rule_${i}`,
      trigger: [`topic_${i}`],
      path: `rules/rule_${i}.md`,
      summary: `when to use topic ${i}`,
      body: "b".repeat(3000),
    });
  }
  const state = new StateStore();
  state.init({ goal: "fix the parser", acceptance: ["tests pass"] });
  state.patch({ constraints: [{ id: "c1", text: "must keep ZEBRA42" }] });

  const index = surface.index();
  const prefix = router.render();
  const stateText = state.toText();
  const preview = "r".repeat(2000);
  const total =
    index.tokens +
    estimateTokens(JSON.stringify(EXECUTE_SCHEMA)) +
    prefix.tokens +
    estimateTokens(stateText) +
    estimateTokens(preview);
  assert.ok(index.tokens <= 1000);
  assert.ok(prefix.tokens <= 2000);
  assert.ok(total <= 8000, `assembled step ${total} > 8000`);
  assert.equal(prefix.text.includes("bbbb"), false);
});
