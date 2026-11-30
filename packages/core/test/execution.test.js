import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { ExecutionEnvelope, estimateTokens, previewText } from "../src/index.js";

test("an oversized result is reduced to a handle, path, and preview", () => {
  const dir = mkdtempSync(join(tmpdir(), "slicex-exec-"));
  try {
    const envelope = new ExecutionEnvelope({ maxTokens: 100, artifactDir: dir });
    const output = "line\n".repeat(4000);
    const result = envelope.reduce({ output, tool: "shell", call: 3 });
    assert.ok(result.truncated);
    assert.ok(estimateTokens(result.inline) <= 100);
    assert.match(result.inline, /L4:/);
    assert.ok(result.handle.startsWith("L4:"));
    assert.ok(result.inline.includes(result.artifactPath));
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
    const envelope = new ExecutionEnvelope({ maxTokens: 80, artifactDir: dir });
    const result = envelope.reduce({
      output: "a".repeat(400),
      logs: "b".repeat(400),
      tool: "shell",
      call: 2,
    });
    assert.ok(estimateTokens(result.inline) <= 80);
    assert.ok(result.bytes > 800);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the preview keeps both the head and the tail", () => {
  const text = `HEAD\n${"x".repeat(4000)}\nTAIL`;
  const preview = previewText(text, 100);
  assert.ok(estimateTokens(preview) <= 100);
  assert.match(preview, /^HEAD/);
  assert.match(preview, /TAIL$/);
  assert.match(preview, /omitted/);
});

test("two calls with the same id do not overwrite each other", () => {
  const dir = mkdtempSync(join(tmpdir(), "slicex-exec-"));
  try {
    const envelope = new ExecutionEnvelope({ maxTokens: 20, artifactDir: dir });
    const first = envelope.reduce({ output: "a".repeat(400), tool: "shell", call: 7 });
    const second = envelope.reduce({ output: "b".repeat(400), tool: "shell", call: 7 });
    assert.notEqual(first.artifactPath, second.artifactPath);
    assert.equal(readFileSync(first.artifactPath, "utf8"), "a".repeat(400));
    assert.equal(readFileSync(second.artifactPath, "utf8"), "b".repeat(400));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("store writes an explicit artifact format", () => {
  const dir = mkdtempSync(join(tmpdir(), "slicex-exec-"));
  try {
    const envelope = new ExecutionEnvelope({ artifactDir: dir });
    const stored = envelope.store({ content: '{"ok":true}', tool: "mcp-browser", call: "c1", extension: "json" });
    assert.match(stored.artifactPath, /\.json$/);
    assert.ok(existsSync(stored.artifactPath));
    assert.equal(JSON.parse(readFileSync(stored.artifactPath, "utf8")).ok, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
