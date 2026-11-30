import test from "node:test";
import assert from "node:assert/strict";
import { decode } from "@toon-format/toon";
import { encodeForModel, isUniformTable, parseJsonText } from "../src/toon.js";

const rows = Array.from({ length: 50 }, (_, index) => ({
  id: index,
  name: `user-${index}`,
  active: index % 2 === 0,
  score: index * 1.5,
}));

const schemas = {
  tools: Array.from({ length: 20 }, (_, index) => ({
    name: `tool_${index}`,
    description: `Does operation ${index}`,
    inputSchema: {
      type: "object",
      properties: { path: { type: "string" } },
      required: ["path"],
    },
  })),
};

test("uniform flat tables are eligible; schemas, primitives, and prose are not", () => {
  assert.equal(isUniformTable({ rows, total: rows.length }), true);
  assert.equal(isUniformTable(rows), true);
  assert.equal(isUniformTable(schemas), false);
  assert.equal(isUniformTable({ ids: Array.from({ length: 200 }, (_, index) => index) }), false);
  assert.equal(isUniformTable({ title: "Report", body: "prose" }), false);
});

test("uniform JSON tables encode smaller and round-trip", () => {
  const value = { rows, total: rows.length };
  const candidate = encodeForModel({ text: JSON.stringify(value, null, 2) });
  assert.ok(candidate);
  assert.ok(candidate.after < candidate.before);
  assert.deepEqual(decode(candidate.encoded), value);
});

test("structuredContent is used when the text is a large non-JSON rendering", () => {
  const value = { rows, total: rows.length };
  const candidate = encodeForModel({ text: "rendered row\n".repeat(1000), structured: value });
  assert.ok(candidate);
  assert.deepEqual(decode(candidate.encoded), value);
});

test("nested tool schemas are rejected by the default table gate", () => {
  assert.equal(encodeForModel({ text: JSON.stringify(schemas) }), null);
});

test("primitives are rejected by the default table gate even when smaller", () => {
  const value = {
    ids: Array.from({ length: 200 }, (_, index) => index),
    tags: Array.from({ length: 30 }, (_, index) => `tag-${index}`),
  };
  assert.equal(encodeForModel({ text: JSON.stringify(value) }), null);
  assert.ok(encodeForModel({ text: JSON.stringify(value), toon: "auto" }));
});

test("non-JSON text, invalid modes, and toon:false return null", () => {
  assert.equal(encodeForModel({ text: "plain shell output" }), null);
  assert.equal(encodeForModel({ text: JSON.stringify({ rows }), toon: false }), null);
  assert.equal(encodeForModel({ text: JSON.stringify({ rows }), toon: "nope" }), null);
  assert.equal(parseJsonText("plain"), null);
});
