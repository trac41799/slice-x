#!/usr/bin/env node
import { resolve } from "node:path";
import { runAgent } from "./loop.js";

function arg(name, fallback = null) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

const task = arg("task");
const dir = resolve(arg("dir", process.cwd()));
const model = arg("model", process.env.SLICE_X_MODEL ?? "opencode-go/deepseek-v4.1-flash");
const maxChunks = Number(arg("max-chunks", "8"));
const chunkSteps = Number(arg("chunk-steps", "8"));
const timeoutMs = Number(arg("timeout", "300000"));
const outDir = arg("out", resolve(dir, ".slicex", "l2"));

if (!task) {
  console.error("usage: slicex --task <text> --dir <repo> [--model m] [--max-chunks 8] [--chunk-steps 4]");
  process.exit(2);
}

const result = await runAgent({
  task,
  dir,
  model,
  maxChunks,
  chunkSteps,
  timeoutMs,
  outDir,
  log: (line) => console.error(line),
});

console.log(
  JSON.stringify(
    {
      status: result.state.status,
      chunks: result.state.chunk,
      contextTokens: result.metrics.contextTokens,
      steps: result.metrics.steps,
      toolCalls: result.metrics.toolCalls,
      cost: result.metrics.cost,
      outDir: result.outDir,
    },
    null,
    2,
  ),
);
