import test from "node:test";
import assert from "node:assert/strict";
import { Ledger, Layers, estimateTokens } from "../src/index.js";

function seed(ledger) {
  ledger.append({ type: "user_turn", text: "Goal: fix ZEBRA42 in parser.ts", provenance: "user", trust: "user" });
  ledger.append({ type: "error", text: "E_TEST_FAIL parser returned undefined", resolved: false, provenance: "tool", trust: "untrusted_data" });
  ledger.append({ type: "decision", id: "d1", text: "Keep the ledger append-only", evidence: [1], provenance: "model", trust: "system" });
  ledger.append({ type: "tool_result", call: 2, preview: "noise ".repeat(1000), handle: "L4:1", provenance: "tool", trust: "untrusted_data", tokens: 1000 });
}

test("a checkpoint is a view: the ledger keeps every event", () => {
  const ledger = new Ledger();
  seed(ledger);
  const before = ledger.all().length;
  const layers = new Layers(ledger, { maxTokens: 300 });
  const ckpt = layers.checkpoint([1, 4], { stateSnapshot: { goal: "fix ZEBRA42" } });
  assert.equal(ledger.all().length, before);
  assert.equal(ckpt.range[0], 1);
  assert.equal(ckpt.range[1], 4);
  assert.ok(ckpt.tokens <= 300);
  assert.match(ckpt.summary, /ZEBRA42/);
  assert.match(ckpt.summary, /E_TEST_FAIL/);
});

test("a checkpoint never summarizes a previous checkpoint", () => {
  const ledger = new Ledger();
  seed(ledger);
  ledger.append({
    type: "checkpoint",
    id: "ckpt-old",
    range: [1, 3],
    text: "OLD-SUMMARY-MUST-NOT-APPEAR",
    provenance: "runtime",
    trust: "system",
  });
  const layers = new Layers(ledger, { maxTokens: 500 });
  const ckpt = layers.checkpoint([1, 5]);
  assert.equal(ckpt.summary.includes("OLD-SUMMARY-MUST-NOT-APPEAR"), false);
  assert.match(ckpt.summary, /ZEBRA42/);
});

test("latest returns the newest checkpoint and build returns a bounded representation", () => {
  const ledger = new Ledger();
  seed(ledger);
  const layers = new Layers(ledger, { maxTokens: 200 });
  const first = layers.checkpoint([1, 2]);
  const second = layers.checkpoint([3, 4]);
  assert.equal(layers.latest().id, second.id);
  assert.notEqual(first.id, second.id);
  const representation = layers.build("L2", [first.id]);
  assert.ok(representation.tokens <= 200);
  assert.ok(representation.text.length > 0);
});

test("checkpoint token estimate is bounded by the cap", () => {
  const ledger = new Ledger();
  for (let i = 0; i < 50; i += 1) {
    ledger.append({ type: "user_turn", text: `turn ${i} `.repeat(50), provenance: "user", trust: "user" });
  }
  const layers = new Layers(ledger, { maxTokens: 80 });
  const ckpt = layers.checkpoint([1, 50]);
  assert.ok(estimateTokens(ckpt.summary) <= 80);
});
