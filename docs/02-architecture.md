# 02 — Architecture

## Planes

```
                    ┌──────────────────────────────────────────────┐
                    │  E. EVIDENCE LOOP                            │
                    │  sufficiency → verify → recall → escalate     │
                    └───────────────┬──────────────────────────────┘
                                    │ gates every turn
┌──────────────┐   ┌────────────────▼─────────────────┐   ┌───────────────┐
│ S. LEDGER    │   │ I. INJECTION (assembler)         │   │ C. CACHE      │
│ append-only  │──▶│ admit → order → budget → emit    │──▶│ frozen prefix │
│ event log    │   │ + manifest                       │   │ tail reminders│
└──────┬───────┘   └────────────────▲─────────────────┘   └───────────────┘
       │ derives                    │ reads
┌──────▼────────────────────────────┴────────────────────────────────────┐
│ L. LAYERS   L1 state · L2 episodic · L3 semantic · L4 artifacts        │
└──────▲─────────────────────────────────────────────────────────────────┘
       │ writes reduced results + handles
┌──────┴─────────────────────────────────────────────────────────────────┐
│ X. EXECUTION   typed tool API · sandbox · only results cross           │
└────────────────────────────────────────────────────────────────────────┘
```

## Planes

### S — Source ledger

Append-only. Every user turn, model output, tool call, tool result, artifact write, decision, and error is an event.

```json
{"seq": 1841, "ts": "...", "type": "tool_result", "tokens": 41200,
 "handle": "artifact://logs/build-1841.txt", "provenance": "tool:ci.logs"}
```

The ledger is never injected. It is queried.

### L — Layers

| Layer | Contents | Lifetime | Injection |
|---|---|---|---|
| L1 State | goal, constraints, acceptance, decisions, open questions, plan, last observation, next action | Task | Always, ≤4K tokens |
| L2 Episodic | checkpoint summaries, session digests | Checkpoint | Latest pinned; older retrieved |
| L3 Semantic | rules, skills, wikis, indexes, memory notes | Durable | Index only; bodies retrieved |
| L4 Artifacts | files, datasets, logs, documents | Durable | Handles only |

### X — Execution

Tools are exposed as a typed API, not N JSON schemas. The model writes one program; loops, joins, filters, and pagination execute in a sandbox. Only the reduced result and artifact handles cross into context.

Contract: [04-execution-plane.md](04-execution-plane.md).

### I — Injection

Candidates are scored, admitted, ordered, capped, and rendered. Output is a prompt plus a manifest.

Order (immutable → mutable):

1. System contract
2. Tool index (deferred tools only)
3. L3 index ← **primary cache breakpoint**
4. L2 latest checkpoint ← optional second breakpoint, refreshed only on compaction
5. **L1 state** — volatile, always in the uncached tail
6. Recent verbatim turns — uncached tail
7. JIT evidence — uncached tail
8. Current user message

L1 mutates every turn (`lastObservation`, `nextAction`). A breakpoint after L1 would invalidate the prefix on every turn, so it must sit after the last stable section.

Policy: [03-context-budget.md](03-context-budget.md).

### C — Cache

Frozen prefix; writes batched; changed values delivered as tail reminders; refresh only at natural cache-loss moments (session start, compaction, history clear).

### E — Evidence

Four gates: pre-flight sufficiency, provenance + recall, post-flight verification, non-inferiority. Plus escalation.

Contract: [05-quality-gates.md](05-quality-gates.md).

## Turn flow

```text
observe ──▶ append(S) ──▶ update(L1)
                             │
                             ▼
                   assemble(I) ◀── recall(S, L2, L3, L4)
                             │
                     sufficient? ──no──▶ retrieve ──┐
                             │ yes                 │
                             ▼                     │
                      generate / act(X)            │
                             │                     │
                             ▼                     │
                   append(S) + externalize(L4)     │
                             │                     │
                     utilization >= hardRatio? ──yes──▶ checkpoint(L2)
                             │
                             ▼
                     verify(E) ──fail──▶ escalate(E)
```

## Multi-agent (v0.2)

Reserved, not part of v0.1. Sub-agents are isolated contexts with a shared
ledger, scoped by `agentId`. A child returns:

- a digest ≤2K tokens,
- artifact handles,
- a verdict (pass/fail/uncertain) where applicable.

It never returns its transcript. Anthropic measured sub-agent returns at 1,000–2,000 tokens against tens of thousands explored.

## L4 retention

During a task, artifacts are immutable. After task completion, blobs may be
deduplicated, compressed, or tiered to cold storage; a tombstone handle remains.
Invariant 1 protects semantic history, not infinite disk.

## Deployment shapes

The planes are logical. A minimal deployment is one process: SQLite ledger, in-memory assembler, local sandbox. A distributed deployment separates ledger (durable store), execution (isolated workers), and assembler (stateless). Interfaces do not change.
