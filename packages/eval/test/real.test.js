import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { prepareRealTask } from "../src/real-fixtures.js";
import { summarizeReal } from "../src/real-runner.js";

function fakeRepo(root) {
  const dir = join(root, "repo");
  mkdirSync(join(dir, "packages/core/src"), { recursive: true });
  writeFileSync(
    join(dir, "packages/core/src/occupancy.ts"),
    [
      "export function selectOccupancy(input: any) {",
      "  return input.providerTokens > 0",
      '    ? { usedTokens: input.providerTokens, source: "provider" }',
      '    : { usedTokens: input.surfaceTokens, source: "surface" };',
      "}",
      "",
    ].join("\n"),
  );
  return dir;
}

test("a real task is mutated to the buggy behavior", () => {
  const root = mkdtempSync(join(tmpdir(), "slicex-real-"));
  try {
    const prepared = prepareRealTask({
      root,
      taskId: "occupancy-zero",
      arm: "bare",
      baseRepo: fakeRepo(root),
    });
    const source = readFileSync(join(prepared.dir, "packages/core/src/occupancy.ts"), "utf8");
    assert.match(source, /input\.providerTokens >= 0/);
    assert.doesNotMatch(source, /input\.providerTokens > 0/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a repeat starts from a clean copy, not the previous run", () => {  const root = mkdtempSync(join(tmpdir(), "slicex-real-"));
  try {
    const repo = fakeRepo(root);
    const first = prepareRealTask({
      root,
      taskId: "occupancy-zero",
      arm: "bare",
      baseRepo: repo,
    });
    writeFileSync(join(first.dir, "STRAY.txt"), "left by the agent");
    mkdirSync(join(first.dir, ".slicex"), { recursive: true });
    writeFileSync(join(first.dir, ".slicex", "metrics.jsonl"), "{}\n");

    const second = prepareRealTask({
      root,
      taskId: "occupancy-zero",
      arm: "bare",
      baseRepo: repo,
    });
    assert.notEqual(second.dir, first.dir);
    assert.equal(existsSync(join(second.dir, "STRAY.txt")), false);
    assert.equal(existsSync(join(second.dir, ".slicex", "metrics.jsonl")), false);
    const source = readFileSync(join(second.dir, "packages/core/src/occupancy.ts"), "utf8");
    assert.match(source, /input\.providerTokens >= 0/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("hidden test paths are unique per run", () => {
  const root = mkdtempSync(join(tmpdir(), "slicex-real-"));
  try {
    const repo = fakeRepo(root);
    const first = prepareRealTask({
      root,
      taskId: "occupancy-zero",
      arm: "l2",
      repeat: 1,
      baseRepo: repo,
    });
    const second = prepareRealTask({
      root,
      taskId: "occupancy-zero",
      arm: "l2",
      repeat: 1,
      baseRepo: repo,
    });
    assert.notEqual(first.dir, second.dir);
    assert.notEqual(first.hiddenPath, second.hiddenPath);
    const firstName = first.dir.split(/[\\/]/).pop();
    const secondName = second.dir.split(/[\\/]/).pop();
    const firstText = readFileSync(first.hiddenPath, "utf8");
    assert.match(firstText, new RegExp(firstName));
    assert.doesNotMatch(firstText, new RegExp(secondName));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("zero degradation requires the plugin never to fail where bare passes", () => {
  const result = (arm, accepted, task = "a", repeat = 1) => ({
    task,
    arm,
    repeat,
    accepted,
    publicOk: accepted,
    hiddenOk: accepted,
    testsUnchanged: true,
    contextTokens: 100,
    outputTokens: 10,
    cost: 0.01,
    steps: 2,
    toolCalls: 2,
    reducedCalls: 0,
    observedToolCalls: 2,
    savedTokens: 0,
  });
  const good = summarizeReal([result("bare", true), result("plugin", true)]);
  assert.equal(good.zeroDegradation, true);
  const bad = summarizeReal([result("bare", true), result("plugin", false)]);
  assert.equal(bad.zeroDegradation, false);
  assert.equal(bad.degraded, 1);
  const bothFail = summarizeReal([result("bare", false), result("plugin", false)]);
  assert.equal(bothFail.zeroDegradation, true);
});

test("the report attributes the delta to steps before tokens per step", () => {
  const result = (arm, steps, tokens, reducedCalls = 0) => ({
    task: "a",
    arm,
    repeat: 1,
    accepted: true,
    publicOk: true,
    hiddenOk: true,
    testsUnchanged: true,
    contextTokens: tokens,
    outputTokens: 0,
    cost: 0,
    steps,
    toolCalls: steps,
    reducedCalls,
    observedToolCalls: steps,
    savedTokens: reducedCalls * 500,
  });
  // Two extra steps at the bare per-step rate explain the whole delta.
  const stepDriven = summarizeReal([
    result("bare", 2, 2_000),
    result("plugin", 4, 4_000, 1),
  ]);
  assert.equal(stepDriven.decomposition.totalDelta, 2_000);
  assert.equal(stepDriven.decomposition.stepEffect, 2_000);
  assert.equal(stepDriven.decomposition.perStepEffect, 0);
  assert.equal(stepDriven.decomposition.stepShare, 1);
  assert.equal(stepDriven.decomposition.hitRate, 0.25);

  // Equal steps isolate the per-step effect.
  const perStep = summarizeReal([result("bare", 2, 2_000), result("plugin", 2, 1_800)]);
  assert.equal(perStep.decomposition.stepEffect, 0);
  assert.equal(perStep.decomposition.perStepEffect, -200);
});
