# 0010 — One plugin, two packages

- **Status:** Accepted
- **Date:** 2026-11-30

## Context

SLICE-X is an architecture with no runtime. OptCompact is a working scheduler with
no context manager. Users would otherwise install two plugins that both react to
pressure, with no shared manifest and no coordination between compaction and the
prompt cache.

## Decision

Ship **one installable plugin** (`@slice-x/runtime`) that composes `@slice-x/core`
and depends on `@optcompact/core` through a scheduler adapter. Do not merge the
codebases.

The scheduler remains optional (`driver: static | optcompact`). It fails over to
static thresholds when the meter, window, or unit metadata is missing.

## Consequences

- One install, one policy, one manifest, one failure boundary.
- Compaction and cache refresh are sequenced by the runtime.
- OptCompact keeps its own tests, versioning, and adapters.
- The runtime must implement capability negotiation and record every degradation.
- Two packages to release, but only one for users to install.

## Alternatives rejected

- **Single monolith.** Couples failure domains and forces a fork of the scheduler.
- **Two plugins with a shared protocol.** Users must coordinate install, policy,
  and compaction races; the cache interaction is exactly where they conflict.
- **Spec only.** No runtime; the integration remains documentation.
