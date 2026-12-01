# Plan - verify the real-harness target

**Spec:** [`docs/spec/real-harness.spec.md`](../spec/real-harness.spec.md)
**Acceptance:** [`docs/spec/real-harness.acceptance.md`](../spec/real-harness.acceptance.md)
**Status:** Active - 2026-12-01

## Outcome

A reviewer can re-run paired real-repository tasks with one command, read a
report that includes losses, and see a mechanical PASS or FAIL against the
>50% claim. The claim is used only after PASS.

## Phases

### Phase 0 - Measurement core (done)

| Ticket | Deliverable | Acceptance | Evidence |
|---|---|---|---|
| T1 | Token parser, pair comparison, token-weighted aggregate, seeded paired bootstrap | Unit tests green | `packages/eval/test/real-harness.test.js` |
| T2 | Claim gate: sample, aggregate, regression, quality, test hashes | Gate tests green | same file |
| T3 | Test-file SHA-256 map and verification | Edited test returns false | same file |
| T4 | CLI: prepare, analyze, pair, hash, report | `prepare` produces a RED task | `scripts/real-harness.mjs` |

### Phase 1 - Evidence set (active)

| Ticket | Deliverable | Acceptance | Evidence |
|---|---|---|---|
| T5 | Task 3 `357d8f36f` paired run | RED before, quality green after, hashes unchanged | `docs/qa/real-harness-2026-12-01.md` |
| T6 | Two more backend-only real fixes (`0b739e4e0`, `0529a01ca`) | Same shape, baseline recorded | `0b739e4e0`: RED 1 failed (0.6 != 1.0), fix commit 1 passed. `0529a01ca`: RED 1 failed / 9 passed, fix commit 10 passed. |
| T7 | Aggregate report with bootstrap interval | CLI report accepted by a reviewer | `pairs.json` + QA record |

Task selection rule: a merged commit that (a) changes backend source, (b) adds
at least one new Python test, (c) touches no frontend file, and (d) has a test
module that runs offline. Candidates from the repository log:
`357d8f36f` (selected), `0b739e4e0`, `dc4b4db17`, `57ec133a5`.

### Phase 2 - Capability-aware profile (active)

| Ticket | Deliverable | Acceptance |
|---|---|---|
| T8 | Profile keeps `bash`, `read`, `apply_patch`, `grep`, `glob`; drops direct MCP, skill catalogue and project instructions from the lean arm | Profile map recorded; no tool removed only for schema size |
| T9 | Replace direct MCP servers with the lazy proxy in the lean arm | One MCP tool instead of N; no extra step cost on a smoke task |
| T10 | Step-boundary compaction prototype behind a flag | Prefix cache ratio not worse; history growth lower on a replay |
| T11 | Phase router (full surface for plan, lean for execution) | Measured on the same paired tasks; keep only if aggregate improves without quality loss |

### Phase 3 - Claim (blocked until Phase 1 + T8)

| Ticket | Deliverable | Acceptance |
|---|---|---|
| T12 | Paired report over at least 3 tasks | `report` exits 0 |
| T13 | Docs: README, CHANGELOG, QA record, ladder | Numbers match the report; losses named |
| T14 | Independent re-run by a second agent or reviewer | Same gate result within the stated interval |

## Verification commands

```powershell
npm test
node scripts/check.mjs
node scripts/dist-check.mjs
node scripts/real-harness.mjs analyze <log>
node scripts/real-harness.mjs report pairs.json
```

Quality gate per task (from the task's `backend` directory):

```powershell
python -m pytest <gate tests> -q --deselect <named environment failure>
```

## Risks

| Risk | Mitigation |
|---|---|
| Step variance swamps the surface effect | Report steps per task; gate on aggregate; add tasks rather than re-roll a losing task |
| Test baseline is not green in this environment | Record the fix-commit pass count; name every deselected test; never silently exclude |
| Disk pressure from full repository copies | Prepare one task at a time; delete copies after hashes and quality are recorded |
| Lean arm wins by hiding project instructions rather than by the plugin | State it in the report; the question is whether the lean *profile* wins, not the plugin alone |
| Small sample is over-read | Bootstrap interval is mandatory; the gate refuses fewer than 3 tasks |

## Current status

- T1-T4 complete.
- T5 complete: `357d8f36f` bare 499,349/16, lean 289,698/17 (-42.0%), 38 passed;
  the lean post-run hash was lost to a host temp cleanup and is recorded as
  unverified.
- T6 complete: `0b739e4e0` bare 1,584,386/43, lean 971,491/31 (-38.7%), 1
  passed, both hashes unchanged; `0529a01ca` bare 254,261/11, lean 493,416/16
  (+94.1%), 10 passed, both hashes unchanged.
- T7 complete for five pairs: aggregate -36.3%, bootstrap 95% [-55.8%, +16.9%].
- T8-T11 not started.
- Claim status: **FAIL** (5-task aggregate -36.3%, two regressions,
  orchestrator hash unverified). The fixed lean surface is not a >50%
  mechanism; the next experiment is the task/phase router plus step-boundary
  history compaction.
