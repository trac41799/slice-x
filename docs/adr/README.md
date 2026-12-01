# Architecture Decision Records

One decision per record. Accepted ADRs are immutable; supersede with a new number.

| ADR | Decision | Status |
|---|---|---|
| [0001](0001-lossless-ledger.md) | Keep an append-only source ledger; never delete context | Accepted |
| [0002](0002-non-destructive-compaction.md) | Compaction is a read-time view, not a rewrite | Accepted |
| [0003](0003-execution-boundary.md) | Code Mode is a first-class plane | Accepted |
| [0004](0004-cache-ordering.md) | Immutable-first prompt ordering | Superseded by 0006 |
| [0005](0005-quality-noninferiority.md) | Ship only on non-inferiority vs full-context baseline | Superseded by 0007 |
| [0006](0006-cache-breakpoint-placement.md) | Breakpoint after L3; L1 stays in the tail | Accepted |
| [0007](0007-two-tier-noninferiority.md) | Smoke/release tiers; baseline = best unmanaged policy | Accepted |
| [0008](0008-graduated-compaction.md) | Soft/hard/emergency thresholds; manage at the knee, compact above it | Accepted |
| [0009](0009-optcompact-scheduler.md) | OptCompact as reference scheduler behind a non-destructive sink | Proposed |
| [0010](0010-one-plugin-composed.md) | One plugin, two packages; compose, do not merge | Accepted |
| [0011](0011-opencode-tool-boundary.md) | OpenCode reduces at the tool boundary, not by rewriting history | Accepted |
| [0012](0012-baseline-adjusted-occupancy.md) | Occupancy is measured over the working set, not the fixed harness cost | Accepted |
| [0013](0013-total-tokens-and-l1.md) | Total tokens are primary; OpenCode is an L1 adapter | Accepted |
| [0014](0014-l2-lean-runner.md) | L2 is a separate lean runner for the >50% target | Accepted |
| [0015](0015-capability-aware-profile.md) | Keep step-saving tools; optimize total tokens subject to quality | Accepted |
| [0016](0016-real-harness-protocol.md) | S2 paired protocol and a mechanical >50% claim gate | Accepted |

Format: [MADR](https://adr.github.io/madr/) adapted.
