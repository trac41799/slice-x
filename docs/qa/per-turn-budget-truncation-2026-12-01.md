# Per-turn budget on the truncation fix - 2026-12-01

Status: **single-task probe**, not the five-task gate and not a public -50%
claim. It measures the budgeted arm on the same S2 task whose bare and lean-3
logs are preserved.

## Task

- Repository: `PresalesAIInitiatives`.
- Fix commit: `0b739e4e0`.
- Source reverted to the parent: `backend/src/agent/live_runtime.py`.
- Gate: `tests/test_evidence_truncation_benchmark.py::test_evidence_tool_results_and_routing_schemas_100pct_non_truncated`.
- RED before the fix: **1 failed** (`casestudies_hit_non_truncated_rate` 0.60,
  `non_casestudies_prompt_feed_non_truncated_rate` 0.00).
- Prompt: the preserved `.tmp/prompt-trunc.txt`, unchanged.

## Arm

- Isolated `XDG_CONFIG_HOME` with the `build` agent and `bash`, `read`,
  `apply_patch`; no MCP, no skills, no project instructions.
- The plugin is loaded from the repository through `plugins/slice-x.ts`.
- `XDG_DATA_HOME` points at the real OpenCode data directory for auth and the
  session database.
- `SLICE_X_TURN_BUDGET=16000`, system 6000, tools 1500, output 2048.
- Same model as the preserved arms: `opencode-go/deepseek-v4.1-flash`.

## Result

| Metric | Bare | Lean-3 (no budget) | Budget 16K | vs bare | vs lean-3 |
|---|---:|---:|---:|---:|---:|
| Steps | 43 | 31 | **25** | -41.9% | -19.4% |
| Total tokens | 1,584,386 | 971,491 | **264,327** | **-83.3%** | **-72.8%** |
| Context tokens | - | - | 260,092 | - | - |
| Output + reasoning | - | - | 4,235 | - | - |
| Per-step mean | 36,846 | 31,338 | **10,573** | -71.3% | -66.3% |
| Per-step p50 | 32,449 | 30,684 | **10,514** | -67.6% | -65.7% |
| Per-step p95 | 57,024 | 48,370 | **12,051** | -78.9% | -75.1% |
| Per-step max | 57,920 | 48,891 | **13,237** | -77.1% | -72.9% |

Steps over 16K: **0 of 25**. Steps over 17.6K: **0**. Steps over 20K: **0**.
The first step was 5,902; the maximum after the first step was 13,237.

Quality: **1 passed**; the gate test file SHA-256 is
`72AC5A88DD397C9EFE3BDE9659F135DA9B19C4A81ED2E8088053F30833BBD21E`, byte-identical
to the fix commit. The agent's source change differs from the fix commit
(5 insertions, 9 deletions against the fix tree) but passes the gate; quality
is the oracle, not the diff.

The stored session has **26 messages** (1 user + 25 assistant) and **102 parts**
after the run. The request views were compacted, but the stored transcript was
not: the splice is request-local.

## Budget telemetry

- 25 `messages.transform` records, one per step.
- 2 epoch boundaries.
- 91 compacted parts.
- 0 `overBudget`, 0 `infeasible`.
- Maximum `beforeTokens`: 29,576.
- Maximum `afterTotalTokens`: 10,387.
- 0 pinned failures: the agent edited the source without first running the
  failing gate. The failure-frame path was not exercised on this task.

The estimator was conservative on this run: the largest assembled view was
10,387 estimated tokens, while the largest provider context was 13,237. The
provider context stayed under the cap even though the estimate was lower than
the actual, because the safety ratio left room.

The paired report against the preserved bare log:

```text
tasks 1  bare 1584386  lean 264327  -83.3%  steps 43->25
  truncation-budget              -83.3%  steps 43->25  p50 32449->10514  p95 57024->12051  quality ok  tests unchanged
bootstrap 95% [-83.3%, -83.3%] over 2000 resamples
gate FAIL: sample: 1 < 3 tasks
consistency PASS: no task regressions
```

The only gate failure is the sample size. Quality, hashes and per-task
consistency pass for this one task.

## What this supports

- The host calls the message hook on every step of a real 25-step task.
- The cap binds: the transcript reached 29,576 estimated tokens before
  compaction, and every provider step stayed at or below 13,237.
- The cap does not require the model to lose the task: the gate passes and the
  test file is unchanged.
- Against the same lean surface, the budget arm cut total tokens by 72.8% and
  steps by 19.4%. Against the preserved bare arm, it cut 83.3% and 41.9%.
- The stored session is intact, so the optimization is a view, not a deletion.

## What it does not support

- It is **one task, one draw**. The five-task aggregate and the new backend
  fixes are still required.
- The bare comparison includes the surface difference; the cleaner isolation is
  the lean-3 arm, which is a different run at a different time.
- The failure-frame path did not run because the agent did not run the red test
  before editing. A task that forces a failure read is still needed.
- The task is a single-file fix. A multi-file task may lose more context and
  need a larger budget or a phase-aware budget.
- No bootstrap interval is meaningful for n=1.

## Verdict

The mechanism is real on this task and the arithmetic case for -50% is now
supported by a measured run, but the five-task gate has not run. The result is
recorded as a probe; no aggregate or public claim is made.
