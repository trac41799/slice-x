# Per-turn budget hook probe - 2026-12-01

Status: **mechanism probe only**. This is not a benchmark and not a -50%
result. It answers one question: does the installed OpenCode call the message
hook on a real request, and does the plugin cap the request without deleting
stored history?

## Setup

- Host: OpenCode 1.19.5, `@opencode-ai/plugin` 0.0.47.
- Model: `opencode-go/deepseek-v4.1-flash`.
- Config: isolated `XDG_CONFIG_HOME` with the `build` agent and four tools
  (`bash`, `read`, `apply_patch`, and the built-in edit path); the plugin is
  loaded from the repository through `plugins/slice-x.ts`.
- Data: `XDG_DATA_HOME` points at the real OpenCode data directory so provider
  auth and the session database are available.
- Budget: `SLICE_X_TURN_BUDGET=16000`, `SLICE_X_TURN_BUDGET_SYSTEM=6000`,
  `SLICE_X_TURN_BUDGET_TOOLS=1500`, `SLICE_X_TURN_BUDGET_OUTPUT=1024`.
- Task: "Use bash to print probe.txt, then reply exactly TASK_DONE." The file
  contains `PROBE-7F3A: the per-turn budget hook is live.`

Command shape:

```powershell
$env:XDG_CONFIG_HOME="$root\config"
$env:XDG_DATA_HOME="C:\Users\TracNguyen\.local\share"
$env:SLICE_X_HOME="$root\data"
$env:SLICE_X_TURN_BUDGET="16000"
opencode run --format json --model opencode-go/deepseek-v4.1-flash `
  "Use bash to print probe.txt, then reply exactly TASK_DONE."
```

## Result

The run completed with `TASK_DONE`; bash printed the unique file content. Two
`step_finish` events:

| Step | Input | Cache read | Output | Reasoning | Total |
|---:|---:|---:|---:|---:|---:|
| 1 | 6,221 | 1,792 | 48 | 12 | 8,073 |
| 2 | 238 | 7,936 | 6 | 0 | 8,180 |

Both are below the 16,000 budget. The task is too small for the cap to bind;
this probe does not measure a saving.

The plugin wrote two message-transform records:

```json
{"hook":"messages.transform","turn":1,"beforeTokens":2043,"afterTokens":56,"afterTotalTokens":2080,"budgetTokens":16000,"systemTokens":524,"toolTokens":1500,"messageBudget":12376,"keptMessages":2,"syntheticMessages":1,"droppedMessages":0,"compactedParts":0,"historyLines":0,"boundary":false,"prefixHash":"b9bc388e217593e3"}
{"hook":"messages.transform","turn":2,"beforeTokens":6653,"afterTokens":175,"afterTotalTokens":6744,"budgetTokens":16000,"systemTokens":5069,"toolTokens":1500,"messageBudget":7831,"previousObservedTokens":8013,"keptMessages":3,"syntheticMessages":1,"droppedMessages":0,"compactedParts":0,"historyLines":0,"boundary":false,"prefixHash":"41e027c0587ca4e9"}
```

System-transform records:

```json
{"hook":"system.transform","before":524,"after":524,"kept":1,"dropped":0}
{"hook":"system.transform","before":5069,"after":5069,"kept":1,"dropped":0}
```

## What it proves

1. **The hook fires per request.** Two model steps produced two
   `messages.transform` records. A budgeted arm with no record is invalid, as
   the spec requires.
2. **The request is capped, not just the tool output.** The first view was 56
   tokens against a 2,043-token estimate; the second was 175 against 6,653.
   The cap was not binding, but the planner ran and reported the numbers.
3. **The closed loop reads the provider.** Turn 2 recorded
   `previousObservedTokens: 8013`, which is step 1's `input + cache.read`
   (6,221 + 1,792). The estimator is not the evidence.
4. **Stored history survives.** The session database has exactly **3
   messages** after the run (one user, two assistant steps) and 8 parts. The
   request-local splice did not delete the stored transcript.
5. **The first system estimate is late.** Turn 1 used the 524-token system
   value from the agent-generation hook; the main request's system view is
   5,069 tokens and is measured after the message hook. Turn 2 used 5,069. This
   confirms the hook order and the need for a conservative first-turn fallback
   plus the closed loop. The two prefix hashes differ for this reason, not
   because a boundary ran; `boundary` is false on both records.

## What it does not prove

- No compaction pressure: the transcript never approached the budget, so the
  digest, epoch, duplicate and failure paths did not run end to end.
- No quality comparison: the task is a one-file read, not a real fix.
- No total-token claim: two steps and 16K actual tokens are a mechanism check,
  not a paired result.
- No multi-session or compaction-interference check. Those remain tickets T7
  and T8.

## Artifacts

The raw log and JSONL live in `.tmp/probe-budget/` (untracked, per the
repository convention). The numbers above are copied from the live files; the
session id is `ses_dcff5d009ffeFmlOCD7BYIp2HO`.
