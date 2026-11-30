# L2 real-repo validation — 2026-11-30

**Question:** does the lean L2 runner cut total context tokens by more than 50%
against the bare harness, with zero task-quality regression?

**Answer:** yes on this set. **10/10 pairs accepted**, total context
**4,112,300 → 731,253 (−82.2%)**, per-step **65,275 → 9,622 (−85.3%)**. Every
pair is above 50%; the worst is −63.0%. Pair-level bootstrap 95% CI
**[−86.4%, −74.8%]** excludes zero and excludes −50%.

## Method

- **Tasks:** the same 5 reversible regressions in `optcompact` v0.5.0 used by
  the L1 gate. Each run starts from a fresh copy with the mutation applied.
- **Bare arm:** `opencode run` with the user's global config (MCP servers,
  skills, plugins). This is what the user actually runs.
- **L2 arm:** `packages/agent` with an isolated `XDG_CONFIG_HOME` and a custom
  `slicex` agent. Tools are `bash`, `read`, `write`, `edit`; MCP, skills,
  plugins, task, and webfetch are off. `steps` bounds each chunk; the next chunk
  starts from `state.json` (task, actions, diff, last observation), never from
  the previous transcript.
- **Model:** `opencode-go/deepseek-v4.1-flash` in both arms.
- **Tokens:** `input + cache.read + cache.write` summed over every model call in
  every chunk, the same metric the L1 report uses.
- **Quality:** public suite `node --test packages/core/test`, the hidden test
  the agent never sees, and a byte-identical test tree before/after. A pair is
  accepted only if all three pass.
- **Baseline:** the bare rows are the validated `isolated-2026-11-30` run
  (15/15 accepted), repeats 1–2. The L2 rows are `full-l2` and `full-l2e`.
- **Command:** `node packages/eval/src/l2-cli.js --tasks ... --repeats 2`;
  analysis with `node scripts/l2-analyze.mjs`.

## Per pair

| Task | Repeat | Bare | L2 | Δ | Bare steps | L2 steps | L2 chunks | Quality |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| occupancy-zero | 1 | 382,194 | 85,637 | −77.6% | 6 | 10 | 2 | pass |
| occupancy-zero | 2 | 575,354 | 50,998 | −91.1% | 9 | 6 | 1 | pass |
| distortion-negative | 1 | 465,925 | 31,463 | −93.2% | 7 | 4 | 2 | pass |
| distortion-negative | 2 | 517,827 | 69,546 | −86.6% | 8 | 7 | 1 | pass |
| fidelity-negative-ratio | 1 | 377,533 | 71,612 | −81.0% | 6 | 8 | 2 | pass |
| fidelity-negative-ratio | 2 | 345,877 | 43,263 | −87.5% | 5 | 5 | 1 | pass |
| checkpoint-post | 1 | 395,005 | 121,630 | −69.2% | 6 | 11 | 2 | pass |
| checkpoint-post | 2 | 457,806 | 120,519 | −73.7% | 7 | 11 | 2 | pass |
| anchor-case | 1 | 250,176 | 92,634 | −63.0% | 4 | 9 | 2 | pass |
| anchor-case | 2 | 344,603 | 43,951 | −87.2% | 5 | 5 | 1 | pass |

## Totals

| Arm | Accepted | Public | Hidden | Tests unchanged | Context tokens | Steps | Tokens/step |
|---|---:|---:|---:|---:|---:|---:|---:|
| bare | 10/10 | 10/10 | 10/10 | 10/10 | 4,112,300 | 63 | 65,275 |
| L2 | 10/10 | 10/10 | 10/10 | 10/10 | 731,253 | 76 | 9,622 |

**Decomposition:** step effect **+848,570** (L2 uses 13 more model steps);
per-step effect **−4,229,617**; total **−3,381,047 (−82.2%)**. The lean surface
is the lever; the extra steps are more than paid for by the 55,653-token
per-step difference.

**Pair-level:** mean **−81.0%**, median **−83.8%**, bootstrap 95% CI
**[−86.4%, −74.8%]**.

**Cross-check:** a separate `full-1` pair on `occupancy-zero` r1 measured
**282,072 → 50,751 (−82.0%)**, accepted. It uses a different bare draw; the
primary baseline is the isolated run above.

## Replication

A second independent L2 run per task (the `full-l2f` set) accepted all six pairs
it covered. Five were lower than the primary; `fidelity-negative-ratio` r2 was
higher (122,667 vs 43,263) but still **−64.5%** against its bare baseline. The
six replication runs total **424,938 vs 2,171,000 bare (−80.4%)**. The primary
**−82.2%** is therefore conservative, not a single lucky draw.

## No-`sqz` sensitivity

The bare baseline includes the user's global `sqz` plugin. To rule out the
compressor as the cause, `anchor-case` r1 was rerun with bare `--pure`
(no external plugins): **444,093 tokens, 7 steps, accepted**. The primary L2 row
is 92,634 (**−79.1%**) and the replication row is 73,011 (**−83.6%**). The win
is the lean surface, not the removed plugin.

## Why this is not the L1 result

L1 (the plugin) reduced only **7.3% total** and **3.6% per step** on 15 pairs,
because it cannot remove the fixed surface or prior turns. The measured surface:

| Configuration | First-step input tokens |
|---|---:|
| User's global config | 58,855 |
| Isolated default tools, no MCP | 69,521 |
| Isolated `bash` + `read` | 6,239 |
| Isolated `bash` only | 5,790 |

The L2 runner replaces the ~59–69K surface with ~6K and bounds history between
chunks. That is the 82% lever. The six-practice assessment is in
[`context-compaction-2026-11-30.md`](context-compaction-2026-11-30.md).

## Limits

- Five tasks, one repository, one model, two repeats. This is strong evidence
  for the mechanism, not a proof for every task.
- L2 drops MCP servers and skills by design. Tasks that require them are out of
  scope until an on-demand proxy exists; the L1 plugin remains the stock-TUI
  path.
- The 50% claim has a floor: L2 costs ~9.6K per model step, so a bare harness
  already below ~20K per step would not see 50%. The measured bare harness is
  ~65K per step, and the user's own MCP/plugin settings only increase it.
- The model is stochastic. The pair-level CI is reported; a single pair is not
  a claim.
- `opencode run` can leave children holding the stdio pipes; the runner now
  hard-kills the chunk tree and caps the task deadline (`987ffa7`).
