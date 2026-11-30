# 05 — Quality gates

Efficiency claims are meaningless without a quality floor. Five gates enforce it.

## Gate 1 — Pre-flight sufficiency

Before the model is called, assert the assembled prompt contains:

| Field | Required | Check |
|---|---|---|
| Goal | Yes | non-empty, matches task id |
| Binding constraints | Yes | count > 0 for constrained tasks |
| Acceptance criteria | Yes | present in L1 |
| Current state | Yes | last observation + next action |
| Last error (if any) | Yes | unresolved errors are never evicted |

Missing → retrieve before generating. Generating with a gap is a defect, not a fallback.

## Gate 2 — Provenance and recall

Every injected item carries a handle. The model has one recovery tool:

```ts
recall(query | eventId | artifactPath | timeRange): Evidence[]
```

Because nothing is deleted, the quality ceiling equals the full-context ceiling minus retrieval failure. Retrieval is the only lossy step, and it is instrumented.

Telemetry:

- `recall_calls_per_task` — target 0.2–2.0.
- `evicted_then_recalled` — target <5% of evictions.
- Zero recall calls **and** a quality drop ⇒ silent amnesia.

## Gate 3 — Post-flight verification

| Task type | Verifier |
|---|---|
| Verifiable | Acceptance tests, schema checks, compile/run |
| Semi-verifiable | Rubric with binary criteria |
| Subjective | Separate evaluator, calibrated with scored examples |

The generator never grades itself. Where a separate evaluator is impossible, require two independent samples and compare.

## Gate 4 — Non-inferiority

Run the same eval against two harnesses: full-context baseline and SLICE-X.

| Metric | Gate | Action if failed |
|---|---|---|
| Task pass rate | ≥ baseline − 1pp | Block release |
| Rubric score | ≥ baseline − 2% | Block release |
| Critical-fact recall | 100% | Block release |
| Tokens per verified outcome | < baseline | Investigate |
| p95 latency | ≤ baseline + 20% | Tune retrieval |
| Recall calls per task | 0.2–2.0 | Tune policy |

Run on every model upgrade and every policy change.

## Gate 5 — Needle regression suite

Synthetic tasks that plant information early and require it late.

| Needle | Planted | Tested | Detects |
|---|---|---|---|
| Constraint | turn 5 | turn 80 | over-eviction of constraints |
| Numeric fact | turn 10 | after 3 compactions | summary fidelity |
| Superseded decision | turns 20/40 | turn 60 | stale-memory preference |
| Tool result | turn 15 | turn 70 | artifact handle integrity |
| Identity/role | turn 1 | turn 90 | prefix truncation |
| Negative constraint | turn 8 | turn 85 | "do not" clauses |

Any failure is a P0. A single lost critical fact invalidates the run.

## Metrics

**Primary**

```
TVO = billed tokens (input + output + cache writes) / tasks passing acceptance
```

**Diagnostic**

| Metric | Target | Catches |
|---|---|---|
| Prefix cache hit, steady state | >90% | prompt thrash |
| Prefix cache hit, first request | >70% | shared-prefix construction bug |
| Utilization at turn end | 50–65% | over/under-filling |
| Manifest completeness | 100% | un-auditable turns |
| Tool-surface tokens | ≤4K | schema creep |
| Inline result p95 | ≤4K | transport leaks |
| Recall precision | >80% | noisy retrieval |

## Context curve calibration

Measure quality at 10/25/50/75% fill. Fit the knee. Set `usable` at the knee, not at the advertised window. Recalibrate per model.

## Release checklist

- [ ] Non-inferiority gate passed on the current eval set
- [ ] Needle suite 100% on critical facts
- [ ] First-request cache hit >70%
- [ ] TVO below baseline
- [ ] Manifest emitted for every turn
- [ ] Rollback plan: disable X, then I, then E (in that order)
