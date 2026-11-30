# Monitoring token savings per session

The L1 plugin writes one JSON line per tool call to `.slicex/metrics.jsonl` in
the project directory. There is now a command and a CLI over that ledger.

## Install the plugin (once)

The plugin was only loaded inside eval task copies. For your own sessions, create
`~/.config/opencode/plugins/slice-x.ts`:

```ts
export { default } from "file:///C:/Users/TracNguyen/Projects/slice-x/packages/opencode/src/plugin.js";
```

Restart OpenCode. New sessions in any project will write
`<project>/.slicex/metrics.jsonl`.

## `/slicex-stats`

The global command lives at `~/.config/opencode/command/slicex-stats.md`. In a
session, type:

```text
/slicex-stats
```

It runs `scripts/session-stats.mjs --dir .` and prints:

- tool calls, reduced calls, hit rate;
- tool output before → after, tokens saved, and the percentage of tool output;
- the session context (input + cache) and the saved share of that context;
- compaction starts and finishes recorded by the plugin;
- per-tool counts and savings.

Example on a real eval run:

```text
slice-x session stats
tool calls: 21 (2 reduced, 9.5%)
tool output: 183,000 -> 173,061 (saved 9,939, 5.4% of tool output)
session context: 1,182,396 (input+cache); tool savings = 0.8% of session context
```

The `saved` number is the **tool-output reduction at the boundary**, not the
total session saving versus a bare harness. The total-vs-bare number requires a
paired eval (`npm run real:validate`, `npm run l2:validate`).

MCP entries also carry `format`: `"toon"` when a JSON result was re-encoded,
`"text"` otherwise. A TOON entry's `tokensBefore` is the JSON text the model
would have received; `tokensAfter` includes the handle/path header. The
original JSON is at the artifact path in that header.

The `compactions` line counts the `compacting`/`compacted` events the plugin
records. `none recorded` means native compaction has not run in that session,
not that savings failed.

## Why auto-compaction may not fire

The L1 plugin does not start compaction. It hooks
`experimental.session.compacting`, which OpenCode calls only when native
compaction runs. Two conditions must hold:

1. The session must reach the model's overflow point. OpenCode 1.19.5 uses
   `context - output reserve` (or `limit.input - reserved` when the model
   defines an input limit). For `opencode-go/deepseek-v4.1-flash`
   (`context` 1,000,000, `output` 384,000, no `input` limit) that is at least
   **616K tokens**, so a 125K or 484K session will not auto-compact.
2. The plugin must be loaded. A global plugin loads when OpenCode starts, so a
   session opened before the install has no hook. Restart OpenCode; existing
   sessions are not retrofitted.

Use `/compact` (alias `/summarize`) to force a compaction and exercise the
hook immediately. After it finishes, `/slicex-stats` shows
`compactions: 1 finished (1 started)`.

## CLI

```bash
npm run stats -- --dir <project> --all
npm run stats -- --dir <project> --session <sessionID> --jsonl <run.jsonl>
npm run stats -- --run <dir-with-metrics.json>
```

- `--all` ignores the session filter (useful for an eval copy).
- `--jsonl` sums `input + cache.read + cache.write` from a recorded
  `opencode run --format json` file instead of calling `opencode export`.
- `--json` prints the aggregate object.
- `--run` reads an L2 `metrics.json` and prints total context, steps, tools,
  chunks, and cost.

## What the L1 ledger does and does not show

- It records every tool call the plugin sees, but it only **reduces** outputs
  above the 4,000-token threshold. On small outputs the hit rate is low.
- The tool-output percentage can look large while the session share is small:
  the fixed system/tool surface is not in the ledger.
- The L2 `metrics.json` is the total context of that run; it has no bare
  comparison inside it. The paired eval provides that comparison.
- The `session context` line needs `opencode export` (live) or `--jsonl`
  (recorded). If neither is available, only the tool-boundary numbers print.
