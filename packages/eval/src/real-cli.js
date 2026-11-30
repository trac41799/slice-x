#!/usr/bin/env node
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { realTaskList } from "./real-fixtures.js";
import { renderRealReport, runRealPilot, summarizeReal, writeRealResults } from "./real-runner.js";

function parseArgs(argv) {
  const args = {
    tasks: realTaskList().map((task) => task.id),
    arms: ["bare", "plugin"],
    repeats: 2,
    model: process.env.SLICE_X_MODEL ?? "opencode-go/deepseek-v4.1-flash",
    out: join(process.env.TEMP ?? ".", "slice-x-real", `run-${Date.now()}`),
    timeout: 900_000,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--tasks") args.tasks = argv[++i].split(",").filter(Boolean);
    else if (arg === "--arms") args.arms = argv[++i].split(",").filter(Boolean);
    else if (arg === "--repeats") args.repeats = Number(argv[++i]);
    else if (arg === "--model") args.model = argv[++i];
    else if (arg === "--out") args.out = argv[++i];
    else if (arg === "--timeout") args.timeout = Number(argv[++i]);
    else if (arg === "--help" || arg === "-h") args.help = true;
  }
  args.out = resolve(args.out);
  return args;
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  console.log("Usage: node packages/eval/src/real-cli.js [--tasks a,b] [--repeats n] [--model id] [--out dir] [--timeout ms]");
  process.exit(0);
}

const nodeMajor = Number(process.versions.node.split(".")[0]);
if (nodeMajor < 23) {
  console.error(
    `real:validate needs Node >=23 for native TypeScript stripping (found ${process.versions.node}).`,
  );
  process.exit(2);
}

mkdirSync(args.out, { recursive: true });
console.log(`real pilot: ${args.tasks.length} tasks × ${args.repeats} repeats × ${args.arms.length} arms`);
console.log(`output: ${args.out}`);
const results = runRealPilot({
  tasks: args.tasks,
  arms: args.arms,
  repeats: args.repeats,
  root: args.out,
  model: args.model,
  timeoutMs: args.timeout,
  onResult: (result, all) => {
    console.log(
      `${result.task}/r${result.repeat}/${result.arm}: accepted=${result.accepted} public=${result.publicOk} hidden=${result.hiddenOk} testsUnchanged=${result.testsUnchanged} tokens=${result.contextTokens} steps=${result.steps}`,
    );
    writeFileSync(join(args.out, "results.partial.json"), JSON.stringify(all, null, 2));
  },
});

const report = renderRealReport({ results, model: args.model });
const paths = writeRealResults(args.out, results, report);
const summary = summarizeReal(results);
console.log("");
console.log(report.split("\n").slice(0, 16).join("\n"));
console.log("");
console.log(`wrote ${paths.results}`);
console.log(`wrote ${paths.report}`);
console.log(`zero-degradation: ${summary.zeroDegradation ? "PASS" : "FAIL"} (${summary.degraded} regressions)`);
process.exit(summary.zeroDegradation && summary.qualityGate ? 0 : 1);
