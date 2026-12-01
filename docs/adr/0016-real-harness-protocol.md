# 0016 - Real-harness protocol and claim gate

- **Status:** Accepted
- **Date:** 2026-12-01
- **Relates to:** ADR-0007, ADR-0013, ADR-0015

## Context

Earlier headline numbers came from fixtures, harness replacements, or
favorable draws. The first real-repository run produced -47.7% to -54.9% over
two tasks with one regression. A claim rule was needed that a reviewer can
apply without trusting the author's summary.

## Decision

1. **Task shape is S2 ("revert the fix").** Start from a merged fix commit,
   restore the parent version of the non-test sources, keep the fix commit's
   tests. The tests are RED before the agent starts. This gives a real task
   with a real oracle and no hidden-test guesswork.
2. **Arms are paired per task.** Bare is the user's real OpenCode profile. Lean
   is an isolated profile with the ADR-0015 surface: `XDG_CONFIG_HOME` points at
   the lean config, while `XDG_DATA_HOME` points at the user's data directory so
   provider auth and the session DB remain available. Without the data home a
   run fails before its first step. The same prompt and model are used in both
   arms.
3. **The token metric is fixed:** sum of `input + cache.read + cache.write +
   output + reasoning` over every `step_finish`.
4. **Quality is the fix commit's tests.** The fix-commit pass count is recorded
   first. Any test that fails at the fix commit for environment reasons is
   named and deselected explicitly. Every gate test file is SHA-256 hashed
   before and after; a change fails the task.
5. **The claim gate is mechanical.** A PASS for the aggregate target requires
   at least 3 paired tasks, aggregate `<= -50%`, every quality gate green, and
   every gate test file unchanged. Per-task regressions are reported by a
   separate `regressionFree` flag: they qualify the claim's consistency, they
   do not erase an aggregate win. A uniform claim needs both.
6. **Uncertainty is reported.** A seeded paired bootstrap over tasks gives a
   95% interval. The interval is diagnostic; the gate is the decision.

## Addendum - target versus consistency (2026-12-01)

The first draft of this ADR made "no task regression" a PASS condition. That
conflated two different questions: whether the aggregate target is met, and
whether the profile is uniformly better. The user's criterion is aggregate
total-token reduction without quality loss; a single +8.7% task does not
falsify an aggregate -55% with quality intact, but it must be visible.

The addendum was written before the third task's lean result was read (the
bare arm was 16 steps and 499,349 tokens; the lean arm was still running).
`gate()` now returns `verified` (target) and `regressionFree` (consistency),
and the report prints both. This is not a threshold change: the aggregate,
sample, quality, and hash conditions are unchanged.

## Consequences

- The current two-task result is a FAIL: sample below 3, aggregate above -50%,
  and one regression. No >50% claim is permitted.
- **Claim scope.** The mechanical gate is a *pilot* gate. A public >50% claim
  additionally requires the smoke sample in `docs/05-quality-gates.md` (30
  paired tasks), or it must be labelled "pilot" and carry its bootstrap
  interval. This ADR does not lower the release tier.
- Losses stay in the QA record. Re-rolling a losing task until it wins is not a
  valid result; adding a new task is.
- The protocol measures the profile the user runs, not an isolated plugin
  effect. Reports must state that the lean arm also removes project
  instructions and MCP.
- The CLI (`scripts/real-harness.mjs`) is the reproducible path: prepare,
  analyze, pair, hash, report.

## Alternatives rejected

- **Hidden SWE-bench tasks only.** Valuable, but the Docker path is unreliable
  on this host and the visible-test S2 shape answers the practical question.
- **Average of per-task percentages.** It overweights small tasks. The
  aggregate is token-weighted.
- **Claim from the best draw.** The delegation task alone clears 50%; the
  telemetry task does not. The pair is the unit.
- **Treat the plugin's byte savings as tokens.** They are not; the bun task
  showed +77% total while the plugin reported savings.
