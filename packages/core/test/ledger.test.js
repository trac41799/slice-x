import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Ledger, estimateTokens, truncateToTokens } from "../src/index.js";

const event = (text, extra = {}) => ({
  type: "user_turn",
  text,
  provenance: "user",
  trust: "user",
  ...extra,
});

test("estimateTokens is deterministic and never negative", () => {
  assert.equal(estimateTokens(""), 0);
  assert.equal(estimateTokens("abcd"), 1);
  assert.equal(estimateTokens("a".repeat(1000)), 250);
  assert.equal(estimateTokens("é".repeat(8)), 2);
});

test("truncateToTokens preserves the head and marks the cut", () => {
  const text = "x".repeat(4000);
  const out = truncateToTokens(text, 100);
  assert.ok(estimateTokens(out) <= 100);
  assert.match(out, /truncated/);
});

test("append assigns monotonic seq, timestamp, and tokens", () => {
  const ledger = new Ledger({ clock: () => new Date("2026-11-30T00:00:00Z") });
  const first = ledger.append(event("hello"));
  const second = ledger.append(event("world"));
  assert.equal(first.seq, 1);
  assert.equal(second.seq, 2);
  assert.equal(first.ts, "2026-11-30T00:00:00.000Z");
  assert.ok(first.tokens > 0);
  assert.equal(ledger.lastSeq(), 2);
});

test("slice filters by range and type inclusively", () => {
  const ledger = new Ledger();
  ledger.append(event("one"));
  ledger.append({ ...event("two"), type: "model_turn" });
  ledger.append(event("three"));
  assert.deepEqual(ledger.slice({ from: 2, to: 3 }).map((e) => e.seq), [2, 3]);
  assert.deepEqual(ledger.slice({ types: ["model_turn"] }).map((e) => e.text), ["two"]);
});

test("query ranks an exact term above an incidental match", () => {
  const ledger = new Ledger();
  ledger.append(event("the zebra42 constraint is required"));
  ledger.append(event("unrelated chatter about zebras and constraint theory"));
  const hits = ledger.query("zebra42", 2);
  assert.equal(hits[0].text.includes("zebra42"), true);
});

test("a checkpoint event does not remove prior events", () => {
  const ledger = new Ledger();
  for (let i = 0; i < 10; i += 1) ledger.append(event(`turn ${i}`));
  const checkpoint = ledger.append({
    type: "checkpoint",
    id: "ckpt-1",
    range: [1, 6],
    provenance: "runtime",
    trust: "system",
    text: "summary",
  });
  assert.equal(checkpoint.seq, 11);
  assert.equal(ledger.all().length, 11);
  assert.equal(ledger.slice({ from: 1, to: 6 }).length, 6);
});

test("JSONL persistence round-trips without rewriting history", () => {
  const dir = mkdtempSync(join(tmpdir(), "slicex-ledger-"));
  try {
    const path = join(dir, "ledger.jsonl");
    const ledger = new Ledger({ path });
    ledger.append(event("alpha"));
    ledger.append(event("beta"));
    ledger.persist();
    const lines = readFileSync(path, "utf8").trim().split(/\r?\n/);
    assert.equal(lines.length, 2);
    const loaded = Ledger.load(path);
    assert.equal(loaded.all().length, 2);
    assert.equal(loaded.all()[1].text, "beta");
    assert.equal(loaded.lastSeq(), 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
