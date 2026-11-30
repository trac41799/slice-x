import test from "node:test";
import assert from "node:assert/strict";
import { Ledger, evidence, extractAnchors, anchorRetentionScore } from "../src/index.js";

test("recall returns an evicted event by its text", () => {
  const ledger = new Ledger();
  ledger.append({ type: "user_turn", text: "keep ZEBRA42", provenance: "user", trust: "user" });
  ledger.append({ type: "tool_result", call: 1, preview: "noise", handle: "L4:9", provenance: "tool", trust: "untrusted_data", tokens: 5 });
  const hits = evidence.recall(ledger, "ZEBRA42", 5);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].text, "keep ZEBRA42");
});

test("sufficiency names an acceptance criterion missing from the prompt", () => {
  const state = {
    goal: "fix parser",
    constraints: [{ id: "c1", text: "must keep ZEBRA42" }],
    acceptance: ["node --test passes", "manifest emitted"],
    plan: [],
    nextAction: "run tests",
  };
  const gaps = evidence.sufficient("goal: fix parser\nmust keep ZEBRA42", state);
  assert.ok(gaps.some((g) => g.includes("manifest emitted")));
  assert.equal(gaps.some((g) => g.includes("ZEBRA42")), false);
});

test("verify accepts output that satisfies every acceptance token", () => {
  const state = { acceptance: ["returns ZEBRA42"], goal: "g", constraints: [], plan: [], nextAction: "x" };
  assert.equal(evidence.verify("the function returns ZEBRA42 now", state).ok, true);
  assert.equal(evidence.verify("the function returns nothing", state).ok, false);
});

test("anchors are extracted from paths, errors, symbols, and numbers", () => {
  const anchors = extractAnchors("parser.ts failed with E_TEST_FAIL in parseValue at 42%");
  const kinds = new Set(anchors.map((a) => a.kind));
  assert.ok(kinds.has("path"));
  assert.ok(kinds.has("error"));
  assert.ok(kinds.has("symbol"));
  assert.ok(kinds.has("number"));
});

test("anchor retention scores both present and missing anchors", () => {
  const anchors = extractAnchors("parser.ts E_TEST_FAIL");
  assert.equal(anchorRetentionScore("parser.ts E_TEST_FAIL", anchors), 1);
  const half = anchorRetentionScore("parser.ts", anchors);
  assert.ok(half > 0 && half < 1);
});
