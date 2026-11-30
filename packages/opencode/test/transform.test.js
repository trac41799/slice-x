import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DEFAULT_POLICY } from "@slice-x/core";
import { createSession, transformMessages } from "../src/index.js";

function fixture(count = 30) {
  const messages = [];
  for (let i = 0; i < count; i += 1) {
    const user = i % 2 === 0;
    const id = `msg_${i}`;
    const base = {
      id,
      sessionID: "ses_test",
      role: user ? "user" : "assistant",
      time: { created: 1_700_000_000_000 + i },
    };
    if (user) {
      messages.push({
        info: { ...base, agent: "build", model: { providerID: "p", modelID: "m" } },
        parts: [
          {
            id: `prt_${i}`,
            sessionID: "ses_test",
            messageID: id,
            type: "text",
            text: i === count - 2 ? "ZEBRA42: run the acceptance tests" : `user turn ${i} ${"u".repeat(300)}`,
          },
        ],
      });
    } else {
      messages.push({
        info: {
          ...base,
          parentID: `msg_${i - 1}`,
          modelID: "m",
          providerID: "p",
          mode: "build",
          path: { cwd: ".", root: "." },
          cost: 0,
          tokens: { input: 100, output: 10, reasoning: 0, cache: { read: 0, write: 0 } },
        },
        parts: [
          {
            id: `prt_${i}`,
            sessionID: "ses_test",
            messageID: id,
            type: "tool",
            callID: `call_${i}`,
            tool: "shell",
            state: {
              status: "completed",
              input: {},
              output: `result ${i} ${"x".repeat(20000)}`,
              title: "shell",
              metadata: {},
              time: { start: 1, end: 2 },
            },
          },
        ],
      });
    }
  }
  return messages;
}

function make(dir, extra = {}) {
  return createSession({
    policy: DEFAULT_POLICY,
    model: "test/model",
    windowTokens: 200000,
    dataDir: dir,
    ...extra,
  });
}

test("the last user message text is preserved above the hard threshold", () => {
  const dir = mkdtempSync(join(tmpdir(), "slicex-oc-"));
  try {
    const session = make(dir);
    const messages = fixture(30);
    const result = transformMessages(session, messages, { usedTokens: 110000 });
    const users = result.messages.filter((m) => m.info.role === "user");
    assert.ok(users.some((m) => m.parts.some((p) => p.text === "ZEBRA42: run the acceptance tests")));
    assert.ok(result.metrics.viewTokens < result.metrics.rawTokens);
    assert.ok(result.metrics.truncated > 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("one manifest is appended per transformed request", () => {
  const dir = mkdtempSync(join(tmpdir(), "slicex-oc-"));
  try {
    const session = make(dir);
    const messages = fixture(12);
    transformMessages(session, messages, { usedTokens: 30000 });
    transformMessages(session, messages, { usedTokens: 30000 });
    const lines = readFileSync(join(dir, "manifests.jsonl"), "utf8").trim().split(/\r?\n/);
    assert.equal(lines.length, 2);
    const manifest = JSON.parse(lines[0]);
    assert.equal(manifest.model, "test/model");
    assert.ok(manifest.usableTokens > 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a missing window falls back without deleting messages", () => {
  const dir = mkdtempSync(join(tmpdir(), "slicex-oc-"));
  try {
    const session = make(dir, { windowTokens: 0 });
    const messages = fixture(8);
    const result = transformMessages(session, messages, { usedTokens: 1000 });
    assert.equal(result.metrics.reason, "missing-meter");
    assert.equal(result.messages.length, messages.length);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("hard pressure creates exactly one checkpoint across two requests", () => {
  const dir = mkdtempSync(join(tmpdir(), "slicex-oc-"));
  try {
    const session = make(dir);
    const messages = fixture(30);
    transformMessages(session, messages, { usedTokens: 110000 });
    transformMessages(session, messages, { usedTokens: 110000 });
    assert.equal(session.runtime.ledger.all().filter((e) => e.type === "checkpoint").length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the plugin module exports an OpenCode V1 plugin shape", async () => {
  const mod = await import("../src/plugin.js");
  assert.equal(typeof mod.default.server, "function");
  assert.equal(mod.default.id, "slice-x");
});
