# 0009 — OptCompact as the reference compaction scheduler

- **Status:** Proposed
- **Date:** 2026-11-30

## Context

SLICE-X defines graduated thresholds (soft 0.45, hard 0.65) but not how to choose
them per model, session, or growth rate. OptCompact v0.5.0 provides a deterministic
scheduler: hazard × re-derivation cost, rate-distortion fidelity, boundary
checkpoints, and a renewal-reward interval. Its simulator reports 88% per-event
reduction at 99.6% critical recall, with all-need coverage at 90.6% versus 96.8%
for a fixed 80% policy.

## Decision

Adopt OptCompact as the **reference scheduler** behind a `CompactionScheduler`
interface. SLICE-X keeps the storage contract: the scheduler decides *when* and
*how much*; a `CheckpointSink` writes an L2 view and never deletes L0.

Static thresholds remain the fallback when the token meter, window, or unit
metadata is unavailable.

Adoption is staged:

1. Calibration: use `planSchedule` and the simulator to set static thresholds.
2. Evidence: use ARS and CER in Gate 5 and the manifest.
3. Runtime: wire `decide`/`decideCheckpoint` after the sink and manifest tests pass.

## Consequences

- Triggering becomes adaptive instead of a fixed percentage.
- We inherit OptCompact's assumptions: exponential reuse decay, prefix-only cuts,
  calibrated fidelity. These must be reported, not hidden.
- We must build the non-destructive sink; the shipped DSH path replaces a region.
- We must calibrate `d_min`/`d_max`/`typeCeiling` per summarizer before trusting
  the quality estimates.

## Alternatives rejected

- **Adopt the DSH plugin as-is.** Fast, but inherits destructive compaction and
  bypasses L0/L2.
- **Keep static thresholds only.** No adaptation to growth, prices, or model.
- **Build a new scheduler.** Duplicates a tested model with no added evidence.
