# 0006 — Cache breakpoint after L3, not after L1

- **Status:** Accepted
- **Date:** 2026-11-30
- **Supersedes:** [0004](0004-cache-ordering.md)

## Context

ADR-0004 placed the breakpoint after L1. L1 mutates every turn (`lastObservation`,
`nextAction`), so the cached prefix would change every turn — the exact failure
0004 was meant to prevent. The contradiction was found in design review.

## Decision

1. system contract
2. tool index
3. **L3 index ← primary breakpoint**
4. L2 checkpoint ← optional second breakpoint, refreshed only on compaction
5. L1 state — uncached tail
6. recent verbatim — uncached tail
7. JIT evidence — uncached tail
8. current message

L1 accumulates in a small, bounded tail rather than being frozen and patched
with deltas. The tail costs roughly 20–24K tokens per turn; at cache-read prices,
that is cheaper than losing the prefix on every change.

## Consequences

- L1 changes never invalidate the cached prefix.
- The uncached tail is bounded by policy: L1 (≤4K) + recent (≤~20K).
- L2 can be cached between compactions via a second breakpoint.
- Compaction is a cache event: align it to a truncation step.

## Alternatives rejected

- **Freeze L1 and send deltas as reminders.** Maximizes cache, but the model can
  act on stale state and delta discipline is hard to enforce.
- **Breakpoint after L1.** Invalidates the prefix every turn.
- **No breakpoint.** No caching at all.
