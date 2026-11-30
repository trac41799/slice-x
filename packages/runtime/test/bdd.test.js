import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  Budget,
  DEFAULT_POLICY,
  ExecutionEnvelope,
  Ledger,
  StateStore,
  anchorRetentionScore,
  evidence,
  extractAnchors,
} from "@slice-x/core";
import { SliceXRuntime } from "@slice-x/runtime";

const event = (text, extra = {}) => ({
  type: "user_turn",
  text,
  provenance: "user",
  trust: "user",
  ...extra,
});

test("Feature: Lossless ledger — a checkpoint never removes a ledger event", () => {
  const ledger = new Ledger();
  for (let i = 0; i < 40; i += 1) ledger.append(event(`turn ${i}`));
  const runtime = new SliceXRuntime({ policy: DEFAULT_POLICY, windowTokens: 200000, ledger });
  const before = ledger.all().length;
  runtime.planTurn({ turn: 1, usedTokens: 110000, atBoundary: true });
  assert.ok(ledger.all().length >= before);
  assert.ok(ledger.all().filter((e) => e.type === "checkpoint").length === 1);
  assert.equal(ledger.slice({ from: 1, to: 40 }).length, 40);
});

test("Feature: Lossless ledger — an evicted event is recoverable by handle", () => {
  const ledger = new Ledger();
  ledger.append(event("constraint ZEBRA42 must survive"));
  ledger.append({
    type: "tool_result",
    call: 2,
    preview: "evicted bytes",
    handle: "L4:7",
    provenance: "tool",
    trust: "untrusted_data",
    tokens: 9000,
  });
  const hits = evidence.recall(ledger, "ZEBRA42", 3);
  assert.equal(hits[0].text.includes("ZEBRA42"), true);
});

test("Feature: Bounded state — constraints and acceptance survive pressure", () => {
  const state = new StateStore({ maxTokens: 900, spillAt: 400 });
  state.init({ goal: "g", acceptance: ["a1", "a2"] });
  state.patch({ constraints: [{ id: "c1", text: "must keep ZEBRA42" }] });
  for (let i = 0; i < 50; i += 1) {
    state.patch({ decisions: [...state.get().decisions, { id: `d${i}`, what: "x".repeat(80), why: "y" }] });
  }
  state.spill();
  assert.equal(state.get().constraints[0].text, "must keep ZEBRA42");
  assert.deepEqual(state.get().acceptance, ["a1", "a2"]);
});

test("Feature: Bounded state — the task is restorable without the transcript", () => {
  const ledger = new Ledger();
  ledger.append(event("Goal: ship the parser fix\nAcceptance: tests pass"));
  const state = new StateStore();
  state.observe(ledger.all()[0]);
  const text = state.toText() + evidence.recall(ledger, "parser", 1)[0].text;
  assert.match(text, /ship the parser fix/);
  assert.match(text, /tests pass/);
});

test("Feature: Injection budget — every candidate is accounted for", () => {
  const budget = new Budget(DEFAULT_POLICY, { windowTokens: 200000 });
  const candidates = Array.from({ length: 12 }, (_, i) => ({
    id: `c${i}`,
    tokens: 5000,
    bucket: i % 3 === 0 ? "pinned" : i % 3 === 1 ? "recent" : "jit",
    kind: "text",
    reason: "test",
  }));
  const result = budget.admit(candidates, { usableTokens: 140000 });
  const seen = [...result.selected, ...result.excluded].map((c) => c.id).sort();
  assert.deepEqual(seen, candidates.map((c) => c.id).sort());
});

test("Feature: Injection budget — a protected item is admitted over the cap", () => {
  const budget = new Budget(DEFAULT_POLICY, { windowTokens: 200000 });
  const result = budget.admit(
    [{ id: "L1", tokens: 40000, bucket: "pinned", kind: "state", protected: true, reason: "always" }],
    { usableTokens: 140000 },
  );
  assert.ok(result.selected.some((c) => c.id === "L1"));
  assert.equal(result.overBudget, true);
});

test("Feature: Injection budget — a large tool result is reduced at the boundary", () => {
  const dir = mkdtempSync(join(tmpdir(), "slicex-bdd-"));
  try {
    const envelope = new ExecutionEnvelope({ maxTokens: 4000, artifactDir: dir });
    const result = envelope.reduce({ output: "x".repeat(80000), tool: "shell", call: 1 });
    assert.ok(result.truncated);
    assert.ok(result.inline.length < 20000);
    assert.ok(result.handle.startsWith("L4:"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Feature: Graduated compaction — below soft pressure does not checkpoint", () => {
  const runtime = new SliceXRuntime({ policy: DEFAULT_POLICY, windowTokens: 200000 });
  runtime.observe(event("Goal: g\nAcceptance: a"));
  const plan = runtime.planTurn({ turn: 1, usedTokens: 30000, atBoundary: true });
  assert.equal(plan.decision.action, "keep");
  assert.equal(plan.checkpoint, null);
});

test("Feature: Graduated compaction — hard pressure checkpoints once", () => {
  const runtime = new SliceXRuntime({ policy: DEFAULT_POLICY, windowTokens: 200000 });
  runtime.observe(event("Goal: g\nAcceptance: a"));
  for (let i = 0; i < 12; i += 1) runtime.observe(event(`turn ${i}`));
  runtime.planTurn({ turn: 1, usedTokens: 110000, atBoundary: true });
  runtime.planTurn({ turn: 2, usedTokens: 110000, atBoundary: true });
  assert.equal(runtime.ledger.all().filter((e) => e.type === "checkpoint").length, 1);
});

test("Feature: Graduated compaction — the cache prefix is stable and a checkpoint invalidates it", () => {
  const runtime = new SliceXRuntime({ policy: DEFAULT_POLICY, windowTokens: 200000 });
  runtime.observe(event("Goal: g\nAcceptance: a"));
  for (let i = 0; i < 12; i += 1) runtime.observe(event(`turn ${i}`));
  const a = runtime.planTurn({ turn: 1, usedTokens: 30000 });
  const b = runtime.planTurn({ turn: 2, usedTokens: 30000 });
  assert.equal(a.manifest.cachePrefixHash, b.manifest.cachePrefixHash);
  const c = runtime.planTurn({ turn: 3, usedTokens: 110000 });
  assert.notEqual(b.manifest.cachePrefixHash, c.manifest.cachePrefixHash);
});

test("Feature: Evidence — a missing acceptance criterion is a gap", () => {
  const gaps = evidence.sufficient("goal only", {
    goal: "g",
    constraints: [],
    acceptance: ["tests pass"],
    plan: [],
    nextAction: "x",
  });
  assert.ok(gaps.some((g) => g.includes("tests pass")));
});

test("Feature: Evidence — anchor retention counts paths and errors", () => {
  const anchors = extractAnchors("parser.ts E_TEST_FAIL");
  assert.equal(anchorRetentionScore("parser.ts E_TEST_FAIL", anchors), 1);
  assert.ok(anchorRetentionScore("parser.ts", anchors) < 1);
});
