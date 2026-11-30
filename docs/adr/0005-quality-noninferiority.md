# 0005 — Ship on non-inferiority, not on token savings

- **Status:** Superseded by [0007](0007-two-tier-noninferiority.md)
- **Date:** 2026-11-30

## Context

Context optimizations can reduce tokens and quietly reduce quality. Vendor benchmarks use different baselines (99.9% against a naive tool server; 85% against all tools loaded; 80% on one page), so they cannot serve as acceptance criteria.

## Decision

No optimization ships unless it passes a non-inferiority gate against the same harness with a full context:

- pass rate ≥ baseline − 1pp
- rubric ≥ baseline − 2%
- critical-fact recall 100%
- tokens per verified outcome < baseline
- first-request cache hit > 70%

Plus a needle suite that plants constraints, numbers, and decisions early and tests them late.

## Consequences

- Every change requires an eval run; this is the cost of the guarantee.
- `Q_full` must be re-established on every model upgrade.
- Token savings alone are never a release criterion.

## Alternatives rejected

- **Vendor benchmark as gate.** Baselines differ; not comparable.
- **Self-evaluation.** Generators overrate their own output.
- **Ship-and-monitor.** Quality regressions surface as user pain, not metrics.
