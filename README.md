# SLICE-X

A harness-agnostic, lossless context architecture for long-running agents.

**Thesis:** the context window is a *view* over durable state, not the state itself. Inject only what the next action needs; keep every eviction reversible; prove non-inferiority against a full-context baseline.

## Objective

```
maximize  Q / T
subject to Q >= Q_full - ε
```

- `Q` — task quality against acceptance criteria
- `T` — billed tokens per verified outcome
- `Q_full` — quality of the same harness with an unmanaged, full context

Efficiency without a quality floor is context loss. This design makes loss visible, reversible, and testable.

## The six planes

| Plane | Responsibility | Fails without it |
|---|---|---|
| **S** Source ledger | Append-only event log; the only source of truth | Summaries become the truth; loss is permanent |
| **L** Layer hierarchy | L1 state, L2 episodic, L3 semantic, L4 artifacts | Everything competes for the same window |
| **X** Execution boundary | Tools as a typed API; code runs in a sandbox; only reduced results cross | Tool schemas and intermediate data flood context |
| **I** Injection budget | Scored admission, deterministic ordering, hard caps | Context grows by accretion |
| **C** Cache contract | Frozen prefix, tail reminders, batched refresh | Prompt thrash silently multiplies cost |
| **E** Evidence loop | Sufficiency, recall, verification, non-inferiority | Degradation is undetected |

SLICE-X = **S** + **L** + **I** + **C** + **E**, crossed by **X**.

## The ten invariants

1. Nothing is deleted; only demoted.
2. Every injected token has a provenance handle.
3. L1 task state is always present and bounded.
4. Mutable content never precedes immutable content.
5. Tool output enters context only after reduction at the source.
6. Every summary is a view over L0, never over another summary.
7. Every context decision is reversible within one tool call.
8. Intermediate data never crosses the context boundary.
9. Tool-surface cost is fixed, not linear in API size.
10. Efficiency is only claimed against a measured quality floor.

Full rationale and evidence: [docs/01-principles.md](docs/01-principles.md).

## Repository map

```
docs/       design, principles, budgets, gates, integrations, ADRs, spec, plan
spec/       JSON Schemas: event, task state, context manifest
packages/   core planes, runtime, OpenCode adapter, eval harness
harness/    plugin scaffold: core planes, adapters, policies, evals
examples/   minimal reference loop
scripts/    repository checks and test runner
```

Start here:

1. [docs/00-overview.md](docs/00-overview.md) — problem and scope
2. [docs/02-architecture.md](docs/02-architecture.md) — how the planes fit
3. [docs/spec/runtime.spec.md](docs/spec/runtime.spec.md) — v0.2 acceptance
4. [docs/03-context-budget.md](docs/03-context-budget.md) — the numbers

## Status

`v0.2` — the six planes are implemented in `packages/core`, composed by
`packages/runtime`, and adapted to OpenCode by `packages/opencode`. The
optcompact scheduler is an optional driver; static thresholds are the fallback.
The OpenCode adapter reduces tool results at the source and injects the
preservation contract into native compaction. The pilot measured 4/4 acceptance
in both arms with 6.3% fewer overall context tokens and 52.0% fewer working-set
tokens ([docs/qa/pilot-2026-11-30.md](docs/qa/pilot-2026-11-30.md)).

## Install and run

```bash
npm install
npm test            # 81 unit, contract, BDD, and adapter tests
node scripts/check.mjs
```

The OpenCode adapter is a project plugin. Point it at this repository:

```js
// <project>/.opencode/plugin/slice-x.js
export { default } from "file:///C:/Users/TracNguyen/Projects/slice-x/packages/opencode/src/plugin.js";
```

Every request writes `.slicex/ledger.jsonl`, `.slicex/manifests.jsonl`, and
`.slicex/metrics.jsonl` in that project.

## Verify

```bash
node scripts/check.mjs && node scripts/test.mjs
```

Checks required docs, schema validity, policy arithmetic, runtime entrypoints,
and the full test suite.


## Evidence base

Design synthesized from 2026 publications:

- Anthropic — [The components of agent memory](https://www.anthropic.com/research/components-of-agent-memory) (Nov 2026)
- Anthropic — [Scaling Managed Agents](https://www.anthropic.com/research/managed-agents) (Apr 2026)
- Anthropic — [Harness design for long-running applications](https://www.anthropic.com/research/harness-design-long-running-apps) (Mar 2026)
- Anthropic — [Code execution with MCP](https://www.anthropic.com/engineering/code-execution-with-mcp)
- Cloudflare — [Code Mode: an entire API in 1,000 tokens](https://blog.cloudflare.com/code-mode-mcp/) (Feb 2026)
- Cloudflare — [Project Think](https://blog.cloudflare.com/project-think/) (Apr 2026)
- Cloudflare — [Markdown for Agents](https://blog.cloudflare.com/markdown-for-agents/) (Feb 2026)
- Cloudflare — [Cutting our inference bill by 68%](https://blog.cloudflare.com/obsessive-inference-optimization/) (Oct 2026)

## License

MIT. See [LICENSE](LICENSE).
