import test from "node:test";
import assert from "node:assert/strict";
import { Budget, DEFAULT_POLICY, DEFAULT_POLICY as policy } from "../src/index.js";

const candidate = (id, tokens, bucket, extra = {}) => ({
  id,
  tokens,
  bucket,
  kind: "text",
  reason: "test",
  content: id,
  ...extra,
});

test("effective caps follow min(fixed, ratio x usable)", () => {
  const budget = new Budget(policy, { windowTokens: 200000 });
  const limits = budget.limits();
  assert.equal(limits.usable, 140000);
  assert.equal(limits.buckets.pinned, 35000);
  assert.equal(limits.buckets.recent, 42000);
  assert.equal(limits.buckets.jit, 49000);
});

test("every candidate is accounted for in included or excluded", () => {
  const budget = new Budget(policy, { windowTokens: 200000 });
  const candidates = [
    candidate("L1:state", 5000, "pinned", { protected: true }),
    candidate("L2:ckpt", 8000, "pinned"),
    candidate("L3:index", 3000, "pinned"),
    candidate("recent:1", 20000, "recent"),
    candidate("recent:2", 20000, "recent"),
    candidate("jit:1", 25000, "jit"),
    candidate("jit:2", 25000, "jit"),
    candidate("jit:3", 10000, "jit"),
  ];
  const result = budget.admit(candidates, { usableTokens: 140000 });
  const seen = [...result.selected, ...result.excluded].map((c) => c.id).sort();
  assert.deepEqual(seen, candidates.map((c) => c.id).sort());
  assert.equal(result.usage.pinned, 16000);
  assert.ok(result.usage.jit <= 49000);
});

test("a protected item over its cap is still admitted and visible", () => {
  const budget = new Budget(policy, { windowTokens: 200000 });
  const result = budget.admit(
    [
      candidate("L1:state", 40000, "pinned", { protected: true }),
      candidate("recent:1", 1000, "recent"),
    ],
    { usableTokens: 140000 },
  );
  assert.ok(result.selected.some((c) => c.id === "L1:state"));
  assert.equal(result.usage.pinned, 40000);
  assert.equal(result.overBudget, true);
});

test("the eviction ladder drops raw tool output before low-score JIT", () => {
  const budget = new Budget(policy, { windowTokens: 200000 });
  const result = budget.admit(
    [
      candidate("raw:1", 60000, "jit", { kind: "raw_tool_output", score: 0.1 }),
      candidate("jit:good", 20000, "jit", { kind: "retrieved_chunk", score: 0.9 }),
      candidate("jit:weak", 20000, "jit", { kind: "retrieved_chunk", score: 0.2 }),
    ],
    { usableTokens: 140000 },
  );
  const excluded = result.excluded.map((c) => c.id);
  assert.ok(excluded.includes("raw:1"));
  assert.ok(result.selected.some((c) => c.id === "jit:good"));
});

test("slack is never filled and never negative", () => {
  const budget = new Budget(policy, { windowTokens: 200000 });
  const result = budget.admit([candidate("L1:state", 5000, "pinned", { protected: true })], {
    usableTokens: 140000,
  });
  assert.ok(result.usage.slack >= 0);
  assert.equal(result.usage.pinned + result.usage.recent + result.usage.jit + result.usage.slack, 140000);
});

test("the storm guard rejects a policy that would re-compact every turn", () => {
  const bad = JSON.parse(JSON.stringify(DEFAULT_POLICY));
  bad.budget.caps.l2CheckpointTokens = 40000;
  bad.budget.capRatios.l2Checkpoint = 1.0;
  bad.compaction.hardRatio = 0.65;
  assert.throws(() => new Budget(bad, { windowTokens: 65536 }), /compaction storm/);
});
