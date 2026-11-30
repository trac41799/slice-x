import test from "node:test";
import assert from "node:assert/strict";
import { Assembler } from "../src/index.js";

const item = (id, bucket, content, tokens, extra = {}) => ({
  id,
  bucket,
  content,
  tokens,
  kind: "text",
  reason: "test",
  ...extra,
});

const selected = [
  item("L1:state", "pinned", "GOAL: fix parser", 100, { protected: true }),
  item("L2:ckpt", "pinned", "CHECKPOINT: earlier work", 200),
  item("recent:1", "recent", "RECENT user: run tests", 50),
  item("jit:1", "jit", "FILE parser.ts: line 42", 30),
];

test("render returns a schema-shaped manifest with full accounting", () => {
  const assembler = new Assembler();
  const { prompt, manifest } = assembler.render({
    turn: 7,
    model: "test/model",
    usableTokens: 1000,
    selected,
    excluded: [{ id: "raw:1", tokens: 5000, reason: "evicted:raw_tool_output" }],
    checkpoint: "ckpt-1",
  });
  assert.equal(manifest.turn, 7);
  assert.equal(manifest.model, "test/model");
  assert.equal(manifest.usableTokens, 1000);
  assert.equal(manifest.checkpoint, "ckpt-1");
  assert.equal(manifest.included.length, 4);
  assert.equal(manifest.excluded.length, 1);
  assert.equal(manifest.buckets.pinned, 300);
  assert.equal(manifest.buckets.recent, 50);
  assert.equal(manifest.buckets.jit, 30);
  assert.equal(manifest.buckets.slack, 620);
  assert.match(prompt.text, /GOAL: fix parser/);
});

test("the prompt orders pinned before recent before jit", () => {
  const assembler = new Assembler();
  const { prompt } = assembler.render({
    turn: 1,
    model: "m",
    usableTokens: 1000,
    selected,
    excluded: [],
  });
  const order = prompt.segments.map((s) => s.bucket);
  assert.deepEqual(order, ["pinned", "pinned", "recent", "jit"]);
});

test("the cache prefix hash is stable for unchanged pinned content", () => {
  const assembler = new Assembler();
  const args = { turn: 1, model: "m", usableTokens: 1000, selected, excluded: [] };
  const first = assembler.render(args).manifest.cachePrefixHash;
  const second = assembler.render({ ...args, turn: 2 }).manifest.cachePrefixHash;
  assert.equal(first, second);
});

test("the cache prefix hash changes when pinned content changes", () => {
  const assembler = new Assembler();
  const base = { turn: 1, model: "m", usableTokens: 1000, excluded: [] };
  const first = assembler.render({ ...base, selected }).manifest.cachePrefixHash;
  const changed = selected.map((s) =>
    s.id === "L2:ckpt" ? { ...s, content: "CHECKPOINT: different" } : s,
  );
  const second = assembler.render({ ...base, selected: changed }).manifest.cachePrefixHash;
  assert.notEqual(first, second);
});

test("the manifest has no properties outside the schema", () => {
  const assembler = new Assembler();
  const { manifest } = assembler.render({
    turn: 1,
    model: "m",
    usableTokens: 1000,
    selected,
    excluded: [],
  });
  assert.deepEqual(Object.keys(manifest).sort(), [
    "buckets",
    "cachePrefixHash",
    "checkpoint",
    "excluded",
    "included",
    "model",
    "turn",
    "usableTokens",
  ]);
});
