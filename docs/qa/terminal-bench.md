# Terminal-Bench 4.0 attempt — 2026-11-30

**Status:** blocked. Terminal-Bench requires a container sandbox (Docker or a
cloud equivalent); the owner has directed that Docker is not used for this work.
No Terminal-Bench 4.0 score was produced and no score is claimed.

**Owner decision (2026-11-30):** do not start Docker. The SLICE-X plugin is
host-level and does not need Docker; only the Terminal-Bench runner does.

## Target

Terminal-Bench 4.0 through Harbor, the runner named by the Terminal-Bench
repository:

```bash
uv tool install harbor
harbor run -d terminal-bench/terminal-bench@4.0.0 \
  --agent opencode --model <provider/model> \
  --n-concurrent 1
```

## What worked

| Step | Command | Result |
|---|---|---|
| Harbor install | `uv tool install harbor` | 0.27.0 |
| Docker client | `docker --version` | 29.9.2 |
| Harness smoke | `harbor run -t hello-world/hello-world -a oracle -e docker -y` | **1.000**, 1 trial, 0 exceptions, 1m46s |

The smoke proves Harbor, Docker, and the oracle path work on this host.

## What failed

```bash
harbor run -d terminal-bench/terminal-bench@4.0.0 -a oracle -l 1 -e docker -y
```

Result after 2m32s:

```
Trials 0 | Exceptions 1
RuntimeError: Docker compose command failed for environment layout-config-recreation2
... docker compose ... up --detach --wait
starting WSL engine: bootstrapping main distribution: running wslexec:
exit status 0xc00000fd
```

- The task image had begun pulling; the Docker Desktop WSL engine then failed to
  start and stayed down (`docker info` → `Docker Desktop is unable to start`).
- Free disk fell from 31.8GB to 20.2GB during the pull.
- The failure is in Docker Desktop's `wsl-bootstrap`, before the agent or the
  verifier runs. It is not a SLICE-X or model result.

## Why the plugin was not measured

Two further blockers, independent of the Docker failure:

1. **Model credentials do not cross the sandbox boundary.** The working host
   provider is `opencode-go` through OpenCode's local auth. Harbor's sandbox has
   no `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` (checked by name only). `epam-dial`
   is a localhost proxy on port 3456 and was not running.
2. **The plugin is a host project plugin.** Harbor's OpenCode integration installs
   the agent inside the task image; it does not mount a host `.opencode/plugin`
   directory by default. A measured run needs a task image or mount that carries
   `packages/opencode` and its workspace dependencies.

## Next attempt

Terminal-Bench cannot run without a sandbox. If a sanctioned sandbox is
available later:

1. Provide a sandbox-reachable model endpoint (`--base-url` + `--api-key-name`)
   or an `OPENAI_API_KEY`.
2. Mount this repository read-only into the task and add
   `.opencode/plugin/slice-x.js` pointing at
   `/slicex/packages/opencode/src/plugin.js`.
3. Run one task first (`-l 1`), then the full 4.0 dataset for both arms. Report
   pass@1 and context tokens per trial; do not compare a partial subset to the
   full score.

Until then, the honest result is **no TB 4.0 score**, and the local paired pilot
is the only measured efficiency evidence.

Evidence: `C:\Users\TracNguyen\AppData\Local\Temp\slice-x-pilot\harbor\`
(`slicex-tb-smoke/result.json`, `slicex-tb40-oracle/result.json`,
`.../layout-config-recreation2__fRqys9r/exception.txt`).
