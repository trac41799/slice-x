#!/usr/bin/env node
// 50% floor: an already-lean bare harness (same four tools and small system
// prompt as L2, but a conventional full transcript and no state reset) versus
// the L2 bounded-chunk harness on the same holdout tasks.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { prepareRealTask } from "../packages/eval/src/real-fixtures.js";
import { runApiAgent } from "../packages/agent/src/api-agent.js";

function arg(name, fallback = null) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

const outDir = resolve(arg("out", join(process.env.TEMP ?? ".", "slice-x-floor", `run-${Date.now().toString(36)}`)));
const model = arg("model", "nvidia/nemotron-3.5-super-vl:free");
const taskIds = (arg("tasks", "holdout-capacity-zero,holdout-retention-over-one"))
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);
mkdirSync(outDir, { recursive: true });

function hashTree(dir) {
  const hash = createHash("sha256");
  const walk = (value) => {
    for (const entry of readdirSync(value)) {
      const abs = join(value, entry);
      if (statSync(abs).isDirectory()) walk(abs);
      else {
        hash.update(abs.slice(dir.length));
        hash.update(readFileSync(abs));
      }
    }
  };
  walk(dir);
  return hash.digest("hex");
}

async function one({ taskId, mode, label }) {
  const prep = prepareRealTask({ root: outDir, taskId, arm: `floor-${label}`, repeat: 1 });
  const before = hashTree(join(prep.dir, "packages/core/test"));
  const run = await runApiAgent({
    mode,
    task: prep.task.prompt,
    dir: prep.dir,
    model,
    maxSteps: 10,
    maxChunks: 6,
    chunkSteps: 6,
    outDir: join(outDir, "state", `${taskId}-${label}`),
  });
  const pub = spawnSync(process.execPath, ["--test", "packages/core/test"], {
    cwd: prep.dir,
    encoding: "utf8",
    timeout: 180_000,
  });
  const hid = spawnSync(process.execPath, ["--test", prep.hiddenPath], {
    cwd: prep.dir,
    encoding: "utf8",
    timeout: 120_000,
  });
  const unchanged = before === hashTree(join(prep.dir, "packages/core/test"));
  const accepted = pub.status === 0 && hid.status === 0 && unchanged;
  console.log(
    `${taskId} ${label}: accepted=${accepted} tokens=${run.metrics.contextTokens} steps=${run.metrics.steps} tools=${run.metrics.toolCalls}`,
  );
  return {
    task: taskId,
    label,
    accepted,
    contextTokens: run.metrics.contextTokens,
    steps: run.metrics.steps,
    toolCalls: run.metrics.toolCalls,
  };
}

const rows = [];
for (const taskId of taskIds) {
  rows.push(await one({ taskId, mode: "lean-bare", label: "lean-bare" }));
  rows.push(await one({ taskId, mode: "lean", label: "lean" }));
}
writeFileSync(join(outDir, "results.json"), JSON.stringify(rows, null, 2));

const sum = (rowsToSum) => rowsToSum.reduce((total, row) => total + row.contextTokens, 0);
const bare = rows.filter((row) => row.label === "lean-bare");
const lean = rows.filter((row) => row.label === "lean");
const bareTokens = sum(bare);
const leanTokens = sum(lean);
const reduction = bareTokens ? (bareTokens - leanTokens) / bareTokens : 0;
const quality = rows.every((row) => row.accepted);
const report = [
  "# 50% floor: already-lean bare vs L2",
  "",
  `**Model:** \`${model}\` · **Pairs:** ${bare.length}`,
  "",
  "The bare arm uses the same four tools and small system prompt as L2, but the conventional full transcript and no reset/state. This is what an already-lean harness looks like.",
  "",
  "| Task | Lean-bare | L2 | L2 Δ | Lean-bare accepted | L2 accepted |",
  "|---|---:|---:|---:|---|---|",
  ...bare.map((row) => {
    const other = lean.find((value) => value.task === row.task);
    const delta = other && row.contextTokens ? ((other.contextTokens - row.contextTokens) / row.contextTokens) * 100 : 0;
    return `| ${row.task} | ${row.contextTokens} | ${other?.contextTokens ?? 0} | ${delta.toFixed(1)}% | ${row.accepted} | ${other?.accepted ?? false} |`;
  }),
  "",
  `**Total:** ${bareTokens} → ${leanTokens} (**${(reduction * 100).toFixed(1)}%**). Quality: **${quality ? "PASS" : "FAIL"}**.`,
  "",
  reduction >= 0.5
    ? "The 50% target still holds against this already-lean bare."
    : "The 50% target does **not** hold against this already-lean bare; the target is surface-dependent.",
  "",
].join("\n");
writeFileSync(join(outDir, "REPORT.md"), report);
console.log(report);
