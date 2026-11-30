import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { reduceResponse } from "../hook.mjs";

const hook = fileURLToPath(new URL("../hook.mjs", import.meta.url));
const dir = () => mkdtempSync(join(tmpdir(), "slicex-claude-"));

test("object responses keep their shape and shorten only long strings", () => {
  const cwd = dir();
  const payload = { stdout: "x".repeat(20000), stderr: "kept", interrupted: false };
  const result = reduceResponse(payload, { maxTokens: 1000, tool: "Bash", call: "t1", cwd });
  assert.equal(result.reduced, true);
  assert.equal(result.value.interrupted, false);
  assert.equal(result.value.stderr, "kept");
  assert.ok(result.value.stdout.length < payload.stdout.length);
  assert.match(result.value.stdout, /slice-x truncated/);
  assert.ok(existsSync(result.artifactPath));
});

test("string responses become a header plus a preview", () => {
  const cwd = dir();
  const result = reduceResponse("y".repeat(20000), { maxTokens: 800, tool: "Read", call: "t2", cwd });
  assert.equal(result.reduced, true);
  assert.match(result.value, /Read result reduced/);
  assert.ok(result.value.includes(result.artifactPath));
});

test("small responses are left untouched", () => {
  const result = reduceResponse({ stdout: "ok" }, { maxTokens: 4000, tool: "Bash", call: "t3", cwd: dir() });
  assert.equal(result, null);
});

test("the hook emits updatedToolOutput and records metrics", () => {
  const cwd = dir();
  const input = {
    hook_event_name: "PostToolUse",
    session_id: "s1",
    cwd,
    tool_name: "Bash",
    tool_use_id: "call_1",
    tool_response: { stdout: "z".repeat(24000), stderr: "", interrupted: false },
  };
  const run = spawnSync(process.execPath, [hook], {
    input: JSON.stringify(input),
    encoding: "utf8",
    cwd,
  });
  assert.equal(run.status, 0, run.stderr);
  const output = JSON.parse(run.stdout);
  assert.equal(output.hookSpecificOutput.hookEventName, "PostToolUse");
  assert.equal(output.hookSpecificOutput.updatedToolOutput.interrupted, false);
  assert.ok(output.hookSpecificOutput.updatedToolOutput.stdout.length < 24000);
  const metrics = readFileSync(join(cwd, ".slicex", "metrics.jsonl"), "utf8").trim().split("\n");
  const entry = JSON.parse(metrics.at(-1));
  assert.equal(entry.tool, "claude:Bash");
  assert.ok(entry.saved > 0);
});

test("a non-PostToolUse event produces no output", () => {
  const run = spawnSync(process.execPath, [hook], {
    input: JSON.stringify({ hook_event_name: "PreToolUse", tool_name: "Bash" }),
    encoding: "utf8",
  });
  assert.equal(run.status, 0);
  assert.equal(run.stdout, "");
});
