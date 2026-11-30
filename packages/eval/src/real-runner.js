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
  pure = false,
  model = process.env.SLICE_X_MODEL ?? "opencode-go/deepseek-v4.1-flash",
  timeoutMs = 900_000,
}) {
  const task = realTaskById(taskId);
  if (!task) throw new Error(`unknown real task: ${taskId}`);
  const prepared = prepareRealTask({ root, taskId, arm, repeat });
  const testsBefore = hashTree(join(prepared.dir, "packages/core/test"));
  const started = Date.now();
  const args = ["run", "--dir", prepared.dir, "--model", model, "--format", "json", "--auto"];
  // Both arms run the user's real harness. `--pure` would also disable global
  // plugins (for example sqz), so it cannot serve as the bare arm; only the
  // project slice-x plugin differs between the arms. It is available as an
  // explicit sensitivity baseline (`bare-pure`).
  if (pure) args.push("--pure");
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
  const toolMetrics = metrics.filter((m) => m.tool);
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
    runDir: prepared.dir,
    contextTokens: parsed.contextTokens,
    inputTokens: parsed.inputTokens,
    cacheReadTokens: parsed.cacheReadTokens,
    outputTokens: parsed.outputTokens,
    cost: parsed.cost,
    steps: parsed.steps,
    toolCalls: parsed.toolCalls,
    baselineTokens: parsed.baselineTokens,
    observedToolCalls: toolMetrics.length,
    reducedCalls: toolMetrics.filter((m) => m.reduced).length,
    savedTokens: toolMetrics.reduce((n, m) => n + (m.saved ?? 0), 0),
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

function stats(values) {
  if (!values.length) return { mean: 0, median: 0, ci95: [0, 0] };
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  // Deterministic bootstrap so reports are reproducible.
  let seed = 0x2f6e2b1;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const boots = [];
  for (let i = 0; i < 4000; i += 1) {
    let sum = 0;
    for (let j = 0; j < values.length; j += 1) sum += values[Math.floor(rand() * values.length)];
    boots.push(sum / values.length);
  }
  boots.sort((a, b) => a - b);
  return {
    mean,
    median,
    ci95: [boots[Math.floor(0.025 * boots.length)], boots[Math.floor(0.975 * boots.length)]],
  };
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
    const sum = (key) => rows.reduce((n, r) => n + (r[key] ?? 0), 0);
    const contextTokens = sum("contextTokens");
    const steps = sum("steps");
    return {
      runs: rows.length,
      accepted: rows.filter((r) => r.accepted).length,
      publicOk: rows.filter((r) => r.publicOk).length,
      hiddenOk: rows.filter((r) => r.hiddenOk).length,
      testsUnchanged: rows.filter((r) => r.testsUnchanged).length,
      contextTokens,
      outputTokens: sum("outputTokens"),
      cost: sum("cost"),
      steps,
      toolCalls: sum("toolCalls"),
      tokensPerStep: steps ? contextTokens / steps : 0,
      reducedCalls: sum("reducedCalls"),
      observedToolCalls: sum("observedToolCalls"),
      savedTokens: sum("savedTokens"),
    };
  };
  const bare = arm("bare");
  const plugin = arm("plugin");

  // Attribute the paired delta: steps × tokens per step, then the remainder.
  const complete = pairs.filter((p) => p.bare.steps > 0 && p.plugin.steps > 0);
  const pairedBareTokens = complete.reduce((n, p) => n + p.bare.contextTokens, 0);
  const pairedPluginTokens = complete.reduce((n, p) => n + p.plugin.contextTokens, 0);
  const pairedBareSteps = complete.reduce((n, p) => n + p.bare.steps, 0);
  const pairedPluginSteps = complete.reduce((n, p) => n + p.plugin.steps, 0);
  const barePerStep = pairedBareSteps ? pairedBareTokens / pairedBareSteps : 0;
  const pluginPerStep = pairedPluginSteps ? pairedPluginTokens / pairedPluginSteps : 0;
  const totalDelta = pairedPluginTokens - pairedBareTokens;
  const stepEffect = (pairedPluginSteps - pairedBareSteps) * barePerStep;
  const perStepEffect = totalDelta - stepEffect;
  const pairDeltas = complete
    .filter((p) => p.bare.contextTokens > 0)
    .map((p) => (p.plugin.contextTokens - p.bare.contextTokens) / p.bare.contextTokens);
  const equalStepDeltas = complete
    .filter((p) => p.bare.steps === p.plugin.steps && p.bare.contextTokens > 0)
    .map((p) => (p.plugin.contextTokens - p.bare.contextTokens) / p.bare.contextTokens);
  const pairStats = stats(pairDeltas);
  const equalStats = stats(equalStepDeltas);
  const share = (value) => (totalDelta ? value / totalDelta : 0);

  return {
    pairs: pairs.length,
    bare,
    plugin,
    totalReduction: bare.contextTokens > 0 ? (bare.contextTokens - plugin.contextTokens) / bare.contextTokens : 0,
    degraded: pairs.filter((p) => p.degraded).length,
    zeroDegradation: pairs.length > 0 && pairs.every((p) => !p.degraded),
    qualityGate:
      pairs.length > 0 &&
      pairs.every((p) => p.plugin.testsUnchanged) &&
      plugin.publicOk === plugin.runs &&
      plugin.hiddenOk === plugin.runs,
    decomposition: {
      completePairs: complete.length,
      bareTokens: pairedBareTokens,
      pluginTokens: pairedPluginTokens,
      totalDelta,
      totalDeltaShare: pairedBareTokens ? totalDelta / pairedBareTokens : 0,
      bareSteps: pairedBareSteps,
      pluginSteps: pairedPluginSteps,
      barePerStep,
      pluginPerStep,
      stepEffect,
      stepShare: share(stepEffect),
      perStepEffect,
      perStepShare: share(perStepEffect),
      equalStepPairs: equalStepDeltas.length,
      equalStepMean: equalStats.mean,
      pairMean: pairStats.mean,
      pairMedian: pairStats.median,
      ci95: pairStats.ci95,
      reducedCalls: plugin.reducedCalls,
      observedToolCalls: plugin.observedToolCalls,
      savedTokens: plugin.savedTokens,
      hitRate: plugin.observedToolCalls ? plugin.reducedCalls / plugin.observedToolCalls : 0,
      savedShare: plugin.contextTokens ? plugin.savedTokens / plugin.contextTokens : 0,
    },
    pairsDetail: pairs,
  };
}

export function renderRealReport({ results, model, generatedAt = new Date().toISOString() }) {
  const s = summarizeReal(results);
  const d = s.decomposition;
  const int = (n) => Math.round(n).toLocaleString("en-US");
  const pct = (n) => `${(n * 100).toFixed(1)}%`;
  const signedPct = (n) => `${n >= 0 ? "+" : ""}${(n * 100).toFixed(1)}%`;
  const lines = [];
  lines.push("# Real-repo validation — SLICE-X L1");
  lines.push("");
  lines.push(`**Generated:** ${generatedAt} · **Model:** \`${model}\` · **Paired runs:** ${s.pairs}`);
  lines.push("");
  lines.push(
    "Arms: `bare` = same harness without the project slice-x plugin; `plugin` = harness + slice-x. Both load the same global config and plugins.",
  );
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
  lines.push("| Task | Repeat | Bare | Plugin | Bare tokens | Plugin tokens | Δ | Bare steps | Plugin steps | Tests unchanged |");
  lines.push("|---|---:|---|---|---:|---:|---:|---:|---:|---|");
  for (const pair of s.pairsDetail) {
    const delta =
      pair.bare.contextTokens > 0
        ? `${(((pair.plugin.contextTokens - pair.bare.contextTokens) / pair.bare.contextTokens) * 100).toFixed(1)}%`
        : "n/a";
    lines.push(
      `| ${pair.task} | ${pair.repeat} | ${pair.bare.accepted ? "pass" : "fail"} | ${pair.plugin.accepted ? "pass" : "fail"} | ${int(pair.bare.contextTokens)} | ${int(pair.plugin.contextTokens)} | ${delta} | ${pair.bare.steps} | ${pair.plugin.steps} | ${pair.plugin.testsUnchanged ? "yes" : "no"} |`,
    );
  }
  lines.push("");
  lines.push("## Totals");
  lines.push("");
  lines.push("| Arm | Accepted | Public | Hidden | Tests unchanged | Context tokens | Output | Cost |");
  lines.push("|---|---:|---:|---:|---:|---:|---:|---:|");
  for (const [name, arm] of [["bare", s.bare], ["plugin", s.plugin]]) {
    lines.push(
      `| ${name} | ${arm.accepted}/${arm.runs} | ${arm.publicOk}/${arm.runs} | ${arm.hiddenOk}/${arm.runs} | ${arm.testsUnchanged}/${arm.runs} | ${int(arm.contextTokens)} | ${int(arm.outputTokens)} | $${arm.cost.toFixed(6)} |`,
    );
  }
  lines.push("");
  lines.push("## Decomposition");
  lines.push("");
  lines.push("| Complete-pair quantity | Bare | Plugin |");
  lines.push("|---|---:|---:|");
  lines.push(`| Context tokens | ${int(d.bareTokens)} | ${int(d.pluginTokens)} |`);
  lines.push(`| Steps | ${d.bareSteps} | ${d.pluginSteps} |`);
  lines.push(`| Tokens per step | ${int(d.barePerStep)} | ${int(d.pluginPerStep)} |`);
  lines.push("");
  lines.push(
    `**Total delta:** ${int(d.totalDelta)} (${signedPct(d.totalDeltaShare)}). ` +
      `Step effect ${int(d.stepEffect)} (${pct(d.stepShare)}); per-step effect ${int(d.perStepEffect)} (${pct(d.perStepShare)}).`,
  );
  lines.push("");
  lines.push(
    `**Equal-step pairs:** ${d.equalStepPairs}, mean delta ${signedPct(d.equalStepMean)}. ` +
      `**Pair-level:** mean ${signedPct(d.pairMean)}, median ${signedPct(d.pairMedian)}, bootstrap 95% CI [${signedPct(d.ci95[0])}, ${signedPct(d.ci95[1])}].`,
  );
  lines.push("");
  lines.push(
    `**Reduction hit rate:** ${d.reducedCalls}/${d.observedToolCalls} tool calls (${pct(d.hitRate)}); ` +
      `${int(d.savedTokens)} tokens saved in total (${pct(d.savedShare)} of plugin context).`,
  );
  lines.push("");
  lines.push(
    "A total-token delta without this decomposition is not attributable to the adapter: trajectory length dominates when the lever is small.",
  );
  lines.push("");
  lines.push("## Limits");
  lines.push("");
  lines.push("- This is evidence of zero observed degradation on the tested run set, not a proof for all tasks.");
  lines.push("- The model is stochastic; the pair-level CI bounds the efficiency claim, and a CI spanning zero is neither harm nor benefit.");
  lines.push("- The plugin is L1: it reduces tool output; it does not implement Code Mode or history replacement.");
  lines.push("");
  return lines.join("\n");
}

export function attachMetrics(root, results) {
  return results.map((result) => {
    if (result.observedToolCalls !== undefined) return result;
    const dir = result.runDir ?? join(root, result.arm, result.task);
    const metrics = readMetrics(dir);
    const toolMetrics = metrics.filter((m) => m.tool);
    return {
      ...result,
      observedToolCalls: toolMetrics.length,
      reducedCalls: toolMetrics.filter((m) => m.reduced).length,
      savedTokens: toolMetrics.reduce((n, m) => n + (m.saved ?? 0), 0),
    };
  });
}

export function writeRealResults(root, results, report) {
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, "results.json"), JSON.stringify(results, null, 2));
  writeFileSync(join(root, "REPORT.md"), report);
  return { results: join(root, "results.json"), report: join(root, "REPORT.md") };
}
