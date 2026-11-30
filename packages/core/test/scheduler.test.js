import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_POLICY, StaticScheduler, OptCompactScheduler } from "../src/index.js";

const state = (occupancy, extra = {}) => ({
  occupancy,
  atBoundary: true,
  contextTokens: occupancy * 200000,
  windowTokens: 200000,
  ...extra,
});

test("static scheduler keeps below soft and tightens between soft and hard", () => {
  const scheduler = new StaticScheduler(DEFAULT_POLICY);
  assert.equal(scheduler.decide(state(0.3)).action, "keep");
  assert.equal(scheduler.decide(state(0.5)).action, "tighten");
  assert.equal(scheduler.decide(state(0.5)).checkpoint, false);
});

test("static scheduler checkpoints at hard and emergency", () => {
  const scheduler = new StaticScheduler(DEFAULT_POLICY);
  const hard = scheduler.decide(state(0.7));
  const emergency = scheduler.decide(state(0.9));
  assert.equal(hard.action, "checkpoint");
  assert.equal(hard.urgency, "normal");
  assert.equal(emergency.action, "checkpoint");
  assert.equal(emergency.urgency, "emergency");
});

test("a missing meter or window falls back to keep with a reason code", () => {
  const scheduler = new StaticScheduler(DEFAULT_POLICY);
  const decision = scheduler.decide({ occupancy: 0, atBoundary: true, contextTokens: 0, windowTokens: 0 });
  assert.equal(decision.action, "keep");
  assert.equal(decision.reason, "missing-meter");
});

test("the optcompact adapter translates a checkpoint decision", () => {
  const fake = {
    decideCheckpoint(input) {
      assert.equal(input.atBoundary, true);
      return {
        action: "checkpoint",
        reason: "boundary",
        ratio: 0.76,
        targetOccupancy: 0.12,
        urgency: "normal",
      };
    },
  };
  const scheduler = new OptCompactScheduler(DEFAULT_POLICY, fake);
  const decision = scheduler.decide(state(0.55));
  assert.equal(decision.action, "checkpoint");
  assert.equal(decision.driver, "optcompact");
  assert.equal(decision.ratio, 0.76);
});

test("the optcompact adapter falls back to static when the driver fails", () => {
  const fake = {
    decideCheckpoint() {
      throw new Error("driver exploded");
    },
  };
  const scheduler = new OptCompactScheduler(DEFAULT_POLICY, fake);
  const decision = scheduler.decide(state(0.7));
  assert.equal(decision.action, "checkpoint");
  assert.equal(decision.driver, "static");
  assert.match(decision.reason, /fallback/);
});
