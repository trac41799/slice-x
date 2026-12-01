# Terminal-Bench 4.0 attempts

## 2026-12-01 — attempted, no score

**Status:** four trials ran on the OpenCode arm with
`opencode-go/deepseek-v4.1-flash`; **no TB 4.0 task was solved and no score is
claimed**. Because the Harbor container has no host global plugin, this was a
clean no-L1 vs L1 comparison; it showed no quality gain and a longer slice-x
trajectory on the paired task. The paired task showed identical quality and a token increase driven
by a longer trajectory. This was an **L1-only** test: Harbor runs the stock
OpenCode surface, so the plugin could only reduce tool outputs above 4K tokens;
the L2 surface/history replacement was not wired into the TB agent. Full record:
[`rerun-2026-12-01.md`](rerun-2026-12-01.md).

### Setup that worked

| Step | Result |
|---|---|
| Dataset | `terminal-bench/terminal-bench@4.0.0`, 66 tasks, downloaded |
| Runner | Harbor 0.27.0, Docker environment |
| Agent | OpenCode 1.19.6 Linux x64 binary mounted at `/opt/opencode`, `skip_install` |
| Model | `opencode-go/deepseek-v4.1-flash` (DeepSeek V4.1 Flash 1017), OpenAI-compatible endpoint |
| Slice-X arm | bundled plugin mounted at `/slicex/slice-x.plugin.mjs`; verified to load and write `.slicex/metrics.jsonl` in a Linux container |

### Trials

| Task | Arm | Reward | Input | Output | Steps | Time | Note |
|---|---|---:|---:|---:|---:|---:|---|
| html-js-filter | bare | no valid | 4,733,931 | 34,699 | — | 20m05 | verifier environment timed out; manual verifier 1 pass, 1 fail |
| photonic-waveguide-routing | slice-x | 0.0 | 129,866 | 403 | — | 13m19 | no exception |
| bun-sourcemap-leak | bare | 0.0 | 747,811 | 6,157 | 22 | 10m41 | 27 pass, 9 fail |
| bun-sourcemap-leak | slice-x | 0.0 | 1,326,814 | 7,623 | 33 | 8m36 | same 27 pass, 9 fail |

**Paired result (`bun-sourcemap-leak`):** quality identical (0 reward, 27/36
tests in both arms); slice-x used **1.33M vs 0.75M input tokens** over **33 vs
22 steps**. L1 reduces tool outputs above 4K tokens; this task is mostly smaller
reads and edits, so the plugin had little to remove and the difference is
trajectory length. The plugin did load (`.slicex/metrics.jsonl` existed and
recorded `tokensBefore: 150, reduced: false` for `bash`), and the agent spent a
step inspecting `.slicex`. That directory should be moved outside the
agent-visible workspace or ignored by the harness.

### Why this is not a TB 4.0 score

- TB 4.0 has 66 long-horizon tasks (expert estimates 0.75–60 hours; agent timeout
  8 hours). The four trials above used ~6.9M input tokens for three tasks.
- Docker Desktop's WSL engine dropped repeatedly after Harbor jobs; every run
  needed an engine restart. The html agent finished, but the verifier environment
  start timed out during one of those drops.
- A 66-task, two-arm run is not practical on this host in one session, and it is
  not informative if neither arm solves the tasks.

The earlier "blocked" note below is historical. Docker was started for this run
at the user's request.

## 2026-11-30 — blocked (historical)

**Status:** blocked. Terminal-Bench requires a container sandbox (Docker or a
cloud equivalent); the owner had directed that Docker was not used for this work.
No Terminal-Bench 4.0 score was produced and no score is claimed.

**Owner decision (2026-11-30):** do not start Docker. The SLICE-X plugin is
host-level and does not need Docker; only the Terminal-Bench runner does.

### What worked

| Step | Command | Result |
|---|---|---|
| Harbor install | `uv tool install harbor` | 0.27.0 |
| Docker client | `docker --version` | 29.9.2 |
| Harness smoke | `harbor run -t hello-world/hello-world -a oracle -e docker -y` | **1.000**, 1 trial, 0 exceptions, 1m46s |

### What failed

`harbor run -d terminal-bench/terminal-bench@4.0.0 -a oracle -l 1 -e docker -y`
failed after 2m32s with a Docker Desktop WSL bootstrap error
(`0xc00000fd`). The task image had begun pulling; the engine stayed down. This
was a Docker Desktop failure, not an agent or SLICE-X result.

### Why the plugin was not measured then

1. Model credentials did not cross the sandbox boundary.
2. The plugin is a host project plugin; Harbor's OpenCode integration installs
   the agent inside the task image and did not mount a host plugin directory.

The 2026-12-01 attempt solved both by mounting a Linux OpenCode binary and the
bundled plugin, and by supplying the provider endpoint and key directly.
