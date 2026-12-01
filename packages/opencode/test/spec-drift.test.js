import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { checkSpecDrift } from "../../../scripts/spec-drift.mjs";

test("the per-turn budget spec anchors resolve to code and tests", () => {
  const result = checkSpecDrift();
  assert.equal(result.ok, true, result.failures.join("\n"));
  assert.ok(result.count >= 15, `only ${result.count} anchors`);
  assert.ok(result.ids.includes("R1"));
  assert.ok(result.ids.includes("R15"));
});

test("the drift check fails when a symbol disappears", () => {
  const dir = mkdtempSync(join(tmpdir(), "slicex-drift-"));
  try {
    mkdirSync(join(dir, "docs", "spec"), { recursive: true });
    writeFileSync(
      join(dir, "docs", "spec", "per-turn-budget.spec.md"),
      [
        "```json spec-anchors",
        JSON.stringify({
          schemaVersion: 1,
          anchors: [
            {
              id: "R1",
              file: "packages/opencode/src/turn-budget.js",
              symbol: "export function renamedAway",
              test: "packages/opencode/test/turn-budget.test.js",
              testName: "caps the assembled view at the hard budget",
            },
          ],
        }),
        "```",
      ].join("\n"),
    );
    mkdirSync(join(dir, "packages", "opencode", "src"), { recursive: true });
    writeFileSync(join(dir, "packages", "opencode", "src", "turn-budget.js"), "export const TURN_BUDGET_SCHEMA_VERSION = 1;\n");
    mkdirSync(join(dir, "packages", "opencode", "test"), { recursive: true });
    writeFileSync(join(dir, "packages", "opencode", "test", "turn-budget.test.js"), "test('caps the assembled view at the hard budget', () => {});\n");
    const result = checkSpecDrift({ rootDir: dir });
    assert.equal(result.ok, false);
    assert.match(result.failures.join("\n"), /symbol not found/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the drift check fails when the schema version moves", () => {
  const dir = mkdtempSync(join(tmpdir(), "slicex-drift-"));
  try {
    mkdirSync(join(dir, "docs", "spec"), { recursive: true });
    writeFileSync(
      join(dir, "docs", "spec", "per-turn-budget.spec.md"),
      [
        "```json spec-anchors",
        JSON.stringify({ schemaVersion: 2, anchors: [] }),
        "```",
      ].join("\n"),
    );
    mkdirSync(join(dir, "packages", "opencode", "src"), { recursive: true });
    writeFileSync(join(dir, "packages", "opencode", "src", "turn-budget.js"), "export const TURN_BUDGET_SCHEMA_VERSION = 1;\n");
    const result = checkSpecDrift({ rootDir: dir });
    assert.equal(result.ok, false);
    assert.match(result.failures.join("\n"), /schemaVersion/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
