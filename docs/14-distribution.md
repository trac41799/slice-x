# 14 - Distribution across harnesses

The same reduction boundary ships in two shapes: a native OpenCode plugin and a
portable MCP proxy. The proxy is the only surface the five harnesses share, so
it is the distribution mechanism for Codex, Claude Code, Antigravity, and Pi.
OpenCode gets both.

## Coverage matrix

| Harness | Mechanism | Compressed | Not compressed |
|---|---|---|---|
| OpenCode | plugin `tool.execute.after` + optional MCP proxy | built-in tool output, MCP results | model text, prompts |
| Codex | MCP proxy | MCP tool results | Codex shell/read/edit output |
| Claude Code | MCP proxy | MCP tool results | Claude built-in tool output |
| Antigravity | MCP proxy | MCP tool results | Antigravity built-in tools |
| Pi | MCP proxy | MCP tool results | Pi built-in tools |

The four MCP-only harnesses do not expose a portable hook that can rewrite a
built-in tool result. Claiming otherwise would be false. The proxy reduces the
MCP surface, which is the surface that grows without bound in long sessions.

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
| Claude Code | runs `claude mcp add --scope user slicex -- node <repo>/packages/mcp/src/server.js` |
| Antigravity | merges `slicex` into `~/.gemini/config/mcp_config.json`, keeping existing servers |
| Pi | runs `pi mcp add slicex -- node <repo>/packages/mcp/src/server.js` |

The installer also creates `.slicex/mcp.json` in the project if it is missing,
and merges the servers already registered in that harness into
`~/.slicex/mcp.json` (Codex via `codex mcp list --json`, the others from their
JSON config). Existing global entries win, so re-running the installer never
overwrites an edit.

## Upstream config

```json
{
  "maxTokens": 4000,
  "servers": {
    "browser": {
      "command": "npx",
      "args": ["-y", "@playwright/mcp@latest"]
    }
  }
}
```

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

A reduced result keeps a preview and returns a handle plus the artifact path.
Full bytes stay in `.slicex/artifacts/`. Image parts are written as files; the
base64 payload never enters the model context. Every call appends to
`.slicex/metrics.jsonl`, so `/slicex-stats` and `npm run stats` include it.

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
