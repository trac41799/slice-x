# Spec review — X plane v0.3

**Reviewer:** `architectural-critic` (report-only) · **Date:** 2026-11-30
**Target:** `docs/spec/x-plane.spec.md` (revised after review)
**Verdict:** Revise, then proceed. All six must-fix items are addressed.

The first delegation was blocked by the reviewer's `external_directory`
permission. It was re-run with the spec inline; no safety control was bypassed.

## Must-fix dispositions

| ID | Finding | Disposition |
|---|---|---|
| MF-1 | ~20K/step residual unaccounted; `AGENTS.md <=2K` did not constrain the whole prefix; 8K goal unreachable | §1 names the residual and its owner. §4 R5 constrains the **entire instruction prefix**. §2 labels 8K as the **L2 harness target**, not a v0.3 result. |
| MF-2 | R1 allowed a 4K index while §2 allowed 1.5K total | R1 now: index <=1K, execute schema <=500, combined <=1.5K. Tests enforce it. |
| MF-3 | No wire protocol for `select`/`load` with one execute tool | R2/R3: `catalog.select(name)`, `router.match`, and `router.load(id)` are sandbox globals inside `execute`; selecting does not invoke the target tool. |
| MF-4 | 4K result envelopes and loaded bodies could accumulate | R4: inline preview <=500 tokens; full payload in artifact; loaded schema/body retained only for the active step, never folded into L1. |
| MF-5 | "acceptance >= bare" conflicted with 5pp smoke and N=4 pilot | R8 now has an exact table: unit 100%; pilot acceptance >= bare, needle 100%, steps <=1.15x, total tokens lower; smoke bare minus 1 task; release 2pp. |
| MF-6 | Contracts too thin for TDD | §6 now has signatures, return types, token formula `ceil(chars/4)`, and error behavior for every primitive. |

## Non-blocking risks

The reviewer's step-inflation, router-recall, executor-parity, residual-prefix,
and selection-discoverability risks are recorded with falsifiers in spec §10.

## Overclaim corrections

- v0.3 delivers core primitives and an **L1** OpenCode declaration. It does not
  claim the 8K L2 total until a lean harness is measured.
- Total tokens are primary. Working-set reduction is diagnostic; ADR-0012's
  baseline-adjusted occupancy remains the scheduler input, not the headline.
- The ~20K residual is not called "fixed and unavoidable"; it is assigned to the
  L2 harness instruction-prefix budget.

## Validation after tightening

`node scripts/measure-surface.mjs`:

```
surface       old_tokens new_tokens reduction
tools             15961        122     99.2%
router            17005        305     98.2%
combined          32966        427     98.7%
PASS: surface and router are inside the spec budgets
```

Interpretation, stated conservatively: the two measured components can shrink
from ~33K to ~427 tokens. That does **not** prove an 8K total step, because the
~20K residual and message history are outside this measurement. It proves the
core primitives meet their budgets; a lean harness is still required for the
total claim.

## Verification

`npm run check`:

- repository checks: **9/9**
- surface budget: **PASS** (tools 15,961 -> 122; router 17,005 -> 305; combined 32,966 -> 427)
- tests: **109/109**
