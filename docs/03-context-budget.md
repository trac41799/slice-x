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

Caps are `min(fixed_cap, ratio × usable)`, not fixed constants. On small
windows the ratios win, which prevents the compaction storm described below.

| Cap | Fixed max | Ratio | At 128K usable (89.6K) |
|---|---|---|---|
| L1 state | 4K | 5% | 4.0K |
| L3 index | 4K | 5% | 4.0K |
| L2 checkpoint | 8K | 12% | 8.0K |
| Tool surface | 4K | 5% | 4.0K |
| Inline result | 4K | 3% | 2.7K |
| Keep recent | 20K | 18% | 16.1K |

Hard caps still apply on large windows:

- L1 state: **4K tokens**
- L3 index: **4K tokens** (e.g. first 200 lines / 25KB of a memory index)
- L2 checkpoint: **8K tokens**
- One inline tool result: **4K tokens**; larger → artifact handle + one-line summary
- Deferred tool definitions: **0** until searched

## Compaction storm guard

A checkpoint must leave the conversation below the trigger. Required invariant:

```
pinned_max + keep_recent + inline_result <= (hard_ratio - 0.10) * usable
```

Violation means every turn re-compacts. `scripts/check.mjs` validates this at
64K, 128K, and 256K windows for every policy profile.

## Baseline-adjusted occupancy

A harness is not empty at turn 1: OpenCode 1.19.5 carries about **51K tokens** of
system prompt, tool definitions, and the first user turn. On a 128K window that
is 57% of `usable` (89.6K), so raw occupancy crosses soft before the agent reads
anything. Measure the working set instead:

```
capacity  = usable - baseline
working   = used - baseline
occupancy = working / capacity
```

`baseline` is the first post-start provider measurement
(`input + cache.read + cache.write`). If it is unknown, fall back to
`used / usable`. The thresholds do not change; they apply to the space the agent
can grow into. See [ADR-0012](adr/0012-baseline-adjusted-occupancy.md).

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
6. **Never evict:** goal, acceptance criteria, active constraints, unresolved errors, current next action. Spill closed decisions and old handles instead (see above).

## L1 overflow: spill, do not drop

L1 is capped at 4K tokens, but constraints, acceptance criteria, and open errors
are protected. Resolve the tension by spilling, not dropping:

- Inline: goal, active constraints, acceptance criteria, plan, next action, open errors (top N).
- Spill to L2 when L1 exceeds **3.5K tokens**: closed/superseded decisions, resolved errors, older artifact handles.
- Leave one pointer in L1: `decisionsHandle`, `artifactsHandle`.
- Never spill: acceptance criteria, active constraints, unresolved errors, current next action.

The resume test still applies: L1 plus one `recall()` call must reconstruct the task.

## Compaction: graduated pressure

Non-destructive. A checkpoint is a *view*, never a replacement.

Three thresholds, not one:

| Threshold | Default (of usable) | Of advertised (`usableRatio 0.70`) | Action |
|---|---|---|---|
| **Soft** | 0.45 | **31.5%** | Stop growing: tighten admission, drop duplicates and low-score JIT, prefer eviction. No summary. |
| **Hard** | 0.65 | **45.5%** | Checkpoint at the next truncation boundary. |
| **Emergency** | 0.85 | 59.5% | Checkpoint immediately; accept cache loss. |

Why the gap:

- Compaction is lossy, costs a summarizer call, and invalidates the cache from
  the L2 breakpoint. Compacting at the quality knee pays that cost every few turns.
- 65% is of **usable**, not of the advertised window. It is ~45% advertised —
  already inside the 30–50% band long-context benchmarks call degraded.
- One long tool turn can add 10–20K tokens. The hard threshold must sit a full
  turn above soft, or a single tool result triggers compaction mid-turn.
- Soft is where *management* starts. Hard is where *summarization* is justified.
  They are different actions and should not share a number.

Why not compact at the knee:

- Summary frequency, not just summary quality, drives loss. Each checkpoint is a
  new view; more views mean more chances to drop a detail and more `recall()` calls.
- Cache resets scale with compaction frequency. At 3× the frequency, the cache
  hit target (>90%) becomes unreachable in steady state.
- The pinned floor (L1 + L2 + L3 + system) does not shrink. Compacting below it
  simply moves the same tokens around and adds overhead.

Default assumptions: knee ≈ 31% of advertised, one tool turn ≈ 10–15% of usable.
If your measured knee is lower, lower both thresholds proportionally.

| Parameter | Default | Source / rationale |
|---|---|---|
| Soft | 45% of usable | Start managing at the commonly cited ~30% advertised |
| Hard | 65% of usable | One full tool turn of headroom above soft |
| Emergency | 85% of usable | Prevent overflow mid-turn |
| Keep recent verbatim | `min(20K, 18% × usable)` | Cloudflare `keepRecentTokens: 20_000`; ratio prevents storm |
| Absolute ceiling example | 100K / 150K | Cloudflare `compactAfter(100_000)`; Anthropic threshold default 150,000 |
| Summarize from | L0 ledger | Invariant 6 |
| Preserve verbatim | constraints, acceptance, open errors, active decisions | Invariant 3 |

These thresholds are the fallback. For an adaptive trigger, see
[integrations/optcompact.md](integrations/optcompact.md): hazard × cost ×
rate-distortion, with a boundary checkpoint at 50% occupancy.

Checkpoint cost is real: the summarizer call counts in TVO, and each checkpoint
invalidates the cache from the L2 breakpoint. Batch it at the 8-message boundary
so cache resets coincide with an already-planned truncation step.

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

Run the eval at **15 / 30 / 45 / 60 / 75%** of usable fill.

- **Knee** = the highest fill whose quality is within 1pp (or within the CI) of the 15% baseline.
- Set `softRatio = knee`.
- Set `hardRatio = min(knee + 0.15, 0.75)`.
- Keep `emergencyRatio = 0.85`.
- If no knee is measurable, use the defaults 0.45 / 0.65.

Re-run on every model upgrade; the knee moves. The default is a starting point,
not a finding.

## Manifest

Every turn emits a manifest (schema: `spec/manifest.schema.json`):

```json
{
  "turn": 42,
  "model": "...",
  "usableTokens": 140000,
  "buckets": {"pinned": 31200, "recent": 38000, "jit": 21000, "slack": 49800},
  "included": [{"id": "L1:state", "tokens": 2100, "reason": "always"}],
  "excluded": [{"id": "event:812", "tokens": 9100, "reason": "evicted:raw_tool_output"}],
  "checkpoint": "ckpt-7",
  "cachePrefixHash": "..."
}
```

The manifest is the audit trail. No manifest, no debugging.
