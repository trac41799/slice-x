# Context compaction: measured assessment — 2026-11-30

**Question:** are the six "state to disk / flat window / checkpoint / cheap recap /
replay log / skills" practices real efficiency, or virality?

**Short answer:** the direction is real, the attribution in the viral version is
wrong. On this machine, with the user's real OpenCode 1.19.5 harness, the
dominant cost is the **fixed tool and instruction surface**, not the transcript.
State-to-disk alone saved about 0.5% of total tokens in our L1 gate. A flat,
bounded window is the lever that can exceed 50%, but it requires a harness that
can replace the surface and drop history. A plugin cannot do that on stock
OpenCode.

## Measurements

All numbers are first-step input tokens (or total tokens where stated) from
`opencode run --format json --auto` with the same model
(`opencode-go/deepseek-v4.1-flash`). The metric is
`input + cache.read + cache.write`, the same metric the real-repo eval uses.

| Configuration | First-step input tokens | What it shows |
|---|---:|---|
| User's global config (12 MCP servers, skills, AGENTS.md) | 58,855 | The real baseline |
| Global config + plugin `config` hook setting `config.tools` | 58,902 | The hook does not change the surface |
| Global config + a `tools` disable map (merged, not isolated) | 114,683 | Naive disabling can double the prompt |
| Isolated config, default built-in tools, no MCP | 69,521 | Built-ins and skill/task descriptions dominate |
| Isolated config, `bash` + `read` enabled | 6,239 | The usable lean floor |
| Isolated config, `bash` only | 5,790 | One tool is only ~450 tokens cheaper |

The L1 plugin's real-repo hit rate was 2/58 calls in run 1 and 4/78 in the clean
run, saving 17,609 and 27,555 tokens respectively — about 0.5–0.6% of the
stream. The plugin only sees outputs above the 4,000-token truncation threshold,
and it cannot remove the 59K surface, the system prompt, or prior turns.

A one-action L2 chunk on the isolated surface measured **7,331 + 7,490 = 14,821
tokens** for one tool call and its follow-up. That is the honest cost of a fresh
bounded chunk on stock OpenCode.

## Part-by-part verdict

### 1. State to disk, ids in the window — real, but small alone

Our L1 adapter already does this: large tool outputs become artifacts plus a
short handle. It preserved quality in 10/10 pairs but moved only ~0.5% of total
tokens. The reason is arithmetic: the fixed surface is ~59K per step, and most
tool outputs never reach the truncation threshold. State-to-disk is necessary
for long outputs and for resume; it is not a >50% lever by itself.

### 2. A flat window — real, and the main lever

Keeping ~5K of working context instead of replaying the transcript removes the
quadratic growth term. But the viral claim omits the fixed term: if the harness
sends 59K of tool schemas on every call, a 5K conversation still costs 64K per
step. Our isolated measurement shows the surface, not the transcript, is the
first thing to fix. A flat window without a lean surface cannot reach the
claimed numbers.

### 3. Checkpoint and reset — real, but only if the harness owns history

Reset is what makes the window flat over long runs. On OpenCode, a plugin
cannot drop earlier turns: the message hook cannot remove them, and a rewrite
only adds tokens. A separate process per chunk (our L2 runner) can reset, and
that is what we implemented. Reset also loses nuance, so the checkpoint must
carry the task, the diff, test status, and unresolved failures — not just a
prose summary.

### 4. Cheap recap — plausible, not free

A small model summary is cheaper than replaying history, but it is an extra
model call whose tokens must be counted, and a bad summary causes repeated work
that can erase the saving. Our first L2 version uses a deterministic summary
(task + action list + diff + last observation) and no recap model; that avoids
the recap cost and the recap error. Add a recap model only if the deterministic
summary is shown to lose required detail.

### 5. Replay log — real for reliability, irrelevant for tokens

`run.log` lets a crash resume without repeating steps. It does not reduce the
window or the surface. Keep it, but do not count it as an efficiency mechanism.

### 6. Skills as callable code — conditional

Skills save tokens only when the saved code replaces repeated reasoning or
repeated tool calls. Otherwise skill descriptions are part of the surface: our
default isolated config was 69,521 tokens with the full skill/task surface and
6,239 with it removed. The viral version treats skills as pure upside; in
practice they are a cost that must be loaded on demand and paid for only when
used.

## What we changed as a result

- L1 remains the quality-preserving adapter. It makes no >50% claim.
- L2 is a separate runner: one bounded chunk per process, a lean config with
  `bash`, `read`, `write`, `edit`, no MCP, no skills, no plugins, and state on
  disk between chunks.
- The L2 eval compares total tokens against the same bare harness on the same
  prepared repositories and hidden tests. The result is reported only if the
  quality gate passes.
- L2 result: **10/10 accepted**, total **4,112,300 → 731,253 (−82.2%)**,
  per-step 65,275 → 9,622 (−85.3%), pair bootstrap 95% CI
  **[−86.4%, −74.8%]**. Every pair is above 50%; the worst is −63.0%. The
  tested tasks do not need MCP or skills, so dropping them did not regress
  quality on this set.

## The honest caveat

The viral post's "5K flat" can be true for the *working conversation* while the
provider still bills 60K+ per call. Total tokens, including the fixed surface
and every recap call, is the only number that matters for cost. Our L2 targets
that number and reports it directly.
