import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { ExecutionEnvelope, estimateTokens } from "../src/index.js";

test("an oversized result is reduced to a handle and preview", () => {
  const dir = mkdtempSync(join(tmpdir(), "slicex-exec-"));
  try {
    const envelope = new ExecutionEnvelope({ maxTokens: 100, artifactDir: dir });
    const output = "line\n".repeat(4000);
    const result = envelope.reduce({ output, tool: "shell", call: 3 });
    assert.ok(result.truncated);
    assert.ok(estimateTokens(result.inline) <= 100);
    assert.match(result.inline, /L4:/);
    assert.ok(result.handle.startsWith("L4:"));
    assert.equal(readFileSync(result.artifactPath, "utf8"), output);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a small result passes through unchanged", () => {
  const dir = mkdtempSync(join(tmpdir(), "slicex-exec-"));
  try {
    const envelope = new ExecutionEnvelope({ maxTokens: 100, artifactDir: dir });
    const result = envelope.reduce({ output: "ok", tool: "shell", call: 1 });
    assert.equal(result.truncated, false);
    assert.equal(result.inline, "ok");
    assert.equal(result.handle, null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the envelope budget is shared across output and logs", () => {
  const dir = mkdtempSync(join(tmpdir(), "slicex-exec-"));
  try {
    const envelope = new ExecutionEnvelope({ maxTokens: 50, artifactDir: dir });
    const result = envelope.reduce({
      output: "a".repeat(400),
      logs: "b".repeat(400),
      tool: "shell",
      call: 2,
    });
    assert.ok(estimateTokens(result.inline) <= 50);
    assert.ok(result.bytes > 800);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
