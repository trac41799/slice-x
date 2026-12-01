# Per-turn budget: the mental model

Status: design analysis, 2026-12-01. This document answers one question:
**can a per-turn input budget produce a realistic -50% total-token result, and
which directions can actually deliver it?**

It is deliberately separate from the measured benchmark record. The five-task
result in `docs/qa/real-harness-2026-12-01.md` is the evidence that the fixed
lean surface alone does not reach -50%. This document explains why, and what
mechanism can.

## 1. The cost model

A coding session is a sequence of model steps. At step `t`:

```text
C_t = S + T + M_t
T_total = sum_t (C_t + O_t)
```

- `S` is the fixed system surface: agent prompt, environment, skills and MCP
  descriptions.
- `T` is the tool-schema surface the provider receives.
- `M_t` is the message view: user turns, assistant turns, tool calls and tool
  results.
- `O_t` is output plus reasoning tokens.
- The benchmark metric counts `input + cache.read + cache.write + output +
  reasoning` over every `step_finish` event. The cap applies to
  `input + cache.read + cache.write`; output is a separate term.

The five-task bare averages show why the first term is not the whole story:

| Task | Bare total | Steps | Bare per step | Lean total | Lean steps | Lean per step | Total delta |
|---|---:|---:|---:|---:|---:|---:|---:|
| delegation | 1,861,324 | 31 | 60,043 | 708,611 | 18 | 39,367 | -61.9% |
| telemetry | 471,142 | 15 | 31,410 | 512,243 | 19 | 26,960 | +8.7% |
| orchestrator | 499,349 | 16 | 31,209 | 289,698 | 17 | 17,041 | -42.0% |
| turnplan | 254,261 | 11 | 23,115 | 493,416 | 16 | 30,838 | +94.1% |
| truncation | 1,584,386 | 43 | 36,846 | 971,491 | 31 | 31,338 | -38.7% |
| **aggregate** | **4,670,462** | **116** | **40,262** | **2,975,459** | **101** | **29,460** | **-36.3%** |

The lean surface cut the aggregate **per step** by only **26.8%**
(40,262 -> 29,460), even though the first step fell from about 13.8K to about
3.5K tokens. The first-step cut is large; the average cut is small because
`M_t` grows and dominates. Total fell 36.3% only because steps also fell 13%.

## 2. Why percentage cuts do not stack

Cutting the fixed surface by `d` tokens changes step `t` by `d`, not by a
percentage of `C_t`:

```text
C'_t = C_t - d
saving_t = d / C_t
```

As `M_t` grows, `saving_t` decays. Cutting `S` by 75% at step 1 and by 5% at
step 20 is one mechanism, not two multiplicative wins. If a later change cuts
`M_t` by 50%, the two savings **add** in tokens and the combined percentage is

```text
(C_t - d - 0.5 M_t) / C_t
```

not `0.25 C_t`. This is the arithmetic error behind the hope that a -30%
per-turn prefix cut and a -30% history cut compose to -51%.

The only multiplier is step count:

```text
T_total ~= n * (C + O)
```

A cap that cuts context but adds steps can lose. The five-task data is exactly
that: turnplan cut the surface but added five environment-discovery steps and
regressed 94.1%.

## 3. What a hard cap can guarantee

A per-step cap enforces

```text
C_t <= B for every step
```

where `B` includes `S`, `T` and `M_t`. The per-step ratio against bare is
`B / C_bare(t)`. The total ratio is approximately

```text
R = (r * C_bare + O_lean) / (C_bare + O_bare) * (n_lean / n_bare)
```

where `r = B / C_bare`. Output tokens set a floor: even a zero-context step
still emits output. With output at 10% of the bare total, a -50% total needs
the input ratio to be about **0.40**, not 0.50.

Break-even examples, ignoring the output floor:

| Cap / bare per step | Steps versus bare | Total ratio | Verdict |
|---:|---:|---:|---|
| 0.30 | +60% | 0.48 | passes |
| 0.40 | +20% | 0.48 | passes |
| 0.50 | 0% | 0.50 | borderline |
| 0.60 | -17% | 0.50 | needs fewer steps |
| 0.70 | -29% | 0.50 | needs far fewer steps |

With a 10% output share, the input ratio must be about 0.40 at flat steps for a
-50% total; at +10% steps it must be about 0.36.

## 4. The design point

The observed bare per-step values span 23K to 60K. Three candidate caps:

| Cap | Against 23K | Against 31K | Against 40K | Against 60K | Quality risk |
|---:|---:|---:|---:|---:|---|
| 12K | 0.52 | 0.39 | 0.30 | 0.20 | high |
| **16K** | **0.70** | **0.52** | **0.40** | **0.27** | **medium** |
| 24K | 1.04 | 0.77 | 0.60 | 0.40 | low |

`B = 16K` is the primary design point: it is arithmetically capable of -50%
against the aggregate bare per-step of 40K, and against four of the five
observed tasks. It cannot beat the 23K task without extra step savings; that
task must be reported honestly, not averaged away.

The cap is not a target. A good planner keeps as much recent context as fits.
A cap that always fills 16K is wasteful; a cap that always emits 2K is lossy.
The planner uses the budget as a ceiling and preserves the current request, the
newest tool result, the failure frame and the state block first.

## 5. Every direction, and why it wins or loses

| # | Direction | Mechanism | Expected effect | Evidence | Verdict |
|---:|---|---|---|---|---|
| 1 | Fixed surface cut | Remove skills, MCP, project instructions | Additive `d` per step; percentage decays | Five-task -26.8% per step, -36.3% total | Keep as a component; not sufficient |
| 2 | Window-ratio cap | Compact at 70% of the model window | Never binds for 30K steps on a 200K window | The existing policy uses 0.7 of the window | Reject as the primary lever |
| 3 | Absolute per-turn cap | Rewrite the request view to `C_t <= B` | Constant per-step ratio | Implemented in `turn-budget.js`; not yet benchmarked | **Primary** |
| 4 | Tool-output digest and handle | Head/tail digest plus artifact path | Cuts the largest message parts | L1 measured -7.3% total; tool-boundary reduction only | Keep |
| 5 | Duplicate collapse | Same tool, same input, same output -> reference | Removes repeated reads and logs | Unit-tested; unmeasured in the field | Keep; low risk |
| 6 | Deterministic state block | Goal, constraints, files, commands, failure, handles | Replaces old turns without a model call | L2 uses a similar renderer | Keep |
| 7 | LLM summarization | Ask a model to summarize old turns | Compresses history | Adds a model call; changes the prefix; quality risk | Reject for v1 |
| 8 | Retrieval / JIT recall | Index old outputs; retrieve top-k | Small working set | Complexity and wrong-retrieval risk | Defer |
| 9 | Boundary-only compaction | Commit an epoch only when over budget or stale | Stable prefix between boundaries | Implemented; unit-tested | **Required constraint** |
| 10 | Step-count reduction | Fewer round trips, better tools | Multiplicative | Five-task: steps decided the sign | **Required gate** |
| 11 | Environment pointer | Keep the one line naming the interpreter/venv | Saves 3-5 setup steps | Turnplan regressed +94.1% without it | Keep in the system budget |
| 12 | Tool-surface slimming | Disable unused tools | Cuts `T` | Measured; can add steps if it removes navigation | Keep, paired |
| 13 | Output cap | `maxOutputTokens` | Cuts `O_t` | Not yet measured | Keep, secondary |
| 14 | Phase router | Full context for planning, lean for execution | Task-dependent | Not implemented | Defer |
| 15 | Subagents | Move exploration out of the main context | Main context small; total may rise | No evidence | Out of scope |
| 16 | Direct provider loop | Own the request and tokenizer | Exact control | Large lift: tools, auth, retries | Fallback |
| 17 | Native compaction | OpenCode's compaction prompt | Better summary at the window edge | Triggers far above 16K | Insufficient alone |
| 18 | Provider caching | Cache read/write pricing | Dollar cost, not raw tokens | Metric counts cache reads | Track only |
| 19 | Model routing | Cheap model for execution | Cost, not token count | Quality risk | Out of scope |
| 20 | L2 chunk reset | New process every K steps | Hard transcript reset | Re-primes state; loses cache | Complementary |
| 21 | Failure pinning | Keep the exact failing assertion | Prevents re-runs and guessing | Unit-tested | **Required quality guard** |
| 22 | Media eviction | Replace old images with markers | Cuts large file parts | Not measured | Keep |

## 6. Mental-model tests that falsify the design

These are the scenarios a reviewer should try before trusting a -50% claim.

1. **Additive decay.** With `S_bare = 14K`, `S_lean = 3.5K`, and
   `M_t = 2K + 3K*t`, the lean ratio is -68% at step 1, -35% at step 10 and
   -25% at step 20. A fixed cut cannot hold -50%.
2. **Cap arithmetic.** With `B = 16K` and bare 40K, the per-step ratio is 0.40.
   At flat steps and a 10% output share the total is about 0.48; at +10% steps
   it is about 0.53. The cap is necessary but not sufficient; steps are the
   second half of the claim.
3. **Step multiplier.** A 10% step increase erases 10% of the ratio; a 25%
   increase turns a 0.40 cap into 0.50. The gate must measure steps.
4. **Cache rewrite.** Compacting every turn changes the prefix every turn. A
   10K stable prefix rewritten 20 times is 200K cache-write tokens, which can
   exceed the savings. Boundary-only compaction is not an optimization detail;
   it decides whether the cap pays.
5. **Lost failure.** If the failing assertion is dropped, the model either
   re-runs the test or guesses. Either way the step count rises. The failure
   frame must survive compaction verbatim.
6. **Tool-pair corruption.** Dropping an assistant message that carries a tool
   call is safe only if the call is dropped with it. Dropping a tool result and
   keeping the call produces a provider error. The planner keeps whole messages
   and never separates a call from its result.
7. **Estimator drift.** `chars / 4` can underestimate by 10-20% on code. At
   `B = 16K`, a 15% miss is 18.4K actual. The first step may overshoot; the
   closed loop must correct within two turns, and the gate must allow a
   measured tolerance rather than an impossible exact guarantee.
8. **Infeasible overhead.** If `S + T = 18K` and `B = 16K`, no message view can
   satisfy the cap. The planner must mark the turn infeasible and the system
   transform must reduce `S`; silently dropping the user request is forbidden.
9. **Stale history.** A summary that changes every turn is not cacheable. The
   epoch is committed only at a boundary, and the prefix hash must be identical
   between boundaries.
10. **Compaction interference.** OpenCode calls the message hook for native
    compaction too. Without a skip flag, the cap would summarize the summary
    source and change compaction behavior. The plugin sets a flag in
    `experimental.session.compacting` and skips the next message transform.

## 7. What the design does not claim

- It does not claim a -50% **dollar** saving. The metric is provider tokens;
  cache reads are counted even when they are cheap.
- It does not claim a universal -50% on every task. A task whose bare per-step
  cost is already below `B` cannot be improved by a cap without losing quality.
- It does not claim the cap is exact in provider tokens. The estimator is a
  control input; the post-run gate allows a measured tolerance and requires the
  closed loop to converge.
- It does not claim the current unit tests are a benchmark. They prove the
  mechanism; the paired real-task run is still the evidence gate.

## 8. Chosen mechanism

The primary direction is a **hard per-request input budget at the OpenCode
message boundary**, with deterministic compaction:

1. `experimental.chat.messages.transform` replaces the request-local message
   array with a view that fits `B`.
2. `experimental.chat.system.transform` keeps the agent prompt and the
   environment pointer, and drops catalogs that do not save steps.
3. `chat.params` clamps output.
4. The plan keeps the current user request, the newest tool result, the failing
   block, and a deterministic state block; older tool output becomes a digest
   with a handle.
5. History is committed as an epoch only at a boundary, so the prefix is stable
   and the provider cache is not rewritten every turn.
6. The previous step's provider input closes the loop; an overshoot shrinks the
   next message budget.

The detailed contract is in `docs/spec/per-turn-budget.spec.md`; the acceptance
examples are in `docs/spec/per-turn-budget.acceptance.md`; the tickets are in
`docs/plan/per-turn-budget.plan.md`.

## 9. First measured evidence

One real S2 task has now run through the mechanism: the truncation fix
(`0b739e4e0`), same prompt and gate. Against the same lean surface without the
budget, the result is **264,327 vs 971,491 tokens (-72.8%)**, **25 vs 31
steps**, quality **1 passed**, and the gate test file SHA-256 unchanged. Against
the preserved bare arm it is **264,327 vs 1,584,386 (-83.3%)**, **25 vs 43
steps**. Every step stayed under the cap: p50 **10,514**, p95 **12,051**, max
**13,237**, with **0 of 25** steps over 16K. The transcript reached 29,576
estimated tokens before compaction, so the cap did bind; 91 parts were
compacted and 2 epoch boundaries were committed.

This is one task, one draw. It supports the arithmetic case and falsifies the
objection that a 16K cap must destroy quality on a real fix. It does not
support an aggregate claim: the five-task gate and the new backend fixes are
still required, and the failure-frame path did not run because this agent
edited the source without first running the red gate. The record is
`docs/qa/per-turn-budget-truncation-2026-12-01.md`.

The result also shows the best case: steps fell 19.4% against the lean surface.
If steps had stayed at 31, the total would still be about 328K, or -66.3%. The
cap's arithmetic does not depend on the step win; the step win makes it larger.
