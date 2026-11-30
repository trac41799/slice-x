# 0001 — Append-only source ledger

- **Status:** Accepted
- **Date:** 2026-11-30

## Context

Compaction, trimming, and summarization all discard information. The discarded item is often the one a later turn needs ("context rot" plus irreversible loss). Anthropic reports compaction/trimming as irreversible decisions that "can lead to failures"; Cloudflare stores sessions as trees so summaries do not delete originals.

## Decision

Maintain an append-only event ledger (L0) as the only source of truth. The context window is a view over it. No plane may delete or mutate L0 events; corrections are new events.

## Consequences

- Storage grows monotonically; storage is cheap relative to inference.
- Any context decision can be audited and replayed.
- `recall()` becomes the only lossy step, and it is measurable.
- Requires an event schema and a query interface.

## Alternatives rejected

- **Summary-as-truth.** Simple, but loss is permanent and undetectable.
- **Transcript window only.** Bounded but abandons long-horizon tasks.
- **External vector store only.** Retrieval without exact history; loses ordering and provenance.
