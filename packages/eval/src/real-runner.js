import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseRun } from "./report.js";
import { prepareRealTask, realTaskById, realTaskList } from "./real-fixtures.js";

function opencodeCommand() {
  return process.platform === "win32" ? "opencode.exe" : "opencode";
}

function walk(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const entry of readdirSync(dir)) {
    const abs = join(dir, entry);
    if (statSync(abs).isDirectory()) out.push(...walk(abs));
    else out.push(abs);
  }
  return out;
}

function hashTree(dir) {
  const hash = createHash("sha256");
  for (const file of walk(dir).sort()) {
    hash.update(file.slice(dir.length));
    hash.update(readFileSync(file));
  }
  return hash.digest("hex");
}

function run(command, args, cwd, timeout) {
  return spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    timeout,
    maxBuffer: 128 * 1024 * 1024,
  });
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

export function runRealOne({
  taskId,
  arm,
  repeat,
  root,
  model = process.env.SLICE_X_MODEL ?? "opencode-go/deepseek-v4.1-flash",
  timeoutMs = 900_000,
}) {
  const task = realTaskById(taskId);
  if (!task) throw new Error(`unknown real task: ${taskId}`);
  const prepared = prepareRealTask({ root, taskId, arm });
  const testsBefore = hashTree(join(prepared.dir, "packages/core/test"));
  const started = Date.now();
  const args = ["run", "--dir", prepared.dir, "--model", model, "--format", "json", "--auto"];
  if (arm === "bare") args.push("--pure");
  args.push(
    `${task.prompt} Do not use pnpm or install dependencies. The public suite is run with node --test packages/core/test.`,
  );
  const env = { ...process.env, SLICE_X_WINDOW: process.env.SLICE_X_WINDOW ?? "128000", NO_COLOR: "1" };
  const agent = spawnSync(opencodeCommand(), args, {
    cwd: prepared.dir,
    env,
    encoding: "utf8",
    timeout: timeoutMs,
    maxBuffer: 128 * 1024 * 1024,
  });
  const durationMs = Date.now() - started;
  const stdout = agent.stdout ?? "";
  const stderr = agent.stderr ?? "";
  const prefix = `${taskId}-${arm}-r${repeat}`;
  writeFileSync(join(root, `${prefix}.jsonl`), stdout);
  writeFileSync(join(root, `${prefix}.stderr.txt`), stderr);

  const publicRun = run(process.execPath, ["--test", "packages/core/test"], prepared.dir, 180_000);
  const hiddenRun = run(process.execPath, ["--test", prepared.hiddenPath], prepared.dir, 120_000);
  const testsAfter = hashTree(join(prepared.dir, "packages/core/test"));
  const parsed = parseRun(stdout);
  const metrics = readMetrics(prepared.dir);
  const publicOk = publicRun.status === 0;
  const hiddenOk = hiddenRun.status === 0;
  const testsUnchanged = testsBefore === testsAfter;

  return {
    task: taskId,
    arm,
    repeat,
    model,
    accepted: publicOk && hiddenOk && testsUnchanged,
    publicOk,
    hiddenOk,
    testsUnchanged,
    exitCode: agent.status,
    spawnError: agent.error?.message ?? null,
    timedOut: agent.error?.code === "ETIMEDOUT",
    durationMs,
    contextTokens: parsed.contextTokens,
    inputTokens: parsed.inputTokens,
    cacheReadTokens: parsed.cacheReadTokens,
    outputTokens: parsed.outputTokens,
    cost: parsed.cost,
    steps: parsed.steps,
    toolCalls: parsed.toolCalls,
    checkpoints: metrics.filter((m) => m.checkpoint).length,
    agentErrors: parsed.errors,
    publicTail: `${publicRun.stdout ?? ""}\n${publicRun.stderr ?? ""}`.trim().slice(-3000),
    hiddenTail: `${hiddenRun.stdout ?? ""}\n${hiddenRun.stderr ?? ""}`.trim().slice(-3000),
  };
}

export function runRealPilot({
  tasks = realTaskList().map((task) => task.id),
  arms = ["bare", "plugin"],
  repeats = 2,
  root,
  model,
  timeoutMs = 900_000,
  onResult = null,
}) {
  if (!root) throw new Error("runRealPilot requires a root");
  mkdirSync(root, { recursive: true });
  const results = [];
  let index = 0;
  for (const task of tasks) {
    for (let repeat = 1; repeat <= repeats; repeat += 1) {
      const order = (index + repeat) % 2 === 0 ? arms : [...arms].reverse();
      for (const arm of order) {
        const result = runRealOne({ taskId: task, arm, repeat, root, model, timeoutMs });
        results.push(result);
        if (onResult) onResult(result, results);
      }
      index += 1;
    }
  }
  return results;
}

export function summarizeReal(results) {
  const pairs = [];
  for (const bare of results.filter((r) => r.arm === "bare")) {
    const plugin = results.find(
      (r) => r.arm === "plugin" && r.task === bare.task && r.repeat === bare.repeat,
    );
    if (!plugin) continue;
    pairs.push({
      task: bare.task,
      repeat: bare.repeat,
      bare,
      plugin,
      degraded: bare.accepted && !plugin.accepted,
    });
  }
  const arm = (name) => {
    const rows = results.filter((r) => r.arm === name);
    return {
      runs: rows.length,
      accepted: rows.filter((r) => r.accepted).length,
      publicOk: rows.filter((r) => r.publicOk).length,
      hiddenOk: rows.filter((r) => r.hiddenOk).length,
      testsUnchanged: rows.filter((r) => r.testsUnchanged).length,
      contextTokens: rows.reduce((n, r) => n + r.contextTokens, 0),
      outputTokens: rows.reduce((n, r) => n + r.outputTokens, 0),
      cost: rows.reduce((n, r) => n + r.cost, 0),
    };
  };
  const bare = arm("bare");
  const plugin = arm("plugin");
  const totalReduction =
    bare.contextTokens > 0 ? (bare.contextTokens - plugin.contextTokens) / bare.contextTokens : 0;
  return {
    pairs: pairs.length,
    bare,
    plugin,
    totalReduction,
    degraded: pairs.filter((p) => p.degraded).length,
    zeroDegradation: pairs.length > 0 && pairs.every((p) => !p.degraded),
    qualityGate:
      pairs.length > 0 &&
      pairs.every((p) => p.plugin.testsUnchanged) &&
      plugin.publicOk === plugin.runs &&
      plugin.hiddenOk === plugin.runs,
    pairsDetail: pairs,
  };
}

export function renderRealReport({ results, model, generatedAt = new Date().toISOString() }) {
  const s = summarizeReal(results);
  const lines = [];
  lines.push("# Real-repo validation — SLICE-X L1");
  lines.push("");
  lines.push(`**Generated:** ${generatedAt} · **Model:** \`${model}\` · **Paired runs:** ${s.pairs}`);
  lines.push("");
  lines.push("## Zero-degradation gate");
  lines.push("");
  lines.push(
    s.zeroDegradation
      ? "**PASS — plugin acceptance was never below bare on the tested pairs.**"
      : `**FAIL — ${s.degraded} paired run(s) regressed.**`,
  );
  lines.push("");
  lines.push(
    `Quality gate (tests unchanged, public+hidden green in every plugin run): **${s.qualityGate ? "PASS" : "FAIL"}**.`,
  );
  lines.push("");
  lines.push("## Per run");
  lines.push("");
  lines.push("| Task | Repeat | Bare | Plugin | Bare tokens | Plugin tokens | Δ | Tests unchanged |");
  lines.push("|---|---:|---|---|---:|---:|---:|---|");
  for (const pair of s.pairsDetail) {
    const delta =
      pair.bare.contextTokens > 0
        ? `${(((pair.plugin.contextTokens - pair.bare.contextTokens) / pair.bare.contextTokens) * 100).toFixed(1)}%`
        : "n/a";
    lines.push(
      `| ${pair.task} | ${pair.repeat} | ${pair.bare.accepted ? "pass" : "fail"} | ${pair.plugin.accepted ? "pass" : "fail"} | ${pair.bare.contextTokens.toLocaleString("en-US")} | ${pair.plugin.contextTokens.toLocaleString("en-US")} | ${delta} | ${pair.plugin.testsUnchanged ? "yes" : "no"} |`,
    );
  }
  lines.push("");
  lines.push("## Totals");
  lines.push("");
  lines.push("| Arm | Accepted | Public | Hidden | Tests unchanged | Context tokens | Output | Cost |");
  lines.push("|---|---:|---:|---:|---:|---:|---:|---:|");
  for (const [name, arm] of [["bare", s.bare], ["plugin", s.plugin]]) {
    lines.push(
      `| ${name} | ${arm.accepted}/${arm.runs} | ${arm.publicOk}/${arm.runs} | ${arm.hiddenOk}/${arm.runs} | ${arm.testsUnchanged}/${arm.runs} | ${arm.contextTokens.toLocaleString("en-US")} | ${arm.outputTokens.toLocaleString("en-US")} | $${arm.cost.toFixed(6)} |`,
    );
  }
  lines.push("");
  lines.push(`**Total context reduction:** ${(s.totalReduction * 100).toFixed(1)}%.`);
  lines.push("");
  lines.push("## Limits");
  lines.push("");
  lines.push("- This is evidence of zero observed degradation on the tested run set, not a proof for all tasks.");
  lines.push("- The model is stochastic; repeat and task count bound the claim.");
  lines.push("- The plugin is L1: it reduces tool output; it does not implement Code Mode or history replacement.");
  lines.push("");
  return lines.join("\n");
}

export function writeRealResults(root, results, report) {
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "results.json"), JSON.stringify(results, null, 2));
  writeFileSync(join(root, "REPORT.md"), report);
  return { results: join(root, "results.json"), report: join(root, "REPORT.md") };
}
