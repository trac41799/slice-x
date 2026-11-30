# Real-repo validation — 2026-11-30

**Gate:** zero task-completion degradation at the OpenCode L1 boundary.
**Subject:** `optcompact` v0.5.0 (`C:\Users\TracNguyen\optcompact-src`).
**Model:** `opencode-go/deepseek-v4.1-flash` · **OpenCode:** `run --format json --auto`.
**Result:** quality gate **PASS**, efficiency claim **not supported** on this set.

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

Bare runs are `opencode run --pure`; plugin runs load
`packages/opencode/src/plugin.js` through `.opencode/plugin/slice-x.js`.
Run order alternates by repeat.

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

### Token cost

On the nine complete pairs of the primary run:

| Arm | Context tokens | Output tokens | Steps | Tool calls | Cost |
|---|---:|---:|---:|---:|---:|
| bare | 3,142,922 | 3,716 | 49 | 46 | $0.1328 |
| plugin | 3,281,509 | 5,459 | 51 | 55 | $0.1466 |

**Total context: +4.4% for the plugin** (the 10-pair total reads +14.3% only
because the failed bare run contributed 0 tokens; that figure is not meaningful).

Why the reduction lever barely fired: of 58 plugin-arm tool calls, **2** were
above the reduction threshold, both `bash`, saving 17,609 tokens gross. Reads
and edits stayed under `resultTokensMax`. The plugin then used 9 more tool calls
and 2 more steps, so tool-result savings were outweighed by trajectory variance.

This is a negative efficiency result at L1 on small real tasks, and it is
consistent with ADR-0013: total tokens are the primary KPI. The synthetic
pilot's −6.3% remains true for its tasks (`docs/qa/pilot-2026-11-30.md`); it does
not transfer to this real set.

## Limits

- 9–10 pairs, one model, one repository, one seed-free stochastic run.
- The gate needs Node >=23: hidden tests import the repository's TypeScript
  sources directly, and older Node cannot strip types.
- Zero observed degradation is not zero degradation for all tasks.
- The adapter is L1: no Code Mode, no history replacement, no schema removal.
- Terminal-Bench 4.0 is not scored: it requires a container sandbox and Docker
  was not used (`docs/qa/terminal-bench.md`).
- The rerun replaced one failed bare run; all other results are from the single
  primary run.

## Verdict

- **Quality:** the L1 adapter did not reduce task completion on the tested set.
- **Efficiency:** not demonstrated on real repositories; the claim stays with
  the synthetic pilot and is scoped there.
- **Next lever:** make the reduction threshold reach `read`/`edit` payloads, or
  move to L2. Changing the threshold needs a rerun of this gate.
