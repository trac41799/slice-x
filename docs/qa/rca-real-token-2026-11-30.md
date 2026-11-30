# A3 — Why the real-repo run showed +4.4% total tokens

**Date:** 2026-11-30 · **Owner:** SLICE-X · **Status:** closed for diagnosis; countermeasures open
**Evidence:** `docs/qa/real-validation-2026-11-30.md`, `%TEMP%\slice-x-real\full-2026-11-30\results.json`

## 1. Background

The real-repo gate was built to test the L1 adapter's quality claim on real code.
It also became the first honest efficiency measurement. The result — plugin
total context 4.4% above bare — contradicts the expectation set by the synthetic
pilot (−6.3%). Either the adapter is harmful, the measurement is wrong, or the
lever is aimed at the wrong cost. This A3 decides which.

## 2. Current condition

Nine complete pairs (excluding one bare run that died at step 0 with an OpenCode
`UnknownError`; its rerun passed both arms).

| Quantity | Bare | Plugin | Delta |
|---|---:|---:|---:|
| Context tokens | 3,142,922 | 3,281,509 | +138,587 (**+4.4%**) |
| Steps | 49 | 51 | +2 |
| Tokens per step | 64,141 | 64,343 | +0.3% |
| Tool calls | 46 | 55 | +9 |
| Output tokens | 3,716 | 5,459 | +47% |
| Cost | $0.1328 | $0.1466 | +10.4% |

Decomposition of the +138,587:

| Component | Tokens | Share |
|---|---:|---:|
| Extra steps (2 × 64,141) | 128,283 | **92.6%** |
| Per-step difference (+0.3%) | 10,304 | 7.4% |

Other facts:

- First-step context is **61,058–61,264 tokens in both arms** — the global
  harness surface (system prompt, built-in and MCP tool schemas, instructions).
- Only **2 of 58** plugin tool calls exceeded the 4,000-token threshold; both
  were `bash`, each 12,800 → 4,000, saving **17,609 tokens (0.5% of total)**.
- The two reductions occurred in runs with **equal step counts** (`anchor-case`
  5/5, `distortion-negative` r1 6/6), so there is no evidence that truncation
  caused re-reads or extra steps.
- Unequal-step pairs move with step count: fidelity r1 +1 step/+26.7%, r2
  +1/+28.8%, checkpoint r2 +2/+26.5%, distortion r2 −2/−28.3%.
- Equal-step pairs: mean delta **−0.3%** (5 pairs).
- Pair-level mean **+5.8%**, median +6.2%, bootstrap 95% CI **[−6.7%, +17.6%]**.
- The headline 10-pair figure of +14.3% is an artifact: the failed bare run
  contributed 0 tokens.

**Integrity defect found while diagnosing:** the harness reused each
`<arm>/<task>` directory across repeats. `cpSync` overwrites but never deletes,
so repeat 2 inherited repeat 1's fixed source, stray files, and `.slicex`
ledger. The numbers above are paired but not fully independent. The harness now
uses a unique directory per run (a delete-first attempt hit a Windows `EPERM`
on a lingering child handle), and a clean rerun was executed.

### Update — clean rerun exposes an arm confound

`clean2-2026-11-30` (unique directories, 10/10 quality PASS) measured plugin
**+35.9%** total, 70 steps vs 54, step effect 82.6%. The trajectory shows why:
**13 of 49 plugin-arm bash calls were wrapped in `sqz ... compress`, and zero
bare calls were.** The user's global `~/.config/opencode/plugins/sqz.ts`
auto-loads and rewrites bash commands; `--pure` disabled it in the bare arm.
The two largest deltas are sqz runs: `checkpoint-post` r1 had 10 sqz calls,
+5 steps, +529,585 tokens; `fidelity-negative-ratio` r2 had 3 sqz calls,
+5 steps, +322,720 tokens. The model was decoding compressed/base64 output, not
reacting to slice-x.

Therefore the first A/B measured **slice-x + the global plugin stack vs no
external plugins**. Neither the +4.4% nor the +35.9% is a slice-x effect. Both
runners now keep the same global harness in both arms; only the project slice-x
plugin differs. The synthetic pilot has the same defect: all 4 plugin-arm bash
calls used sqz, none in bare, so its −6.3% is also confounded and must be
re-run before it is cited.

## 3. Goal

Report an attributable effect, not an aggregate: every token report decomposes
total into steps × tokens/step and states the reduction hit rate. An efficiency
claim is made only when the step-matched per-step effect has a CI excluding 0
and the hit rate is large enough to matter.

## 4. Root cause analysis

**5 Whys**

1. *Why +4.4%?* The plugin used 138.6K more tokens.
2. *Why?* 128.3K (92.6%) is two extra steps; 10.3K (7.4%) is a +0.3% per-step
   difference inside run-to-run noise.
3. *Why two extra steps?* Trajectory variance. The model took a different path;
   deltas track step direction, and both truncation events happened in
   equal-step runs. n=9 cannot separate this from sampling noise.
4. *Why couldn't the plugin offset it?* The lever fires on tool outputs >4K. On
   this repository, 56 of 58 outputs are smaller; total gross saving is 0.5% of
   the stream.
5. *Why is the stream so large?* 61K of every ~64K step is the harness surface.
   L1 cannot hide schemas, instructions, or the system prompt. The plugin only
   sees the ~3K working set above that floor.
6. *Why did we expect a win?* The synthetic pilot was step-matched (24/24 steps,
   28/28 calls) and its 24.9K of `read` reductions were genuinely slice-x's, but
   its plugin arm also loaded the global sqz compressor. The −6.3% total is not
   a clean slice-x number. We generalized without checking hit rate, fixed-surface
   share, or the plugin stack.
7. *Why did sqz load only in the plugin arm?* Bare used `--pure`, which removes
   all external plugins. The bare arm was never "the same harness minus
   slice-x"; it was a different harness.

**Root causes**

| Type | Cause |
|---|---|
| Method | Total tokens were aggregated without step decomposition; n=9 has a CI spanning zero |
| Arm definition | Bare used `--pure`, which removed the global `sqz` command compressor; the plugin arm loaded it. The A/B was not single-variable |
| Instrument | Task directories were reused across repeats, so repeat 2 inherited repeat 1's source and `.slicex` ledger; repeats were not independent |
| Mechanism | L1 truncation targets 0.5% of the stream; the dominant 61K/step surface is outside L1 by design |
| Process | "Measured value" language shipped on synthetic evidence before the real gate existed |

The plugin is not broken: it reduced what it was asked to reduce, with no
observed quality loss. The claim attached to it was wrong.

## 5. Countermeasures

**P0 — correct the claims and the instrument**

1. Every report decomposes total into steps × tokens/step, shows the step effect
   and per-step effect, equal-step delta, pair mean/median with CI, and
   reduction hit rate. Implemented in `packages/eval/src/real-runner.js`.
2. L1 is declared a **quality-preserving adapter, not an efficiency mechanism**
   in README, conformance, and ADR-0013.
3. First A/B corrected: it measured slice-x + global sqz vs no external plugins.
   No slice-x efficiency claim until the isolated rerun; the 10/10 quality
   result still stands for the stack that was actually run.

**P0 — clean experiment**

4. Hermetic eval config: same config in both arms, no global MCP servers, no
   notification plugin, minimal instructions. Audit the surface first.
5. Arm definition: both arms load the same global plugins; bare lacks only the
   project slice-x plugin. `--pure` is not a bare arm. Implemented.
6. Fresh copy per run: a unique directory per run; a repeat never inherits the
   previous source or ledger. Implemented and unit-tested.
7. n≥5 repeats per task, pre-registered decision rule, paired bootstrap CI,
   alternating order. No efficiency claim from a CI spanning zero.

**P1 — make the lever matter or stop selling it**

8. Measure hit rate before tuning. If pursuing L1, target repeated reads
   (unchanged-file pointers, read dedupe) rather than a lower truncation
   threshold; gate any change on quality.
9. Surface audit of the real config: price each MCP server's schemas; disable
   unused servers in evals and daily use. This is a direct, L2-independent win.

**P2 — the actual vision**

10. L2 lean harness: one `execute` tool, pointer index, router. Target <8K per
    step against the observed 61K. That is the only lever that can move the
    dominant cost.

## 6. Implementation plan

| Step | Action | Verification |
|---|---|---|
| 1 | Add decomposition + hit rate to the eval report | Unit test with known step/token split; `npm run check` |
| 2 | Correct README, conformance, ADR-0013, QA report | Docs state quality-only for L1 |
| 3 | Unique task directory per run | Unit test: repeat gets a distinct dir with no stray file or `.slicex` |
| 4 | Build hermetic eval config and no-op plugin arm | First-step tokens identical across arms |
| 5 | Rerun 5 tasks × 5 repeats × 2 arms | CI reported; zero-degradation gate still PASS |
| 6 | Surface audit of global config | Token cost per MCP server recorded |
| 7 | Decide L1 read-dedupe vs L2 harness from the audit | ADR with measured lever size |

## 7. Follow-up

- Success: a report cannot show a total-token delta without its step/per-step
  decomposition; no L1 efficiency claim is made from a CI spanning zero.
- Review after the clean n=5 rerun and the surface audit.
- If the audit shows the 61K surface is mostly optional MCP tools, the first
  real win may be configuration, not code — record it as such.
