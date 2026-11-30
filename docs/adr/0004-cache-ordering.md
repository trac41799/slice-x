# 0004 — Immutable-first prompt ordering

- **Status:** Superseded by [0006](0006-cache-breakpoint-placement.md)
- **Date:** 2026-11-30

## Context

Prompt caching matches the longest identical prefix. A single changed byte near the front invalidates everything after it. Cloudflare found first-request cache hits of only 14–26% despite 11K–21K identical tokens, because a repository-specific section sat before the only cache breakpoint. Splitting the prefix cut cost from $2.47 to $2.02 per review.

## Decision

Order the prompt immutable → mutable:

1. system contract
2. tool index
3. L3 index
4. L2 checkpoint
5. **L1 state** ← breakpoint
6. recent verbatim
7. JIT evidence
8. current message

Never re-render the prefix per turn. Deliver changed block values as tail reminders. Refresh only at natural cache-loss moments.

## Consequences

- L1 changes sit after the breakpoint; they do not invalidate the prefix.
- Truncation cutoffs move in batches (e.g. every 8 messages), not per turn.
- Requires a manifest field for the prefix hash.

## Alternatives rejected

- **Dynamic system prompt.** Maximum freshness, minimum cache.
- **Reminder-in-system.** Same cache failure as above.
- **No reminders.** Changed values go stale until refresh.
