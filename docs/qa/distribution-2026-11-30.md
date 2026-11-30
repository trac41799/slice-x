# Distribution verification - 2026-11-30

## Claim under test

"Only OpenCode compresses built-in tool output; Codex, Claude Code,
Antigravity, and Pi compress MCP results only."

That claim was **wrong** for Claude Code and Pi. The corrected, verified
coverage is below.

## Evidence per harness

| Harness | Surface found | Evidence | Status |
|---|---|---|---|
| OpenCode 1.19.5 | `tool.execute.after` plugin | fresh `opencode run` wrote `read 13,261 -> 4,000` | live pass |
| Claude Code (installed) | `PostToolUse` -> `updatedToolOutput` | binary schema: "Replaces the tool output before it is sent to the model"; hook unit tests; settings merge | contract pass, live blocked |
| Pi 1.5.0 | `tool_result` event -> `{ content }` | installed `types.d.ts`: "Fired after a tool executes. Can modify result."; shim resolves under Bun; handler tests | contract pass, live blocked |
| Codex 0.157.1 | `PostToolUse` -> `updatedMCPToolOutput` only | embedded schema `PostToolUseHookSpecificOutputWire` has `additionalContext`, `hookEventName`, `updatedMCPToolOutput`; no `updatedToolOutput` | contract pass, proxy registered |
| Antigravity (installed) | MCP only | `app.asar` has no `PostToolUse`, `updatedToolOutput`, or `tool_result` symbols; `mcpServers` is the config surface | contract pass |

## Live results

- **OpenCode**: a fresh process with the installer-written plugin reduced a
  13,261-token read to 4,000 and recorded the ledger entry.
- **Claude Code MCP proxy**: `claude mcp list` reports
  `slicex: ... Connected`.
- **Codex**: `slicex` is present in `codex mcp list`.
- **Pi**: `slicex` is in the global MCP list; the extension shim imports as a
  function under Bun.
- **Antigravity**: `slicex` is merged beside the existing `windows-mcp` and
  `rea`, with a `.slicex.bak` copy.

## Live blockers

- **Claude Code**: `Failed to authenticate: OAuth session expired and could not
  be refreshed`. The hook contract is verified from the installed binary and
  unit tests; a live tool call could not run.
- **Pi**: `402 Insufficient Balance` from OpenRouter. Pi reached the model call,
  which means the extension loaded without a startup error; the reduction path
  is covered by unit tests.

## Consequence

The distribution now ships three native tool-output adapters (OpenCode plugin,
Claude Code hook, Pi extension) and one narrow native hook (Codex MCP output)
plus the portable MCP proxy. The limitation is per harness, not a blanket
"everything except OpenCode".
