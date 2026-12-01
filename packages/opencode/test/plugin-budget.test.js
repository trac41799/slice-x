import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { SliceXPlugin } from "../src/plugin.js";

function text(value) {
  return { type: "text", text: value };
}

function message(id, role, parts) {
  return {
    info: {
      id,
      sessionID: "ses_plugin",
      role,
      time: { created: 1 },
      ...(role === "assistant"
        ? {
            parentID: "msg_parent",
            modelID: "m",
            providerID: "p",
            mode: "build",
            path: { cwd: ".", root: "." },
            cost: 0,
            tokens: { input: 1000, output: 10, reasoning: 0, cache: { read: 0, write: 0 } },
          }
        : { agent: "build", model: { providerID: "p", modelID: "m" } }),
    },
    parts: parts.map((part, index) => ({
      id: `${id}_p${index}`,
      sessionID: "ses_plugin",
      messageID: id,
      ...part,
    })),
  };
}

function conversation() {
  const messages = [message("m0", "user", [text("Task: fix the gate. Never edit the test.")])];
  for (let i = 1; i < 14; i += 1) {
    if (i % 2 === 0) {
      messages.push(message(`m${i}`, "user", [text(`continue ${i}`)]));
      continue;
    }
    messages.push(
      message(`m${i}`, "assistant", [
        text(`step ${i}`),
        {
          type: "tool",
          callID: `call_${i}`,
          tool: "bash",
          state: {
            status: "completed",
            input: { command: `echo ${i}` },
            output: `result ${i} ${"x".repeat(12000)}`,
            title: "bash",
            metadata: {},
            time: { start: 1, end: 2 },
          },
        },
        {
          type: "step-finish",
          tokens: { input: 12000, output: 10, reasoning: 0, cache: { read: 0, write: 0 } },
        },
      ]),
    );
  }
  messages.push(message("m-current", "user", [text("Current request ZEBRA42: make the gate pass.")]));
  return messages;
}

test("the plugin exposes and enforces the per-turn budget hooks", async () => {
  const dir = mkdtempSync(join(tmpdir(), "slicex-budget-"));
  const oldDisable = process.env.SLICE_X_DISABLE;
  const oldHome = process.env.SLICE_X_HOME;
  delete process.env.SLICE_X_DISABLE;
  delete process.env.SLICE_X_HOME;
  let hooks = null;
  try {
    hooks = await SliceXPlugin(
      { directory: dir },
      { turnBudget: { tokens: 16000, systemTokens: 3000, toolTokens: 1000, outputTokens: 1024 } },
    );
    assert.equal(typeof hooks["experimental.chat.messages.transform"], "function");
    assert.equal(typeof hooks["experimental.chat.system.transform"], "function");

    const system = [
      "agent prompt",
      "working directory C:/work, platform win32, python .venv",
      "SKILL CATALOG " + "s".repeat(12000),
    ];
    await hooks["experimental.chat.system.transform"](
      { sessionID: "ses_plugin", model: { limit: { context: 200000 } } },
      { system },
    );
    assert.match(system.join("\n"), /working directory/);
    assert.doesNotMatch(system.join("\n"), /SKILL CATALOG/);

    const messages = conversation();
    const beforeCount = messages.length;
    const output = { messages };
    await hooks["experimental.chat.messages.transform"]({}, output);
    assert.ok(output.messages.length < beforeCount);
    assert.match(JSON.stringify(output.messages), /ZEBRA42/);

    const params = { maxOutputTokens: undefined };
    await hooks["chat.params"](
      { sessionID: "ses_plugin", model: { limit: { context: 200000 } } },
      params,
    );
    assert.equal(params.maxOutputTokens, 1024);

    const lines = readFileSync(join(dir, ".slicex", "metrics.jsonl"), "utf8")
      .trim()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line));
    const transform = lines.find((line) => line.hook === "messages.transform");
    assert.ok(transform);
    assert.equal(transform.v, 1);
    assert.ok(transform.afterTotalTokens <= 16000, `${transform.afterTotalTokens}`);
    assert.ok(transform.beforeTokens > transform.afterTotalTokens);
  } finally {
    if (hooks?.dispose) await hooks.dispose();
    if (oldDisable === undefined) delete process.env.SLICE_X_DISABLE;
    else process.env.SLICE_X_DISABLE = oldDisable;
    if (oldHome === undefined) delete process.env.SLICE_X_HOME;
    else process.env.SLICE_X_HOME = oldHome;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the budget hooks are inert when the budget is disabled", async () => {
  const dir = mkdtempSync(join(tmpdir(), "slicex-budget-off-"));
  const oldHome = process.env.SLICE_X_HOME;
  delete process.env.SLICE_X_HOME;
  let hooks = null;
  try {
    hooks = await SliceXPlugin({ directory: dir }, { turnBudget: { tokens: 0 } });
    const messages = conversation();
    const output = { messages };
    await hooks["experimental.chat.messages.transform"]({}, output);
    assert.equal(output.messages.length, messages.length);
    assert.equal(output.messages, messages);
  } finally {
    if (hooks?.dispose) await hooks.dispose();
    if (oldHome === undefined) delete process.env.SLICE_X_HOME;
    else process.env.SLICE_X_HOME = oldHome;
    rmSync(dir, { recursive: true, force: true });
  }
});
