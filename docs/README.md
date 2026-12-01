# Design documentation

Read in order. Each doc is normative unless marked otherwise.

| Doc | Question it answers |
|---|---|
| [00-overview](00-overview.md) | What problem is this, and what is out of scope? |
| [01-principles](01-principles.md) | What must never be violated? |
| [02-architecture](02-architecture.md) | How do the planes fit together? |
| [03-context-budget](03-context-budget.md) | What gets injected, and at what size? |
| [04-execution-plane](04-execution-plane.md) | How does Code Mode remove data from context? |
| [05-quality-gates](05-quality-gates.md) | How do we prove no quality regression? |
| [06-interfaces](06-interfaces.md) | What are the implementable contracts? |
| [07-adoption](07-adoption.md) | In what order do we build it? |
| [08-failure-modes](08-failure-modes.md) | How does this break? |
| [09-glossary](09-glossary.md) | What do the terms mean? |
| [10-plugin](10-plugin.md) | One plugin, two packages: runtime topology and hooks |
| [11-conformance](11-conformance.md) | What capability level does an adapter actually implement? |
| [12-l2-runner](12-l2-runner.md) | How does the lean L2 runner bound surface and history? |
| [13-monitoring](13-monitoring.md) | How do I see token savings for a live session? |
| [14-distribution](14-distribution.md) | How do I install this in OpenCode, Codex, Claude Code, Antigravity, or Pi? |
| [15-gui](15-gui.md) | Is there an optional dashboard or native panel, and which harnesses can suggest it? |
| [spec/runtime.spec](spec/runtime.spec.md) | What behavior is agreed for v0.2? |
| [spec/x-plane.spec](spec/x-plane.spec.md) | Tool surface, Code Mode, router, and total-token budgets |
| [spec/real-harness.spec](spec/real-harness.spec.md) | How is >50% on real merged work defined and gated? |
| [spec/real-harness.acceptance](spec/real-harness.acceptance.md) | Which examples must hold for the benchmark? |
| [analysis/per-turn-budget](analysis/per-turn-budget.md) | Why does the fixed surface decay, and which per-turn direction can reach -50%? |
| [spec/per-turn-budget.spec](spec/per-turn-budget.spec.md) | What is the hard per-turn budget contract? |
| [spec/per-turn-budget.acceptance](spec/per-turn-budget.acceptance.md) | Which examples must hold for the per-turn budget? |
| [plan/runtime-plan](plan/runtime-plan.md) | Which tickets implement it, and how is each verified? |
| [plan/real-harness.plan](plan/real-harness.plan.md) | Which tickets verify the real-harness target, and in what order? |
| [plan/per-turn-budget.plan](plan/per-turn-budget.plan.md) | Which tickets implement and verify the per-turn budget? |
| [integrations/optcompact](integrations/optcompact.md) | How does the compaction scheduler plug in? |
| [integrations/opencode](integrations/opencode.md) | How does the OpenCode adapter work, and what does it not do? |
| [qa/pilot-2026-11-30](qa/pilot-2026-11-30.md) | What did the paired pilot measure? |
| [qa/real-validation-2026-11-30](qa/real-validation-2026-11-30.md) | Does the adapter degrade real-repo tasks? |
| [qa/rca-real-token-2026-11-30](qa/rca-real-token-2026-11-30.md) | Why did the real run show +4.4%, and what do we change? |
| [qa/l2-validation-2026-11-30](qa/l2-validation-2026-11-30.md) | Does the L2 runner cut >50% with zero quality regression? |
| [qa/l2-holdout-2026-11-30](qa/l2-holdout-2026-11-30.md) | Does L2 hold on a second harness and a skill-dependent holdout? |
| [qa/l2-mcp-2026-11-30](qa/l2-mcp-2026-11-30.md) | Does the MCP proxy keep >50%, and where is the floor? |
| [qa/context-compaction-2026-11-30](qa/context-compaction-2026-11-30.md) | Are the six compaction practices real or viral? |
| [qa/spec-review-2026-11-30](qa/spec-review-2026-11-30.md) | What did the critic find, and how was it resolved? |
| [qa/distribution-2026-11-30](qa/distribution-2026-11-30.md) | Which harnesses actually expose a tool-output hook, and what was verified live? |
| [qa/toon-2026-11-30](qa/toon-2026-11-30.md) | Does TOON actually reduce MCP payloads, and where does it lose? |
| [qa/terminal-bench](qa/terminal-bench.md) | What happened when Terminal-Bench 4.0 was attempted? |
| [qa/rerun-2026-12-01](qa/rerun-2026-12-01.md) | What did the fresh L2, MCP, floor, and TB 4.0 reruns measure? |
| [qa/real-harness-2026-12-01](qa/real-harness-2026-12-01.md) | Does the lean profile save >50% on real merged coding work without quality loss? |
| [qa/per-turn-budget-probe-2026-12-01](qa/per-turn-budget-probe-2026-12-01.md) | Does the per-turn budget hook fire on a real request, and does it preserve stored history? |
| [qa/per-turn-budget-truncation-2026-12-01](qa/per-turn-budget-truncation-2026-12-01.md) | What does the 16K budget measure on a real 25-step fix? |

Decisions: [adr/](adr/).
