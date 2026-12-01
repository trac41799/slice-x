# 10 — One plugin, two packages

## Decision

Ship **one installable context-management plugin**. Do not merge the codebases.

- The plugin is the product surface: one install, one policy, one manifest.
- `@optcompact/core` stays an external scheduler library.
- SLICE-X stays the architecture and conformance contract.
- A thin runtime composes them.

```
@slice-x/runtime          one plugin: hooks, policy, manifest, adapters
├── @slice-x/core         ledger, L1 state, assembler, budget, evidence
├── @slice-x/scheduler    adapter over @optcompact/core (optional)
└── adapters/*            harness bindings (DSH, Codex, Claude Code, ...)
```

## Why one plugin

| Reason | Consequence |
|---|---|
| Compaction and cache are one decision | The checkpoint invalidates the L2 breakpoint; two plugins would race |
| One evidence stream | `Manifest` + `Decision` + ARS in one JSONL record |
| One policy file | No conflicting thresholds between tools |
| One install | Users do not coordinate two plugins |
| One failure boundary | Scheduler errors degrade to static; assembly errors fail the turn |

## Why not one codebase

| Reason | Consequence of merging |
|---|---|
| Different failure domains | A scheduler bug could take down prompt assembly |
| Different evidence maturity | Calibrated hypotheses get mixed with architectural invariants |
| Different release cadence | Every scheduler change forces a plugin release |
| Replaceable scheduler | Static, periodic, or vendor-native schedulers stay possible |
| Upstream ownership | Forking OptCompact means maintaining its model and tests |

The scheduler is a **dependency**, not a module to absorb.

## Topology

```
Harness hook
    │
    ▼
@slice-x/runtime
    ├─ observe ──▶ Ledger.append
    ├─ update ───▶ L1 state
    ├─ pressure ─▶ Scheduler.decide ──▶ CheckpointSink ──▶ L2 view
    ├─ assemble ─▶ Budget + Assembler ──▶ Prompt + Manifest
    ├─ execute ──▶ Execution plane ──▶ reduced result + handles
    └─ verify ───▶ Evidence gates ──▶ Verdict + telemetry
```

## Hook contract

```ts
interface ContextPlugin {
  onSessionStart(ctx: SessionContext): Promise<void>;
  onTurnStart(input: TurnInput): Promise<TurnPlan>;
  buildPrompt(plan: TurnPlan): Promise<{ prompt: Prompt; manifest: Manifest }>;
  onTurnEnd(result: TurnResult): Promise<void>;
  onError(error: HarnessError): Promise<Recovery>;
  onSessionEnd(): Promise<SessionReport>;
}
```

Requirements:

- `onTurnStart` MUST return a plan even when the scheduler fails (fallback: static).
- `buildPrompt` MUST emit a manifest or refuse the turn.
- `onTurnEnd` MUST append to L0 before any checkpoint work.
- `onError` MUST map overflow to the scheduler's hard checkpoint, not to deletion.

## Policy

One file, one schema:

```yaml
plugin: slice-x
ledger:    { driver: sqlite, path: .slicex/ledger.db }
state:     { schema: task-state/v1, maxTokens: 4000 }
assembler: { usableRatio: 0.70, softRatio: 0.45, hardRatio: 0.65, cache: immutable-first }
scheduler: { driver: optcompact, checkpointOccupancy: 0.50, hardOccupancy: 0.90, fallback: static }
execution: { driver: code-mode, sandbox: isolate, network: deny }
evidence:  { manifest: true, ars: true, noninferiority: release }
```

`driver` is the only switch. Unknown drivers fail validation, not at runtime.

## Degradation matrix

| Missing capability | Behavior |
|---|---|
| Token meter or window | Scheduler → static thresholds; log `missing-meter` |
| Compaction hook | Scheduler advisory only; checkpoint on next session start |
| Sandbox / execution | Disable X; cap tool surface; native tool calls |
| Ledger storage | Fail closed for audited runs; in-memory for dev |
| Verifier | Allow the turn; mark the manifest `unverified` |

The plugin never silently drops a plane. Every degradation is recorded in the manifest.

## What moves where

| Item | From | To |
|---|---|---|
| `decide` / `decideCheckpoint` / `planSchedule` | OptCompact | dependency, unchanged |
| ARS / CER | OptCompact | evidence input |
| DSH / Codex control | OptCompact | optional adapters |
| Ledger, L1, assembler, budget, cache, execution | SLICE-X | `@slice-x/core` |
| Hook lifecycle, policy, manifest merge | — | `@slice-x/runtime` |

## Migration

1. Freeze interfaces (`docs/06`, adapter contract).
2. Build `@slice-x/runtime` with `scheduler: static`; ship without OptCompact.
3. Add `scheduler: optcompact` behind a flag.
4. Pass conformance + non-inferiority on the long-horizon suite.
5. Make it the default for tasks above a duration threshold.

## Non-goals

- Model routing, prompt content, UI, training.

## Deployment guards (2026-12-01)

OpenCode auto-discovers `~/.config/opencode/plugins/*` and also merges a project
plugin. Installing both creates two instances and double-records every tool call.
The plugin now:

- deduplicates instances by project directory (`globalThis.__sliceXPluginDirs`);
- skips a tool result already tagged `output.metadata.slicex`;
- skips `read` results, because slicing a bounded read forces a second read;
- honors `SLICE_X_DISABLE=1` (returns no hooks);
- honors `SLICE_X_HOME=<dir>` for artifacts and metrics, so `.slicex/` can live
  outside the project worktree;
- removes its directory from the singleton set on `dispose`.

Use `SLICE_X_DISABLE=1` in the bare arm of any A/B. Use `SLICE_X_HOME` in
benchmark containers so the target repository never sees `.slicex/`.
- Re-implementing summarization; the harness or model adapter owns the prompt.
- Absorbing OptCompact's adapters; they remain available for standalone use.
