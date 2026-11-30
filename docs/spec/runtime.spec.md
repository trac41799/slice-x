# Spec — SLICE-X runtime v0.2

**Status:** Accepted for implementation · 2026-11-30
**Owner:** repository maintainer
**Governing decisions:** ADR-0001 … ADR-0010

## Problem

SLICE-X is a design with no runtime. A harness cannot install it, so the
claims about lossless eviction, bounded state, graduated compaction, and
non-inferiority cannot be observed or measured. A user who wants to pilot it
must write the six planes from scratch.

## Actors

| Actor | Goal |
|---|---|
| Harness developer | Install one plugin; get a manifest every turn |
| Agent operator | Spend fewer context tokens without losing acceptance |
| Evaluator | Compare plugin vs bare harness on the same tasks |
| Maintainer | Change a threshold without changing code |

## What changes

1. `@slice-x/core` implements the six interfaces: ledger, state, layers,
   budget, assembler, evidence.
2. `@slice-x/runtime` composes them behind one lifecycle and one policy file.
3. `@slice-x/opencode` adapts the runtime to OpenCode's plugin hooks.
4. `@slice-x/eval` runs paired arms (plugin vs `--pure`) and reports context
   efficiency and acceptance.

## Acceptance scenarios (BDD)

### Feature: Lossless ledger

```gherkin
Scenario: A checkpoint never removes a ledger event
  Given a ledger with 40 events
  When a checkpoint is written over events 1 to 20
  Then the ledger still contains all 40 events
  And a checkpoint event records the range

Scenario: An evicted event is recoverable by handle
  Given an event with a handle that was excluded from the prompt
  When recall is called for a term in that event
  Then the original event is returned
```

### Feature: Bounded task state

```gherkin
Scenario: Constraints and acceptance survive pressure
  Given an L1 state with 2 constraints, 2 acceptance criteria, and 20 closed decisions
  When the state exceeds its token cap
  Then both constraints and both acceptance criteria remain inline
  And closed decisions are replaced by one L2 handle

Scenario: The state can be restored without the transcript
  Given an L1 state and one recall call
  When the session resumes
  Then the goal, constraints, acceptance, and next action are present
```

### Feature: Injection budget

```gherkin
Scenario: Every candidate is accounted for
  Given 12 candidates and a usable budget of 10K tokens
  When the budget admits them
  Then every candidate appears in included or excluded
  And included tokens per bucket stay within their caps unless protected

Scenario: A protected item is admitted over the cap
  Given a protected L1 item larger than the pinned cap
  When the budget admits candidates
  Then the L1 item is included
  And the overflow is visible in the manifest

Scenario: A large tool result is reduced at the boundary
  Given a tool result of 20K tokens
  When it crosses the execution boundary
  Then the inline item is at most 4K tokens
  And the full bytes are stored behind a handle
```

### Feature: Graduated compaction

```gherkin
Scenario: Pressure below the soft threshold does not checkpoint
  Given occupancy at 0.30 of usable
  When the scheduler decides
  Then the action is keep
  And no checkpoint is written

Scenario: Pressure above the hard threshold checkpoints once
  Given occupancy at 0.70 of usable and at a boundary
  When the runtime plans the turn
  Then one checkpoint is written
  And the next plan at the same occupancy does not write a second checkpoint

Scenario: The cache prefix is stable without a checkpoint
  Given two consecutive plans with no checkpoint
  When both manifests are rendered
  Then their cachePrefixHash values are equal

Scenario: A checkpoint invalidates the cache prefix
  Given a plan before a checkpoint
  When a checkpoint is written and the next plan is rendered
  Then the cachePrefixHash differs
```

### Feature: OpenCode adapter

```gherkin
Scenario: The current user message is never removed
  Given an OpenCode session with 30 messages
  When the plugin transforms the request above the hard threshold
  Then the last user message text is unchanged

Scenario: One manifest is written per request
  Given a plugin-enabled session
  When one request is transformed
  Then exactly one manifest line is appended

Scenario: A missing window falls back to static thresholds
  Given no model window metadata
  When the plugin plans the turn
  Then the scheduler reports missing-meter
  And the request is not blocked
```

### Feature: Evidence

```gherkin
Scenario: Sufficiency reports a missing acceptance criterion
  Given a state with acceptance criterion "tests pass"
  When the assembled prompt omits it
  Then sufficiency returns a gap naming the criterion

Scenario: Anchor retention is measured after a checkpoint
  Given a checkpoint that covers a file path and an error code
  When retention is scored
  Then the score counts both anchors
```

## Contracts

- Event, TaskState, and Manifest conform to `spec/*.schema.json`.
- `Manifest` remains strict: no extra properties. Metrics go to `metrics.jsonl`.
- Policy is data; `scripts/check.mjs` validates the storm guard.

## Non-goals

- Model routing, prompt content, training, UI.
- Multi-agent state merge (v0.3).
- Semantic embeddings for recall (v0.2 uses lexical scoring).
- A hosted service.

## Success is observed as

1. `npm test` green with unit, contract, and BDD suites.
2. `node scripts/check.mjs` green.
3. A paired OpenCode pilot where the plugin arm has equal acceptance and
   lower context tokens per accepted task, or a recorded null result.
4. A Terminal-Bench 4.0 attempt with the exact command, environment, and
   either scores or a named blocker.
