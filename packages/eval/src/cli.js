#!/usr/bin/env node
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { taskList, writeTask } from "./fixtures.js";
import { renderReport, summarize } from "./report.js";
import { runPilot, writeResults } from "./runner.js";

function parseArgs(argv) {
  const args = {
    tasks: taskList().map((t) => t.id),
    arms: ["bare", "plugin"],
    model: process.env.SLICE_X_MODEL ?? "opencode-go/deepseek-v4.1-flash",
    out: join(process.env.TEMP ?? ".", "slice-x-pilot", `run-${Date.now()}`),
    timeout: 600_000,
    dryRun: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--tasks") args.tasks = argv[++i].split(",").filter(Boolean);
    else if (arg === "--arms") args.arms = argv[++i].split(",").filter(Boolean);
    else if (arg === "--model") args.model = argv[++i];
    else if (arg === "--out") args.out = argv[++i];
    else if (arg === "--timeout") args.timeout = Number(argv[++i]);
    else if (arg === "--dry-run") args.dryRun = true;
    else if (arg === "--help" || arg === "-h") args.help = true;
  }
  args.out = resolve(args.out);
  return args;
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  console.log(`Usage: node packages/eval/src/cli.js [--tasks a,b] [--arms bare,plugin] [--model id] [--out dir] [--timeout ms] [--dry-run]`);
  process.exit(0);
}

if (args.dryRun) {
  for (const task of args.tasks) {
    const dir = join(args.out, "dry-run", task);
    mkdirSync(dir, { recursive: true });
    writeTask(dir, task);
    console.log(`${task}: ${dir}`);
  }
  process.exit(0);
}

console.log(`pilot: ${args.tasks.length} tasks × ${args.arms.length} arms, model ${args.model}`);
console.log(`output: ${args.out}`);
const results = runPilot({
  tasks: args.tasks,
  arms: args.arms,
  root: args.out,
  model: args.model,
  timeoutMs: args.timeout,
  onResult: (result, all) => {
    console.log(
      `${result.task}/${result.arm}: accepted=${result.accepted} context=${result.contextTokens} steps=${result.steps} checkpoints=${result.checkpoints} duration=${Math.round(result.durationMs / 1000)}s`,
    );
    writeFileSync(join(args.out, "results.partial.json"), JSON.stringify(all, null, 2));
  },
});

const report = renderReport({ results, model: args.model });
const paths = writeResults(args.out, results, report);
const summary = summarize(results);
console.log("");
console.log(report.split("\n").slice(0, 12).join("\n"));
console.log("");
console.log(`wrote ${paths.results}`);
console.log(`wrote ${paths.report}`);
console.log(`decision: ${summary.decision}`);
