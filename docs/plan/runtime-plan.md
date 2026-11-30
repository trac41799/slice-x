# Plan — SLICE-X runtime v0.2

**Spec:** [runtime.spec.md](../spec/runtime.spec.md) · **Date:** 2026-11-30

## Tickets

| ID | Slice | Blocked by | Verification |
|---|---|---|---|
| T1 | Package scaffold, TS config, policy loader | — | `npm run build` |
| T2 | Ledger: append, slice, query, JSONL persistence | T1 | unit + BDD lossless |
| T3 | L1 state: derive, cap, spill | T2 | unit + BDD state |
| T4 | Budget: caps, admission, eviction ladder, storm guard | T1 | unit + BDD budget |
| T5 | Layers: checkpoint view over L0 | T2 | unit + BDD lossless |
| T6 | Assembler + manifest + cache prefix | T4, T5 | unit + BDD cache |
| T7 | Scheduler: static + optcompact adapter | T1 | unit + BDD thresholds |
| T8 | Runtime lifecycle + execution envelope + evidence | T2–T7 | integration + BDD |
| T9 | OpenCode plugin adapter | T8 | hook tests + live load |
| T10 | Eval harness: paired pilot and report | T9 | pilot report + metrics |

## Coverage

| Spec acceptance | Ticket |
|---|---|
| Checkpoint never removes events | T5 |
| Evicted event recoverable | T8 |
| Constraints/acceptance survive | T3 |
| Restore without transcript | T3 |
| Every candidate accounted for | T4 |
| Protected over cap | T4 |
| Large result reduced | T8 |
| Below soft no checkpoint | T7 |
| Hard checkpoints once | T7, T8 |
| Cache stable / invalidated | T6 |
| Current user message preserved | T9 |
| One manifest per request | T9 |
| Missing window fallback | T7, T9 |
| Sufficiency gap | T8 |
| Anchor retention | T8 |

## Sequence

1. T1–T8 in one branch, each ticket test-first.
2. T9 after the core gate is green.
3. T10 runs the pilot in a scratch workspace, never in the repo.

## Branch / PR convention

Single branch `feat/runtime-v0.2`; each ticket is one commit with the ticket ID
in the subject and the verification command in the body. The PR links this plan
and the spec.

## Non-goals enforced

No embeddings, no multi-agent merge, no hosted service, no harness rewrite.
