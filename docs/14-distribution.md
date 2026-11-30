# 14 - Distribution across harnesses

The same reduction boundary ships in two shapes: a native OpenCode plugin and a
portable MCP proxy. The proxy is the only surface the five harnesses share, so
it is the distribution mechanism for Codex, Claude Code, Antigravity, and Pi.
OpenCode gets both.

## Coverage matrix

| Harness | Mechanism | Compressed | Not compressed |
|---|---|---|---|
| OpenCode | plugin `tool.execute.after` + optional MCP proxy | built-in tool output, MCP results | model text, prompts |
| Claude Code | `PostToolUse` hook (`updatedToolOutput`) + MCP proxy | built-in tool output, MCP results | model text, prompts |
| Pi | `tool_result` extension + MCP proxy | built-in tool output, MCP results | model text, prompts |
| Codex | `PostToolUse` hook (`updatedMCPToolOutput`) + MCP proxy | MCP results | Codex shell/read/edit output |
| Antigravity | MCP proxy | MCP results | Antigravity built-in tools |

The limit is per harness, not a blanket rule. Claude Code's `PostToolUse`
schema has `updatedToolOutput` for every tool, and Pi's `tool_result` event can
replace `content` for every tool, so both reduce built-in output. Codex's
`PostToolUseHookSpecificOutputWire` exposes only `additionalContext` and
`updatedMCPToolOutput`, with no `updatedToolOutput`; Antigravity's `app.asar`
contains no `PostToolUse`/`updatedToolOutput`/`tool_result` hook. For those two,
the MCP proxy is the only output surface that can be reduced. The binary/type
evidence is recorded in [qa/distribution-2026-11-30](qa/distribution-2026-11-30.md).

## Install

Dry run for every harness (nothing is written):

```bash
npm run install:harness
```

Apply one harness:

```bash
npm run install:harness -- --harness codex --write
npm run install:harness -- --harness claude --write
npm run install:harness -- --harness antigravity --write
npm run install:harness -- --harness pi --write
npm run install:harness -- --harness opencode --write
```

`--project <dir>` selects where the starter `.slicex/mcp.json` is created
(default: the current directory). `--json` prints the plan as JSON.

### What `--write` does per harness

| Harness | Action |
|---|---|
| OpenCode | writes `~/.config/opencode/plugins/slice-x.ts` and `~/.config/opencode/command/slicex-stats.md` |
| Codex | runs `codex mcp add slicex -- node <repo>/packages/mcp/src/server.js` |
| Claude Code | runs `claude mcp add --scope user slicex -- node <repo>/packages/mcp/src/server.js` and adds one `PostToolUse` hook to `~/.claude/settings.json` |
| Antigravity | merges `slicex` into `~/.gemini/config/mcp_config.json`, keeping existing servers |
| Pi | runs `pi mcp add slicex -- node <repo>/packages/mcp/src/server.js` and writes the `slicex.ts` extension shim |

The installer also creates `.slicex/mcp.json` in the project if it is missing,
and merges the servers already registered in that harness into
`~/.slicex/mcp.json` (Codex via `codex mcp list --json`, the others from their
JSON config). Existing global entries win, so re-running the installer never
overwrites an edit.

## Upstream config

```json
{
  "maxTokens": 4000,
  "toon": "tables",
  "servers": {
    "browser": {
      "command": "npx",
      "args": ["-y", "@playwright/mcp@latest"]
    }
  }
}
```

`toon` applies to MCP calls only and accepts `false`, `"tables"` (default), or
`"auto"`. `"tables"` applies only to a uniform flat table: at least 8 rows,
identical keys, primitive fields. Nested schemas, primitives, and prose are
rejected even if the estimate is slightly smaller. `"auto"` removes the shape
gate for experiments; TOON must still be smaller than the text the model would
otherwise receive. The original JSON is kept as a `.json` artifact. It does not
affect built-in tool output in OpenCode, Claude Code, or Pi.

Resolution order:

1. `--config <path>` (exclusive)
2. `SLICE_X_MCP_CONFIG` (exclusive)
3. `~/.slicex/mcp.json` merged with `<cwd>/.slicex/mcp.json`; a project entry
   with the same name overrides the global one, and a project file does not
   hide the global servers.

The model sees one tool, `mcp`:

| Action | Input | Result |
|---|---|---|
| `servers` | none | configured server names |
| `list` | `server` | upstream tool names |
| `describe` | `server`, `tool` | required fields only |
| `call` | `server`, `tool`, `args` | result, reduced above `maxTokens` |

A reduced result keeps a head+tail preview and returns a handle plus the
artifact path. Full bytes stay in `.slicex/artifacts/`. Image parts are written
as files; the base64 payload never enters the model context. With `toon`
enabled, JSON-shaped results are re-encoded as TOON when smaller; the original
JSON is stored as a `.json` artifact. Every call appends to
`.slicex/metrics.jsonl`, including `format: "toon"` or `format: "text"`, so
`/slicex-stats` and `npm run stats` include it.

## Verify

```bash
npm run dist:check
```

The check validates all five templates, the non-destructive Antigravity merge,
and a real stdio handshake (`initialize`, `tools/list`, `tools/call`) against a
fixture upstream.

Per harness:

```bash
codex mcp list
claude mcp list
pi mcp list --json
```

Antigravity: the `slicex` entry appears under `mcpServers` in
`~/.gemini/config/mcp_config.json`.

Claude Code and Pi: read a file larger than 4K tokens, then check
`.slicex/metrics.jsonl` in the project. A `claude:Read` or `pi:read` entry with
`"reduced": true` means the hook/extension ran. Restart Claude Code or Pi after
installing, or reload the session, so the new hook/extension is loaded.

OpenCode: start a new session after the install, then run `/slicex-stats`.

## Remove

```bash
codex mcp remove slicex
claude mcp remove slicex --scope user
pi mcp remove slicex
```

OpenCode: delete `~/.config/opencode/plugins/slice-x.ts` and
`~/.config/opencode/command/slicex-stats.md`. Antigravity: delete the `slicex`
key from the config (the installer keeps a `.slicex.bak` copy on first write).
