# core/state

**Plane:** L1 — bounded task state.

## Contract

```ts
get(): TaskState
patch(p: Partial<TaskState>): void
snapshot(): TaskState
```

## Requirements

- Schema-valid against `spec/task-state.schema.json`.
- Updated every turn before assembly.
- Hard cap 4K tokens; spill closed decisions and old handles at 3.5K.
- Keep active constraints, acceptance criteria, and unresolved errors inline.
- `nextAction` is always non-empty.
- Decisions carry evidence seq ids and may be superseded, never edited.
- `decisionsHandle` / `artifactsHandle` point to spilled content in L2.

## Resume test

Given only this object, a competent agent can continue the task. If not, the state is incomplete.

## Anti-patterns

- Prose summaries instead of fields.
- Accumulating raw tool output.
- Silent removal of constraints to fit the cap.

## Invariants

1, 3, 7.
