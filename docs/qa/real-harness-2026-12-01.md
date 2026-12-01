# Real-harness coding benchmark — 2026-12-01

**Question:** can the lean OpenCode profile cut total tokens by >50% on real
merged coding work without quality loss?

**Answer:** **not reliably.** On five paired real fixes, the lean profile
measured **-36.3% total** with **5/5 tasks quality-green** (10/10 arms); two
tasks regressed (**telemetry +8.7%**, **turnplan +94.1%**). The 4-task subset
was -35.1% and the 3-task subset -46.7%; the 2-task subset ranged from -47.7%
to -54.9%. The sign depends on how expensive the bare harness is on that task,
not on the lean surface alone. The >50% claim is not supported.

## Method

- **Repository:** `PresalesAIInitiatives` (real brownfield Python repo, pytest
  suite, actual merged fixes).
- **Shape:** S2 “revert-the-fix”. Start from the fix commit tree, restore the
  parent version of the non-test source files, keep the fix commit's tests.
  The tests are RED before the agent starts.
- **Hidden quality gate:** the fix commit's tests plus the surrounding suite.
  The test files are hashed before and after; the agent may not modify them.
- **Arms:**
  - **Bare:** the user's real OpenCode harness (global config, MCP servers,
    skills, global plugin).
  - **Lean-3:** isolated OpenCode config with `bash`, `read`, `apply_patch`;
    no MCP, no skills, no project `.opencode`, no project `AGENTS.md`.
  - **Lean-search:** Lean-3 plus `grep` and `glob`.
- **Model:** `opencode-go/deepseek-v4.1-flash`.
- **Tokens:** sum of `input + cache.read + cache.write + output + reasoning`
  from every `step_finish` in `opencode run --format=json`.
- **Isolation:** the lean arms set `XDG_CONFIG_HOME` to an isolated config and
  `XDG_DATA_HOME` to the user's real data directory, so provider auth and the
  session DB stay available while global config, MCP servers and skills do not
  leak in. Without the data home, a run fails before its first step. The bare
  arm uses the real profile.
- **Tests:** run with a fresh Python 3.13 venv plus the repository's existing
  site-packages; `TEMP`/`TMP` point at a writable directory.

## Tasks

| Task | Fix commit | Source reverted | Quality tests |
|---|---|---|---|
| delegation | `3ea4fa91` | `backend/src/agent/presales_lead.py` | `test_lead.py::test_builder_delegation_authorizes_pinned_sources`, `test_delegation_lanes.py` |
| telemetry | `6485d5d8` | `agui_stream.py`, `presales_lead.py`, `run_event_evidence.py` | `test_telemetry_pair_integrity.py`, `test_run_timeline_contract.py` |
| orchestrator | `357d8f36f` | `orchestrator/skills.py`, `live_runtime.py` | `test_simple_graph_authoring_quality.py` (38 passed; one environment failure named) |
| truncation | `0b739e4e0` | `backend/src/agent/live_runtime.py` | `test_evidence_truncation_benchmark.py` (1 passed) |
| turnplan | `0529a01ca` | `orchestrator/middleware.py`, `services/turn_plan.py` | `test_turn_plan.py` (10 passed) |

All five tasks passed their gates. The delegation, telemetry, turnplan and
truncation test files were byte-identical to the fix commit after every run.
The orchestrator lean tree was deleted by a host temp cleanup before its
post-run hash could be taken; the captured run log shows two reads of the gate
test and no write to it, and the missing hash is recorded as unverified, not
assumed.

## Tokens

| Task | Arm | Steps | Total tokens | vs bare | Quality |
|---|---|---:|---:|---:|---|
| delegation | bare | 31 | 1,861,324 | — | 94 passed |
| delegation | lean-3 run 1 | 18 | 579,839 | **−68.8%** | 94 passed |
| delegation | lean-3 run 2 | 18 | 708,611 | **−61.9%** | 94 passed |
| telemetry | bare | 15 | 471,142 | — | 19 passed |
| telemetry | lean-3 | 19 | 512,243 | **+8.7%** | 19 passed |
| telemetry | lean-search | 24 | 2,115,184 | **+349%** | 19 passed |
| orchestrator | bare | 16 | 499,349 | — | 38 passed |
| orchestrator | lean-3 | 17 | 289,698 | **-42.0%** | 38 passed |
| truncation | bare | 43 | 1,584,386 | — | 1 passed |
| truncation | lean-3 | 31 | 971,491 | **-38.7%** | 1 passed |
| turnplan | bare | 11 | 254,261 | — | 10 passed |
| turnplan | lean-3 | 16 | 493,416 | **+94.1%** | 10 passed |

**Five-task total (lean-3 run 2):** 4,670,462 → 2,975,459 = **-36.3%**,
steps 116 → 101. **Four-task total:** 3,086,076 → 2,003,968 = **-35.1%**.
**Three-task total:** 2,831,815 → 1,510,552 = **-46.7%**.
**Two-task total:** 2,332,466 → 1,220,854 = **-47.7%**; with the first
delegation draw, **-54.9%**. Each added task moved the aggregate; the 2-task
range was not a stable estimate.

### The gate refuses this result

`scripts/real-harness.mjs report` on the three pairs prints:

```text
tasks 5  bare 4670462  lean 2975459  -36.3%  steps 116->101
  delegation                     -61.9%  steps 31->18  quality ok  tests unchanged
  telemetry                        8.7%  steps 15->19  quality ok  tests unchanged
  orchestrator                   -42.0%  steps 16->17  quality ok  tests unverified
  turnplan                        94.1%  steps 11->16  quality ok  tests unchanged
  truncation                     -38.7%  steps 43->31  quality ok  tests unchanged
bootstrap 95% [-55.8%, 16.9%] over 2000 resamples
gate FAIL: aggregate: -36.3% > -50%; tests changed or unverified: orchestrator
consistency FAIL: telemetry, turnplan
```

The five-task bootstrap interval spans zero. The target gate refuses on the
aggregate and on the missing orchestrator hash; the consistency flag names both
regressions. No >50% claim is made.


## Task 4 - evidence truncation (`0b739e4e0`)

Gate: `tests/test_evidence_truncation_benchmark.py`. RED before the fix:
1 failed (non-truncation rate 0.6 != 1.0). Fix commit: 1 passed.

| Arm | Steps | Total tokens | vs bare | Quality | Tests |
|---|---:|---:|---:|---|---|
| bare | 43 | 1,584,386 | - | 1 passed | SHA unchanged |
| lean-3 | 31 | 971,491 | **-38.7%** | 1 passed | SHA unchanged |

The bare run's 43 steps include detours caused by the global harness: the
project rules (lint, rules render), a missing `ruff`, and a Python 3.14 default
environment. That is the real bare cost, not a clean baseline.

The first launcher batch failed before the first step. `trunc-lean` and
`turnplan-lean` exposed a missing `XDG_DATA_HOME` in the recreated isolated
profile: without the user's data directory, the provider call fails before any
`step_finish`. `turnplan-bare` hit an `Unexpected server error` twice during a
short window; a later identical invocation succeeded. All failed attempts are
treated as infrastructure failures and retried, not counted. The lean launcher
now sets `XDG_CONFIG_HOME` (isolated config) and `XDG_DATA_HOME` (shared auth
and session DB).

## Task 5 - turn plan (`0529a01ca`)

Gate: `tests/test_turn_plan.py`. RED before the fix: 1 failed, 9 passed. Fix
commit: 10 passed.

| Arm | Steps | Total tokens | vs bare | Quality | Tests |
|---|---:|---:|---:|---|---|
| bare | 11 | 254,261 | — | 10 passed | SHA unchanged |
| lean-3 | 16 | 493,416 | **+94.1%** | 10 passed | SHA unchanged |

The lean arm took five extra steps. Without the project instructions it probed
the Python environment, created a `uv` venv, and installed the dev extra before
it could run the gate. On a task whose bare cost is only 254K tokens, five
steps cost more than the surface saved. The lean profile's fixed-surface
advantage is real; its loss of environment knowledge is also real.

## Why the tasks disagree

The fixed surface is much smaller in the lean arms:

- Bare first step: 13,589 input tokens (delegation), 13,778 (telemetry).
- Lean-3 first step: 3,471–3,542 input tokens.

But total cost is `steps × surface + history growth`. On delegation, lean also
used **13 fewer steps** (18 vs 31), so the surface cut compounded into a 62–69%
win. On telemetry, lean used **4 more steps** (19 vs 15); the extra steps and
their history consumed more than the surface saved, producing +8.7%.

The orchestrator task is the informative middle case: lean used **one more
step** (17 vs 16) and still cut **42.0%**, because the per-step surface fell
from roughly 13.8K to 2.9K input tokens. A single extra step does not erase the
surface win; four extra steps do.

Adding `grep`/`glob` to the lean profile made telemetry worse, not better:
24 steps and 2.1M tokens. Tool availability changes the trajectory in ways that
are not predictable from schema size alone.

The five-task pattern is now visible: lean wins when the bare harness is
expensive (delegation 31 steps, truncation 43 steps) and loses when bare is
already cheap (telemetry 15 steps, turnplan 11 steps). The fixed surface saves
roughly 10K tokens per step; three to five extra steps erase that on a
250-500K-token task. Truncation is the middle case: 12 fewer steps and -38.7%.
The lean arm also drops the project instructions that encode the environment,
so it spends steps rediscovering them.

This is the central finding: **step count dominates the fixed surface.** A
profile that removes a tool to save a few hundred schema tokens can lose one or
more steps at tens of thousands of tokens each. Optimizing surface without
measuring steps is the wrong objective.

## What this means for the design

- **L1 is not the answer.** The clean L1 adapter was -7.3%; it cannot touch the
  fixed surface and only fires on large tool outputs.
- **Surface reduction is necessary but not sufficient.** The lean profile cut
  42-69% on two tasks, but it regressed on telemetry. The >50% claim must be
  conditioned on step count and task shape.
- **Do not remove tools to shrink the surface.** Navigation tools cost little
  schema and can save whole steps, but the five-tool variant did not pay for
  itself on telemetry (24 steps, 2.1M tokens). Tool choice is a measured
  variable, not a schema-size decision.
- **The next profile is capability-aware:** the floor is `bash`, `read`,
  `apply_patch`; `grep`, `glob`, and a lazy MCP proxy are admitted only when a
  paired run shows they pay for themselves; static instructions and history are
  compacted at step boundaries.
- **Keep a minimal environment pointer.** The lean arm lost the project
  instruction that says which Python environment to use and spent steps
  rediscovering it. A one-line environment note is cheaper than a step.
- **Task size decides the sign.** A fixed lean surface is not a >50% mechanism
  by itself: it wins on high-step bare runs and loses on cheap ones. The next
  design must route by task/phase or compact history, not just shrink the
  prefix.
- **Measure provider tokens and steps, not plugin self-reports.** The plugin's
  byte savings can coexist with a total-token regression (Terminal-Bench bun:
  +77% total).

## What the evidence forces

The fixed lean surface is not a >50% mechanism. It cuts the per-step prefix by
roughly 10K tokens, but the task mix decides whether that pays:

- high-step bare runs: delegation -61.9%, orchestrator -42.0%,
  truncation -38.7%;
- low-step bare runs: telemetry +8.7%, turnplan +94.1%.

To reach >50% consistently, the design needs more than a smaller prefix:

1. a minimal environment pointer, so the lean arm does not spend steps
   rediscovering the interpreter;
2. a router that chooses the surface by task or phase rather than applying the
   lean profile everywhere;
3. history compaction at step boundaries, so accumulated tool output stops
   dominating the per-step cost.

The largest remaining headroom is history growth. The lean orchestrator run
spent 289,698 tokens over 17 steps (about 17K per step) while its first step
was 2.9K input tokens. Most of the cost is re-reading the growing transcript,
not the fixed schema. A non-destructive history compactor is the next
experiment; changing the tool list again is not.

## Limits

- Five tasks, one repository, one model. The result is a real counterexample
  and a real win, not a population estimate.
- The tests are visible in the S2 shape; the agent could read the failing test.
  This is standard test-first work, but it is easier than a hidden SWE-bench
  issue.
- The bare arm includes the global `slice-x` plugin; the lean arms do not. The
  comparison is “real user harness” vs “lean profile”, which is the practical
  question, not an isolated plugin effect.
- The bare arm's global secret guard redacted short identifiers inside tool
  output (`lambda`, `api_key`, `return`). That can force re-reads and inflate
  bare steps. It is part of the user's real harness, so it stays; the result is
  the harness as configured, not a clean plugin effect.
- Three lean runs; two delegation draws show the trajectory variance
  (579,839 vs 708,611).
- The host deleted the temp task trees and logs around 09:53 during the
  orchestrator follow-up. The bare orchestrator tree was independently verified
  (38 passed, hash unchanged) before deletion; the lean tree was not. Its
  38-pass output is in the captured console stream, and the log shows no write
  to the gate test, but the post-run hash is unverified. The three-task report
  marks it as such.
- The orchestrator gate deselects
  `test_fit_deck_safely_promotes_dense_6_node_diagram_and_builds_cleanly`, which
  fails at the fix commit in this environment (a Node subprocess under Node 26).
  It is named rather than silently excluded; the baseline is 38 passed.
