# core/evidence

**Plane:** E — sufficiency, recall, verification.

## Contract

```ts
recall(q: RecallQuery): Evidence[]
sufficient(prompt: Prompt, task: TaskState): Gap[]
verify(output: unknown, task: TaskState): Verdict
```

## Requirements

- Pre-flight: goal, constraints, acceptance, state, next action present.
- Recall resolves any handle to full fidelity.
- Verification uses tests or a separate calibrated evaluator.
- Record `recall_calls_per_task` and `evicted_then_recalled`.
- Escalate before generating with a known gap.

## Inputs

Prompt, task state, ledger, artifact store.

## Outputs

Gaps, evidence, verdict, escalation signal.

## Anti-patterns

- Self-grading.
- Generating with a missing constraint.
- Silent truncation instead of a gap.

## Invariants

1, 2, 3, 7, 10.
