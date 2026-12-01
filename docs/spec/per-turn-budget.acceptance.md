# Per-turn budget acceptance examples

These examples are normative. They map to the requirements in
`per-turn-budget.spec.md`. The unit tests named in the spec-code anchors are the
executable form; the Gherkin is the contract a reviewer can read.

## A1 - The hard cap holds

```gherkin
Scenario: a long transcript is capped at the budget
  Given a session with 40 messages and 49,610 estimated input tokens
  And a system estimate of 3,000 tokens
  And a tool estimate of 1,000 tokens
  And a turn budget of 16,000 tokens
  When the message transform runs
  Then the manifest reports afterTotalTokens at most 16,000
  And the manifest reports overBudget false
  And the manifest reports infeasible false
```

## A2 - The current request survives

```gherkin
Scenario: the current user request is never rewritten
  Given a current user message containing "ZEBRA42"
  And 39 older messages with large tool results
  When the message transform runs
  Then the view contains the exact text "ZEBRA42"
  And no synthetic message is the last message in the view
```

## A3 - Tool calls and results stay paired

```gherkin
Scenario: a retained tool call keeps its identifier
  Given an assistant message with a tool call "call_7" and its result
  When the message transform runs
  Then the view contains a tool part with callID "call_7"
  And the tool part has a state and an output
```

## A4 - The failure frame is pinned

```gherkin
Scenario: a failing assertion survives compaction
  Given an older bash result containing "assert 41 == 42" and "1 failed"
  And 20 newer non-test tool results
  When the message transform runs
  Then the manifest reports pinnedFailure true
  And the view contains "assert 41 == 42"

Scenario: a later green run clears the failure
  Given the same session
  When a newer bash result reports "1 passed in 0.12s"
  And the message transform runs
  Then the manifest reports pinnedFailure false
  And the view does not contain "ACTIVE FAILURE"
```

## A5 - Old output becomes a handle

```gherkin
Scenario: a large tool result is digested
  Given a bash result of 16,000 characters in the tail
  And a digest limit of 300 tokens
  When the message transform runs
  Then the rendered output contains "compacted bash"
  And it contains "full output: ledger:call_9"
  And it contains the original character count
  And the newest tool result keeps at most 3,000 tokens
```

## A6 - Duplicate output is collapsed

```gherkin
Scenario: the same read appears twice
  Given a read of "src/shared.py" with 200 characters of output
  And a second read of "src/shared.py" with byte-identical output
  When the message transform runs
  Then the second part contains "same as call"
  And the second part contains a hash
  And the second part keeps its callID
```

## A7 - The state block is deterministic

```gherkin
Scenario: state is extracted without a model call
  Given a session with a goal, a constraint, two files, one command and one failure
  When the state block is rendered twice
  Then the two strings are identical
  And the block contains GOAL, CONSTRAINTS, FILES, COMMANDS, HANDLES and ACTIVE FAILURE
```

## A8 - The prefix is stable between boundaries

```gherkin
Scenario: two turns without a boundary share a prefix
  Given turn 1 assembles a view and records prefixHash H1
  And no epoch boundary occurred
  When turn 2 adds one small user message
  Then the new prefixHash equals H1

Scenario: a boundary changes the prefix once
  Given turn 1 records prefixHash H1
  When 8 messages have fallen out of the tail
  And the message transform commits a new epoch
  Then the new prefixHash differs from H1
  And the manifest reports boundary true
```

## A9 - The input is not mutated

```gherkin
Scenario: planning leaves the stored transcript intact
  Given a deep copy of the input messages
  When the message transform runs
  Then the input messages deep-equal the copy
  And the request array is spliced to the new view
```

## A10 - The system budget keeps the environment

```gherkin
Scenario: a large catalog is dropped but the interpreter line survives
  Given a system array with an agent prompt, an environment line and a 20,000-character skill catalog
  And a system budget of 2,000 tokens
  When the system transform runs
  Then the environment line is present
  And the skill catalog is absent
  And the measured system tokens are at most 2,000
```

## A11 - Infeasible overhead is explicit

```gherkin
Scenario: the budget is smaller than system plus tools
  Given a turn budget of 3,000 tokens
  And a system estimate of 2,500 tokens
  And a tool estimate of 500 tokens
  When the message transform runs
  Then the manifest reports infeasible true
  And the manifest reports overBudget true
  And the view still contains the current user request
```

## A12 - The closed loop corrects an overshoot

```gherkin
Scenario: the previous step exceeded the budget
  Given the previous step reported 19,000 provider input tokens
  And the budget is 16,000 tokens
  When the next view is planned
  Then the manifest reports penalty 3,300
  And the effective budget is 12,700
  And the message budget is below 10,400

Scenario: two low turns relax the penalty
  Given a penalty of 1,000
  And two consecutive steps at 10,000 tokens
  When the next view is planned
  Then the penalty is 900
```

## A13 - Native compaction is skipped

```gherkin
Scenario: the compaction source is not capped twice
  Given the session compaction hook has fired
  When the message transform runs for the compaction source
  Then the message array is unchanged
  And the session flag is cleared
  And the next live request is capped normally
```

## A14 - The budget hook must fire

```gherkin
Scenario: a budgeted arm with no hook is invalid
  Given a run with SLICE_X_TURN_BUDGET=16000
  And three completed steps
  And no message-transform record in metrics.jsonl
  Then the harness marks the arm invalid
  And it does not report a token saving
```

## A15 - The quality and step gate

```gherkin
Scenario: the budget arm is accepted
  Given five paired real fixes
  And every gate test passes
  And every gate test file hash is unchanged
  And steps are at most 1.10 times bare
  And aggregate total is at most 0.50 times bare
  And per-step p50 is at most 0.50 times bare
  And p95 context is at most 1.10 times the budget
  Then the gate reports PASS for the pilot
  And the report lists per-task deltas

Scenario: one task regresses
  Given the aggregate passes
  But one task is 12% above bare
  Then the gate reports the regression
  And the claim is labelled with that exception
```
