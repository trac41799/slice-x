# Conformance levels

**Spec:** [spec/x-plane.spec.md](spec/x-plane.spec.md) · **Date:** 2026-11-30

An adapter publishes what it implements. No level is implied by the name
SLICE-X.

| Level | Requirements | Current example |
|---|---|---|
| **L0** | No context management | Bare harness |
| **L1** | Result reduction only | OpenCode adapter |
| **L2** | Pointer tool surface, on-demand schemas, one `execute` tool, instruction router, bounded prefix | Not yet shipped |
| **L3** | L2 plus replaceable history and cache-prefix control | Not yet shipped |

`assessCapabilities()` in `packages/core/src/conformance.js` returns
`{ level, label, missing }`. The OpenCode adapter exports `CAPABILITIES` at L1.

## Why OpenCode is L1

The probe measured 13 tool schemas (~16K tokens), a 68K-char system prompt
(~17K tokens), and ~53K fixed tokens per step. The plugin can reduce tool
results, but OpenCode's plugin API does not remove built-in schemas:

- `tools: false` in project config is accepted but the schemas still load.
- Stripping schemas in `tool.definition` caused a `UnknownError` on the next
  request.

The honest label is **L1**, not Code Mode.

## What L2 must prove

1. Tool index plus execute schema <=1.5K tokens.
2. Entire instruction prefix <=2K tokens.
3. One `execute` tool; `catalog.select` and `router.load` inside the sandbox.
4. Inline result preview <=500 tokens; full bytes in an artifact.
5. An assembled step <=8K tokens, measured on a real lean harness.
6. Pilot quality gate per spec R8.

The core primitives pass their budgets. The total-step claim waits for the lean
harness.

## Real-repo evidence

`docs/qa/real-validation-2026-11-30.md`: 5 reversible regressions in
`optcompact` v0.5.0. Plugin and bare both accepted every completed pair (15/15
in the isolated run); no degradation. The isolated A/B measured −7.3% total and
−3.6% per step, CI [−18.6%, +13.6%]: small, step-count-dominated, not
distinguishable from zero. L1 is quality-preserving, not a 50% mechanism.

`docs/qa/l2-validation-2026-11-30.md`: the lean L2 runner on the same 5 tasks ×
2 repeats accepted **10/10** pairs and measured **4,112,300 → 731,253 tokens
(−82.2%)**, per-step **65,275 → 9,622 (−85.3%)**, pair bootstrap 95% CI
**[−86.4%, −74.8%]**. The lean surface is measured at 6,239 tokens (`bash` +
`read`) versus 69,521 for the default isolated tool surface; ADR-0014 makes L2
the >50% path.

`docs/qa/l2-holdout-2026-11-30.md`: a second harness (direct OpenRouter loop) on
3 holdout tasks including a skill-dependent task accepted **3/3** and measured
**203,195 → 29,925 (−85.3%)**. The lean surface fails the skill task without the
conditional on-demand skill proxy and passes with it.

`docs/qa/l2-mcp-2026-11-30.md`: the conditional MCP proxy preserves quality on a
browser-only task. Before the redesign it cut only **4.8%** (111,465 → 106,099);
after compact MCP results (names-only list, required-only schema, summary +
artifact) and an on-demand browser recipe it measured **82,805 → 10,914
(−86.8%)**, both accepted. An already-lean 4-tool bare measured
**47.3%** with content compression (capacity 60.0%, retention 14.5%), still not
a reliable 50%. The >50% claim is therefore **surface- and task-dependent**, not
universal: it holds when the bare harness carries a large fixed surface or an
MCP surface that can be compacted and paired with a recipe; it does not hold
reliably against an already-lean, short-context baseline. Attribution:
`docs/qa/rca-real-token-2026-11-30.md`; practice assessment:
`docs/qa/context-compaction-2026-11-30.md`.
