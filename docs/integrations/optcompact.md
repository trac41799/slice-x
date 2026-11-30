# Integration — OptCompact

**Source:** [trac41799/optcompact](https://github.com/trac41799/optcompact) · v0.5.0 · MIT
**Reviewed:** 2026-11-30 · local build + 92 tests passing

## What it is

A **compaction scheduler**, not a harness. It answers one question per turn:

> Compact now, or carry the context one more turn?

The model combines reuse hazard (how likely a unit is needed again), re-derivation
cost, rate-distortion summary fidelity, load degradation, and a renewal-reward
interval. The core is dependency-free TypeScript and makes no model call on the
decision path.

Packages: `@optcompact/core`, `@optcompact/dsh`, `@optcompact/codex`, `@optcompact/sim`.

## Capabilities

| Capability | API | SLICE-X use |
|---|---|---|
| Per-turn trigger and span | `decide(state)` → `Decision` | Replaces static `soft`/`hard` when signals exist |
| Boundary checkpoint | `decideCheckpoint(input)` | 50% boundary trigger, 75% urgent, 90% hard |
| Multi-compaction plan | `planSchedule(input)` | Horizon planning under a quality target |
| Occupancy selection | `selectOccupancy(input)` | Provider sample vs surface estimate |
| Retention measurement | `extractAnchors`, `anchorRetentionScore` | Gate 5 critical-fact metric |
| Efficiency accounting | `decisionCer`, `Decision.breakdown` | Manifest + TVO diagnostics |
| Prune before summarize | DSH plugin, `pruneAt 0.45` | Soft-pressure action |
| Policy comparison | `packages/sim` | Calibrate before paid evals |

`Decision` is auditable: `action`, `urgency`, `cutIndex`, `retentionRatio`,
`expectedGainTokens`, `expectedQualityLoss`, `cer`, `reasons`, `breakdown`.

## Evidence (reproduced locally)

`node packages/sim/checkpoint-bench.ts`:

| Policy | Total | All needs | Critical | Per-event | Post occ. |
|---|---|---|---|---|---|
| Fixed 0.80 | 12.75M | 96.8% | 97.1% | 30% | 58.3% |
| Prune + compact | 10.96M | 96.9% | 99.8% | 19% | 62.8% |
| **Checkpoint 50%** | **8.16M** | **90.6%** | **99.6%** | **88%** | **8.6%** |

`decideCheckpoint` with a 20K tail and 4K checkpoint (200K window):

| Occupancy | Action | Post | Removed |
|---|---|---|---|
| 0.40 | keep | 40% | 0% |
| 0.50 | checkpoint (boundary) | 12% | 76% |
| 0.65 | checkpoint (boundary) | 12% | 81.5% |
| 0.90 | checkpoint (hard) | 12% | 86.7% |

Caveats, stated by the project: fidelity values are assumptions; needs are not
task success; the phase boundary is synthetic. The README names task-level
evaluation as the next gate.

## How it fits SLICE-X

OptCompact owns **when** and **how much**. SLICE-X owns **where it is stored**
and **what is injected**.

| Concern | OptCompact | SLICE-X |
|---|---|---|
| Trigger | Hazard × cost × fidelity | Consumes the decision |
| Span | Prefix, tool-balanced | Writes an L2 view over the same range |
| Storage | Harness backend transaction | L0 ledger stays immutable |
| Injection | Not covered | L1 + tail + JIT assembler |
| Cache | Summary call reuses prefix when possible | Breakpoint after L3 |
| Quality | Anchor retention (presence) | Gates + needles + task success |

The checkpoint is more aggressive than SLICE-X `hardRatio 0.65`: at 50% it
removes 76–88% per event. That is acceptable only because the checkpoint is
structured and bounded, and the original history remains in L0.

## What it does not do

- No L0 ledger, L1 task state, cache ordering, execution plane, or injection budget.
- Delegates compaction to the harness backend; default DSH path replaces a region.
  Without a non-destructive sink this violates invariants 1 and 6.
- Anchors are lexical; no embeddings. Paraphrase reuse is underestimated.
- Codex control path is experimental; a full populated-thread compaction is unverified.
- No CLI binary is shipped, despite the architecture note.
- Defaults are hypotheses; calibration per model and summarizer is required.

## Integration patterns

**A — Scheduler + non-destructive sink (recommended).**
Build `PolicyState` from the ledger and layers; call `decide`/`decideCheckpoint`;
write a checkpoint view to L2; keep L0 and the verbatim tail; record the decision
in the manifest. Fall back to static thresholds when the meter or window is missing.

**B — Drop-in adapter.**
Use `@optcompact/dsh` or `@optcompact/codex` as shipped. Fastest path, but inherits
the harness's destructive compaction semantics.

**C — Calibration only.**
Use `planSchedule` and the simulator to set static thresholds and retention; no
runtime dependency.

## Conformance tests to add

1. `Decision` maps to a valid manifest extension.
2. Sink writes an L2 checkpoint and deletes no L0 event.
3. ARS on the needle suite stays above `qualityFloor`.
4. Missing meter/window returns `keep` with a reason code.
5. Simulator numbers reproduce within tolerance.

## Recommendation

Adopt OptCompact as the reference scheduler behind a `CompactionScheduler`
interface (ADR-0009, proposed). Use pattern C immediately for calibration; defer
runtime adoption to v0.2, after the sink and manifest contracts pass.
