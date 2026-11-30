import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DEFAULT_POLICY, SliceXRuntime } from "@slice-x/runtime";

function makeRuntime(extra = {}) {
  return new SliceXRuntime({
    policy: DEFAULT_POLICY,
    model: "test/model",
    windowTokens: 200000,
    ...extra,
  });
}

function seed(runtime) {
  runtime.observe({
    type: "user_turn",
    text: "Goal: fix ZEBRA42 in parser.ts\nAcceptance: node --test passes",
    provenance: "user",
    trust: "user",
  });
  runtime.observe({
    type: "tool_result",
    call: 1,
    preview: "E_TEST_FAIL parser returned undefined",
    handle: "L4:1",
    provenance: "tool",
    trust: "untrusted_data",
    tokens: 12000,
  });
}

test("below soft pressure keeps the plan and writes a manifest", () => {
  const runtime = makeRuntime();
  seed(runtime);
  const plan = runtime.planTurn({ turn: 1, atBoundary: true, usedTokens: 30000 });
  assert.equal(plan.decision.action, "keep");
  assert.equal(plan.checkpoint, null);
  assert.equal(plan.manifest.turn, 1);
  assert.ok(plan.manifest.included.some((i) => i.id === "L1:state"));
});

test("hard pressure writes one checkpoint and keeps the ledger intact", () => {
  const runtime = makeRuntime();
  seed(runtime);
  for (let i = 0; i < 10; i += 1) {
    runtime.observe({ type: "model_turn", text: `work ${i}`, provenance: "model", trust: "system" });
  }
  const before = runtime.ledger.all().length;
  const plan = runtime.planTurn({ turn: 2, atBoundary: true, usedTokens: 110000 });
  assert.equal(plan.decision.action, "checkpoint");
  assert.ok(plan.checkpoint);
  assert.equal(runtime.ledger.all().length, before + 1);
  assert.ok(runtime.ledger.all().some((e) => e.type === "checkpoint"));
});

test("a second plan at the same pressure does not stack a checkpoint", () => {
  const runtime = makeRuntime();
  seed(runtime);
  for (let i = 0; i < 10; i += 1) {
    runtime.observe({ type: "model_turn", text: `work ${i}`, provenance: "model", trust: "system" });
  }
  runtime.planTurn({ turn: 1, atBoundary: true, usedTokens: 110000 });
  const checkpoints = runtime.ledger.all().filter((e) => e.type === "checkpoint").length;
  runtime.planTurn({ turn: 2, atBoundary: true, usedTokens: 110000 });
  assert.equal(runtime.ledger.all().filter((e) => e.type === "checkpoint").length, checkpoints);
});

test("the cache prefix is stable until a checkpoint invalidates it", () => {
  const runtime = makeRuntime();
  seed(runtime);
  const first = runtime.planTurn({ turn: 1, atBoundary: true, usedTokens: 30000 });
  const second = runtime.planTurn({ turn: 2, atBoundary: true, usedTokens: 32000 });
  assert.equal(first.manifest.cachePrefixHash, second.manifest.cachePrefixHash);
  for (let i = 0; i < 10; i += 1) {
    runtime.observe({ type: "model_turn", text: `work ${i}`, provenance: "model", trust: "system" });
  }
  const third = runtime.planTurn({ turn: 3, atBoundary: true, usedTokens: 110000 });
  assert.notEqual(second.manifest.cachePrefixHash, third.manifest.cachePrefixHash);
});

test("a missing meter falls back to keep and explains why", () => {
  const runtime = new SliceXRuntime({ policy: DEFAULT_POLICY, model: "m", windowTokens: 0 });
  seed(runtime);
  const plan = runtime.planTurn({ turn: 1, atBoundary: true });
  assert.equal(plan.decision.action, "keep");
  assert.equal(plan.decision.reason, "missing-meter");
  assert.ok(plan.manifest);
});

test("a scheduler exception degrades to static instead of failing the turn", () => {
  const runtime = makeRuntime({
    scheduler: {
      decide() {
        throw new Error("boom");
      },
    },
  });
  seed(runtime);
  const plan = runtime.planTurn({ turn: 1, atBoundary: true, usedTokens: 110000 });
  assert.equal(plan.decision.driver, "static");
  assert.match(plan.decision.reason, /fallback/);
  assert.ok(plan.manifest);
});

test("manifests and metrics are appended to disk when dataDir is set", () => {
  const dir = mkdtempSync(join(tmpdir(), "slicex-runtime-"));
  try {
    const runtime = makeRuntime({ dataDir: dir });
    seed(runtime);
    runtime.planTurn({ turn: 1, atBoundary: true, usedTokens: 30000 });
    const manifests = readFileSync(join(dir, "manifests.jsonl"), "utf8").trim().split(/\r?\n/);
    const metrics = readFileSync(join(dir, "metrics.jsonl"), "utf8").trim().split(/\r?\n/);
    assert.equal(manifests.length, 1);
    assert.equal(metrics.length, 1);
    const m = JSON.parse(metrics[0]);
    assert.ok("savedTokens" in m);
    assert.ok("occupancyBefore" in m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("baseline-adjusted occupancy ignores the fixed system and tool overhead", () => {
  const runtime = makeRuntime();
  seed(runtime);
  for (let i = 0; i < 10; i += 1) {
    runtime.observe({ type: "model_turn", text: `work ${i}`, provenance: "model", trust: "system" });
  }
  const raw = runtime.planTurn({ turn: 1, usedTokens: 65000, atBoundary: true });
  assert.equal(raw.decision.action, "tighten");
  const adjusted = runtime.planTurn({
    turn: 2,
    usedTokens: 65000,
    baselineTokens: 51000,
    atBoundary: true,
  });
  assert.equal(adjusted.decision.action, "keep");
  assert.equal(adjusted.metrics.occupancyBefore < 0.3, true);
  assert.equal(adjusted.metrics.baselineTokens, 51000);
});

test("the session report aggregates the turn stream", () => {
  const runtime = makeRuntime();
  seed(runtime);
  for (let i = 0; i < 10; i += 1) {
    runtime.observe({ type: "model_turn", text: `work ${i}`, provenance: "model", trust: "system" });
  }
  runtime.planTurn({ turn: 1, atBoundary: true, usedTokens: 30000 });
  runtime.planTurn({ turn: 2, atBoundary: true, usedTokens: 110000 });
  const report = runtime.sessionReport();
  assert.equal(report.turns, 2);
  assert.ok(report.checkpoints >= 1);
  assert.ok(report.promptTokens > 0);
});
