# 01 — Principles

Ten invariants. A harness that violates one is not SLICE-X, regardless of benchmark results.

| # | Invariant | Rationale | Evidence |
|---|---|---|---|
| 1 | **Nothing is deleted; only demoted.** | Irreversible context decisions fail on information the future needed. | Anthropic calls compaction/trimming "irreversible decisions" and stores the session log outside the window. |
| 2 | **Every injected token has a provenance handle.** | Undetectable amnesia is the dominant quality failure. | Anthropic memory post: wrong notes propagate and are only caught by checking transcripts. |
| 3 | **L1 task state is always present and bounded.** | A run must be resumable from state alone, not from transcript. | Cloudflare context blocks; Anthropic structured handoff artifacts. |
| 4 | **Mutable content never precedes immutable content.** | One changed byte at the front invalidates the whole cached prefix. | Cloudflare: 14–26% first-request hit rate from a misplaced breakpoint; fixed → $2.47→$2.02. |
| 5 | **Tool output enters context only after reduction at the source.** | Transporting raw data through tokens is the largest avoidable cost. | Anthropic: 2,000+ expense rows → 2–3 results (200KB→1KB); 10,000 rows → 5. |
| 6 | **Every summary is a view over L0, never over another summary.** | Recursive summarization compounds loss and cannot be audited. | Cloudflare keeps originals and applies summaries at read time. |
| 7 | **Every context decision is reversible within one tool call.** | Reversibility converts "loss" into "latency". | Anthropic Managed Agents `getEvents()` slicing; Cloudflare session trees + FTS5. |
| 8 | **Intermediate data never crosses the context boundary.** | Only the final result is semantically relevant. | Cloudflare Code Mode: 1.17M→~1K tokens (99.9%); Anthropic: 150K→2K (98.7%). |
| 9 | **Tool-surface cost is fixed, not linear in API size.** | Linear schemas guarantee eventual exhaustion. | 2,500 endpoints at ~1K tokens vs 1.17M naive; Tool Search −85%. |
| 10 | **Efficiency is only claimed against a measured quality floor.** | Token savings without a quality gate is silent regression. | Anthropic evaluator separation; this design's non-inferiority gate. |

## Scope of invariant 1

Invariant 1 protects **semantic history during a task**. After a task completes,
L4 blobs may be deduplicated, compressed, or tiered to cold storage, provided a
content hash and tombstone handle remain. L0 metadata is permanent. "Nothing is
deleted" is not a promise of infinite disk.

## How to use these

- **Design review:** reject a proposal that violates any invariant.
- **Incident review:** map the failure to the invariant it broke.
- **Trade-off resolution:** invariants 1, 6, 7 are non-negotiable; 3, 4, 9 are tunable in thresholds but not in kind.

## Corollaries

From 1 + 6: storage is cheap relative to inference; never trade storage for retrievability.

From 4 + 5: the prompt has a *shape* (stable → volatile) and the tool pipeline has a *direction* (sandbox → reduced result).

From 8 + 9: the correct question about a tool is not "how do we describe it?" but "how do we avoid describing it at all?"

From 10: every optimization ships with an eval delta, or it does not ship.
