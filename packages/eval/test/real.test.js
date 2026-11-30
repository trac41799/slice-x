import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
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

test("a real task is mutated to the buggy behavior", async () => {
  const root = mkdtempSync(join(tmpdir(), "slicex-real-"));
  try {
    const prepared = prepareRealTask({
      root,
      taskId: "occupancy-zero",
      arm: "bare",
      baseRepo: fakeRepo(root),
    });
    const source = readFileSync(join(prepared.dir, "packages/core/src/occupancy.ts"), "utf8");
    assert.ok(source.includes("input.providerTokens >= 0"));
    const module = await import(
      pathToFileURL(join(prepared.dir, "packages/core/src/occupancy.ts")).href + `?v=${Date.now()}`
    );
    const sample = module.selectOccupancy({
      providerTokens: 0,
      surfaceTokens: 42000,
      capacityTokens: 100000,
    });
    assert.equal(sample.source, "provider");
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
  });
  const good = summarizeReal([result("bare", true), result("plugin", true)]);
  assert.equal(good.zeroDegradation, true);
  const bad = summarizeReal([result("bare", true), result("plugin", false)]);
  assert.equal(bad.zeroDegradation, false);
  assert.equal(bad.degraded, 1);
  const bothFail = summarizeReal([result("bare", false), result("plugin", false)]);
  assert.equal(bothFail.zeroDegradation, true);
});
