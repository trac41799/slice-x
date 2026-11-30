# core/budget

**Plane:** I — admission and caps.

## Contract

```ts
admit(candidates: Candidate[]): Item[]
usage(): BucketUsage
```

## Requirements

- Apply the four-question admission test.
- Enforce `min(fixed_cap, ratio × usable)` for every cap.
- Enforce the compaction-storm invariant before selecting.
- Enforce the eviction ladder; never evict protected items.
- Cap recall expansion at 2 per turn; protect the last 2 verbatim turns.
- Emit `included` / `excluded` records for the manifest.

## Inputs

Candidates with `id`, `tokens`, `source`, `score`, `protected`.

## Outputs

Ordered selected items plus per-bucket usage.

## Anti-patterns

- First-in-first-out selection.
- Treating all tool output as equally valuable.
- Filling slack.

## Invariants

3, 5, 8, 10.
