# Real-harness coding benchmark — 2026-12-01

**Question:** can the lean OpenCode profile cut total tokens by >50% on real
merged coding work without quality loss?

**Answer:** **not reliably.** On two real fixes from a real repository, the
lean profile measured **−47.7% to −54.9% total** with **4/4 quality**, but one
task **regressed +8.7%**. The fixed surface fell; step count rose on the losing
task. The >50% target is achievable on some real tasks, not guaranteed by the
current profile.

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
- **Isolation:** the lean arms use a temporary `USERPROFILE`/`XDG_CONFIG_HOME`
  so the global config, MCP servers and skills do not leak in. The bare arm
  uses the real profile.
- **Tests:** run with a fresh Python 3.13 venv plus the repository's existing
  site-packages; `TEMP`/`TMP` point at a writable directory.

## Tasks

| Task | Fix commit | Source reverted | Quality tests |
|---|---|---|---|
| delegation | `3ea4fa91` | `backend/src/agent/presales_lead.py` | `test_lead.py::test_builder_delegation_authorizes_pinned_sources`, `test_delegation_lanes.py` |
| telemetry | `6485d5d8` | `agui_stream.py`, `presales_lead.py`, `run_event_evidence.py` | `test_telemetry_pair_integrity.py`, `test_run_timeline_contract.py` |

Both tasks passed in both arms; the test files were byte-identical to the fix
commit after every run.

## Tokens

| Task | Arm | Steps | Total tokens | vs bare | Quality |
|---|---|---:|---:|---:|---|
| delegation | bare | 31 | 1,861,324 | — | 94 passed |
| delegation | lean-3 run 1 | 18 | 579,839 | **−68.8%** | 94 passed |
| delegation | lean-3 run 2 | 18 | 708,611 | **−61.9%** | 94 passed |
| telemetry | bare | 15 | 471,142 | — | 19 passed |
| telemetry | lean-3 | 19 | 512,243 | **+8.7%** | 19 passed |
| telemetry | lean-search | 24 | 2,115,184 | **+349%** | 19 passed |

**Two-task total (lean-3 run 2):** 2,332,466 → 1,220,854 = **−47.7%**.
With lean-3 run 1: **−54.9%**. The result straddles the target.

### The gate refuses this result

`scripts/real-harness.mjs report` on the two pairs prints:

```text
tasks 2  bare 2332466  lean 1220854  -47.7%  steps 46->37
  delegation                     -61.9%  steps 31->18  quality ok  tests unchanged
  telemetry                        8.7%  steps 15->19  quality ok  tests unchanged
bootstrap 95% [-61.9%, 8.7%] over 2000 resamples
gate FAIL: sample: 2 < 3 tasks; aggregate: -47.7% > -50%
consistency FAIL: telemetry
```

The two-task bootstrap interval is the two observed points, which is the
honest statement of what two tasks can support. The target gate refuses the
result on sample size and aggregate; the consistency flag names the telemetry
regression. No >50% claim is made.


## Why the two tasks disagree

The fixed surface is much smaller in the lean arms:

- Bare first step: 13,589 input tokens (delegation), 13,778 (telemetry).
- Lean-3 first step: 3,471–3,542 input tokens.

But total cost is `steps × surface + history growth`. On delegation, lean also
used **13 fewer steps** (18 vs 31), so the surface cut compounded into a 62–69%
win. On telemetry, lean used **4 more steps** (19 vs 15); the extra steps and
their history consumed more than the surface saved, producing +8.7%.

Adding `grep`/`glob` to the lean profile made telemetry worse, not better:
24 steps and 2.1M tokens. Tool availability changes the trajectory in ways that
are not predictable from schema size alone.

This is the central finding: **step count dominates the fixed surface.** A
profile that removes a tool to save a few hundred schema tokens can lose one or
more steps at tens of thousands of tokens each. Optimizing surface without
measuring steps is the wrong objective.

## What this means for the design

- **L1 is not the answer.** The clean L1 adapter was −7.3%; it cannot touch the
  fixed surface and only fires on large tool outputs.
- **Surface reduction is necessary but not sufficient.** The lean profile can
  hit −62/−69% on a real task, but it can also regress. The >50% claim must be
  conditioned on step count and task shape.
- **Keep step-saving tools.** Search/navigation tools cost little schema and
  can save whole steps. Removing them to shrink the surface is
  counterproductive.
- **The next profile should be capability-aware:** keep `bash`, `read`,
  `apply_patch`, `grep`, `glob`; replace direct MCP servers with a lazy proxy;
  replace the 186-skill catalogue with an index; slim the static instructions;
  compact history at step boundaries.
- **Measure provider tokens and steps, not plugin self-reports.** The plugin's
  byte savings can coexist with a total-token regression (Terminal-Bench bun:
  +77% total).

## Limits

- Two tasks, one repository, one model. The result is a real counterexample and
  a real win, not a population estimate.
- The tests are visible in the S2 shape; the agent could read the failing test.
  This is standard test-first work, but it is easier than a hidden SWE-bench
  issue.
- The bare arm includes the global `slice-x` plugin; the lean arms do not. The
  comparison is “real user harness” vs “lean profile”, which is the practical
  question, not an isolated plugin effect.
- Three lean runs; two delegation draws show the trajectory variance
  (579,839 vs 708,611).
