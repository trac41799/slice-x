# Real-repo validation — 2026-11-30

**Gate:** zero task-completion degradation at the OpenCode L1 boundary.
**Subject:** `optcompact` v0.5.0 (`C:\Users\TracNguyen\optcompact-src`).
**Model:** `opencode-go/deepseek-v4.1-flash` · **OpenCode:** `run --format json --auto`.
**Result:** quality gate **PASS** in every completed run (15/15 in the isolated run); L1 efficiency is **−7.3% total / −3.6% per step**, far below 50%. L2 is the surface/history lever.

**Clean-baseline note (2026-12-01):** the global OpenCode plugin did not exist
during this run (created 19:08; the isolated run was at 15:27), so the bare arm
had no L1. The −7.3% is a clean L1 effect. The 2026-12-01 rerun is confounded
because the global plugin is now installed in both arms; see
`rerun-2026-12-01.md`.

## What was tested

Five reversible behavioral regressions in real source, each in a fresh copy of
the repository (`.git`, `node_modules`, `dist`, `.slicex` excluded). The agent
sees a one-paragraph task; a hidden test it never sees decides acceptance.

| Task | File | Reverted behavior | Hidden assertion |
|---|---|---|---|
| `occupancy-zero` | `packages/core/src/occupancy.ts` | zero provider tokens treated as usable | falls back to surface, source `surface` |
| `distortion-negative` | `packages/core/src/fidelity.ts` | negative span not clamped | floor equals the zero-span floor |
| `fidelity-negative-ratio` | `packages/core/src/fidelity.ts` | negative retention not clamped | equals the zero-retention value |
| `checkpoint-post` | `packages/core/src/checkpoint.ts` | post tokens unbound | `postTokens <= contextTokens` |
| `anchor-case` | `packages/core/src/metrics.ts` | dedupe became case-sensitive | one anchor for `Policy.ts` / `policy.ts` |

Acceptance per run is all three of: public suite `node --test packages/core/test`
green, hidden test green, and the test tree byte-identical before and after.
Only `bare.accepted && !plugin.accepted` counts as degradation.

## Command

```bash
node packages/eval/src/real-cli.js \
  --tasks occupancy-zero,distortion-negative,fidelity-negative-ratio,checkpoint-post,anchor-case \
  --repeats 2 \
  --out "%TEMP%\slice-x-real\full-2026-11-30" \
  --timeout 900000
```

Bare runs are the same harness without the project `slice-x` plugin; plugin runs
load `packages/opencode/src/plugin.js` through `.opencode/plugin/slice-x.js`.
Both arms load the same global config and plugins. Run order alternates by
repeat. The first run used `--pure` for bare, which also removed the global
`sqz` compressor; that arm definition is invalid and is recorded below.

## Run history

| Run | Directories | Arms | Quality | Efficiency |
|---|---|---|---|---|
| `full-2026-11-30` | reused per repeat | bare `--pure` | 10/10 | not attributable (directory inheritance) |
| `clean2-2026-11-30` | unique per run | bare `--pure` | 10/10 | not attributable (global `sqz` only in plugin arm) |
| `isolated-2026-11-30` | unique per run | same harness, slice-x only difference | 15/15 | **−7.3% total, −3.6% per step** |

## Results

### Zero-degradation gate

| Paired runs | Plugin accepted | Bare accepted | Regressions |
|---:|---:|---:|---:|
| 10 | 10/10 | 10/10 | **0** |

`occupancy-zero` repeat 1 bare failed at step 0 with
`UnknownError: Failed to execute statement`, produced 0 tokens, and failed the
hidden test. The rerun of that pair passed in both arms
(`rerun-occ-r1`, 248,843 vs 248,911 tokens). This is an OpenCode infrastructure
failure, not a task outcome; it is reported, not silently merged.

Quality gate — all plugin runs: public **10/10**, hidden **10/10**, tests
unchanged **10/10**.

### Token cost — run 1 (superseded for attribution)

The first run reused directories across repeats, so these numbers are paired but
not independent. They are kept because they show the decomposition method.

On the nine complete pairs of the primary run:

| Arm | Context tokens | Output tokens | Steps | Tokens/step | Tool calls | Cost |
|---|---:|---:|---:|---:|---:|---:|
| bare | 3,142,922 | 3,716 | 49 | 64,141 | 46 | $0.1328 |
| plugin | 3,281,509 | 5,459 | 51 | 64,343 | 55 | $0.1466 |

**Total delta: +138,587 (+4.4%).** Decomposed:

| Component | Tokens | Share of delta |
|---|---:|---:|
| Two extra steps × 64,141 | 128,283 | **92.6%** |
| Per-step difference (+0.3%) | 10,304 | 7.4% |

The extra steps are trajectory noise, not a reduction side effect: the two
truncation events happened in equal-step runs, and unequal-step pairs move with
step direction (fidelity +1 step ≈ +27%; checkpoint +2 ≈ +26.5%; distortion
−2 ≈ −28.3%). Equal-step pairs average **−0.3%**. Pair-level mean is +5.8%,
median +6.2%, bootstrap 95% CI **[−6.7%, +17.6%]** — it spans zero. The 10-pair
figure of +14.3% is an artifact of the failed bare run contributing 0 tokens.

Why the lever barely fired: of 58 plugin-arm tool calls, **2** were above the
4,000-token threshold, both `bash`, each 12,800 → 4,000, saving **17,609 tokens
(0.5% of plugin context)**. Reads and edits stayed under `resultTokensMax`.
The first step already carries ~61K tokens of harness surface (system prompt,
tool schemas, instructions) in both arms; L1 cannot touch it.

Full attribution and countermeasures:
[`rca-real-token-2026-11-30.md`](rca-real-token-2026-11-30.md).

### Run 2 — clean directories, arm confound

The clean-directory rerun (`clean2-2026-11-30`) passed quality **10/10** again,
but measured plugin **+35.9%** total: 70 steps vs 54, step effect 82.6%,
per-step 17.4%. The trajectory exposed the cause: **13 of 49 plugin-arm bash
calls were wrapped by the global `sqz` compressor, none of the bare calls.**
`--pure` had disabled `sqz` in bare only. The largest deltas are sqz runs:
`checkpoint-post` r1 (10 sqz calls, +5 steps, +529,585 tokens) and
`fidelity-negative-ratio` r2 (3 sqz calls, +5 steps, +322,720 tokens).

So run 2 measured `slice-x + sqz` vs neither. Neither +4.4% nor +35.9% is a
slice-x effect. Both runners now keep the global harness in both arms; the
synthetic pilot had the same defect (4/4 plugin bash calls used sqz) and its
−6.3% is likewise confounded until re-run.

### Run 3 — isolated, same harness in both arms

`isolated-2026-11-30` ran 5 tasks × 3 repeats × 2 arms with the same global
config and plugins on both sides. Only the project `slice-x` plugin differed.

| Arm | Accepted | Context tokens | Steps | Tokens/step | Cost |
|---|---:|---:|---:|---:|---:|
| bare | 15/15 | 6,039,909 | 93 | 64,945 | $0.3158 |
| plugin | 15/15 | 5,600,943 | 86 | 65,127 | $0.2994 |

**Total delta: −438,966 (−7.3%).** Decomposition: step effect −454,617
(103.6%), per-step effect +15,651 (−3.6%). Equal-step pairs: 2, mean −1.8%.
Pair-level mean −3.8%, median −18.0%, bootstrap 95% CI **[−18.6%, +13.6%]** —
still spans zero. Truncation hit rate 3/93 (3.2%), saving 19,139 tokens (0.3% of
plugin context).

This is the cleanest L1 answer available: **quality is preserved, the total
effect is small and not statistically distinguishable from zero.** The fixed
~61K surface and the remaining history dominate; L1 cannot reach 50%.

## Limits

- 15 isolated pairs, one model, one repository, one seed-free stochastic run.
- The gate needs Node >=23: hidden tests import the repository's TypeScript
  sources directly, and older Node cannot strip types.
- Zero observed degradation is not zero degradation for all tasks.
- The adapter is L1: no Code Mode, no history replacement, no schema removal.
- Terminal-Bench 4.0 is not scored: it requires a container sandbox and Docker
  was not used (`docs/qa/terminal-bench.md`).
- The rerun replaced one failed bare run; all other results are from the single
  primary run.

## Verdict

- **Quality:** the L1 adapter did not reduce task completion in any completed
  run (15/15 pairs in the isolated run).
- **Efficiency:** −7.3% total, −3.6% per step, CI [−18.6%, +13.6%]. The total
  delta is step-count noise; L1 has no reliable efficiency effect on this set.
- **Synthetic pilot:** its 24.9K of `read` reductions are slice-x's, but its
  −6.3% total also includes sqz in one arm and is not cited until re-run.
- **Claim:** L1 is a quality-preserving adapter, not a >50% mechanism.
- **Next lever:** L2 — replace the ~61K fixed surface and bound history. The
  measured lean surface is 6,239 tokens with `bash`/`read` (5,790 with bash
  only), so the surface alone is a >50% headroom. L2 is evaluated separately.
