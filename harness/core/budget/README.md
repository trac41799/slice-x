# core/budget

**Plane:** I — admission and caps.

## Contract

```ts
admit(candidates: Candidate[]): Item[]
usage(): BucketUsage
```

## Requirements

- Apply the four-question admission test.
- Enforce bucket shares and hard caps from policy.
- Enforce the eviction ladder; never evict protected items.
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
