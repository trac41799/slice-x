# Per-turn budget plan

Status: 2026-12-01. T1-T4, T6, T7a and T12 are implemented; T5 is partial; T6
is a two-step mechanism probe and T7a is a single-task result, not the five-task
gate. T7-T11 remain; none of them may be reported as an aggregate result before
it runs.

## Goal

Make every budgeted step satisfy `input + cache.read + cache.write <= B`, then
show on paired real fixes that total tokens are at most 0.50 of bare with
quality non-inferior and steps at most 1.10 of bare. The primary design point
is `B = 16,000`; `B = 24,000` is the quality fallback.

## Tickets

### T1 - Analysis and model (done)

Files: `docs/analysis/per-turn-budget.md`.

Evidence: the five-task table, the additive-decay derivation, the break-even
table, the 22-direction matrix, and the ten falsification tests.

Exit: a reviewer can compute why the fixed surface reached only -26.8% per step
and why a 16K cap is the arithmetic candidate.

### T2 - Pure planner and tests (done)

Files: `packages/opencode/src/turn-budget.js`,
`packages/opencode/test/turn-budget.test.js`.

Tests: hard cap, current request, newest tool result, failure pin/clear,
duplicate collapse, no mutation, prefix stability, overshoot penalty, penalty
relaxation, infeasible overhead, system budget, splice/metric, call IDs, epoch
determinism, monotone estimate.

Verification:

```bash
node --test packages/opencode/test/turn-budget.test.js
```

Exit: 15/15 pass.

### T3 - Plugin hooks (done)

Files: `packages/opencode/src/plugin.js`,
`packages/opencode/test/plugin-budget.test.js`.

Hooks: `experimental.chat.messages.transform`,
`experimental.chat.system.transform`, `chat.params` clamp, and the
`experimental.session.compacting` skip flag.

Verification:

```bash
node --test packages/opencode/test/plugin-budget.test.js
```

Exit: 2/2 pass; the budget-off arm is a no-op.

### T4 - Spec, acceptance and anchors (done)

Files: `docs/spec/per-turn-budget.spec.md`,
`docs/spec/per-turn-budget.acceptance.md`, this plan,
`docs/adr/0017-per-turn-budget.md`.

Exit: every requirement has a test or a measurement ticket.

### T5 - Harness per-step parser (partial)

Files: `packages/eval/src/real-harness.js`,
`packages/eval/test/real-harness.test.js`,
`scripts/real-harness.mjs`.

Done 2026-12-01: `stepsDetail` (one record per `step_finish` with `context`,
`total`, `input`, `cacheRead`, `cacheWrite`, `output`, `reasoning`),
`stepStats` (min, p50, p90, p95, max, mean, overBudget), and the p50 column in
`report`. Twelve parser tests pass.

Pending: `cacheRatio`, and a `--budget` report that joins `metrics.jsonl`
records by session and turn. The single-task probe used a one-off script for
that join; the reproducible path is not complete.

Exit for the remaining work: a fixture log with five steps returns five detail
rows; the p50 of `[10,20,30,40,100]` is 30; a budgeted log joins to its
transform records and prints over-budget steps.

### T6 - Live hook probe (done)

Evidence: `docs/qa/per-turn-budget-probe-2026-12-01.md`.

A two-step real request with `SLICE_X_TURN_BUDGET=16000` produced two
`messages.transform` records, two `system.transform` records, and provider
actuals of 8,073 and 8,180 tokens. The stored session still had exactly 3
messages after the run, so the request-local splice did not delete history.
The first turn used the 524-token agent-generation system estimate; the main
request system was 5,069 tokens and was used on turn 2. The closed loop read
step 1's 8,013 input tokens.

Limits: the task never approached the budget, so the digest, epoch, duplicate
and failure paths did not run under pressure. T7 must exercise them on a real
fix.

### T7a - Single-task truncation probe (done)

Evidence: `docs/qa/per-turn-budget-truncation-2026-12-01.md`.

The truncation S2 task at `SLICE_X_TURN_BUDGET=16000` measured **25 steps /
264,327 tokens**, quality **1 passed**, test SHA unchanged. Against the same
lean surface without the budget (31 / 971,491) that is **-72.8% total** and
**-19.4% steps**; against bare (43 / 1,584,386) it is **-83.3%** and **-41.9%
steps**. All 25 steps stayed under 16K (p50 10,514, p95 12,051, max 13,237);
the stored session kept 26 messages.

Limit: one task, one draw. The failure-frame path did not run because the agent
edited before running the red gate. T7 must include a task that forces a
failure read.

### T7 - Paired run at 16K

Five existing S2 tasks plus three new backend-only fixes. Bare arm: the real
user harness. Budget arm: isolated config, `SLICE_X_TURN_BUDGET=16000`,
`SLICE_X_HOME=<run>/.slicex`.

For each arm: total, steps, per-step p50/p95/max, cache read/write, quality,
gate-test SHA-256 before/after, and the turn-budget JSONL.

Exit: `node scripts/real-harness.mjs report` prints per-task deltas and the
budget compliance line.

### T8 - Quality and step gate

Apply R16 of the spec. A task with a failing gate test, a changed test file, a
step increase above 10%, or a total above 50% is a failure, not an average.

Exit: PASS only if all three conditions hold on at least three tasks; otherwise
record the failure and the per-task reason.

### T9 - 24K quality fallback

Repeat T7 at `SLICE_X_TURN_BUDGET=24000` only if T8 fails on quality. Compare
the quality and step deltas; do not average the two caps into one claim.

Exit: a table that shows whether 24K recovers quality and what it costs in
tokens.

### T10 - Phase-aware budget (deferred)

If the 16K cap loses quality on planning steps but holds on execution steps,
add a phase classifier: `plan` uses 24K, `execute` uses 16K, `verify` uses 16K.
The classifier must be deterministic (agent mode, tool name, or a user marker),
not a model call.

Exit: a measurable step or quality improvement over the flat cap, not a
hypothesis.

### T11 - Report and claim

Files: `docs/qa/per-turn-budget-<date>.md`, README, CHANGELOG.

Report: method, per-task table, gate output, bootstrap interval, confounds,
limits. The claim must name the cap, the task count, the step delta and the
quality result. A -50% claim is allowed only if R16 passes and the sample is
labelled a pilot.

### T12 - Drift guard (done with T4)

Files: `scripts/spec-drift.mjs`,
`packages/opencode/test/spec-drift.test.js`.

The guard reads the `json spec-anchors` block in the spec, checks that every
file exists, every symbol occurs, every named test exists, and the schema
version matches `TURN_BUDGET_SCHEMA_VERSION`.

Verification:

```bash
node scripts/spec-drift.mjs
node --test packages/opencode/test/spec-drift.test.js
```

Exit: 16/16 anchors resolve; a renamed symbol fails with the requirement id.

## Order and stop rules

1. T5 and T6 must pass before T7. A cap that is not measured per step is not
   evidence.
2. T7 must include the three new tasks; the five existing tasks are the
   regression set, not the whole sample.
3. T8 is a stop rule: if quality fails, do not run more tasks at 16K; move to
   T9 or revise the planner.
4. T9 does not retroactively validate a 16K claim.
5. T11 may not report a percentage without the step delta and the per-task
   regressions.

## Risks

- The message hook is experimental; a host update can rename it. The drift
  guard covers the repository, not the host. T6 is the host check.
- The estimator can undercount code. The closed loop and the p95 tolerance are
  the mitigation; a strict tokenizer is out of scope.
- The state block can miss a detail that the model needs. The handles and the
  one-line-per-epoch history are the recovery path; T8 measures the cost.
- The system budget can remove navigation knowledge. The environment markers
  and the first prompt are pinned; T7 must compare a system-off diagnostic arm
  if quality drops.
