# 03 — Context budget

## Usable window

```
usable = model_window - output_reserve - thinking_reserve - tool_headroom
```

Start with `usable ≈ 70%` of the advertised window. Calibrate with the context curve (below); do not trust the advertised maximum.

## Allocation

Percentages are of `usable`. Defaults; tune per model and task class.

| Bucket | Share | 140K usable | Contents |
|---|---|---|---|
| Pinned | ≤25% | ≤35K | system, tool index, L3 index, L2, L1 |
| Recent verbatim | ≤30% | ≤42K | last 4 messages, most recent tool pairs |
| JIT evidence | ≤35% | ≤49K | retrieved chunks, scored |
| Slack | ≥10% | ≥14K | never filled |

Hard caps:

- L1 state: **4K tokens**
- L3 index: **4K tokens** (e.g. first 200 lines / 25KB of a memory index)
- L2 checkpoint: **8K tokens**
- One inline tool result: **4K tokens**; larger → artifact handle + one-line summary
- Deferred tool definitions: **0** until searched

## Admission test

Every candidate answers four questions. Fail → do not inject.

1. **Immediacy** — is it needed for the next action?
2. **Derivability** — is it cheaper to recompute than to store?
3. **Duplication** — is it already in the frozen prefix?
4. **Recoverability** — if evicted, is there a handle to get it back?

Rule: if (1) is no and (4) is yes, evict. If (1) is no and (4) is no, store it first, then evict.

## Eviction ladder

Deterministic order. Stop when under budget.

1. Raw tool outputs → keep handle
2. Superseded reasoning / thinking blocks
3. Duplicate or near-duplicate evidence
4. Low-score retrieved chunks
5. Old turns → L2 checkpoint
6. **Never evict:** goal, constraints, acceptance criteria, open errors, decisions, artifact handles

## Compaction

Non-destructive. A checkpoint is a *view*, never a replacement.

Trigger when utilization exceeds **0.65**, or on a turn boundary after a tool-heavy step.

| Parameter | Default | Source / rationale |
|---|---|---|
| Trigger | 65% of usable | Headroom for one long tool turn |
| Keep recent verbatim | 20K tokens | Cloudflare `keepRecentTokens: 20_000` |
| Absolute ceiling example | 100K / 150K | Cloudflare `compactAfter(100_000)`; Anthropic threshold default 150,000 |
| Summarize from | L0 ledger | Invariant 6 |
| Preserve verbatim | constraints, acceptance, decisions, open errors, handles | Invariant 3 |

Checkpoint contents:

```yaml
range: [seq_start, seq_end]
summary: "..."              # ≤8K tokens
state_snapshot: {...}       # L1 at checkpoint
artifact_handles: [...]
open_loops: [...]
```

## Truncation (read-time, non-destructive)

For messages older than the verbatim window:

- Truncate tool outputs **>500 characters**.
- Truncate text **>10,000 characters**.
- Keep at least the **4 most recent messages** whole.
- Move the cutoff in steps of **8 messages** (~4 turns), never per turn.

Rationale: a cutoff that moves every turn rewrites the cached prefix, which costs more than it saves. (Cloudflare defaults.)

## Media

Large non-text parts (images, PDFs) are evicted after **8 messages** and replaced by a marker with a path:

```
[evicted image/png, 812004 bytes; preserved at /workspace/attachments/evicted/msg_01H8-0.png]
```

One line in context; full fidelity on demand.

## Cache rules

1. Immutable → mutable ordering is mandatory.
2. No per-turn re-render of the prefix.
3. Changed block values go to the **last user message** as reminders, not into the system prompt.
4. Refresh the prefix only at session start, after compaction, or after history clear.
5. Measure **first-request** hit rate separately from steady state.

## Context curve calibration

Run the eval at 10%, 25%, 50%, 75% fill. Plot quality against fill. The knee is the usable budget for that model. Re-run on every model upgrade; the knee moves.

## Manifest

Every turn emits a manifest (schema: `spec/manifest.schema.json`):

```json
{
  "turn": 42,
  "model": "...",
  "usable_tokens": 140000,
  "buckets": {"pinned": 31200, "recent": 38000, "jit": 21000, "slack": 49800},
  "included": [{"id": "L1:state", "tokens": 2100, "reason": "always"}],
  "excluded": [{"id": "event:812", "tokens": 9100, "reason": "evicted:raw_tool_output"}],
  "checkpoint": "ckpt-7",
  "cache_prefix_hash": "..."
}
```

The manifest is the audit trail. No manifest, no debugging.
