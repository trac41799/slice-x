import test from "node:test";
import assert from "node:assert/strict";
import { estimateTokens } from "@slice-x/core";
import {
  TURN_BUDGET_SCHEMA_VERSION,
  applySystemBudget,
  applyTurnBudget,
  createTurnBudgetState,
  detectFailure,
  estimateMessages,
  extractState,
  planTurnView,
  summarizeEpoch,
} from "../src/turn-budget.js";

let seq = 0;

function text(value) {
  return { type: "text", text: value };
}

function tool(name, input, output, { callID = `call_${seq++}`, status = "completed" } = {}) {
  return {
    type: "tool",
    callID,
    tool: name,
    state: {
      status,
      input,
      output,
      title: name,
      metadata: {},
      time: { start: 1, end: 2 },
    },
  };
}

function step(tokens = {}) {
  return {
    type: "step-finish",
    tokens: {
      input: tokens.input ?? 1000,
      output: tokens.output ?? 10,
      reasoning: tokens.reasoning ?? 0,
      cache: { read: tokens.read ?? 0, write: tokens.write ?? 0 },
    },
  };
}

function message(role, parts, id = `msg_${seq++}`) {
  return {
    info: {
      id,
      sessionID: "ses_test",
      role,
      time: { created: 1_700_000_000_000 + seq },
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
      sessionID: "ses_test",
      messageID: id,
      ...part,
    })),
  };
}

function conversation({
  count = 40,
  outputChars = 12000,
  failureAt = -1,
  successAt = -1,
  duplicate = false,
} = {}) {
  const messages = [message("user", [text("Task: fix the failing test. Never edit the test file.")], "msg_task")];
  for (let i = 1; i < count; i += 1) {
    if (i % 2 === 0) {
      messages.push(message("user", [text(`continue step ${i}`)], `msg_u_${i}`));
      continue;
    }
    const id = `msg_a_${i}`;
    if (failureAt === i) {
      messages.push(
        message(
          "assistant",
          [
            text("running the gate"),
            tool("bash", { command: "python -m pytest -q" }, "FAILED tests/test_calc.py::test_add\nE   assert 41 == 42\n1 failed"),
            step(),
          ],
          id,
        ),
      );
      continue;
    }
    if (successAt === i) {
      messages.push(
        message(
          "assistant",
          [text("gate is green"), tool("bash", { command: "python -m pytest -q" }, "1 passed in 0.12s"), step()],
          id,
        ),
      );
      continue;
    }
    const read = duplicate && i === 3 ? "src/shared.py" : `src/file_${i % 5}.py`;
    messages.push(
      message(
        "assistant",
        [
          text(`step ${i}`),
          tool(
            i % 3 === 0 ? "read" : "bash",
            i % 3 === 0 ? { filePath: read } : { command: `echo ${i}` },
            `${duplicate && i === 3 ? "SHARED-CONTENT" : `result ${i}`} ${"x".repeat(outputChars)}`,
            { callID: `call_${i}` },
          ),
          step({ input: 9000 + i, read: 1000 }),
        ],
        id,
      ),
    );
  }
  messages.push(message("user", [text("Current request ZEBRA42: make the test pass.")], "msg_current"));
  return messages;
}

const BASE = { systemTokens: 3000, toolTokens: 1000, systemHash: "system-v1" };

test("caps the assembled view at the hard budget", () => {
  const plan = planTurnView({
    messages: conversation({ count: 40 }),
    budgetTokens: 16000,
    ...BASE,
  });
  assert.equal(plan.manifest.overBudget, false);
  assert.equal(plan.manifest.infeasible, false);
  assert.ok(plan.manifest.afterTotalTokens <= 16000, `${plan.manifest.afterTotalTokens}`);
  assert.ok(plan.manifest.beforeTokens > plan.manifest.afterTotalTokens);
  assert.ok(plan.manifest.afterTokens <= plan.manifest.messageBudget);
});

test("preserves the current user request verbatim", () => {
  const plan = planTurnView({ messages: conversation({ count: 40 }), budgetTokens: 16000, ...BASE });
  assert.match(JSON.stringify(plan.messages), /ZEBRA42/);
});

test("keeps the newest tool result and digests older ones", () => {
  const messages = conversation({ count: 14, outputChars: 16000 });
  const plan = planTurnView({ messages, budgetTokens: 16000, ...BASE });
  const tools = plan.messages.flatMap((m) => m.parts).filter((p) => p.type === "tool");
  assert.ok(tools.length >= 1);
  const last = tools.at(-1);
  assert.ok(last.state.output.includes("result 13"));
  assert.ok(last.state.output.length < 16000);
  const older = tools.slice(0, -1);
  assert.ok(older.some((p) => p.state.output.includes("compacted")));
});

test("pins a failing block and clears it after a later success", () => {
  const failing = conversation({ count: 20, failureAt: 19 });
  const plan = planTurnView({ messages: failing, budgetTokens: 16000, ...BASE });
  assert.equal(plan.manifest.pinnedFailure, true);
  assert.match(JSON.stringify(plan.messages), /assert 41 == 42/);

  const green = [...failing, message("assistant", [tool("bash", { command: "python -m pytest -q" }, "1 passed in 0.12s"), step()], "msg_green")];
  const after = planTurnView({ messages: green, budgetTokens: 16000, ...BASE });
  assert.equal(after.manifest.pinnedFailure, false);
  assert.doesNotMatch(JSON.stringify(after.messages), /ACTIVE FAILURE/);
});

test("extracts a deterministic state block", () => {
  const messages = conversation({ count: 20, failureAt: 19 });
  const first = extractState(messages);
  const second = extractState(messages);
  assert.equal(first.text, second.text);
  assert.match(first.text, /GOAL:/);
  assert.match(first.text, /CONSTRAINTS:/);
  assert.match(first.text, /FILES:/);
  assert.match(first.text, /COMMANDS:/);
  assert.match(first.text, /HANDLES/);
  assert.match(first.text, /ACTIVE FAILURE/);
});

test("keeps the failing assertion when the state block is under pressure", () => {
  const output = `FAILED tests/test_calc.py::test_add\nE   assert 41 == 42\n${"x".repeat(20000)}\n1 failed`;
  const messages = [
    message("user", [text("Task: fix the failing test.")], "msg_task"),
    message("assistant", [tool("bash", { command: "python -m pytest -q" }, output), step()], "msg_fail"),
    message("user", [text("Current request ZEBRA42: make it pass.")], "msg_current"),
  ];
  const plan = planTurnView({
    messages,
    budgetTokens: 5000,
    systemTokens: 2500,
    toolTokens: 500,
    ...BASE,
  });
  assert.equal(plan.manifest.pinnedFailure, true);
  assert.match(JSON.stringify(plan.messages), /assert 41 == 42/);
});

test("collapses byte-identical tool output", () => {
  const output = `SHARED-CONTENT ${"x".repeat(200)}`;
  const messages = [
    message("user", [text("Task: inspect the shared file.")], "msg_task"),
    message("assistant", [tool("read", { filePath: "src/shared.py" }, output, { callID: "call_first" })], "msg_first"),
    message("user", [text("continue")], "msg_continue"),
    message("assistant", [tool("read", { filePath: "src/shared.py" }, output, { callID: "call_second" })], "msg_second"),
    message("user", [text("Current request ZEBRA42: use the file.")], "msg_current"),
  ];
  const plan = planTurnView({ messages, budgetTokens: 16000, ...BASE });
  assert.match(JSON.stringify(plan.messages), /same as call/);
  assert.ok(plan.manifest.compactedParts > 0);
});

test("does not mutate the input message objects", () => {
  const messages = conversation({ count: 20, outputChars: 8000 });
  const snapshot = structuredClone(messages);
  planTurnView({ messages, budgetTokens: 16000, ...BASE });
  assert.deepEqual(messages, snapshot);
});

test("keeps the prefix stable between boundaries", () => {
  const first = conversation({ count: 10, outputChars: 500 });
  const state = createTurnBudgetState();
  const one = planTurnView({ messages: first, budgetTokens: 16000, turn: 1, state, ...BASE });
  assert.equal(one.manifest.boundary, false);
  const two = planTurnView({
    messages: [...first, message("user", [text("one more")], "msg_more")],
    budgetTokens: 16000,
    turn: 2,
    state: { ...state, ...one.history },
    ...BASE,
  });
  assert.equal(two.manifest.boundary, false);
  assert.equal(one.manifest.prefixHash, two.manifest.prefixHash);

  const three = planTurnView({
    messages: conversation({ count: 24, outputChars: 500 }),
    budgetTokens: 16000,
    turn: 3,
    state: { ...state, ...one.history },
    options: { boundaryEvery: 2 },
    ...BASE,
  });
  assert.equal(three.manifest.boundary, true);
  assert.notEqual(one.manifest.prefixHash, three.manifest.prefixHash);
});

test("reduces the message budget after an observed overshoot", () => {
  const messages = conversation({ count: 12 });
  const lastAssistant = [...messages].reverse().find((m) => m.info.role === "assistant");
  const finish = lastAssistant.parts.find((part) => part.type === "step-finish");
  finish.tokens.input = 19000;
  finish.tokens.cache.read = 0;
  const plan = planTurnView({
    messages,
    budgetTokens: 16000,
    state: { previousObservedTokens: 19000 },
    ...BASE,
  });
  assert.equal(plan.manifest.penalty, 3300);
  assert.equal(plan.manifest.effectiveBudget, 12700);
  assert.ok(plan.manifest.messageBudget < 10400);
});

test("relaxes the penalty after two low turns", () => {
  const low = { previousObservedTokens: 10000, penalty: 1000, lowTurns: 0 };
  const one = planTurnView({ messages: conversation({ count: 10 }), budgetTokens: 16000, state: low, ...BASE });
  assert.equal(one.manifest.penalty, 1000);
  assert.equal(one.manifest.lowTurns, 1);
  const two = planTurnView({
    messages: conversation({ count: 10 }),
    budgetTokens: 16000,
    state: { ...low, lowTurns: 1 },
    ...BASE,
  });
  assert.equal(two.manifest.penalty, 900);
  assert.equal(two.manifest.lowTurns, 2);
});

test("never drops the current user request when the budget is infeasible", () => {
  const plan = planTurnView({
    messages: conversation({ count: 20 }),
    budgetTokens: 3000,
    systemTokens: 2500,
    toolTokens: 500,
    turn: 1,
  });
  assert.equal(plan.manifest.infeasible, true);
  assert.equal(plan.manifest.overBudget, true);
  assert.match(JSON.stringify(plan.messages), /ZEBRA42/);
});

test("system budget keeps the environment pointer and drops catalogs", () => {
  const system = [
    "agent prompt",
    "working directory C:/work, platform win32, python .venv",
    "SKILL CATALOG " + "s".repeat(20000),
    "MCP CATALOG " + "m".repeat(20000),
  ];
  const result = applySystemBudget(system, { maxTokens: 2000 });
  assert.ok(result.after <= 2000);
  assert.match(system.join("\n"), /working directory/);
  assert.doesNotMatch(system.join("\n"), /SKILL CATALOG/);
});

test("a zero system budget leaves the system unchanged", () => {
  const system = ["agent prompt", "working directory C:/work"];
  const copy = [...system];
  const result = applySystemBudget(system, { maxTokens: 0 });
  assert.deepEqual(system, copy);
  assert.equal(result.after, result.before);
});

test("applyTurnBudget splices the request view and reports one metric", () => {
  const messages = conversation({ count: 20 });
  const output = { messages: structuredClone(messages) };
  const metrics = [];
  const result = applyTurnBudget(output, {
    budgetTokens: 16000,
    ...BASE,
    turn: 3,
    onMetric: (metric) => metrics.push(metric),
  });
  assert.ok(result);
  assert.equal(metrics.length, 1);
  assert.equal(metrics[0].hook, "messages.transform");
  assert.equal(metrics[0].v, TURN_BUDGET_SCHEMA_VERSION);
  assert.ok(output.messages.length < messages.length);
  assert.match(JSON.stringify(output.messages), /ZEBRA42/);
});

test("keeps tool call identifiers intact", () => {
  const messages = conversation({ count: 16 });
  const plan = planTurnView({ messages, budgetTokens: 16000, ...BASE });
  const tools = plan.messages.flatMap((m) => m.parts).filter((p) => p.type === "tool");
  assert.ok(tools.length >= 1);
  for (const part of tools) assert.match(part.callID, /^call_/);
});

test("summarizes an epoch deterministically", () => {
  const messages = conversation({ count: 10, failureAt: 7 });
  const a = summarizeEpoch(messages, 1);
  const b = summarizeEpoch(messages, 1);
  assert.equal(a, b);
  assert.match(a, /EPOCH 1/);
  assert.match(a, /failures: 1/);
});

test("the token estimate is monotone in output size", () => {
  const small = message("assistant", [tool("bash", { command: "x" }, "a".repeat(100))]);
  const large = message("assistant", [tool("bash", { command: "x" }, "a".repeat(10000))]);
  assert.ok(estimateMessages([large]) > estimateMessages([small]));
  assert.equal(detectFailure("1 passed"), null);
  assert.ok(estimateTokens("abcd") >= 1);
});
