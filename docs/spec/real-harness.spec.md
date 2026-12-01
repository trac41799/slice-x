# Spec - real-harness token reduction

**Status:** Accepted for implementation - 2026-12-01
**Owner:** repository maintainer
**Governing decisions:** ADR-0013 (total tokens), ADR-0015 (capability-aware
profile), ADR-0016 (real-harness protocol and claim gate)

## Problem

The repository claims large token reductions, but the supporting runs are
mostly self-authored fixtures or harness replacements. The real-repository test
(five merged fixes, `docs/qa/real-harness-2026-12-01.md`) produced
**-36.3% total with 5/5 quality, two task regressions (+8.7%, +94.1%) and a
bootstrap interval of [-55.8%, +16.9%]**. The >50% target is therefore
unverified: the current lean profile optimizes the fixed per-step surface while
step count, which dominates total cost, is uncontrolled.

A second problem is measurement. Several earlier numbers were computed from
different token classes, different task shapes, or favorable draws. The project
needs one protocol that a reviewer can re-run and one gate that refuses a claim
the evidence does not support.

## Goals

1. Define a reproducible, paired, real-repository benchmark for total tokens,
   step count, and quality.
2. Make the claim rule mechanical: >50% aggregate, non-inferior quality, no
   task regression, tests unchanged, minimum sample size.
3. Record every run, including losses and inconclusive results.
4. Define the capability-aware lean profile that the benchmark evaluates.

## Non-goals

- Selecting tasks by expected win. Tasks are fixed commits, chosen before the
  run, from real merged history.
- Claiming a population estimate from a small sample. The report states its
  sample and its confidence interval.
- Replacing SWE-bench or Terminal-Bench. Those remain external checks; this
  protocol measures the harness the user actually runs.

## Definitions

| Term | Definition |
|---|---|
| S2 shape | Start from a merged fix commit's tree, restore the parent version of the non-test source files, keep the fix commit's tests. The tests are RED before the agent starts. |
| Bare arm | The user's real OpenCode profile: global config, plugins, MCP servers, skills, project `.opencode` and `AGENTS.md`. |
| Lean arm | Isolated `USERPROFILE`/`XDG_CONFIG_HOME` profile with a reduced tool surface and no project instruction files discovered by the harness. |
| Total tokens | Sum over every `step_finish` event of `input + cache.read + cache.write + output + reasoning`. |
| Step | One `step_finish` event. A step is not a tool call; it is one model turn. |
| Quality gate | The fix commit's tests, run from the task's backend directory, with a documented baseline pass count. |
| Tests unchanged | SHA-256 of every gate test file equals the fix commit's blob after the run. |

## Requirements

### R1 - Paired S2 preparation

`scripts/real-harness.mjs prepare` MUST create a task tree from a fix commit,
restore the named parent sources, optionally archive the fix tests to a
reference directory, and, for the lean arm, hide the project `.opencode` and
`AGENTS.md`. It MUST fail loudly if any git or tar step fails.

### R2 - Token metric

The parser MUST count every `step_finish` line and all five token classes.
It MUST ignore non-step lines and malformed JSON, and MUST accept the UTF-16LE
logs produced by the Windows harness. A log with no `step_finish` event is a
failed invocation, not a zero-token run; pairing MUST refuse it.

### R3 - Paired report

The report MUST show, per task: bare total, lean total, percent, bare steps,
lean steps, quality status, and test-hash status. It MUST compute the aggregate
from summed tokens, not from averaged percentages.

### R4 - Uncertainty

The report MUST include a paired bootstrap 95% interval over tasks. With fewer
than three tasks the interval is reported but the claim gate refuses.

### R5 - Claim gate

A `PASS` for the aggregate target requires all of:

- at least 3 paired tasks;
- aggregate `<= -50%`;
- every quality gate green;
- every gate test file verified byte-identical to the fix commit.

A missing post-run hash is a failure, not a pass; the report marks the task
`unverified`. Per-task regressions are reported through a separate
`regressionFree` flag.
They do not erase an aggregate PASS, but a claim MUST name them, and a
"uniform" claim requires `regressionFree` as well. Any missing target condition
is `FAIL` with named reasons. The gate is the only permitted source of a >50%
claim. This is the pilot gate; a public claim still needs the smoke sample in
`docs/05-quality-gates.md` (30 paired tasks) or an explicit "pilot" label with
its bootstrap interval.

### R6 - Capability-aware lean profile

The lean profile MUST keep `bash`, `read`, and `apply_patch` as its floor. It
MUST NOT remove a tool only to shrink the schema. Additional tools (`grep`,
`glob`, a lazy MCP proxy) are admitted as measured variants: each variant
records its exact tool map, and a variant is kept only when paired runs show it
does not raise total tokens. The current measured variant is the three-tool
floor.

### R7 - Quality gate baseline

Every task MUST record the fix-commit pass count before the paired run. A test
that fails at the fix commit for environment reasons MUST be named and
deselected explicitly; silent exclusion is forbidden.

### R8 - Evidence ledger

Every task run MUST be appended to a QA record with the exact commands, token
totals, step counts, quality result, test hashes, and any confound. Losses stay
in the record.

## Acceptance scenarios

The executable examples live in
[`real-harness.acceptance.md`](real-harness.acceptance.md). They cover RED
baseline, parser totals, regression detection, the gate, test hashes, and the
profile's tool list.

## Current evidence

| Task | Bare | Lean | Delta | Quality |
|---|---:|---:|---:|---|
| delegation `3ea4fa91` | 1,861,324 / 31 steps | 708,611 / 18 | -61.9% | 94 passed |
| telemetry `6485d5d8` | 471,142 / 15 | 512,243 / 19 | +8.7% | 19 passed |
| orchestrator `357d8f36f` | 499,349 / 16 | 289,698 / 17 | -42.0% | 38 passed |
| turnplan `0529a01ca` | 254,261 / 11 | 493,416 / 16 | +94.1% | 10 passed |
| truncation `0b739e4e0` | 1,584,386 / 43 | 971,491 / 31 | -38.7% | 1 passed |
| aggregate (5 tasks) | 4,670,462 | 2,975,459 | **-36.3%** | 5/5 |

The gate result is **FAIL**: the aggregate is above -50%, two tasks regressed,
and the orchestrator post-run hash is unverified after a host temp cleanup. No
claim is made. The bootstrap interval over five tasks is [-55.8%, +16.9%].

## Open questions

- Can a profile cut steps as well as surface? Candidate: a phase router that
  uses the full surface for planning and the lean surface for execution.
- Does compaction at step boundaries preserve prefix caching while lowering
  history growth? Not yet measured.
- How much of the 12.8 KB project `AGENTS.md` is worth its per-step cost?
  The telemetry run that accidentally kept it used 24 steps and 1.15M tokens.
