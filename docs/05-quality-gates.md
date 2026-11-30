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

Because nothing is deleted during a task, the quality ceiling equals the full-context ceiling minus retrieval failure. Retrieval is the only lossy step, and it is instrumented.

Telemetry:

- `recall_calls_per_task` — target 0.2–2.0.
- `evicted_then_recalled` — target <5% of evictions.
- Zero recall calls **and** a quality drop ⇒ silent amnesia.

Loop breaker:

- At most **2** sufficiency retrievals and **2** recall expansions per turn.
- The last **2** verbatim turns are protected from JIT preemption.
- Exceed the cap → `escalate(E)`, do not loop.

## Gate 3 — Post-flight verification

| Task type | Verifier |
|---|---|
| Verifiable | Acceptance tests, schema checks, compile/run |
| Semi-verifiable | Rubric with binary criteria |
| Subjective | Separate evaluator, calibrated with scored examples |

The generator never grades itself. Where a separate evaluator is impossible, require two independent samples and compare.

## Gate 4 — Non-inferiority

`Q_full` is not "infinite context." It is the **best unmanaged baseline that
actually completes the task**:

- full context where the task fits;
- otherwise, sliding window with the vendor's compaction;
- same model, prompts, tools, and task set; only the context policy differs.

Two tiers, because a 1pp margin is statistically expensive:

| Tier | When | N (paired tasks) | Margin | Rule |
|---|---|---|---|---|
| Smoke | every PR | 30 | 5pp | no critical regression; needles 100% |
| Release | nightly / release | ≥1,000 | 2pp | paired bootstrap 95% CI upper bound ≤ +2pp |

A 1pp margin needs roughly 3,000–4,000 paired tasks at typical discordance;
only claim 1pp if the suite actually supports it. Report confidence intervals,
not point estimates. Use McNemar for pass/fail and bootstrap for rubric scores.

| Metric | Gate | Action if failed |
|---|---|---|
| Task pass rate | CI upper bound ≤ baseline + margin | Block release |
| Rubric score | CI upper bound ≤ baseline + 2% | Block release |
| Critical-fact recall | 100% | Block release |
| Tokens per verified outcome | < baseline | Investigate |
| p95 latency | ≤ baseline + 20% | Tune retrieval |
| Recall calls per task | 0.2–2.0 | Tune policy |

Run the smoke tier on every policy or prompt change; run the release tier on
every model upgrade and at release.

### Real-repo zero-degradation gate

Synthetic tasks prove the policy; real repositories prove it survives real code.
The gate uses a working project with an existing suite, a fresh copy per run, a
behavioral regression, and a hidden acceptance test the agent never sees.

| Rule | Requirement |
|---|---|
| Tasks | ≥5 real tasks, each a reversible regression in real source |
| Repeats | ≥2 per task per arm, paired |
| Worktree | fresh copy; no source-repo mutation; no `.git` |
| Public suite | project tests green after the change |
| Hidden test | green after the change |
| Tests unchanged | agent cannot edit the test tree |
| Zero degradation | plugin acceptance is never below bare on any pair |
| Report | total tokens, fixed/working split, steps, cost, per-pair result |

This is a regression gate, not a proof of zero degradation for all tasks. A
single plugin failure where bare passes blocks the claim.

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
TVO = all billed tokens / tasks passing acceptance
```

"All billed tokens" includes input, output, cache writes, summarizer calls,
evaluator calls, and retries. Excluding the cost of compaction flatters the
result by construction.

**Diagnostic**

| Metric | Target | Catches |
|---|---|---|
| Prefix cache hit, steady state | >90% | prompt thrash |
| Prefix cache hit, first request | >70% | shared-prefix construction bug |
| Utilization at turn end | 35–55% | over/under-filling |
| Manifest completeness | 100% | un-auditable turns |
| Tool-surface tokens | ≤4K | schema creep |
| Inline result p95 | ≤4K | transport leaks |
| Recall precision | >80% | noisy retrieval |

## Context curve calibration

Measure quality at 10/25/50/75% fill. Fit the knee. Set `usable` at the knee, not at the advertised window. Recalibrate per model.

## Release checklist

- [ ] Smoke tier passed (N=30, 5pp margin)
- [ ] Release tier passed (N≥1,000, 2pp margin, CI reported)
- [ ] Needle suite 100% on critical facts
- [ ] First-request cache hit >70%
- [ ] TVO below baseline (including compaction and evaluation tokens)
- [ ] Manifest emitted for every turn
- [ ] Rollback plan: disable X, then I, then E (in that order)
