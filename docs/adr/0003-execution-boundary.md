# 0003 — Code Mode is a first-class plane

- **Status:** Accepted
- **Date:** 2026-11-30
- **Supersedes:** the earlier treatment of code execution as an implementation detail of "reduce tool output"

## Context

Tool calling transports data through the model twice: once as a schema, once as a result. Both scale with capability. Cloudflare measured 1.17M tokens of definitions for a 2,500-endpoint API, reduced to ~1K with two tools (99.9%). Anthropic measured 150K → 2K tokens (98.7%) and a 37% reduction where the model must read most data anyway.

Folding this into "reduce at source" hides three distinct concerns: tool surface size, result transport, and sandbox security.

## Decision

Add **X — Execution boundary** as a plane. Tools are a typed API; the model writes one program; loops/joins/pagination run in a sandbox; only reduced results and artifact handles cross into context. Tool surface has a fixed cost target (≤4K tokens).

## Consequences

- Requires a trustworthy sandbox and a credential proxy.
- Tool authors publish a typed API plus a searchable index, not prose schemas.
- Budget lines change: tool surface shrinks; JIT evidence may grow.
- Security review becomes mandatory (egress, secrets, isolation).

## Alternatives rejected

- **Tool search only.** Cheaper than schemas, still linear per matched tool.
- **CLI wrapping.** Effective but broad attack surface and needs a shell.
- **One tool per endpoint.** Guarantees exhaustion at scale.
