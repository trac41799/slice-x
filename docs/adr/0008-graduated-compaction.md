# 0008 — Graduated compaction thresholds

- **Status:** Accepted
- **Date:** 2026-11-30

## Context

A single hard trigger at 65% of usable conflated two different actions:
starting to manage pressure, and paying for a lossy summary. It also invited
the fair question: if quality starts to bend around 30% of the advertised
window, why wait until 65%?

Two facts resolve it:

1. 65% of **usable** is ~45% of the **advertised** window (`usableRatio 0.70`),
   already inside the 30–50% band.
2. Compaction is the expensive, lossy action. Eviction and tighter admission are
   cheap and reversible. They should happen earlier.

## Decision

Three thresholds on usable fill:

| Threshold | Default | Action |
|---|---|---|
| Soft | 0.45 (~31.5% advertised) | Stop growth: tighten admission, evict duplicates/low-score, prefer recall |
| Hard | 0.65 (~45.5% advertised) | Checkpoint at the next truncation boundary |
| Emergency | 0.85 | Checkpoint immediately |

Calibrate per model: `soft = measured knee`, `hard = min(knee + 0.15, 0.75)`.

## Consequences

- Management starts near the commonly cited 30% advertised; summarization does not.
- Compaction frequency stays low enough for the cache to survive.
- Policies gain `softRatio` and `hardRatio`; the checker enforces
  `soft < hard < emergency`.
- If the measured knee is lower, both thresholds move down; the design does not
  defend 65% as universal.

## Alternatives rejected

- **Compact at the knee.** Triples summarization cost and loss, destroys cache.
- **Single 65% trigger.** Conflates cheap management with expensive summary.
- **Compact at 90%.** No headroom for a long tool turn; overflow risk.
- **Fixed 30% compaction.** Correct instinct, wrong action at the wrong price.
