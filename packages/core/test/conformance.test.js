import test from "node:test";
import assert from "node:assert/strict";
import { assessCapabilities, CAPABILITY_LEVELS } from "../src/index.js";

test("no controls is level 0", () => {
  const result = assessCapabilities({});
  assert.equal(result.level, 0);
  assert.equal(result.label, CAPABILITY_LEVELS[0]);
});

test("result reduction alone is level 1 and names the missing surface", () => {
  const result = assessCapabilities({ resultReduction: true });
  assert.equal(result.level, 1);
  assert.ok(result.missing.includes("tool-surface"));
  assert.ok(result.missing.includes("router"));
  assert.ok(result.missing.includes("history"));
  assert.ok(result.missing.includes("cache"));
});

test("surface and router without history is level 2", () => {
  const result = assessCapabilities({
    resultReduction: true,
    toolSurface: true,
    router: true,
  });
  assert.equal(result.level, 2);
  assert.ok(result.missing.includes("history"));
  assert.ok(result.missing.includes("cache"));
  assert.equal(result.missing.includes("tool-surface"), false);
});

test("the full set is level 3", () => {
  const result = assessCapabilities({
    resultReduction: true,
    toolSurface: true,
    router: true,
    history: true,
    cache: true,
  });
  assert.equal(result.level, 3);
  assert.deepEqual(result.missing, []);
});

test("an incomplete higher level does not skip a lower one", () => {
  const result = assessCapabilities({ toolSurface: true, router: true });
  assert.equal(result.level, 0);
});
