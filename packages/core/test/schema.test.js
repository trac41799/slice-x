import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import {
  Assembler,
  Ledger,
  StateStore,
  DEFAULT_POLICY,
} from "../src/index.js";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const load = (name) => JSON.parse(readFileSync(`${root}/spec/${name}`, "utf8"));

const ajv = new Ajv2020({ allErrors: true, strict: false });
const validateEvent = ajv.compile(load("event.schema.json"));
const validateState = ajv.compile(load("task-state.schema.json"));
const validateManifest = ajv.compile(load("manifest.schema.json"));

test("every event kind emitted by the reference runtime satisfies the event schema", () => {
  const ledger = new Ledger();
  const events = [
    { type: "user_turn", text: "Goal: ship\nAcceptance: tests pass", provenance: "user", trust: "user" },
    { type: "model_turn", text: "working", thinking: "plan", provenance: "assistant", trust: "system" },
    { type: "tool_call", tool: "shell", args: { command: "ls" }, provenance: "assistant", trust: "system" },
    { type: "tool_result", call: 3, preview: "ok", handle: "L4:1", provenance: "tool", trust: "untrusted_data" },
    { type: "artifact", path: "out.txt", bytes: 12, mediaType: "text/plain", provenance: "tool", trust: "untrusted_data" },
    { type: "decision", id: "d1", text: "use JSONL", evidence: [1], provenance: "assistant", trust: "system" },
    { type: "error", text: "E_TEST_FAIL", resolved: false, provenance: "tool", trust: "untrusted_data" },
    { type: "checkpoint", id: "ckpt-1", range: [1, 2], provenance: "runtime", trust: "system" },
  ];
  for (const input of events) {
    const event = ledger.append(input);
    const ok = validateEvent(event);
    assert.equal(ok, true, `${input.type}: ${JSON.stringify(validateEvent.errors)}`);
  }
});

test("the L1 state satisfies the task-state schema", () => {
  const state = new StateStore();
  state.init({ goal: "fix parser", acceptance: ["tests pass"] });
  state.observe({
    seq: 1,
    ts: "2026-11-30T00:00:00.000Z",
    type: "user_turn",
    text: "- must keep ZEBRA42",
    provenance: "user",
    trust: "user",
    tokens: 10,
  });
  const ok = validateState(state.snapshot());
  assert.equal(ok, true, JSON.stringify(validateState.errors));
});

test("the emitted manifest satisfies the manifest schema", () => {
  const assembler = new Assembler();
  const { manifest } = assembler.render({
    turn: 1,
    model: "test/model",
    usableTokens: 140000,
    selected: [
      { id: "L1:state", bucket: "pinned", tokens: 1000, reason: "always", content: "state" },
      { id: "E:1", bucket: "recent", tokens: 100, reason: "recent", content: "turn" },
    ],
    excluded: [{ id: "E:2", tokens: 5000, reason: "evicted:raw_tool_output" }],
    checkpoint: null,
  });
  const ok = validateManifest(manifest);
  assert.equal(ok, true, JSON.stringify(validateManifest.errors));
});

test("the manifest schema rejects an unknown property", () => {
  const assembler = new Assembler();
  const { manifest } = assembler.render({
    turn: 1,
    model: "m",
    usableTokens: 1000,
    selected: [],
    excluded: [],
  });
  const ok = validateManifest({ ...manifest, extra: true });
  assert.equal(ok, false);
});

test("the default policy is valid and stable", () => {
  assert.equal(DEFAULT_POLICY.version, 1);
  assert.ok(DEFAULT_POLICY.compaction.softRatio < DEFAULT_POLICY.compaction.hardRatio);
});
