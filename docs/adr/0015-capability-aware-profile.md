# 0015 - Capability-aware lean profile

- **Status:** Accepted
- **Date:** 2026-12-01
- **Relates to:** ADR-0013, ADR-0014, ADR-0016

## Context

The two-task real-harness run exposed the failure mode of the current lean
profile:

| Task | Bare | Lean-3 | Delta |
|---|---:|---:|---:|
| delegation | 1,861,324 / 31 steps | 708,611 / 18 steps | -61.9% |
| telemetry | 471,142 / 15 steps | 512,243 / 19 steps | +8.7% |

The fixed surface fell as designed: the bare first step was about 13.8K
tokens, the lean first step about 3.5K. But total cost is roughly
`steps x surface + history growth`. On delegation the lean arm also saved 13
steps; on telemetry it spent 4 extra steps and lost the gain. Adding `grep`
and `glob` to the profile made telemetry worse: 24 steps and 2.1M tokens.

Two further observations:

- Removing project instruction files mattered more than removing a tool.
  A run that accidentally kept the 12.8 KB `AGENTS.md` used 24 steps and 1.15M
  tokens on the telemetry task.
- Tool availability changes the trajectory, not just the schema. The same
  three-tool profile produced 18, 19, 21 and 24 step runs on the same tasks.

The profile was optimizing a secondary term (fixed surface) while the dominant
term (step count) was unmeasured and uncontrolled.

## Decision

1. **The lean profile is capability-aware.** The floor is `bash`, `read`, and
   `apply_patch`. Additional tools (`grep`, `glob`, a lazy MCP proxy) are
   admitted by paired measurement: a tool is kept when it pays for itself, and
   it is never removed only because its schema is large. The exact tool map is
   recorded with every run; the current measured variant is the three-tool
   floor.
2. **Surfaces that do not buy steps are removed.** Direct MCP servers, the
   skill catalogue, project `.opencode`, and project `AGENTS.md` are excluded
   from the lean arm. The information they carry remains available through
   ordinary file reads when the task needs it.
3. **The objective is total provider tokens subject to quality, with steps as
   a first-class reported metric.** A lower surface with a higher step count is
   a regression, not a win.
4. **No threshold-only truncation.** Bounded `read` results are returned whole.
   Failure output is preserved. Artifact paths stay outside the worktree.
5. **Compaction happens at step boundaries, not every turn.** Prefix stability
   is a constraint, not an afterthought.

## Consequences

- The lean arm is a harness profile (isolated config + explicit tool map), not
  a plugin-only change. Reports must say which arm carried which surface.
- A >50% result is conditional on step count. The claim gate (ADR-0016)
  refuses any run with a task regression, even if the aggregate clears 50%.
- The plugin's self-reported byte savings are diagnostic only. They cannot
  support a total-token claim.
- The next experiment is a phase router: full surface for planning, lean
  surface for execution. It ships only if the paired aggregate improves
  without a quality loss.

## Alternatives rejected

- **Three-tool minimalism (`bash`, `read`, `apply_patch`).** It won big on one
  task and lost on the next; adding navigation tools did not fix it. The
  problem is step count, not the fourth tool.
- **Strip more tools to shrink the prefix.** Saves hundreds of tokens and can
  cost a whole step at tens of thousands.
- **Keep the project `AGENTS.md` in the lean arm for fairness.** It is part of
  the surface being measured; keeping it hides the largest removable cost.
- **Treat the two-task aggregate as a win.** It is 47.7% with one regression.
  The gate rejects it.
