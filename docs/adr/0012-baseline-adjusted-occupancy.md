# 0012 — Baseline-adjusted occupancy

- **Status:** Accepted
- **Date:** 2026-11-30

## Context

A fresh OpenCode session already carries about **51K tokens** of system prompt,
tool definitions, and the first user turn. With a 128K window and
`usable = 0.70 × window = 89.6K`, fixed overhead is 57% of usable. Raw occupancy
therefore crosses the soft threshold before the agent reads anything, and crosses
hard after a single document.

The pilot showed the consequence: a checkpoint at 85K dropped task evidence,
the agent re-read it, and total tokens rose.

## Decision

Occupancy is measured over the **working set**, not the whole window:

```
capacity = usable - baseline
working  = used - baseline
occupancy = working / capacity
```

`baseline` is the first post-start provider measurement
(`input + cache.read + cache.write`) reported by the harness. If it is unknown,
the runtime falls back to `used / usable`.

The scheduler still uses soft 0.45, hard 0.65, emergency 0.85; the ratios now
apply to the space the agent can actually grow into.

## Consequences

- The runtime does not compact merely because the harness is heavy.
- A checkpoint is triggered by growth, which is what compaction can reclaim.
- `metrics.jsonl` records `baselineTokens`, `workingTokens`, and the adjusted
  occupancy, so the choice is auditable.
- A bad baseline (for example a first turn that already includes a huge tool
  result) can understate pressure; the emergency ratio and the absolute ceiling
  remain as guards.

## Alternatives rejected

- **Raise the global thresholds until the fixed cost fits.** Model-specific and
  brittle; small windows still storm.
- **Compact at the advertised percentage.** The fixed cost is not reclaimable by
  a summary, so the threshold would fire without reducing real pressure.
- **Ignore occupancy and compact on token growth only.** Loses the model-window
  guard for small windows.

## Evidence

`packages/runtime/test/runtime.test.js` — "baseline-adjusted occupancy ignores
the fixed system and tool overhead"; pilot metrics show baseline 53,176 on a
128K window.
