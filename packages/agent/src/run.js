import { spawn, spawnSync } from "node:child_process";

export function opencodeCommand() {
  return process.platform === "win32" ? "opencode.exe" : "opencode";
}

function killTree(pid) {
  if (!pid) return;
  try {
    spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], {
      stdio: "ignore",
      timeout: 10_000,
    });
  } catch {
    // Fall through to the direct kill.
  }
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // Already gone.
  }
}

/**
 * Runs exactly one bounded chunk through the real OpenCode binary with the
 * isolated lean config. `steps` caps the worker's tool calls inside the chunk.
 *
 * The timeout is a hard wall: it kills the process tree (OpenCode can leave
 * children holding the stdio pipes) and resolves with the partial output, so a
 * stalled provider cannot block the whole run for fifteen minutes.
 */
export function runChunk({
  dir,
  model,
  prompt,
  configRoot,
  steps = 4,
  timeoutMs = 240_000,
  pure = true,
}) {
  return new Promise((resolve) => {
    const started = Date.now();
    const args = [
      "run",
      "--agent",
      "slicex",
      "--dir",
      dir,
      "--model",
      model,
      "--format",
      "json",
      "--auto",
    ];
    if (pure) args.push("--pure");
    args.push(prompt);
    const env = { ...process.env, XDG_CONFIG_HOME: configRoot, NO_COLOR: "1" };
    const child = spawn(opencodeCommand(), args, {
      cwd: dir,
      env,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;
    let forceTimer = null;

    const finish = (status, error) => {
      if (settled) return;
      settled = true;
      clearTimeout(wallTimer);
      if (forceTimer) clearTimeout(forceTimer);
      resolve({
        stdout,
        stderr,
        status,
        error,
        timedOut,
        durationMs: Date.now() - started,
        steps,
      });
    };

    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", (data) => {
      stdout += data;
    });
    child.stderr?.on("data", (data) => {
      stderr += data;
    });
    child.on("error", (error) => finish(null, error.message));
    child.on("close", (status) => finish(status, null));

    const wallTimer = setTimeout(() => {
      timedOut = true;
      killTree(child.pid);
      // A grandchild may still hold the pipes; do not wait forever.
      forceTimer = setTimeout(() => finish(null, "timeout"), 5_000);
    }, timeoutMs);
  });
}
