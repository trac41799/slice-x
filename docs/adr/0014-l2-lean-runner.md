# 0014 — L2 lean runner for the >50% target

- **Status:** Accepted
- **Date:** 2026-11-30
- **Relates to:** ADR-0013

## Context

ADR-0013 made total context tokens primary and declared the OpenCode plugin L1.
The isolated real-repo run settled the L1 question: 15/15 quality, but only
**−7.3% total** and **−3.6% per step**, with a pair-level CI of
[−18.6%, +13.6%]. L1 cannot reach 50% because it cannot remove the fixed
surface (~59K tokens per step) or prior history.

The measured surface on this machine:

| Configuration | First-step input tokens |
|---|---:|
| User's global config | 58,855 |
| Global config + plugin `config` hook | 58,902 |
| Default built-in tools, isolated, no MCP | 69,521 |
| Isolated, `bash` + `read` | 6,239 |
| Isolated, `bash` only | 5,790 |

The plugin `config` hook receives a config without a `tools` key and does not
change the surface. A plugin-defined `execute` tool did not register on
OpenCode 1.19.5. A merged `tools` disable map doubled the prompt (114,683), so
surface changes must be verified in the resolved config, not assumed.

What does work on this version: an **isolated `XDG_CONFIG_HOME`** with a custom
agent that sets `steps`, an explicit tool map, and no MCP, skills, or plugins.
A one-action chunk measured 7,331 + 7,490 = 14,821 tokens; with a chunk of
several actions the fixed surface is amortized to roughly 8–10K per action.

## Decision

1. **L2 is a separate runner, not a plugin.** `packages/agent` drives the real
   OpenCode binary with an isolated config root and a custom `slicex` agent.
2. **The surface is intentionally small:** `bash`, `read`, `write`, `edit`; no
   MCP, skills, plugins, task tool, or webfetch. `steps` bounds each chunk.
3. **State lives on disk:** task, action list, current diff, last observation,
   and test status. The next chunk starts from that state, never from the prior
   transcript.
4. **Total tokens are summed over every model call in every chunk**, including
   follow-up calls and cache reads, using the same metric as the bare arm.
5. **The quality gate is the same:** public suite, hidden test, and
   tests-unchanged. No >50% claim until the L2 pairs pass it.
6. **The comparison is the user's bare harness vs the L2 runner** on the same
   prepared repositories and the same model. A second no-plugin bare arm is
   reported as a sensitivity check if external plugins distort the baseline.

## Consequences

- L2 is a different harness. It drops MCP tools and skills by design; tasks that
  need them must use the L1 plugin or a future on-demand proxy. This is a real
  capability limit, not a hidden one.
- The isolated config is hermetic: the user's global MCP servers and plugins do
  not leak into the measurement or the runtime.
- The runner is Windows/PowerShell aware; the model is told the shell.
- The deterministic summary avoids a recap-model cost and a recap-model error;
  a recap model is added only if the quality gate shows lost detail.
- The L1 adapter remains the quality-preserving plugin. L2 is the lever that can
  move the dominant cost.

## Addendum — measured result (2026-11-30)

The 5-task × 2-repeat real-repo run accepted **10/10** L2 pairs and measured
**4,112,300 → 731,253 tokens (−82.2%)**, per-step **65,275 → 9,622 (−85.3%)**,
pair bootstrap 95% CI **[−86.4%, −74.8%]**. Every pair is above 50%; the worst
is −63.0%. The gain is the lean surface: L2 takes 76 model steps versus bare 63,
but each step costs 9,622 tokens instead of 65,275. Full table:
`docs/qa/l2-validation-2026-11-30.md`.

## Addendum — second harness and holdouts (2026-11-30)

A direct OpenRouter harness measured the bare full surface (13 tools + the
user's 186-skill catalogue + full transcript) against the lean surface (4 tools +
bounded state) on 3 holdout tasks: **203,195 → 29,925 (−85.3%), 3/3 accepted**.
The skill-dependent task fails without the conditional `skill` tool (15,502
tokens, hidden red) and passes with it (14,071 tokens, hidden green), so the
on-demand proxy is part of the design, not an optional extra. Full table:
`docs/qa/l2-holdout-2026-11-30.md`.

## Addendum — measured limit (2026-11-30)

The conditional `mcp` proxy (lazy stdio; list/describe/call) preserves quality
on a browser-only task. Before the redesign it measured only
**111,465 → 106,099 (−4.8%)**; after compact results (names-only list,
required-only schema, summary + artifact) and an on-demand browser recipe it
measured **82,805 → 10,914 (−86.8%)**, both accepted. An already-lean 4-tool
bare measured **47.3%** with content compression (capacity 60.0%, retention
14.5%), still not a reliable 50%. The 50% win is surface- and task-dependent,
not universal. Full table: `docs/qa/l2-mcp-2026-11-30.md`.
