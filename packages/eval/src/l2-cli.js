#!/usr/bin/env node
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { runRealOne } from "./real-runner.js";
import { runL2One, writeL2Report } from "./l2-runner.js";
import { realTaskList } from "./real-fixtures.js";

function arg(name, fallback = null) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

const outDir = resolve(
  arg("out", join(process.env.TEMP ?? ".", "slice-x-l2", `run-${Date.now().toString(36)}`)),
);
const model = arg("model", process.env.SLICE_X_MODEL ?? "opencode-go/deepseek-v4.1-flash");
const tasks = (arg("tasks") ?? realTaskList().map((task) => task.id).join(","))
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);
const repeats = Number(arg("repeats", "1"));
const maxChunks = Number(arg("max-chunks", "6"));
const chunkSteps = Number(arg("chunk-steps", "8"));
const timeoutMs = Number(arg("timeout", "300000"));

mkdirSync(outDir, { recursive: true });
const rows = [];
const resultsPath = join(outDir, "results.json");
for (const taskId of tasks) {
  for (let repeat = 1; repeat <= repeats; repeat += 1) {
    const order = repeat % 2 === 0 ? ["l2", "bare"] : ["bare", "l2"];
    for (const arm of order) {
      console.log(`${taskId} r${repeat} ${arm} ...`);
      const row =
        arm === "bare"
          ? runRealOne({ taskId, arm: "bare", repeat, root: outDir, model })
          : await runL2One({ taskId, repeat, root: outDir, model, maxChunks, chunkSteps, timeoutMs });
      rows.push(row);
      writeFileSync(resultsPath, JSON.stringify(rows, null, 2));
      console.log(
        `  ${row.accepted ? "PASS" : "FAIL"} tokens=${row.contextTokens} steps=${row.steps}`,
      );
    }
  }
}
const summary = writeL2Report({ rows, outDir, model });
console.log(`\n${summary.markdown}`);
console.log(`reduction=${(summary.reduction * 100).toFixed(1)}% quality=${summary.quality}`);
