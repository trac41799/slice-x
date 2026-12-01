# Optional dashboard

Status: optional, read-only, localhost-only. It is not installed by default and
it is not part of the benchmark evidence path.

## Quick start

```bash
# Live dashboard, opens the browser
npm run gui -- --dir . --open

# Include provider step totals from a run log
npm run gui -- --dir . --log path/to/run.log --open

# One-shot JSON for a script or a screenshot
node scripts/slicex-gui.mjs --dir . --log path/to/run.log --once
```

The dashboard reads:

- `.slicex/metrics.jsonl` for tool-boundary savings, system transforms, and
  per-turn budget records;
- an optional OpenCode `--format json` run log for provider `step_finish`
  totals, p50/p95/max context, and the budget-compliance count.

It binds to `127.0.0.1` only, serves an inline HTML page, has no external
assets, and never writes to the project. The page refreshes every two seconds.
Use `--port` if the default detach port is busy.

## What it shows

- Tool-boundary tokens saved and the saving percentage.
- Per-tool calls, before/after, and saved tokens.
- Per-turn budget: turns, over-budget turns, boundaries, max assembled context,
  headroom against the cap, and the latest prefix hash.
- Sessions grouped by `sessionID`.
- Provider steps and total tokens when `--log` is supplied.

If the per-turn budget is off, the budget card says
`budget off; set SLICE_X_TURN_BUDGET=16000`. This is intentional: the dashboard
does not turn the budget on by itself.

## Harness detection

```bash
npm run harness:detect
```

The detector checks commands, config directories, and environment markers. It
marks OpenCode and Antigravity as GUI-capable, and Claude Code, Codex, and Pi as
CLI-only:

| Harness | Detection | GUI suggestion |
|---|---|---|
| OpenCode | `opencode`, `~/.config/opencode`, `~/.local/share/opencode` | Open the dashboard in the desktop app or a browser |
| Antigravity | `antigravity`, `~/.antigravity`, `~/.config/Antigravity` | Open the dashboard in the integrated browser |
| Claude Code | `claude`, `~/.claude` | Terminal stats via `session-stats.mjs` |
| Codex | `codex`, `~/.codex` | Terminal stats via `session-stats.mjs` |
| Pi | `pi`, `~/.pi` | Terminal stats via `session-stats.mjs` |

The installer prints the same suggestion:

```bash
node scripts/install-harness.mjs --harness opencode
```

`--gui` is optional. It writes only the OpenCode command file
`~/.config/opencode/command/slicex-gui.md`; it does not install a desktop
application or change the agent configuration.

```bash
node scripts/install-harness.mjs --harness opencode --write --gui
```

The command runs the dashboard with `--detach` on port `17873` and prints the
URL, so the agent can hand it to the OpenCode desktop browser.

## Limits

- The dashboard is a view over metrics, not a benchmark. It does not compute a
  bare baseline or a confidence interval.
- Tool savings are plugin-reported estimates; provider step totals require a
  run log.
- The detector is a convenience, not a security boundary. It reads standard
  config paths and PATH commands only.
- The budget remains opt-in. The dashboard can show that it is off; it cannot
  enable it for a running OpenCode process.
