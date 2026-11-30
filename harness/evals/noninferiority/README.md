# Evals — non-inferiority

Compares SLICE-X against the same harness running with a full, unmanaged context.

## Setup

| Arm | Context policy |
|---|---|
| Baseline | No compaction, no eviction, no execution plane |
| Candidate | SLICE-X policy under test |

Both arms use the same model, prompts, tools, and task set. Only the context policy differs.

## Metrics

| Metric | Gate |
|---|---|
| Task pass rate | ≥ baseline − 1pp |
| Rubric score | ≥ baseline − 2% |
| Critical-fact recall | 100% |
| Tokens per verified outcome | < baseline |
| p95 latency | ≤ baseline + 20% |
| First-request cache hit | > 70% |
| Recall calls per task | 0.2–2.0 |

## Procedure

1. Freeze the eval set and the baseline results.
2. Run the candidate three times; report median and spread.
3. Diff failures by category, not just count.
4. Inspect manifests for every regression.
5. Block release on any gate failure.

## Reporting

One table per run: metric, baseline, candidate, delta, verdict. No prose without numbers.
