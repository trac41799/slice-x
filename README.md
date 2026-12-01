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
3. [docs/spec/x-plane.spec.md](docs/spec/x-plane.spec.md) — tool surface, Code Mode, router, total-token budgets
4. [docs/03-context-budget.md](docs/03-context-budget.md) — the numbers

## Status

`v0.3` — the six planes are implemented in `packages/core`, composed by
`packages/runtime`, and adapted to OpenCode by `packages/opencode`. The OpenCode
adapter is **L1**: it reduces tool results at the source and injects the
preservation contract into native compaction. It does **not** implement Code
Mode; OpenCode's plugin API cannot hide built-in tool schemas. The paired pilot
measured 4/4 acceptance in both arms, 6.3% fewer total context tokens (confounded
by the global `sqz` plugin; re-run pending), and 52.0% fewer working-set tokens
(diagnostic). The real-repo gate (5 regressions in `optcompact`) kept acceptance
in every completed run; the clean 15-pair run measured **15/15 quality,
−7.3% total, −3.6% per step, CI spanning zero** (the global plugin did not
exist yet). A fresh 5-pair rerun is **confounded**: the "bare" arm already
loaded the now-installed global plugin, so its −4.7% is one instance vs two,
not a clean L1 effect; the direct saving was one call and 788 tokens. L1 is
quality-preserving, not a 50% mechanism. The >50% target is met by the **L2 lean runner** in
`packages/agent`: an isolated config with a small tool surface, bounded chunks,
and state on disk. On the same 5 tasks × 2 repeats it measured **10/10 accepted,
4,112,300 → 731,253 tokens (−82.2%)**, per-step 65,275 → 9,622 (−85.3%), pair
bootstrap 95% CI **[−86.4%, −74.8%]**. A fresh 8-pair rerun on 2026-12-01
measured **2,607,266 → 704,151 (−73.0%)**, **8/8 quality**, **−81.0% per step**
(`docs/qa/rerun-2026-12-01.md`). Its result uses the same bare harness and
hidden tests (`docs/qa/l2-validation-2026-11-30.md`). On a second harness (a
direct OpenRouter loop) and three holdout tasks including a skill-dependent one,
L2 measured **203,195 → 29,925 (−85.3%), 3/3 accepted**; the skill task requires
the conditional on-demand skill proxy, and fails without it
(`docs/qa/l2-holdout-2026-11-30.md`).

The redesigned MCP browser holdout (compact results + browser recipe) cuts
**44.7–86.8%** across two draws (40,034 → 22,120 in the fresh draw), with quality
passing and the no-proxy control failing; the old 86.8% was a favorable draw,
not a stable number. Against an already-lean 4-tool bare the floor is
**3.4-47.3%** (the fresh rerun was -13.0% total; one task regressed +68.6%). On
**five real merged fixes** from a real repository, the lean profile measured
**-36.3% total with 5/5 tasks quality-green**, but two tasks regressed
(**+8.7%**, **+94.1%**) and the bootstrap interval spans zero
(**[-55.8%, +16.9%]**). The >50% claim is therefore **not verified**: the
fixed lean surface wins when the bare harness is expensive and loses when it is
already cheap (`docs/qa/real-harness-2026-12-01.md`). A Terminal-Bench 4.0 attempt on
2026-12-01 solved **0 of 3 attempted tasks** and produced no score; the one
paired task had identical quality and a longer slice-x trajectory
(`docs/qa/terminal-bench.md`). The `/slicex-stats` command and `npm run stats`
show per-session tool-boundary savings; the plugin must be installed globally
(`docs/13-monitoring.md`).
[docs/11-conformance.md](docs/11-conformance.md) states the level.

The next mechanism is a **hard per-turn input budget** at the OpenCode message
boundary, with deterministic compaction, pinned failure frames, handles and a
closed loop. The primary design point is 16K input tokens per step; the
arithmetic case for -50% is in
[docs/analysis/per-turn-budget.md](docs/analysis/per-turn-budget.md), and the
contract is in [docs/spec/per-turn-budget.spec.md](docs/spec/per-turn-budget.spec.md).
A single-task probe on the truncation fix measured **264,327 vs 971,491 tokens
on the same lean surface (-72.8%)**, **25 vs 31 steps**, **1 passed**, test SHA
unchanged, and **0 of 25 steps over 16K**. This is one task, not the five-task
gate; no aggregate -50% claim is made
(`docs/qa/per-turn-budget-truncation-2026-12-01.md`).

The plugin's **tool-boundary reduction is automatic** once it is installed.
The **per-turn budget is opt-in**: set `SLICE_X_TURN_BUDGET=16000` in the
environment that starts OpenCode; `0` disables it. The optional read-only
dashboard is a separate install and never enables the budget by itself:
`npm run gui -- --dir . --open`. `npm run harness:detect` checks for
OpenCode/Antigravity (GUI-capable) versus Claude Code/Codex/Pi (terminal
stats), and the installer prints the same suggestion. See
[docs/15-gui.md](docs/15-gui.md).

The X-plane primitives for a future L2 harness are in place:
`ToolSurface`, `CodeMode`, `ContextRouter`, and `assessCapabilities`. Their
surface-budget check shows the measured 16K tool schemas and 17K system prefix
can be reduced to ~427 tokens for those two components. The full 8K-step claim
waits for a lean harness.

## Install and run

```bash
npm install
npm test            # 170 unit, contract, BDD, adapter, and eval tests
npm run measure:surface
node scripts/check.mjs
```

Install for a harness (dry run first; nothing is written without `--write`):

```bash
npm run install:harness                       # print the plan for all five
npm run install:harness -- --harness opencode --write
npm run install:harness -- --harness codex --write
npm run install:harness -- --harness claude --write
npm run install:harness -- --harness antigravity --write
npm run install:harness -- --harness pi --write
```

OpenCode, Claude Code, and Pi reduce built-in tool output through their native
hook/extension surfaces. Codex's `PostToolUse` hook can replace MCP output only,
and Antigravity exposes no tool-result hook, so those two use the portable MCP
proxy for MCP results. JSON MCP results are TOON-encoded only when they are a
uniform flat table and the encoding is smaller; the original JSON is kept as an
artifact. Details and removal steps:
[docs/14-distribution.md](docs/14-distribution.md).

Every run writes `.slicex/artifacts/`, `.slicex/ledger.jsonl`, and
`.slicex/metrics.jsonl` in that project. The OpenCode adapter is L1: it reduces
tool results; it does not rewrite history or hide built-in tool schemas.

## Verify

```bash
npm run check
npm run real:validate -- --repeats 2
```

`check` runs repository checks, the surface-budget check, and the test suite.
`real:validate` runs the real-repo paired gate against `optcompact` v0.5.0
(fresh copies, hidden tests, zero-degradation rule).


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
