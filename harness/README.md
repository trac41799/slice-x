# Harness scaffold

Plugin layout for a conforming implementation. Each folder states its contract; implementations are intentionally absent.

```
core/        the six planes
adapters/    model and runtime bindings
policies/    tunable thresholds as data
evals/       needle suite and non-inferiority protocol
```

## Rules

- Core depends on interfaces only, never on an adapter.
- Adapters translate; they do not make context decisions.
- Policies are data; changing a threshold must not require code.
- One plane per folder; no cross-plane imports except through `core/contracts`.

Adapter folders are reference contracts for v0.2. No implementation is shipped
until the core planes exist.

## Build order

`ledger → state → budget → assembler → evidence → execution`.

## Conformance

Implement [docs/06-interfaces.md](../docs/06-interfaces.md), emit a manifest every turn, pass the ten invariants.
