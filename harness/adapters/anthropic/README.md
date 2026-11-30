# adapters/anthropic

Binds the interfaces to the Claude Messages API.

## Mapping

| Interface | Mechanism |
|---|---|
| Assembler cache | `cache_control` breakpoints; immutable prefix first |
| Compaction | `compact-2026-01-12` (threshold, default 150K) or `compact-2026-09-04` (on-demand) |
| Trimming | `context_management.edits` (`clear_tool_uses`, `clear_thinking`) |
| Execution | Code execution tool or client-side sandbox |
| Tool surface | Deferred loading via tool search where available |

## Notes

- Server-side compaction cannot be combined with `context_management` on one request.
- Keep the compaction block first in `messages`, unmodified and signed.
- Prefer on-demand compaction when the application must keep recent turns verbatim.

## Anti-patterns

- Relying on the vendor compaction as the only memory.
- Mixing compaction strategies in one request.
