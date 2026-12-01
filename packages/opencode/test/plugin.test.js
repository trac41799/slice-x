import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SliceXPlugin } from "../src/plugin.js";

function temp() {
  return mkdtempSync(join(tmpdir(), "slicex-plugin-"));
}

test("SLICE_X_DISABLE returns no hooks", async () => {
  const previous = process.env.SLICE_X_DISABLE;
  process.env.SLICE_X_DISABLE = "1";
  try {
    const hooks = await SliceXPlugin({ directory: temp() });
    assert.deepEqual(hooks, {});
  } finally {
    if (previous === undefined) delete process.env.SLICE_X_DISABLE;
    else process.env.SLICE_X_DISABLE = previous;
  }
});

test("a second instance for the same directory is a no-op", async () => {
  const directory = temp();
  const first = await SliceXPlugin({ directory });
  const second = await SliceXPlugin({ directory });
  assert.notDeepEqual(first, {});
  assert.deepEqual(second, {});
  await first.dispose();
  const third = await SliceXPlugin({ directory });
  assert.notDeepEqual(third, {});
  await third.dispose();
});

test("a tool result is reduced once and the artifact is outside the repo", async () => {
  const directory = temp();
  const home = temp();
  const previous = process.env.SLICE_X_HOME;
  process.env.SLICE_X_HOME = home;
  try {
    const hooks = await SliceXPlugin({ directory });
    const output = { output: "x".repeat(20_000), metadata: {} };
    const input = { sessionID: "session-1", tool: "bash", callID: "call-1" };
    await hooks["tool.execute.after"](input, output);
    assert.match(output.output, /Full result:/);
    assert.ok(output.metadata.slicex.artifactPath.startsWith(home));
    const first = output.output;
    await hooks["tool.execute.after"](input, output);
    assert.equal(output.output, first);
    const metrics = readFileSync(join(home, "metrics.jsonl"), "utf8").trim().split("\n");
    assert.equal(metrics.length, 1);
    await hooks.dispose();
  } finally {
    if (previous === undefined) delete process.env.SLICE_X_HOME;
    else process.env.SLICE_X_HOME = previous;
  }
});

test("bounded read results are not sliced", async () => {
  const directory = temp();
  const home = temp();
  const previous = process.env.SLICE_X_HOME;
  process.env.SLICE_X_HOME = home;
  try {
    const hooks = await SliceXPlugin({ directory });
    const output = { output: "x".repeat(20_000), metadata: {} };
    await hooks["tool.execute.after"](
      { sessionID: "session-2", tool: "read", callID: "call-2" },
      output,
    );
    assert.equal(output.output.length, 20_000);
    assert.equal(existsSync(join(home, "metrics.jsonl")), false);
    await hooks.dispose();
  } finally {
    if (previous === undefined) delete process.env.SLICE_X_HOME;
    else process.env.SLICE_X_HOME = previous;
  }
});
