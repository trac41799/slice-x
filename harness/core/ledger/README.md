# core/ledger

**Plane:** S — source of truth.

## Contract

```ts
append(e: Event): Seq
slice(q: SliceQuery): Event[]
query(text: string, k: number): Event[]
```

## Requirements

- Append-only. No update, no delete.
- Monotonic `seq`.
- Every event carries `provenance` and `tokens`.
- Tool results above the inline cap are stored by handle, with a short preview.
- Full-text search over events (SQLite FTS5 or equivalent).

## Outputs

Events, artifact handles, checkpoint ranges.

## Anti-patterns

- Mutating an event to "fix" history — append a correction instead.
- Storing only summaries.
- Storing handles without the bytes.

## Invariants

1, 2, 6, 7.
