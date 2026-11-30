import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { LEAN_TOOLS, leanConfig, writeConfigRoot } from "../src/config.js";

test("lean config has no MCP, plugins, or instructions", () => {
  const config = leanConfig({ model: "test/model", steps: 3 });
  assert.deepEqual(config.mcp, {});
  assert.deepEqual(config.plugin, []);
  assert.deepEqual(config.instructions, []);
  assert.equal(config.agent.slicex.steps, 3);
});

test("lean config disables the expensive default surface", () => {
  const config = leanConfig({ model: "test/model" });
  const tools = config.agent.slicex.tools;
  for (const key of ["skill", "task", "webfetch", "grep", "glob", "todowrite"]) {
    assert.equal(tools[key], false, `${key} must be off`);
  }
  for (const key of ["bash", "read", "write", "edit"]) {
    assert.equal(tools[key], true, `${key} must be on`);
  }
  assert.equal(LEAN_TOOLS.skill, false);
});

test("config root is a valid XDG opencode root", () => {
  const root = mkdtempSync(join(tmpdir(), "slicex-config-"));
  const xdg = writeConfigRoot(root, leanConfig({ model: "test/model" }));
  const path = join(xdg, "opencode", "opencode.json");
  assert.ok(existsSync(path));
  const parsed = JSON.parse(readFileSync(path, "utf8"));
  assert.equal(parsed.agent.slicex.model, "test/model");
});
