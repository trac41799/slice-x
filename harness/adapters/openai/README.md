# adapters/openai

Binds the interfaces to the OpenAI Responses API.

## Mapping

| Interface | Mechanism |
|---|---|
| Assembler cache | Automatic prefix caching; keep the prefix byte-stable |
| Execution | Code interpreter or external sandbox |
| Tool surface | Function calling; defer definitions client-side |
| Compaction | Client-side checkpoints (no server compaction equivalent) |

## Notes

- Prefix caching is automatic but still prefix-based: ordering rules apply.
- Tool definitions count against the same window; apply the execution plane.
- Store `previous_response_id` only as a convenience, never as the ledger.

## Anti-patterns

- Assuming caching removes the need for budget control.
- Letting the provider's stored response replace the local ledger.
