import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { taskById, taskList, writeTask } from "./fixtures.js";
import { parseRun } from "./report.js";

export const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));

function opencodeCommand() {
  if (process.platform !== "win32") return "opencode";
  return "opencode.exe";
}

export function makeRunDir(root, taskId, arm) {
  const dir = join(root, arm, taskId);
  mkdirSync(dir, { recursive: true });
  writeTask(dir, taskId);
  if (arm === "plugin") {
    const pluginDir = join(dir, ".opencode", "plugin");
    mkdirSync(pluginDir, { recursive: true });
    const url = pathToFileURL(join(REPO_ROOT, "packages", "opencode", "src", "plugin.js")).href;
    writeFileSync(
      join(pluginDir, "slice-x.js"),
      `export { default } from ${JSON.stringify(url)};\n`,
    );
  }
  return dir;
}

function readMetrics(dir) {
  const path = join(dir, ".slicex", "metrics.jsonl");
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split(/\r?\n/)
    .filter(Boolean)
    .flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    });
}

function accept(dir) {
  const run = spawnSync(process.execPath, ["--test", "test"], {
    cwd: dir,
    encoding: "utf8",
    timeout: 60_000,
  });
  return {
    ok: run.status === 0,
    output: `${run.stdout ?? ""}\n${run.stderr ?? ""}`.trim(),
  };
}

function needlePresent(dir, needle) {
  const src = join(dir, "src");
  if (!existsSync(src)) return false;
  return readdirSync(src)
    .filter((name) => name.endsWith(".js"))
    .some((name) => readFileSync(join(src, name), "utf8").includes(needle));
}

export function runOne({ taskId, arm, root, model, timeoutMs = 600_000 }) {
  const task = taskById(taskId);
  if (!task) throw new Error(`unknown task: ${taskId}`);
  const dir = makeRunDir(root, taskId, arm);
  const started = Date.now();
  const args = [
    "run",
    "--dir",
    dir,
    "--model",
    model,
    "--format",
    "json",
    "--auto",
  ];
  // Both arms run the user's real harness; only the project plugin differs.
  // `--pure` would remove global plugins (for example sqz) from bare only.
  args.push(
    `${task.prompt} Do not list the directory; read docs/spec.md, the named source and test files, and package.json.`,
  );

  const env = { ...process.env, SLICE_X_WINDOW: process.env.SLICE_X_WINDOW ?? "128000", NO_COLOR: "1" };
  const run = spawnSync(opencodeCommand(), args, {
    cwd: dir,
    env,
    encoding: "utf8",
    timeout: timeoutMs,
    maxBuffer: 128 * 1024 * 1024,
  });
  const durationMs = Date.now() - started;
  const stdout = run.stdout ?? "";
  const stderr = run.stderr ?? "";
  writeFileSync(join(root, `${taskId}-${arm}.jsonl`), stdout);
  writeFileSync(join(root, `${taskId}-${arm}.stderr.txt`), stderr);

  const parsed = parseRun(stdout);
  const outcome = accept(dir);
  const metrics = readMetrics(dir);
  const checkpoints = metrics.filter((m) => m.checkpoint).length;
  return {
    task: taskId,
    arm,
    model,
    accepted: outcome.ok,
    exitCode: run.status,
    spawnError: run.error?.message ?? null,
    timedOut: run.error?.code === "ETIMEDOUT",
    durationMs,
    contextTokens: parsed.contextTokens,
    inputTokens: parsed.inputTokens,
    cacheReadTokens: parsed.cacheReadTokens,
    cacheWriteTokens: parsed.cacheWriteTokens,
    outputTokens: parsed.outputTokens,
    reasoningTokens: parsed.reasoningTokens,
    cost: parsed.cost,
    steps: parsed.steps,
    toolCalls: parsed.toolCalls,
    finalText: parsed.finalText.slice(0, 500),
    errors: parsed.errors,
    needle: needlePresent(dir, task.needle),
    checkpoints,
    metrics,
    acceptance: outcome.output.slice(-4000),
    dir,
  };
}

export function runPilot({
  tasks = taskList().map((t) => t.id),
  arms = ["bare", "plugin"],
  root,
  model = process.env.SLICE_X_MODEL ?? "opencode-go/deepseek-v4.1-flash",
  timeoutMs = 600_000,
  onResult = null,
} = {}) {
  if (!root) throw new Error("runPilot requires a root directory");
  mkdirSync(root, { recursive: true });
  const results = [];
  let index = 0;
  for (const task of tasks) {
    const order = index % 2 === 0 ? arms : [...arms].reverse();
    for (const arm of order) {
      const result = runOne({ taskId: task, arm, root, model, timeoutMs });
      results.push(result);
      if (onResult) onResult(result, results);
    }
    index += 1;
  }
  return results;
}

export function writeResults(root, results, report) {
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "results.json"), JSON.stringify(results, null, 2));
  writeFileSync(join(root, "REPORT.md"), report);
  return { results: join(root, "results.json"), report: join(root, "REPORT.md") };
}

export function resolveRoot(value) {
  return resolve(value);
}
