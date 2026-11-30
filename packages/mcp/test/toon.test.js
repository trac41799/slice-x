import test from "node:test";
import assert from "node:assert/strict";
import { decode } from "@toon-format/toon";
import { encodeForModel, parseJsonText } from "../src/toon.js";

const rows = Array.from({ length: 50 }, (_, index) => ({
  id: index,
  name: `user-${index}`,
  active: index % 2 === 0,
  score: index * 1.5,
}));

test("uniform JSON arrays encode smaller and round-trip", () => {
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

test("non-JSON text and toon:false return null", () => {
  assert.equal(encodeForModel({ text: "plain shell output" }), null);
  assert.equal(encodeForModel({ text: JSON.stringify({ rows }) , toon: false }), null);
  assert.equal(parseJsonText("plain"), null);
});
