import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { CodeMode, CodeModeError, ToolSurface, estimateTokens } from "../src/index.js";

function surface() {
  const s = new ToolSurface();
  s.register({
    name: "big",
    summary: "returns a large payload",
    schema: {},
    handler: async () => "x".repeat(80000),
  });
  s.register({
    name: "small",
    summary: "returns a small value",
    schema: {},
    handler: async () => "ok",
  });
  s.register({
    name: "fail",
    summary: "throws",
    schema: {},
    handler: async () => {
      throw new Error("tool exploded");
    },
  });
  return s;
}

test("intermediate tool data stays out of the model-facing result", async () => {
  const dir = mkdtempSync(join(tmpdir(), "slicex-code-"));
  try {
    const mode = new CodeMode({ surface: surface(), maxResultTokens: 100, artifactDir: dir });
    const result = await mode.execute(
      "const a = await tools.big(); const b = await tools.big(); return `sizes ${a.length} ${b.length}`;",
    );
    assert.match(result.value, /sizes 80000 80000/);
    assert.ok(result.tokens <= 100);
    assert.equal(result.artifact, undefined);
    assert.equal(result.toolCalls, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a large final result becomes a handle and an artifact", async () => {
  const dir = mkdtempSync(join(tmpdir(), "slicex-code-"));
  try {
    const mode = new CodeMode({ surface: surface(), maxResultTokens: 100, artifactDir: dir });
    const result = await mode.execute("return await tools.big();");
    assert.ok(result.tokens <= 100);
    assert.ok(result.handle.startsWith("L4:"));
    assert.ok(result.artifact);
    assert.equal(readFileSync(result.artifact, "utf8").length, 80000);
    assert.ok(result.value.includes(result.handle));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a small final result passes through", async () => {
  const dir = mkdtempSync(join(tmpdir(), "slicex-code-"));
  try {
    const mode = new CodeMode({ surface: surface(), maxResultTokens: 100, artifactDir: dir });
    const result = await mode.execute("return await tools.small();");
    assert.equal(result.value, "ok");
    assert.equal(result.handle, undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a tool error is surfaced as a bounded execution error with an artifact", async () => {
  const dir = mkdtempSync(join(tmpdir(), "slicex-code-"));
  try {
    const mode = new CodeMode({ surface: surface(), maxResultTokens: 100, artifactDir: dir });
    await assert.rejects(
      () => mode.execute("return await tools.fail();"),
      (error) => {
        assert.equal(error instanceof CodeModeError, true);
        assert.match(error.message, /tool exploded/);
        assert.ok(error.tokens <= 100);
        assert.ok(error.artifact);
        assert.match(readFileSync(error.artifact, "utf8"), /tool exploded/);
        return true;
      },
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the final result budget is enforced", async () => {
  const dir = mkdtempSync(join(tmpdir(), "slicex-code-"));
  try {
    const mode = new CodeMode({ surface: surface(), maxResultTokens: 50, artifactDir: dir });
    const result = await mode.execute("return 'y'.repeat(5000);");
    assert.ok(estimateTokens(result.value) <= 50);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
