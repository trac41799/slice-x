# adapters/local

Binds the interfaces to a self-hosted runtime (vLLM, llama.cpp, Ollama).

## Mapping

| Interface | Mechanism |
|---|---|
| Assembler cache | KV/prefix cache; pin the immutable prefix |
| Execution | Local container or process sandbox |
| Compaction | Fully local checkpoints |
| Tool surface | Client-side search/deferral |

## Notes

- Context windows are usually smaller; lower `usable_ratio` and test the knee.
- Prefix cache reuse depends on exact tokenization; avoid whitespace drift.
- Local models may lack reliable tool calling; prefer the execution plane.

## Anti-patterns

- Assuming a 128K window is usable at 128K.
- Sharing a sandbox between runs.
