# core/assembler

**Plane:** I + C — prompt construction and cache shape.

## Contract

```ts
render(selected: Item[], cache: CachePolicy): { prompt: Prompt; manifest: Manifest }
```

## Requirements

- Emit sections in immutable → mutable order.
- Place the cache breakpoint after L1 state.
- Never re-render the prefix mid-turn.
- Deliver changed block values as tail reminders, not system edits.
- Compute `cachePrefixHash`.
- Emit a complete manifest.

## Inputs

Selected items, policy, previous prefix hash.

## Outputs

Prompt blocks, manifest, prefix hash.

## Anti-patterns

- Interpolating timestamps or repo paths into the system prompt.
- Rebuilding the system prompt when memory changes.
- Omitting excluded items from the manifest.

## Invariants

2, 4, 6, 7.
