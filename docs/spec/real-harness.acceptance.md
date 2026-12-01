# Acceptance examples - real-harness benchmark

**Spec:** [`real-harness.spec.md`](real-harness.spec.md)
**Status:** Accepted - 2026-12-01

Each scenario is a behavior a reviewer can check. The "proven by" line names
the automated check or the command that demonstrates it.

## Feature: S2 preparation

```gherkin
Scenario: Parent sources are restored and the fix tests are kept
  Given a real fix commit that changed src/skills.py and added a failing test
  When prepare extracts the fix tree and the parent src/skills.py
  Then src/skills.py matches the parent blob
  And the test file matches the fix blob
  And the new test fails before the agent starts

Scenario: The lean arm does not discover project instructions
  Given a project with a .opencode directory and an AGENTS.md
  When prepare runs with --lean
  Then both paths are renamed with a .hidden suffix
  And the isolated profile has no project instruction file

Scenario: A failed extraction stops the run
  Given a fix commit that does not exist
  When prepare runs
  Then the command exits non-zero
  And no task directory is reported as ready
```

Proven by: `scripts/real-harness.mjs prepare`; the 357d8f36f RED check
(2 failed in 27.6s) and the fix-commit baseline (38 passed, 1 environment
failure named).

## Feature: Token accounting

```gherkin
Scenario: Every provider token class is counted
  Given step one with input 100, cache read 1000, cache write 20, output 10, reasoning 5
  And step two with input 50, cache read 2000, cache write 0, output 7, reasoning 3
  When the log is parsed
  Then steps is 2
  And total is 3195

Scenario: Malformed lines are ignored
  Given a log with one step_finish and one non-JSON line
  When the log is parsed
  Then steps is 1
  And total equals that step's five token classes

Scenario: A provider failure is not a zero-token run
  Given a log containing only an error event and no step_finish
  When the pair command is asked to record it
  Then the command refuses
  And no pair row is written
```

Proven by: `packages/eval/test/real-harness.test.js` ("parseStepTokens ...").

## Feature: Paired report

```gherkin
Scenario: A regressed task is named
  Given a task whose lean total is 1200 and bare total is 1000
  When the pair is aggregated
  Then the aggregate percent is negative only if other tasks outweigh it
  And the task appears in regressions

Scenario: The aggregate is token-weighted, not an average of percentages
  Given task A at -90% on 1000 bare tokens
  And task B at -10% on 100000 bare tokens
  When the pair is aggregated
  Then the aggregate percent is close to -10%
```

Proven by: `packages/eval/test/real-harness.test.js` ("aggregate sums tasks and
flags regressions and quality failures").

## Feature: Claim gate

```gherkin
Scenario: Two tasks cannot support the claim
  Given an aggregate of -54.9% over two tasks
  When the gate runs
  Then the result is FAIL with a sample-size reason

Scenario: The measured 47.7% cannot support the claim
  Given an aggregate of -47.7% over three tasks with no regressions
  When the gate runs
  Then the result is FAIL with an aggregate reason

Scenario: One regression is reported without erasing an aggregate win
  Given an aggregate of -55% over four tasks
  And one task at +8.7%
  When the gate runs
  Then the target gate is PASS
  And the consistency flag is FAIL and names that task

Scenario: A uniform claim needs no regression
  Given an aggregate of -55% over four tasks
  And every task is at or below zero
  When the gate runs
  Then the target gate is PASS
  And the consistency flag is PASS

Scenario: Clean evidence passes
  Given an aggregate of -55% over three tasks
  And every quality gate is green
  And every test file is byte-identical
  When the gate runs
  Then the result is PASS
```

Proven by: `packages/eval/test/real-harness.test.js` ("gate requires ...") and
`scripts/real-harness.mjs report`.

## Feature: Test immutability

```gherkin
Scenario: An edited test fails the gate
  Given a SHA-256 map of the gate tests from the fix commit
  When one test byte changes in the task tree
  Then verifyHashes returns false
  And the report lists the task in dirtyTests

Scenario: A missing post-run hash is not treated as unchanged
  Given a task where the test tree was deleted before hashing
  When the pair is aggregated without testsVerified
  Then the task appears in dirtyTests
  And the gate refuses to pass
```

Proven by: `packages/eval/test/real-harness.test.js` ("hashFiles and
verifyHashes ...").

## Feature: Capability-aware profile

```gherkin
Scenario: Step-saving tools survive a surface cut
  Given the lean profile
  When its tool map is read
  Then bash, read, apply_patch, grep and glob are enabled
  And no tool is disabled only because its schema is large

Scenario: A bounded read is returned whole
  Given a read of 200 lines inside the requested bound
  When the plugin runs
  Then the result is not sliced
  And no artifact is written into the worktree
```

Proven by: `packages/opencode/test/plugin.test.js` (bounded read and
`SLICE_X_HOME` cases); the profile map is recorded in the run script and the QA
record.
