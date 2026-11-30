# 07 — Adoption

Build in this order. Each phase is independently valuable and independently reversible.

## Version scope

| Version | Planes | Notes |
|---|---|---|
| v0.1 | S, L1/L2/L4, X, I, C, E | Single agent. L3 is a read-only index if present. |
| v0.2 | + L3 consolidation, multi-agent | Offline consolidation, shared-ledger scoping. |

Adapter folders are reference contracts, not implementations. Keep them
documented; ship none until one runtime exists.

| Phase | Change | Expected effect | Risk |
|---|---|---|---|
| 0 | Manifest + telemetry + full-context baseline eval | Makes everything measurable | None |
| 1 | Externalize artifacts and tool results; reduce at source | 37–98.7% token reduction on affected workflows | Low |
| 2 | L1 state + budgeted assembler + frozen prefix | Cache hit >90%; 30–68% cost reduction | Low |
| 3 | Non-destructive compaction + `recall()` | 84% token cut on long search; +29–39% quality | Medium |
| 4 | Execution plane (Code Mode) | Tool surface ~1K tokens regardless of API size | Medium |
| 5 (v0.2) | L3 representations (wikis/indexes) + offline consolidation | +35pp on multi-hop synthesis; ~20K tokens/question saved | Medium |
| 6 (v0.2) | Sub-agents + evaluator gate | Isolation without context pollution | Higher |

## Phase detail

**Phase 0 — Instrument.** Emit manifests, record tokens per task, run the current harness at full context to establish `Q_full`. Without this, every later claim is unfalsifiable.

**Phase 1 — Externalize.** Cap inline tool results at 4K. Write larger payloads to an artifact store. Return handles. This is the highest ratio of benefit to risk: it removes data the model was not going to read anyway.

**Phase 2 — Budget and cache.** Introduce L1 state and the assembler order. Freeze the prefix. Measure first-request hit rate before and after.

**Phase 3 — Checkpoint and recall.** Add non-destructive checkpoints at 65% utilization. Add `recall()`. Verify needles.

**Phase 4 — Execute.** Introduce `search()`/`run()` behind the existing tool interface. Migrate one high-volume workflow first. Keep the old path until token and quality deltas are measured.

**Phase 5 — Represent.** Build L3 indexes from the ledger. Add an offline pass that corrects and merges notes. Keep the injected index small (≤4K).

**Phase 6 — Delegate.** Sub-agents return ≤2K digests and handles. Add the separate evaluator.

## Rollback order

Disable X → I → E, in that order. X is the newest and most isolated; E is the safety net and goes last.

## Anti-goals per phase

- Do not add compaction before recall exists.
- Do not add a knowledge base before the ledger is trustworthy.
- Do not add sub-agents before the digest contract is enforced.
- Do not optimize tokens before the quality baseline exists.
