# 0013 — Total tokens are primary; OpenCode is L1

- **Status:** Accepted
- **Date:** 2026-11-30
- **Relates to:** ADR-0011, ADR-0012

## Context

The pilot cut 52.0% of the working set but only 6.3% of total context, because a
~53K-token prefix is paid on every step: 16K of tool schemas, 17K of system
prompt, and ~20K of unattributed harness instructions. ADR-0012's
baseline-adjusted occupancy is still the right scheduler input, but using
working-set reduction as the headline hid the dominant cost.

OpenCode's plugin API cannot remove built-in tool schemas: project
`tools: false` keeps them loaded, and schema stripping in `tool.definition`
crashed the next request. The adapter is therefore L1, not Code Mode.

## Decision

1. **Total context tokens are the primary efficiency metric.** Fixed prefix,
   working set, cache reads, output, and cost are reported alongside.
2. **Working-set reduction is diagnostic.** Baseline-adjusted occupancy remains
   the scheduler input; it is not an evaluation headline.
3. **Every adapter declares a capability level.** OpenCode is L1: result
   reduction plus a compaction preservation contract. It is not Code Mode
   conformant.
4. **No L2 total-token claim until a lean harness is measured.** v0.3 ships the
   core primitives and the honest L1 declaration; it does not claim the 8K step.

## Consequences

- The next work targets the 53K prefix: pointer tool surface, on-demand schemas,
  one execute tool, and a router-bounded instruction prefix.
- Reports that lack a capability declaration cannot emit an L2 pass.
- The pilot's 6.3% total and 52% working-set numbers must always be shown
  together.
- The OpenCode adapter remains useful, but it is a result-reduction adapter, not
  a full SLICE-X harness.

## Alternatives rejected

- **Promote working-set reduction to the headline.** It hides the dominant cost
  and produced the wrong conclusion once already.
- **Call OpenCode L2 because the core modules exist.** Capability is what the
  adapter can enforce, not what the library contains.
- **Wait for a perfect harness before shipping anything.** The L1 adapter has
  measured value and an honest scope.

## Addendum — real-repo gate (2026-11-30)

The real-repo gate (`docs/qa/real-validation-2026-11-30.md`) tested 5 reversible
regressions in `optcompact` v0.5.0. Acceptance did not degrade: 15/15 pairs in
the isolated run, 10/10 in each earlier run. Efficiency was small: the isolated
run measured −7.3% total and −3.6% per step, with a pair-level CI of
[−18.6%, +13.6%]. The total delta is step-count noise and the per-step effect is
not distinguishable from zero. L1 is therefore a quality-preserving adapter, not
a 50% mechanism. The >50% target requires L2: replacing the ~61K fixed surface
and bounding history (ADR-0014). Full attribution:
`docs/qa/rca-real-token-2026-11-30.md`; the six compaction practices are
assessed in `docs/qa/context-compaction-2026-11-30.md`.
