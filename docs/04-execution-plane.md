# 04 — Execution plane (Code Mode)

## Why this plane exists

A tool call transports data through the model. Code execution does not.

Without an execution boundary, two costs scale linearly with capability:

- **Tool surface** — every endpoint needs a schema in context.
- **Intermediate results** — every row, page, and file crosses the window to reach the next call.

Both are avoidable. The model writes a program; the program calls tools; only the final result returns.

## Contract

```ts
interface Execution {
  search(query: string, detail?: "name" | "summary" | "full"): ToolRef[];
  run(code: string, opts: RunOptions): Promise<RunResult>;
}

interface RunResult {
  output: unknown;            // reduced; combined envelope ≤4K tokens
  artifacts: ArtifactHandle[];// full data, outside context
  logs: string;               // tail preview only; full log externalized
  usage: { calls: number; tokens_in: number; tokens_out: number };
}
```

Normative rules:

1. **Two tools, not N.** Expose `search()` and `run()`. Tool count is constant.
2. **Typed API, not prose schemas.** Generate a typed interface from the underlying spec; the model imports it.
3. **Sandbox by default.** No ambient network, no ambient credentials, no filesystem escape.
4. **Reduce before return.** Filter, aggregate, join, paginate inside the sandbox. Return the answer, not the dataset.
5. **One envelope, one cap.** `output + logs + search(detail:"full")` counts against a single 4K-token budget. Excess is externalized with a head+tail preview, a handle, and the artifact path.
6. **Search returns references, not definitions.** Full schema only when requested; at most 2 full schemas per turn.
7. **Serialization is explicit.** Non-serializable return values produce a typed error with a pointer to the artifact, never silent stringification.

## Token math

| Case | Naive | Execution plane | Ratio |
|---|---|---|---|
| Cloudflare API, 2,500+ endpoints | 1.17M tokens of definitions | ~1K tokens, 2 tools | **99.9%** |
| MCP server, many tools | 150K tokens | 2K tokens | **98.7%** |
| Expense workflow | 2,000+ line items (200KB) | 2–3 results (1KB) | **99.5%** |
| Research workflow | 43,588 tokens | 27,297 tokens | **37%** |

The last row shows the honest floor: when the model must read most of the data anyway, savings are modest. Code Mode wins on *transport*, not on *reasoning*.

## Result serving (L1)

`ExecutionEnvelope` is the serving path used by the OpenCode plugin, the Claude
Code hook, the Pi extension, and the MCP proxy:

1. Results at or below 4K tokens pass through unchanged.
2. Larger results are written once to `.slicex/artifacts/` with a
   collision-safe name (`<tool>-<call>.txt`, then `-2`, `-3`, ...).
3. The model receives a handle, the full-result path, and a **head+tail**
   preview. The tail matters because failures usually sit at the end of a log
   or test transcript.
4. The full bytes remain readable, so the reduction is lossy in context but
   retrieval-lossless.

### TOON for MCP JSON

The MCP proxy can re-encode a JSON-shaped result as TOON before serving it.
This is a representation change, not a summary:

- The default `"tables"` gate applies only to a uniform flat table: at least 8
  rows, identical keys, primitive fields. Nested schemas, arrays of primitives,
  and prose are rejected before the size check.
- It is used only when the TOON encoding is smaller than the text the model
  would otherwise receive; otherwise the text path is used.
- The original JSON is always stored as `.json`, so the encoding remains
  retrieval-lossless.
- `"toon": false` disables it; `"toon": "auto"` removes the shape gate for an
  explicit experiment but keeps the size guard.

TOON is payload-dependent: it wins on uniform rows, loses on deeply nested
tool schemas, and does nothing for prose. The shape gate plus the size guard is
what makes it safe (`docs/qa/toon-2026-11-30.md`).

## Security model

| Risk | Control |
|---|---|
| Prompt injection reaching credentials | Credentials injected by a proxy/binding, never exposed to the sandbox |
| Data exfiltration | Egress disabled by default; explicit allowlist per run |
| Sandbox escape | V8 isolate / container with no host mounts; fresh instance per run |
| Tool confusion | Search returns a small candidate set; execution is explicit |
| Runaway loops | Step, token, and wall-clock budgets enforced by the executor |

Workspace modes for `RunOptions.workspace`: `deny` (default), `read-only`,
`copy-on-write`. No mode exposes the host filesystem directly.

Never place secrets in environment variables visible to generated code. Never let generated code hold a long-lived token.

## When to use

Use when **any** holds:

- Tool surface > 10K tokens or > 10 tools.
- A workflow needs ≥3 dependent calls.
- Results exceed 4K tokens but only aggregates matter.
- The API is large and mostly unused per task.

Do not use when:

- One trivial call with a small response.
- The model must reason over every intermediate item.
- The environment cannot provide a trustworthy sandbox.

## Relationship to other patterns

| Pattern | Where it runs | Trade-off |
|---|---|---|
| Code Mode (server-side) | Tool server | Fixed surface; no client change; sandbox on server |
| Code Mode (client-side) | Agent runtime | Full control; requires sandbox in the client |
| Programmatic tool calling | Model API | Similar savings; ties you to vendor API |
| Tool search / deferred loading | Client | Cheaper than schemas; still pays per matched tool |
| CLI wrapping | Agent shell | Self-documenting; broad attack surface |

Choose server-side Code Mode when you own the tool surface and want a fixed token cost with no client change.

## Anti-patterns

- **Schema dumping.** Generating one tool per endpoint and calling it "Code Mode."
- **Raw return.** Running code but returning the whole dataset to the model.
- **Implicit network.** Sandbox with ambient egress; the model can exfiltrate or wander.
- **Secret in env.** Credentials readable by generated code.
- **No artifact store.** Large outputs are truncated and lost instead of externalized.
- **Code as prose.** Asking the model to emit code in chat and running it elsewhere without isolation.

## Invariants enforced

- #5 reduction at source
- #8 intermediate data never crosses the boundary
- #9 fixed tool-surface cost
- #7 reversibility: artifacts keep full fidelity behind handles
