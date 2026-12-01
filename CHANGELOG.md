# Changelog

All notable changes to this design are recorded here.
Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versioning: [SemVer](https://semver.org/).

## [Unreleased]

### Added

- Per-turn input budget for the OpenCode adapter: a pure planner
  (`packages/opencode/src/turn-budget.js`), the
  `experimental.chat.messages.transform` and
  `experimental.chat.system.transform` hooks, deterministic epoch compaction,
  failure pinning, duplicate collapse, handles and a provider-token closed loop.
  Spec: `docs/spec/per-turn-budget.spec.md`; drift guard:
  `scripts/spec-drift.mjs`. A single-task truncation probe measured
  **264,327 vs 971,491 tokens (-72.8%)** on the same lean surface, 25 vs 31
  steps, quality green, 0 of 25 steps over 16K. This is one task, not the
  five-task gate (`docs/qa/per-turn-budget-truncation-2026-12-01.md`). The
  budget is opt-in via `SLICE_X_TURN_BUDGET=16000`; tool-boundary reduction
  remains automatic.
- Optional read-only dashboard (`npm run gui`) over `.slicex/metrics.jsonl`
  plus an optional run log: tool savings, per-turn budget records, sessions,
  and provider step totals. `npm run harness:detect` detects OpenCode and
  Antigravity as GUI-capable, and Claude Code, Codex, and Pi as CLI-only;
  `install-harness --gui` writes only the optional OpenCode `/slicex-gui`
  command (`docs/15-gui.md`).
- `@slice-x/mcp`: portable stdio MCP proxy. One `mcp` tool fronts configured
  upstream servers; large results cross the execution boundary and return a
  handle plus an artifact path. Image parts are stored as files, never inlined
  as base64. Every call appends to `.slicex/metrics.jsonl`.
- `scripts/install-harness.mjs`: renders or applies the registration for
  OpenCode, Codex, Claude Code, Antigravity, and Pi. Dry run by default;
  `--write` applies one harness. The Antigravity merge preserves existing
  servers and backs up the config.
- `scripts/dist-check.mjs` and `npm run dist:check`: template checks plus a real
  stdio handshake with reduction.
- `/slicex-stats` and `npm run stats` (`scripts/session-stats.mjs`): per-session
  tool-output savings and the saved share of session context, reported
  separately.
- `@slice-x/claude`: `PostToolUse` hook returning `updatedToolOutput` with the
  tool-response shape preserved; `@slice-x/pi`: `tool_result` extension that
  replaces text content and keeps image parts.
- `docs/14-distribution.md`: coverage matrix, install, verification, removal.
  The limit is per harness: Claude Code (`updatedToolOutput`) and Pi
  (`tool_result`) reduce built-in output; Codex exposes only
  `updatedMCPToolOutput`; Antigravity exposes no tool-result hook.
- Hardened the execution envelope: the header now carries the full-result
  path, previews keep the head **and** the tail, artifact names are
  collision-safe, and `store()` can write an explicit extension.
- TOON for MCP JSON results (`@toon-format/toon@4.4.0`). Default
  `"toon": "tables"` applies only to uniform flat tables (>=8 rows, identical
  keys, primitive fields); nested schemas, primitives, and prose are rejected.
  `"auto"` removes the shape gate for experiments, and the size guard still
  requires TOON to be smaller. The original JSON is stored as a `.json`
  artifact and `format: "toon"` is recorded. Measured: -57.3% on uniform rows,
  +19.4% on synthetic nested schemas (`docs/qa/toon-2026-11-30.md`).
- `scripts/tb-summary.mjs` (`npm run tb:summary`): reads Harbor job directories
  and reports reward, tokens, cache, time, and exceptions per trial.

### Measured

- 2026-12-01 fresh rerun: L2 8 pairs, **2,607,266 → 704,151 (-73.0%)**, 8/8
  quality, per-step -81.0%; MCP browser 40,034 → 22,120 (-44.7%), both
  accepted, no-proxy control fails; already-lean floor -13.0% total with one
  task at +68.6%; L1 5 pairs, 5/5 accepted, but its delta is confounded by the
  now-installed global plugin (one instance vs two); direct saving one call and
  788 tokens. The clean 15-pair L1 result remains -7.3%. See
  `docs/qa/rerun-2026-12-01.md`.
- Terminal-Bench 4.0 attempt: 0 of 3 attempted tasks solved, no score. The one
  paired task had identical quality (27/36 tests) and a longer slice-x
  trajectory. See `docs/qa/terminal-bench.md`.
- Real-harness benchmark (five merged fixes in a real repo): bare vs lean
  OpenCode profile measured **-36.3% total**, 5/5 tasks quality-green, with two
  tasks at **+8.7%** and **+94.1%**. The bootstrap interval spans zero. Surface
  reduction is real; step count and task shape decide the sign. The >50% claim
  is not verified. See `docs/qa/real-harness-2026-12-01.md`.

## [0.3.0] - 2026-11-30

### Added

- `docs/spec/x-plane.spec.md`: pointer tool index, on-demand schemas, one
  `execute` tool, instruction router, total-token budgets, capability levels,
  and exact quality gates.
- `ToolSurface`, `CodeMode`, `ContextRouter`, `assessCapabilities` in
  `@slice-x/core`, with 28 new unit/BDD tests.
- `scripts/measure-surface.mjs`: deterministic budget check. The measured 16K
  tool schemas and 17K system prefix map to 122 + 305 tokens for the two
  components; the residual ~20K is assigned to the L2 harness prefix budget.
- `docs/11-conformance.md` and ADR-0013: total tokens are primary; OpenCode is
  an L1 adapter, not Code Mode conformant.
- `docs/qa/spec-review-2026-11-30.md`: critic findings and dispositions.
- Real-repo zero-degradation gate (`npm run real:validate`): 5 reversible
  regressions in `optcompact` v0.5.0, hidden tests, tests-unchanged check,
  paired arms. 15/15 pairs accepted in the isolated run. The isolated A/B
  measured −7.3% total and −3.6% per step, CI [−18.6%, +13.6%]: L1 is
  quality-preserving, not a 50% mechanism (`docs/qa/real-validation-2026-11-30.md`,
  `docs/qa/rca-real-token-2026-11-30.md`).
- New `packages/agent` L2 runner: isolated lean config (`bash`, `read`, `write`,
  `edit`; no MCP, skills, or plugins), bounded chunks, state/diff on disk, total
  tokens summed over every model call. ADR-0014 makes this the >50% path.
- L2 real-repo validation: **10/10 accepted**, **4,112,300 → 731,253 tokens
  (−82.2%)**, per-step 65,275 → 9,622 (−85.3%), pair bootstrap 95% CI
  [−86.4%, −74.8%] (`docs/qa/l2-validation-2026-11-30.md`).
- L2 second-harness holdout: **3/3 accepted**, **203,195 → 29,925 (−85.3%)**,
  including a skill-dependent task. The lean surface fails that task without the
  conditional skill proxy (15,502 tokens, hidden red) and passes with it (14,071
  tokens, hidden green); `scripts/api-eval.mjs`, `docs/qa/l2-holdout-2026-11-30.md`.
- MCP browser redesign: compact MCP results + a browser recipe cut the task
  **82,805 → 10,914 (−86.8%)**, both accepted; without the proxy the hidden test
  fails. Content-level compression (symbol/line-window reads, test summaries,
  artifacts) moved the already-lean floor to **8.5–47.3%** across four runs
  (retention 14.5–20.4%), still not a reliable 50%; the universal claim is
  surface-dependent (`docs/qa/l2-mcp-2026-11-30.md`).
- `docs/qa/context-compaction-2026-11-30.md`: measured assessment of the six
  viral compaction practices.

### Changed

- README status corrected from "v0.2 implemented" to "v0.3 core + L1 OpenCode".
- The pilot report keeps 6.3% total and 52.0% working-set figures together;
  working-set reduction is diagnostic only.
- `npm run check` now runs the surface-budget check.
- Real-repo reports decompose the token delta into step count and per-step
  effect, report the reduction hit rate, and give each run a unique task
  directory so a repeat never inherits the previous run.

## [0.2.0] - 2026-11-30

### Added

- `@slice-x/core`: ledger, L1 state, budget, layers, assembler, scheduler,
  evidence, and execution envelope.
- `@slice-x/runtime`: one lifecycle composing all six planes.
- `@slice-x/opencode`: project plugin with a message-view transform, protected
  current user message, `.slicex/` ledger/manifests/metrics, and missing-window
  pass-through.
- `docs/spec/runtime.spec.md` and `docs/plan/runtime-plan.md` (SDD artifacts).
- 81 tests: unit, schema conformance, BDD acceptance, adapter integration.
- `npm test` / `npm run check` scripts and a CI test job.
- OpenCode pilot: 4/4 acceptance both arms, 6.3% overall context reduction and
  52.0% working-set reduction (`docs/qa/pilot-2026-11-30.md`).
- ADR-0011 (tool-boundary reduction) and ADR-0012 (baseline-adjusted occupancy).
- Terminal-Bench 4.0 attempt and its Docker/WSL blocker
  (`docs/qa/terminal-bench.md`).

## [0.1.4] - 2026-11-30

### Added

- ADR-0010: one installable plugin, two packages. Compose `@slice-x/core` +
  `@optcompact/core` through a scheduler adapter; do not merge codebases.
- `docs/10-plugin.md`: runtime topology, hook contract, single policy file,
  degradation matrix, migration path.
- Package topology: `@slice-x/runtime`, `@slice-x/core`, `@slice-x/scheduler`.

## [0.1.3] - 2026-11-30

### Added

- Integration assessment for OptCompact v0.5.0: scheduler capabilities, reproduced
  simulator and checkpoint numbers, gaps, and three integration patterns.
- `CompactionScheduler` / `CheckpointSink` contract under `harness/adapters/optcompact`.
- ADR-0009 (proposed): OptCompact as reference scheduler behind a non-destructive sink.

## [0.1.2] - 2026-11-30

### Changed

- Replaced the single 65% compaction trigger with graduated thresholds:
  soft 0.45 (manage pressure), hard 0.65 (checkpoint), emergency 0.85.
- Soft lands at ~31.5% of the advertised window, matching the commonly cited
  effective band. Compaction stays above it because summary cost and loss scale
  with frequency.
- Context curve calibration now sets `soft` at the measured knee and
  `hard = knee + 0.15`.
- Policies gain `softRatio` / `hardRatio`; the checker enforces the ordering.
- ADR-0008 records the decision.

## [0.1.1] - 2026-11-30

### Changed

- Cache breakpoint moved to after the L3 index. L1 is volatile and stays in the
  uncached tail; a breakpoint after L1 invalidated the prefix every turn.
- Context caps are `min(fixed, ratio × usable)`; compaction-storm invariant added
  and validated at 64K/128K/256K by `scripts/check.mjs`.
- L1 overflow now spills closed decisions and old handles to L2 instead of
  dropping protected items.
- Execution results share one 4K envelope across output, logs, and full schemas;
  workspace modes and serialization errors specified.
- Non-inferiority split into smoke (N=30, 5pp) and release (N≥1,000, 2pp) with
  confidence intervals; `Q_full` defined as the best unmanaged baseline.
- Compaction aligned to truncation steps; summarizer and evaluator tokens count
  in TVO.
- Recall loop breaker (2 + 2 per turn, last 2 turns protected).
- Event schema: `trust`, `agentId`, `parentSeq`, `resolvesSeq`.
- Task state schema: `openErrors`, `decisionsHandle`, `artifactsHandle`.
- Policies converted to JSON so the budget invariant is machine-checked.
- ADR-0004 and ADR-0005 superseded by ADR-0006 and ADR-0007; accepted ADRs are
  now immutable per the contribution convention.
- L4 retention clarified: blobs may be tiered after task completion; L0 metadata
  and content hashes remain.
- L3 consolidation and multi-agent explicitly deferred to v0.2.

## [0.1.0] - 2026-11-30

### Added

- SLICE-X architecture: six planes, ten invariants.
- Execution plane (Code Mode) as a first-class component.
- Context budget, admission policy, eviction ladder, compaction defaults.
- Quality gates: sufficiency, recall, verification, non-inferiority, needle suite.
- JSON Schemas for events, task state, context manifest.
- Harness plugin scaffold: core planes, model adapters, policies, evals.
- Repository check script and CI workflow.
