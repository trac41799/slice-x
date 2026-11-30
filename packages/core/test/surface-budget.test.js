import test from "node:test";
import assert from "node:assert/strict";
import { ContextRouter, ToolSurface, estimateTokens } from "../src/index.js";

const EXECUTE_SCHEMA = {
  type: "object",
  properties: {
    code: { type: "string", description: "Code to run against the tool catalog." },
  },
  required: ["code"],
};

function measuredCatalog() {
  const surface = new ToolSurface({ maxEntries: 12, maxIndexTokens: 4000 });
  const summaries = [
    "shell command execution",
    "read a file",
    "find files by glob",
    "search file contents",
    "edit a file",
    "write a file",
    "delegate a subagent task",
    "fetch a URL",
    "write a todo list",
    "search the web",
    "load a skill",
    "ask the user a question",
  ];
  for (const [i, summary] of summaries.entries()) {
    surface.register({
      name: `tool_${i}`,
      summary,
      schema: {
        type: "object",
        properties: {
          a: { type: "string", description: "x".repeat(900) },
          b: { type: "string", description: "y".repeat(900) },
          c: { type: "number", description: "z".repeat(900) },
        },
      },
      handler: async () => i,
    });
  }
  return surface;
}

test("the pointer index plus execute schema is at most 1.5K tokens", () => {
  const surface = measuredCatalog();
  const index = surface.index();
  const executeTokens = estimateTokens(JSON.stringify(EXECUTE_SCHEMA));
  const combined = index.tokens + executeTokens;
  assert.ok(index.tokens <= 4000);
  assert.ok(combined <= 1500, `combined surface ${combined} > 1500`);
});

test("the old full-schema surface is much larger than the index", () => {
  const surface = measuredCatalog();
  const full = surface
    .index()
    .entries.map((entry) => JSON.stringify(surface.select(entry.name).schema))
    .join("\n");
  const index = surface.index();
  assert.ok(estimateTokens(full) > 10 * index.tokens);
});

test("the router plus one skill body stays below the old system prompt", () => {
  const router = new ContextRouter({ maxTokens: 2000 });
  for (let i = 0; i < 20; i += 1) {
    router.add({
      id: `skill_${i}`,
      trigger: [`topic_${i}`],
      path: `skills/topic_${i}.md`,
      summary: `when to use topic ${i}`,
      body: "z".repeat(4000),
    });
  }
  const rendered = router.render();
  const matched = router.match("topic_7");
  const loaded = router.load(matched[0].id);
  const combined = rendered.tokens + estimateTokens(loaded);
  assert.ok(rendered.tokens <= 2000);
  assert.ok(combined <= 4000, `router plus one body ${combined} > 4000`);
});
