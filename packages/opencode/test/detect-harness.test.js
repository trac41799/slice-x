import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { detectHarnesses, guiSuggestion } from "../../../scripts/detect-harness.mjs";

test("detects OpenCode from its config path and suggests the GUI", () => {
  const home = mkdtempSync(join(tmpdir(), "slicex-detect-"));
  try {
    mkdirSync(join(home, ".config", "opencode"), { recursive: true });
    const detected = detectHarnesses({ home, env: {}, which: () => false });
    const opencode = detected.find((item) => item.id === "opencode");
    assert.equal(opencode.detected, true);
    assert.equal(opencode.gui, true);
    assert.ok(opencode.evidence.some((line) => line.includes(".config/opencode")));
    const suggestion = guiSuggestion(detected, { repoRoot: "C:/slice-x" });
    assert.equal(suggestion.kind, "gui");
    assert.match(suggestion.message, /slicex-gui\.mjs/);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("detects a CLI-only harness and falls back to terminal stats", () => {
  const home = mkdtempSync(join(tmpdir(), "slicex-detect-"));
  try {
    mkdirSync(join(home, ".claude"), { recursive: true });
    const detected = detectHarnesses({ home, env: {}, which: () => false });
    const claude = detected.find((item) => item.id === "claude");
    assert.equal(claude.detected, true);
    assert.equal(claude.gui, false);
    const suggestion = guiSuggestion(detected, { repoRoot: "C:/slice-x" });
    assert.equal(suggestion.kind, "cli");
    assert.match(suggestion.message, /session-stats\.mjs/);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("detects a command on PATH and reports the GUI capability", () => {
  const detected = detectHarnesses({
    home: "/nonexistent",
    env: {},
    which: (command) => command === "opencode" || command === "antigravity",
  });
  assert.deepEqual(
    detected.filter((item) => item.detected).map((item) => item.id).sort(),
    ["antigravity", "opencode"],
  );
  const suggestion = guiSuggestion(detected, { repoRoot: "C:/slice-x" });
  assert.equal(suggestion.kind, "gui");
  assert.deepEqual(suggestion.harnesses.sort(), ["antigravity", "opencode"]);
});

test("reports no harness when nothing is detected", () => {
  const detected = detectHarnesses({ home: "/nonexistent", env: {}, which: () => false });
  const suggestion = guiSuggestion(detected, { repoRoot: "C:/slice-x" });
  assert.equal(suggestion.kind, "none");
});
