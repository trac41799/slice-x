#!/usr/bin/env node
/**
 * Summarize Harbor job directories.
 *
 * Usage: node scripts/tb-summary.mjs <jobs-dir> [--json]
 *
 * Harbor writes one `result.json` per trial. This script reads those files and
 * reports, per job and per task, the verifier reward, token usage, and any
 * exception. It does not run trials and does not need Docker.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(process.argv[2] ?? "jobs");
const asJson = process.argv.includes("--json");

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    const stat = statSync(path);
    if (stat.isDirectory()) walk(path, out);
    else if (entry === "result.json") out.push(path);
  }
  return out;
}

function readTrial(path) {
  const value = JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, ""));
  // A job directory also has a summary result.json; only trial files carry a
  // task name and trial name.
  if (!value.task_name || !value.trial_name) return null;
  const job = path.slice(root.length + 1).split(/[\\/]/)[0];
  const reward = value.verifier_result?.rewards?.reward;
  return {
    job,
    task: String(value.task_name ?? "").replace(/^terminal-bench\//, ""),
    reward: typeof reward === "number" ? reward : null,
    input: value.agent_result?.n_input_tokens ?? 0,
    output: value.agent_result?.n_output_tokens ?? 0,
    cache: value.agent_result?.n_cache_tokens ?? 0,
    exception: value.exception_info?.exception_type ?? "",
    seconds: value.finished_at && value.started_at
      ? Math.round((Date.parse(value.finished_at) - Date.parse(value.started_at)) / 1000)
      : null,
  };
}

const rows = walk(root).map(readTrial).filter(Boolean).sort((a, b) =>
  a.job.localeCompare(b.job) || a.task.localeCompare(b.task),
);

if (asJson) {
  console.log(JSON.stringify(rows, null, 2));
  process.exit(0);
}

const jobs = [...new Set(rows.map((row) => row.job))];
for (const job of jobs) {
  const group = rows.filter((row) => row.job === job);
  const passed = group.filter((row) => row.reward === 1).length;
  const tokens = group.reduce((sum, row) => sum + row.input + row.output, 0);
  const cache = group.reduce((sum, row) => sum + row.cache, 0);
  const exceptions = group.filter((row) => row.exception).length;
  console.log(`\n## ${job}`);
  console.log(`trials ${group.length} · passed ${passed}/${group.length} · exceptions ${exceptions} · tokens ${tokens.toLocaleString()} · cache ${cache.toLocaleString()}`);
  console.log("");
  console.log("| Task | Reward | Input | Output | Cache | Time | Exception |");
  console.log("|---|---:|---:|---:|---:|---:|---|");
  for (const row of group) {
    console.log(
      `| ${row.task} | ${row.reward ?? "-"} | ${row.input.toLocaleString()} | ${row.output.toLocaleString()} | ${row.cache.toLocaleString()} | ${row.seconds ?? "-"}s | ${row.exception || "-"} |`,
    );
  }
}
