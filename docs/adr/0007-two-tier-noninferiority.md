# 0007 — Two-tier non-inferiority with a defined baseline

- **Status:** Accepted
- **Date:** 2026-11-30
- **Supersedes:** [0005](0005-quality-noninferiority.md)

## Context

Two problems with the single gate in 0005:

1. `Q_full` is undefined for tasks that exceed the model's window; "unmanaged full
   context" cannot run them.
2. A 1pp margin needs thousands of paired tasks. At N=200 the confidence interval
   is wider than the margin, so the gate cannot certify what it claims.

## Decision

Define the baseline as the **best unmanaged policy that completes the task**:
full context where it fits, otherwise sliding window with vendor compaction.
Same model, prompts, tools, and task set.

Two tiers:

| Tier | When | N | Margin | Rule |
|---|---|---|---|---|
| Smoke | every PR | 30 | 5pp | needles 100%; no critical regression |
| Release | nightly / release | ≥1,000 | 2pp | paired bootstrap 95% CI upper bound ≤ +2pp |

Use McNemar for pass/fail and bootstrap for rubric. Report intervals, not point
estimates. Claim 1pp only with 3,000–4,000 paired tasks.

## Consequences

- PR feedback stays cheap; certification stays honest.
- `Q_full` is runnable on long-horizon tasks.
- Margins must be stated explicitly in every release note.

## Alternatives rejected

- **Single 1pp gate at N=200.** Statistically underpowered.
- **Full-context-only baseline.** Undefined on long tasks.
- **No gate.** Token savings mask quality loss.
