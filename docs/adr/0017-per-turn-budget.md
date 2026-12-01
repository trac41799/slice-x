## Context

ADR-0015 decided a capability-aware lean profile. Five paired real fixes
measured **-36.3% total** and **-26.8% per step**; two tasks regressed. The
profile removes a fixed number of tokens from every step, so its percentage
decays as the transcript grows. The remaining cost is history, and history is
not controlled by the profile.

The OpenCode 1.19.5 plugin API exposes
`experimental.chat.messages.transform` and
`experimental.chat.system.transform`. The binary calls the message hook on
every main-loop request before provider conversion, and the system hook inside
request preparation. That makes a hard request-local cap implementable without
forking the agent loop.

## Decision

1. **Enforce an absolute per-step input cap `B` at the message boundary.** The
   primary design point is `B = 16,000` provider input tokens. The cap includes
   system, tool schemas and messages. It is not a fraction of the model window;
   a 70% window cap never binds at 30K-token steps.
2. **Compact deterministically, not with a model call.** Old tool output becomes
   a head/tail digest with a handle; old turns become epoch summaries. The
   planner makes no model call, so a boundary does not add a turn or a cache
   miss.
3. **Commit history only at boundaries.** An epoch is added when the view is
   above 70% of the message budget or when at least 8 messages have fallen out
   of the tail. Between boundaries the prefix hash is stable, so the provider
   cache is not rewritten every turn.
4. **Pin what the next step needs.** The current user request, the newest tool
   result, pending tool calls, the exact failing block, the constraints, the
   file list and the handles are preserved before any older content is dropped.
5. **Close the loop on provider tokens.** The previous `step_finish` input is
   the measured value. An overshoot shrinks the next message budget by 1.1x the
   overshoot; two low turns relax the penalty by 10%. The estimator is a
   control input, not the evidence.
6. **Keep the environment pointer.** The system budget keeps the agent prompt
   and the line naming the interpreter/venv/platform. Turnplan's +94.1%
   regression came from rediscovering that line.
7. **Gate on steps and quality, not tokens alone.** A budgeted arm is valid only
   if the gate tests pass, the test files are unchanged, steps are at most 1.10x
   bare, aggregate total is at most 0.50x bare, and per-step p50 is at most
   0.50x bare. A missing hook record invalidates the arm.

## Alternatives considered

- **Another fixed surface cut.** The five-task result already falsifies it as a
  -50% mechanism: the per-step cut was 26.8%, and removing project instructions
  cost steps.
- **Window-ratio compaction.** The existing 0.7-of-window policy triggers at
  roughly 140K on a 200K model. It does not bind at 30K steps and cannot produce
  a 50% per-turn cut.
- **LLM summarization.** It compresses history but adds a model call, changes
  the prefix, and introduces summary drift. The deterministic epoch is cheaper
  and testable. A model summary can be added later behind a measured ticket.
- **Retrieval/JIT recall.** A useful later lever, but it adds an index, a query
  and a wrong-retrieval failure mode before the simple cap is measured.
- **Direct provider loop.** It would give exact tokenizer control, but it
  requires reimplementing tool execution, permissions, streaming, retries and
  provider auth. The hook path is available now; the direct loop remains the
  fallback if the host hook proves insufficient.
- **Subagents.** They can keep the main context small, but total tokens may
  rise and the coordination cost is unmeasured.

## Consequences

- The cap is an experimental host hook. A host rename or behavior change breaks
  it; the arm must fail closed if no `messages.transform` record appears.
- The estimator can undercount code. The p95/max tolerance and the closed loop
  are part of the contract; a strict guarantee needs the provider tokenizer.
- The cap cannot beat a task whose bare per-step cost is already below `B`. The
  report must name that task instead of averaging it away.
- The system budget can remove navigation knowledge. The environment line is
  pinned, but skills and MCP catalogs are dropped; the paired run must report
  step changes.
- The request-local splice is safe only if OpenCode does not persist the
  transformed array. The planner is copy-on-write; the live probe must confirm
  the stored message count is unchanged.
- The first benchmark is a pilot. A public -50% claim still needs the 30-task
  smoke tier or an explicit pilot label with a confidence interval.

## Status

Proposed. The planner and hooks are implemented and unit-tested (208 tests).
A two-step live probe confirmed that the message hook fires per request, the
provider actual is read into the closed loop, and the stored session keeps its
3 messages (`docs/qa/per-turn-budget-probe-2026-12-01.md`). A single-task real
fix (truncation) measured **264,327 vs 971,491 tokens (-72.8%)** against the
same lean surface, 25 vs 31 steps, quality green, 0 of 25 steps over 16K
(`docs/qa/per-turn-budget-truncation-2026-12-01.md`). The five-task aggregate
has not run; no aggregate -50% claim is made.
