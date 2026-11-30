# Architecture Decision Records

One decision per record. Accepted ADRs are immutable; supersede with a new number.

| ADR | Decision | Status |
|---|---|---|
| [0001](0001-lossless-ledger.md) | Keep an append-only source ledger; never delete context | Accepted |
| [0002](0002-non-destructive-compaction.md) | Compaction is a read-time view, not a rewrite | Accepted |
| [0003](0003-execution-boundary.md) | Code Mode is a first-class plane | Accepted |
| [0004](0004-cache-ordering.md) | Immutable-first prompt ordering with tail reminders | Accepted |
| [0005](0005-quality-noninferiority.md) | Ship only on non-inferiority vs full-context baseline | Accepted |

Format: [MADR](https://adr.github.io/madr/) adapted.
