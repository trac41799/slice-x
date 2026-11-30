# 08 — Failure modes

| Failure | Symptom | Root cause | Guard |
|---|---|---|---|
| Silent amnesia | Plausible output missing a constraint | Eviction without provenance | L1 schema; pre-flight gate; needles |
| Stale memory | Agent trusts an outdated fact | Write-once notes, no validation | TTL + validation; offline consolidation |
| Summary drift | Errors compound over compactions | Summarizing summaries | Invariant 6: summarize from L0 |
| Cache thrash | Hit rate collapses; cost spikes | Mutable prefix | Frozen prefix; tail reminders; batched refresh |
| Over-retrieval | Context bloat, latency | No admission scoring | Four-question admission; JIT cap |
| Evaluator leniency | Bad work passes | Self-grading | Separate calibrated evaluator |
| Context anxiety | Premature wrap-up | Model senses limit | Detect; reset with structured handoff |
| Memory hoarding | More notes than signal | Capture without curation | Write rules, not logs; small index |
| Tool flood | Large results dominate turns | Transport instead of reduce | X plane; 4K cap; handles |
| Schema creep | Tool definitions grow every sprint | One tool per endpoint | X plane; deferral; surface cap |
| Sandbox escape | Generated code reaches host/network | Weak isolation | Fresh isolate; no ambient egress; bindings |
| Credential leak | Token appears in generated code | Secrets in env | Vault/proxy; never expose to sandbox |
| Injection via tool output | Model follows instructions in data | Trusting retrieved content | `trust: untrusted_data`; never promote to constraints/L3 without confirmation |
| Retrieval poisoning | Attacker text becomes a "rule" | No boundary at state build | Confirmation gate on promotion; provenance on every rule |
| Recall loop | Repeated recall, starved budget | No loop breaker | 2 retrievals + 2 expansions per turn; last 2 turns protected; escalate |
| Cold start | First request uncached | No shared prefix | Warm shared prefix; measure first-request hit separately |
| Artifact sprawl | Unbounded L4 storage | No retention policy | Content hashes, dedupe, tier after task; tombstone handle |
| Loop runaway | Unbounded calls or tokens | No execution budget | Step/token/wall-clock limits |
| Compaction storm | Compacts every turn | Threshold too close to kept size | Trigger well above summary + recent |
| Manifest gap | Cannot replay a decision | No audit trail | Gate: 100% manifest coverage |

## Severity

- **P0** — critical fact unrecoverable; credential exposure; silent quality regression.
- **P1** — cache thrash; over-retrieval; evaluator leniency.
- **P2** — latency or cost drift within quality floor.

## Incident questions

1. Which invariant broke?
2. Was the lost item recoverable? In how many calls?
3. Did the manifest show the exclusion?
4. Which needle should have caught it?
5. What threshold change prevents recurrence?
