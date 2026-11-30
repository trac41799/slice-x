# adapters/optcompact

**Plane:** L2 + E — compaction scheduling and quality evidence.
**Status:** Proposed; reference contract for v0.2.

## Contract

```ts
interface CompactionScheduler {
  decide(state: PolicyState): Decision;
  checkpoint?(state: CheckpointInput): CheckpointDecision;
  schedule?(state: ScheduleInput): SchedulePlan;
}

interface CheckpointSink {
  write(view: CheckpointView): void; // L2 only; never deletes L0
}
```

## Mapping

| SLICE-X | OptCompact |
|---|---|
| `contextTokens` | next-request estimate; `selectOccupancy` |
| units | L1/L2/L3/L4 handles with type, tokens, last reference, generation |
| `prices` | provider table; `fixedCallCost` is one summarizer call |
| active checkpoint | L2 view (`tokens`, `generation`, `fidelity`) |
| manifest | `Decision` fields + ARS + checkpoint range |

## Requirements

- L0 is never modified; the sink writes a view over a range.
- Keep the configured verbatim tail; snap cuts to a user-turn boundary.
- Apply the generation penalty and refuse to fold below `checkpointFloor`.
- Record `cer`, `expectedQualityLoss`, `reasons`, and the checkpoint range.
- Fall back to static `softRatio`/`hardRatio` when the meter or window is missing.
- Measure ARS before and after; block below `qualityFloor`.

## Anti-patterns

- Letting the harness backend delete the region without a ledger copy.
- Using `expectedGainTokens` as a quality metric.
- Treating simulator coverage as task success.
- Shipping uncalibrated `d_min`/`d_max`/`typeCeiling` defaults as measured values.

## Invariants

1, 2, 3, 6, 7, 10.
