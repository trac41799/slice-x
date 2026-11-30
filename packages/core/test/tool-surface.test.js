import test from "node:test";
import assert from "node:assert/strict";
import { ToolSurface } from "../src/index.js";

function catalog() {
  const tools = [];
  for (let i = 0; i < 13; i += 1) {
    tools.push({
      name: `tool_${i}`,
      summary: `does the ${i} thing`,
      schema: {
        type: "object",
        properties: {
          input: { type: "string", description: "x".repeat(200) },
          option: { type: "number", description: "y".repeat(200) },
        },
        required: ["input"],
      },
      handler: async () => `result ${i}`,
    });
  }
  return tools;
}

test("the pointer index carries names and summaries, not parameter schemas", () => {
  const surface = new ToolSurface();
  for (const tool of catalog()) surface.register(tool);
  const index = surface.index();
  assert.equal(index.entries.length, 13);
  for (const entry of index.entries) {
    assert.match(index.text, new RegExp(entry.name));
    assert.match(index.text, new RegExp(entry.summary));
  }
  assert.equal(index.text.includes('"properties"'), false);
  assert.equal(index.text.includes("parameters"), false);
  assert.equal(index.text.includes("required"), false);
  assert.ok(index.tokens <= 4000);
});

test("the full schema is returned only by select", () => {
  const surface = new ToolSurface();
  for (const tool of catalog()) surface.register(tool);
  const selected = surface.select("tool_3");
  assert.equal(selected.name, "tool_3");
  assert.equal(selected.schema.type, "object");
  assert.ok(selected.schema.properties.input);
  assert.equal(surface.select("missing"), null);
});

test("the index rejects too many entries", () => {
  const surface = new ToolSurface({ maxEntries: 2 });
  surface.register({ name: "a", summary: "a", schema: {}, handler: async () => 1 });
  surface.register({ name: "b", summary: "b", schema: {}, handler: async () => 2 });
  assert.throws(
    () => surface.register({ name: "c", summary: "c", schema: {}, handler: async () => 3 }),
    /maxEntries/,
  );
});

test("the index rejects an over-budget render", () => {
  const surface = new ToolSurface({ maxIndexTokens: 3 });
  surface.register({ name: "a", summary: "x".repeat(100), schema: {}, handler: async () => 1 });
  assert.throws(() => surface.index(), /index budget/);
});

test("duplicate names are rejected", () => {
  const surface = new ToolSurface();
  surface.register({ name: "a", summary: "a", schema: {}, handler: async () => 1 });
  assert.throws(
    () => surface.register({ name: "a", summary: "b", schema: {}, handler: async () => 2 }),
    /duplicate/,
  );
});

test("index and select do not leak the handler", () => {
  const surface = new ToolSurface();
  surface.register({ name: "a", summary: "a", schema: {}, handler: async () => 1 });
  assert.equal("handler" in surface.index().entries[0], false);
  assert.equal(typeof surface.select("a").handler, "function");
});
