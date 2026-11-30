import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DEFAULT_POLICY, estimateTokens } from "@slice-x/core";
import { reduceToolOutput, compactionContext } from "../src/reduce.js";

test("a large tool result is reduced at the source and kept in an artifact", () => {
  const dir = mkdtempSync(join(tmpdir(), "slicex-reduce-"));
  try {
    const raw = "line of output\n".repeat(4000);
    const result = reduceToolOutput({
      output: raw,
      tool: "read",
      callID: "call_1",
      maxTokens: 100,
      artifactDir: dir,
    });
    assert.equal(result.reduced, true);
    assert.ok(result.tokensAfter <= 100);
    assert.ok(result.tokensBefore > result.tokensAfter);
    assert.ok(result.text.includes("L4:"));
    assert.ok(result.artifactPath);
    assert.equal(readFileSync(result.artifactPath, "utf8"), raw);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a small tool result passes through unchanged", () => {
  const dir = mkdtempSync(join(tmpdir(), "slicex-reduce-"));
  try {
    const result = reduceToolOutput({
      output: "ok",
      tool: "bash",
      callID: "call_2",
      maxTokens: 100,
      artifactDir: dir,
    });
    assert.equal(result.reduced, false);
    assert.equal(result.text, "ok");
    assert.equal(result.artifactPath, null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the default result cap is the policy inline cap", () => {
  assert.equal(DEFAULT_POLICY.execution.resultTokensMax, 4000);
  const dir = mkdtempSync(join(tmpdir(), "slicex-reduce-"));
  try {
    const result = reduceToolOutput({
      output: "x".repeat(80000),
      tool: "read",
      callID: "call_3",
      artifactDir: dir,
    });
    assert.ok(estimateTokens(result.text) <= 4000);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the compaction contract preserves goal, constraints, acceptance, and errors", () => {
  const context = compactionContext(
    {
      goal: "fix the parser",
      constraints: [{ id: "c1", text: "must keep ZEBRA42" }],
      acceptance: ["node --test passes"],
      openErrors: [{ id: "E1", seq: 2, text: "E_TEST_FAIL" }],
      decisions: [{ id: "d1", what: "use JSONL", why: "auditable" }],
      plan: [],
      nextAction: "run tests",
    },
    { id: "ckpt-1", summary: "earlier work" },
  );
  const text = context.join("\n");
  assert.match(text, /preservation contract/i);
  assert.match(text, /ZEBRA42/);
  assert.match(text, /node --test passes/);
  assert.match(text, /E_TEST_FAIL/);
  assert.match(text, /user messages verbatim/i);
  assert.match(text, /earlier work/);
});
