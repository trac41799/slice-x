# Optional dashboard and native panel

Status: optional and read-only. Neither surface is installed by default and
neither is part of the benchmark evidence path.

## Native desktop panel (OpenCode Desktop 2.2+)

OpenCode Desktop 2.2 and newer load a plugin GUI bundle through
`@opencode/plugin/gui`. The `@trace-dev-417/opencode-desktop` package uses it to add a
**slice-x savings** command and a `slice-x` side-panel tab inside the app. The
panel shows the same summary as the web dashboard, for the current session's
project directory.

Verified against OpenCode Desktop 2.4.3 (`opencode-cli 2.4.3-x64`).

### Install

1. Stage and publish the package (maintainer step):

   ```bash
   npm stage publish --workspace @trace-dev-417/opencode-desktop --access public --tag latest
   npm stage approve <stage-id>
   ```

   Staging uploads the tarball without a 2FA prompt; `approve` performs the
   proof-of-presence check and makes the version live. The package sets
   `publishConfig.access: public`. Until it is approved, a registry spec cannot
   resolve; there is no supported local install path yet (see the loader note
   below).

2. Add the package to the **`plugins`** array in
   `~/.config/opencode/opencode.json`:

   ```json
   { "plugins": ["@trace-dev-417/opencode-desktop"] }
   ```

   The key is `plugins`, plural. A singular `plugin` key is ignored.

3. Reload the window, then run **slice-x savings** from the command palette. The
   command opens the `slice-x` tab in the side panel.

For local development, `npm pack` works, but the OpenCode loader accepts
registry and Git package specs only: a local tarball or `file:` path fails with
`Package checks only support registry and Git package specs`. Seeding
`~/.cache/opencode/npm/<name>@latest/<generation>/node_modules/<name>` satisfies
the loader because it reuses the newest generation, but that is a maintainer
shortcut, not an install path to document for users.

### What it reads

The panel calls the `summary` method on the plugin's `slice-x.desktop` RPC. The
server half reads `.slicex/metrics.jsonl` under the session's project directory;
`SLICE_X_HOME` overrides the location. The numbers come from
`packages/desktop-gui/src/summary.js`, the same module the web dashboard uses, so
the two surfaces cannot drift.

The panel refreshes on open and on its refresh button. It does not poll, and it
writes nothing.

### Limits

- OpenCode Desktop 2.4.3 exposes V2 tool hooks only. The V1 plugin in
  `packages/opencode/src/plugin.js` fails to load there with
  `Plugin must export a default definition with an id and an effect or setup
  function`, so tool-boundary reduction and the per-turn budget stay CLI-only
  until they are ported to V2 hooks. The panel and dashboard still display
  records written by the CLI harnesses.
- The panel shows zeros when the project has no `.slicex/metrics.jsonl`. That is
  the honest empty state, not an error.

## Web dashboard

The dashboard remains for harnesses without a plugin GUI, and for a browser when
the desktop panel is not installed.

### Quick start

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

### What it shows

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
| OpenCode | `opencode`, `~/.config/opencode`, `~/.local/share/opencode` | Native panel in OpenCode Desktop 2.2+; dashboard in a browser otherwise |
| Antigravity | `antigravity`, `~/.antigravity`, `~/.config/Antigravity` | Open the dashboard in the integrated browser |
| Claude Code | `claude`, `~/.claude` | Terminal stats via `session-stats.mjs` |
| Codex | `codex`, `~/.codex` | Terminal stats via `session-stats.mjs` |
| Pi | `pi`, `~/.pi` | Terminal stats via `session-stats.mjs` |

The installer prints the same suggestion:

```bash
node scripts/install-harness.mjs --harness opencode
```

`--gui` is optional. It writes only the OpenCode command file
`~/.config/opencode/command/slicex-gui.md`; it installs the dashboard command,
not the native panel, and it does not change the agent configuration.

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
- The budget remains opt-in. Neither surface can enable it for a running
  OpenCode process.
