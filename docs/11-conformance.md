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
`optcompact` v0.5.0, 2 repeats, 2 arms. Plugin and bare both accepted 10/10
pairs; no degradation. Total context rose 4.4% on the nine complete pairs, but
92.6% of that was two extra steps and equal-step pairs averaged −0.3% (CI spans
zero). L1 carries no efficiency claim on real repositories;
`docs/qa/rca-real-token-2026-11-30.md` has the attribution.
