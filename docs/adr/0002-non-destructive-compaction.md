# 0002 — Non-destructive compaction

- **Status:** Accepted
- **Date:** 2026-11-30

## Context

Recursive summarization compounds loss: each summary is derived from the previous one, so errors and omissions accumulate and cannot be corrected. Cloudflare keeps original messages and applies a summary at read time; Anthropic's Managed Agents re-reads slices of the session log.

## Decision

A checkpoint is a derived view stored alongside L0, never a replacement. Summaries are regenerated from L0, not from prior summaries. Originals remain queryable by range and full-text search.

## Consequences

- Checkpoint size and range must be recorded.
- Compaction becomes reversible and cache-friendly (originals unchanged).
- Summarizer quality affects the *view* only, not the record.
- Requires read-time merge logic: summary + recent verbatim.

## Alternatives rejected

- **In-place rewrite.** Irreversible; violates invariant 1.
- **Summary-of-summary.** Compounds loss; violates invariant 6.
- **Keep everything inline.** Exhausts the window.
