# 09 — Glossary

| Term | Definition |
|---|---|
| **L0 / ledger** | Append-only log of every event; the only source of truth. |
| **L1 state** | Bounded, schema'd task state injected every turn: goal, constraints, acceptance, plan, next action. |
| **L2 episodic** | Checkpoint summaries and session digests derived from L0. |
| **L3 semantic** | Durable knowledge: rules, skills, wikis, indexes, memory notes. |
| **L4 artifacts** | Files, datasets, logs, documents; referenced by handle, never inlined. |
| **Plane** | A logical responsibility in SLICE-X: S, L, X, I, C, E. |
| **Checkpoint** | A non-destructive summary view over a range of L0 events. |
| **Compaction** | Replacing older turns with a summary for the model's view; originals retained. |
| **Demotion** | Moving content to a lower layer or to artifact storage; the inverse of deletion. |
| **Handle** | Stable reference (`event://`, `artifact://`, path) that resolves to full fidelity. |
| **Manifest** | Per-turn record of what was injected, excluded, and why. |
| **Admission** | Scoring and selection of candidates for the current prompt. |
| **Eviction ladder** | Deterministic order in which content leaves the window. |
| **JIT evidence** | Context retrieved at the moment of need rather than preloaded. |
| **Code Mode** | Exposing tools as a typed API executed in a sandbox; only results cross into context. |
| **Programmatic tool calling** | Vendor API variant of Code Mode. |
| **Tool search / deferral** | Loading tool definitions on demand instead of all upfront. |
| **Context rot** | Quality degradation as context fill increases, before any hard limit. |
| **Context anxiety** | A model wrapping up early as it approaches a perceived limit. |
| **TVO** | Tokens per Verified Outcome: billed tokens divided by tasks passing acceptance. |
| **`Q_full`** | Quality of the same harness with an unmanaged, full context; the non-inferiority baseline. |
| **Needle** | A fact planted early and tested late to detect context loss. |
| **Dreaming / offline consolidation** | Background passes that validate, correct, and merge memory against L0. |
