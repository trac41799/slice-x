# core/execution

**Plane:** X — Code Mode boundary.

## Contract

```ts
search(query: string, detail?: "name" | "summary" | "full"): ToolRef[]
run(code: string, opts: RunOptions): Promise<RunResult>
```

## Requirements

- Tool surface fixed at two tools; index ≤4K tokens.
- Typed API generated from the underlying spec.
- Fresh sandbox per run; no ambient network; no ambient credentials.
- Credentials injected by proxy/binding, never visible to generated code.
- One 4K envelope across `output + logs + full schemas`; excess externalized.
- Workspace mode `deny | read-only | copy-on-write`; default `read-only`.
- Serialization failures are typed, with an artifact pointer.
- Enforce step, token, and wall-clock budgets.

## Outputs

`{ output, artifacts, logs, usage }`.

## Anti-patterns

- Returning the full dataset.
- Running generated code with host mounts.
- Secrets in environment variables.
- One tool per endpoint.

## Invariants

5, 7, 8, 9.
