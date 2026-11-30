import { spawnSync } from "node:child_process";

export function opencodeCommand() {
  return process.platform === "win32" ? "opencode.exe" : "opencode";
}

/**
 * Runs exactly one bounded chunk through the real OpenCode binary with the
 * isolated lean config. `steps` caps the worker's tool calls inside the chunk.
 */
export function runChunk({
  dir,
  model,
  prompt,
  configRoot,
  steps = 4,
  timeoutMs = 300_000,
  pure = true,
}) {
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
  const child = spawnSync(opencodeCommand(), args, {
    cwd: dir,
    env,
    encoding: "utf8",
    timeout: timeoutMs,
    maxBuffer: 128 * 1024 * 1024,
  });
  return {
    stdout: child.stdout ?? "",
    stderr: child.stderr ?? "",
    status: child.status,
    error: child.error?.message ?? null,
    timedOut: child.error?.code === "ETIMEDOUT",
    durationMs: Date.now() - started,
    steps,
  };
}
