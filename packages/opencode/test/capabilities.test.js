import test from "node:test";
import assert from "node:assert/strict";
import { CAPABILITIES } from "../src/plugin.js";

test("the OpenCode adapter declares L1 and does not claim Code Mode", () => {
  assert.equal(CAPABILITIES.level, 1);
  assert.match(CAPABILITIES.label, /L1/);
  assert.ok(CAPABILITIES.missing.includes("tool-surface"));
  assert.ok(CAPABILITIES.missing.includes("router"));
  assert.ok(CAPABILITIES.missing.includes("history"));
  assert.ok(CAPABILITIES.missing.includes("cache"));
});
