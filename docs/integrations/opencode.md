# Integration — OpenCode

**Adapter:** `packages/opencode` · **Harness:** OpenCode 1.19.5
**Status:** working, measured in `docs/qa/pilot-2026-11-30.md`

## Install

```js
// <project>/.opencode/plugin/slice-x.js
export { default } from "file:///C:/Users/TracNguyen/Projects/slice-x/packages/opencode/src/plugin.js";
```

Set `SLICE_X_WINDOW` when the provider does not expose `model.limit.context`
(the `epam-dial` models do not):

```powershell
$env:SLICE_X_WINDOW = "128000"
opencode run --dir <project> --model <provider/model> --auto "..."
```

Every run writes `<project>/.slicex/`:

- `artifacts/` — full bytes for every reduced tool result
- `ledger.jsonl` — tool results and checkpoint events
- `metrics.jsonl` — per-reduction and per-compaction records
- `manifests.jsonl` — written by the generic runtime path, when used

## Hooks

| Hook | Use |
|---|---|
| `tool.execute.after` | Reduce results above 4K tokens to a handle + preview + artifact path |
| `experimental.session.compacting` | Inject goal, constraints, acceptance, open errors, next action, checkpoint |
| `chat.params` | Capture provider/model window |
| `event` (`session.compacted`) | Record compaction telemetry |
| `experimental.chat.messages.transform` | **Not used**; OpenCode keeps earlier history, so a rewrite adds tokens (ADR-0011) |

## What it buys

The pilot: 4/4 acceptance in both arms, **6.3% fewer context tokens**, equal
steps and tool calls, needle retained 4/4.

The reduction compounds: 24,882 tokens removed at the tool boundary became
91,327 fewer context tokens over six steps per task.

## Limits

- History is harness-owned. The adapter does not remove old turns.
- The ledger does not contain every user/assistant turn; it contains tool results
  and checkpoints. This is below invariant 1 and is a known gap.
- Native compaction is destructive. The preservation contract reduces the risk;
  it does not make compaction reversible.
- Tool-output reduction can hide detail the model needs. The artifact path is
  always present, and the model can read it with its normal `read` tool.

## Reproduce

```bash
node packages/eval/src/cli.js --tasks range,csv,retry,semver \
  --out "$TEMP/slice-x-pilot/repro" --timeout 600000
```
