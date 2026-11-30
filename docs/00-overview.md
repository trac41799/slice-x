# 00 — Overview

## Problem

Long-running agents fail on context in three ways:

1. **Exhaustion.** The window fills and the run stops.
2. **Rot.** Quality degrades as fill rises, before any hard limit.
3. **Loss.** Compaction and trimming discard something a later turn needed, irreversibly.

Most harnesses solve (1) and make (3) worse. This design solves all three by moving state out of the window and keeping the window a reconstructable view.

## Thesis

> The context window is a *view* over durable state. It is not the state.

Three consequences:

- **Externalize.** Durable state, artifacts, and tool output live outside the window; the window holds handles.
- **Curate.** A schema'd task state plus a scored admission policy decides what enters. Never a transcript dump.
- **Recover.** Nothing is deleted. Every summary is reproducible from the log. Every eviction is one tool call from return.

## Objective

```
maximize  Q / T
subject to Q >= Q_full - ε
```

`T` is billed tokens per **verified** outcome, not tokens per call. A design that halves tokens and loses 5 points of task success is a regression, not an optimization.

## What "no degradation" means here

Zero degradation cannot be guaranteed ex ante. It can be made:

- **Detectable** — non-inferiority gate against a full-context baseline.
- **Localized** — needle suite finds which fact class was lost.
- **Reversible** — `recall()` restores the lost evidence.
- **Bounded** — escalation widens context before quality drops.

The claim is therefore: *quality is non-inferior within ε, and any excursion is recoverable and detected.*

## Why Code Mode belongs in the architecture

Code Mode is not an implementation detail of "reduce tool output." It changes three budget lines at once:

| Budget line | Without Code Mode | With Code Mode |
|---|---|---|
| Tool surface | Linear in endpoints: 55K tokens for 58 tools; 1.17M for 2,500 endpoints | Fixed: ~1K tokens for two tools |
| Tool results | Every intermediate result crosses the window | Only the final reduced result crosses |
| Round-trips | One inference pass per call | One program, N calls inside the sandbox |

It also has its own security model (isolated sandbox, credentials via bindings, no ambient network), which no other plane covers. It is therefore a plane: **X**.

## Scope

In scope:

- Harness-level context policy for single- and multi-agent runs.
- Storage and retrieval contracts.
- Tool transport via code execution.
- Quality and cost measurement.

Out of scope:

- Model training, fine-tuning, weights.
- Prompt content for specific domains.
- Vendor SDK implementation details.
- UI.

## Success criteria

A conforming harness satisfies all of:

1. No critical fact is unrecoverable after any eviction.
2. Prefix cache hit rate > 90% in steady state.
3. Task pass rate within 1pp of the full-context baseline.
4. Tokens per verified outcome below the baseline.
5. Every turn emits a manifest sufficient to replay the context decision.
