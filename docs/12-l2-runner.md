# L2 lean runner

`packages/agent` is the L2 harness: it replaces the default OpenCode surface
with a small one and bounds history between chunks. It is a separate runner, not
a plugin.

## Why

The L1 adapter preserves quality but moves about 0.5–3.6% of total tokens: it
cannot remove the ~59K fixed surface or prior turns. The measured lean surface
(`bash` + `read`, isolated config) is **6,239 tokens**, so the surface is where
the >50% headroom is.

## How it works

1. `packages/agent/src/config.js` writes an isolated
   `<out>/xdg/opencode/opencode.json` with a custom `slicex` agent:
   - `steps` caps tool calls per chunk;
   - tools are `bash`, `read`, `write`, `edit`; everything else is off;
   - `instructions`, `mcp`, and `plugin` are empty.
2. `packages/agent/src/run.js` spawns
   `opencode run --agent slicex --format json --auto --pure` with
   `XDG_CONFIG_HOME` pointing at that root.
3. `packages/agent/src/state.js` renders a deterministic prompt: task, files
   touched, action list, current `git diff`, last observation, and rules. It
   never replays the previous transcript.
4. `packages/agent/src/loop.js` repeats chunks until `TASK_DONE`, two empty
   chunks, or the chunk budget. It records `state.json`, `metrics.json`, and
   `run.log` under the output directory.
5. `packages/eval/src/l2-runner.js` runs the same public suite, hidden test, and
   tests-unchanged check as the bare and plugin arms.

## Commands

```bash
# one task, direct
node packages/agent/src/cli.js \
  --task "fix the regression in packages/core/src/occupancy.ts" \
  --dir C:\path\to\repo \
  --max-chunks 6 --chunk-steps 8

# paired real-repo validation (bare vs l2)
npm run l2:validate -- \
  --tasks occupancy-zero,distortion-negative,fidelity-negative-ratio,checkpoint-post,anchor-case \
  --repeats 2 \
  --out %TEMP%\slice-x-l2\run-1
```

## Metrics

`contextTokens` sums `input + cache.read + cache.write` over every model call in
every chunk, the same metric the real-repo eval uses for bare. Output, reasoning,
cost, model steps, tool calls, and chunks are reported separately. A reduction is
claimed only when every L2 pair passes the quality gate and the total-token
reduction is above 50%.

## Current evidence

The 5-task × 2-repeat run is complete: **10/10 pairs accepted**, total context
**4,112,300 → 731,253 (−82.2%)**, per-step **65,275 → 9,622 (−85.3%)**, pair
bootstrap 95% CI **[−86.4%, −74.8%]**. Every pair is above 50%; the worst is
−63.0%. The public suite, hidden test, and tests-unchanged check passed in all
ten. Full table: [`qa/l2-validation-2026-11-30.md`](../qa/l2-validation-2026-11-30.md).

## Second harness and holdouts

`packages/agent/src/api-agent.js` runs the same design on a direct OpenRouter
loop: the bare arm uses 13 tools, the user's 186-skill catalogue, and the full
transcript; the lean arm uses 4 tools, bounded state, and a conditional `skill`
tool. On 3 holdout tasks (including one that requires a skill) the result was
**203,195 → 29,925 (−85.3%), 3/3 accepted**. The skill task fails without the
proxy (15,502 tokens, hidden red) and passes with it (14,071 tokens, hidden
green). Full table: [`qa/l2-holdout-2026-11-30.md`](../qa/l2-holdout-2026-11-30.md).

### MCP and the 50% floor

A conditional `mcp` tool (lazy stdio; `list`/`describe`/`call`) preserves
quality on a browser-only task. Before the redesign it cut only **4.8%**
(111,465 → 106,099) because the MCP outputs and 32-step trajectory dominated.
After compact results (names-only list, required-only schema, summary +
artifact) and an on-demand browser recipe, the task measured
**82,805 → 10,914 (−86.8%)** with both arms accepted. The already-lean 4-tool
bare floor is **47.3%** with content compression (capacity 60.0%, retention
14.5%), still not a reliable 50%. The >50% win is surface- and task-dependent,
not universal. Full table: [`qa/l2-mcp-2026-11-30.md`](../qa/l2-mcp-2026-11-30.md).

## Limits

- The lean config drops MCP servers and skills. Tasks that require them are out
  of scope until an on-demand proxy exists.
- The runner is evaluated on OpenCode 1.19.5; the same design applies to other
  harnesses, but their surfaces must be measured separately.
- The model is stochastic. The paired report shows per-pair deltas and totals;
  a single pair is not a claim.
- The runner initializes a git baseline in the prepared copy so the diff is the
  exact record of edits. In a real repository it uses the existing `.git`.
