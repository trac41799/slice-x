# 0011 — OpenCode reduces at the tool boundary

- **Status:** Accepted
- **Date:** 2026-11-30
- **Supersedes:** the OpenCode portion of ADR-0010's message-view plan

## Context

The first OpenCode adapter rewrote `experimental.chat.messages.transform` to
drop older messages and inject an L1 note. Live trials showed the request still
carried the earlier history:

| Trial | Bare context | Plugin context | Result |
|---|---:|---:|---|
| range | 365,918 | 442,153 | −20.8% |
| range (in-place splice) | 365,612 | 601,308 | −64.5% |
| range (system state) | 365,590 | 413,351 | −13.1% |
| range (no early return) | 366,398 | 6,367,135 | quality fail, loop |

OpenCode kept the full message history in the provider request; the transform
only added the state note. Mutating the array in place did not remove history
either, and the note accumulated.

## Decision

The OpenCode adapter reduces context **where it is created**:

1. `tool.execute.after` writes any result above
   `policy.execution.resultTokensMax` (4K tokens) to `.slicex/artifacts/`, then
   replaces the inline result with a handle, a bounded preview, and the artifact
   path.
2. `experimental.session.compacting` injects the preservation contract: goal,
   constraints, acceptance, open errors, next action, and the active checkpoint.
3. `chat.params` records the model window; `event` records compaction telemetry.
4. The adapter does **not** rewrite message history. The generic message-view
   code remains in `session.js` for harnesses that expose a replaceable view.

## Consequences

- The pilot measured 4/4 acceptance in both arms and 6.3% fewer context tokens
  (`docs/qa/pilot-2026-11-30.md`).
- Only tool results are reduced. Long assistant/user history waits for native
  compaction or a harness hook that can replace history.
- The L0 ledger currently records tool results, checkpoint events, and state, not
  every user/assistant turn. That is below invariant 1 for OpenCode and is
  recorded as a gap, not hidden.
- A future OpenCode hook that replaces history would let the message view return
  without changing the tool-boundary layer.

## Alternatives rejected

- **Keep rewriting messages.** Measured to add tokens; no history removal.
- **Call `session.summarize` directly at our thresholds.** The SDK path was
  measured earlier not to fire the preservation hooks, so the contract would be
  lost.
- **Fork OpenCode.** Too large for the adapter's value.

## Evidence

`docs/qa/pilot-2026-11-30.md`; raw runs in
`%TEMP%\slice-x-pilot\trial2` … `trial12` and `pilot-final`.
