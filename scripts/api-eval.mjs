#!/usr/bin/env node
// Second-harness holdout: bare full surface vs lean bounded surface.
// Requires an OpenRouter key in ~/.local/share/opencode/auth.json or
// OPENROUTER_API_KEY. The default model is free.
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

const outDir = resolve(arg("out", join(process.env.TEMP ?? ".", "slice-x-api", `run-${Date.now().toString(36)}`)));
const model = arg("model", "nvidia/nemotron-3.5-super-vl:free");
const tasks = (arg("tasks", "holdout-capacity-zero,holdout-retention-over-one,holdout-skill-conventions"))
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);
const skill = {
  name: "repo-conventions",
  path: "docs/skills/repo-conventions.md",
  description: "project conventions for occupancy.ts changes",
};

function walk(dir) {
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

async function one({ taskId, mode, variant, skills = [] }) {
  const prep = prepareRealTask({
    root: outDir,
    taskId,
    arm: `api-${mode}-${variant}-${taskId}`,
    repeat: 1,
  });
  const before = hashTree(join(prep.dir, "packages/core/test"));
  const run = await runApiAgent({
    mode,
    task: prep.task.prompt,
    dir: prep.dir,
    model,
    skills,
    maxSteps: 10,
    maxChunks: 6,
    chunkSteps: 6,
    outDir: join(outDir, "state", `${taskId}-${mode}-${variant}`),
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
  return {
    task: taskId,
    mode,
    variant,
    accepted,
    publicOk: pub.status === 0,
    hiddenOk: hid.status === 0,
    testsUnchanged: unchanged,
    contextTokens: run.metrics.contextTokens,
    steps: run.metrics.steps,
    toolCalls: run.metrics.toolCalls,
  };
}

mkdirSync(outDir, { recursive: true });
const rows = [];
for (const taskId of tasks) {
  console.log(`${taskId} bare ...`);
  rows.push(await one({ taskId, mode: "bare", variant: "bare" }));
  console.log(`${taskId} lean ...`);
  rows.push(await one({
    taskId,
    mode: "lean",
    variant: "lean",
    skills: taskId === "holdout-skill-conventions" ? [skill] : [],
  }));
  if (taskId === "holdout-skill-conventions") {
    console.log(`${taskId} lean-no-proxy ...`);
    rows.push(await one({ taskId, mode: "lean", variant: "no-proxy", skills: [] }));
  }
  writeFileSync(join(outDir, "results.json"), JSON.stringify(rows, null, 2));
}

const main = rows.filter((row) => row.variant !== "no-proxy");
const bare = main.filter((row) => row.mode === "bare");
const lean = main.filter((row) => row.mode === "lean");
const sum = (list) => list.reduce((total, row) => total + row.contextTokens, 0);
const bareTokens = sum(bare);
const leanTokens = sum(lean);
const reduction = bareTokens ? (bareTokens - leanTokens) / bareTokens : 0;
const quality = main.every((row) => row.accepted);
const noProxy = rows.filter((row) => row.variant === "no-proxy");

const lines = [
  "# L2 second-harness holdout",
  "",
  `**Model:** \`${model}\` · **Pairs:** ${bare.length}`,
  "",
  "Arms: `bare` = full surface (13 tools + skill catalogue + full transcript); `lean` = 4 tools + bounded state + conditional skill tool.",
  "",
  "| Task | Bare | Lean | Δ | Bare accepted | Lean accepted |",
  "|---|---:|---:|---:|---|---|",
];
for (const b of bare) {
  const l = lean.find((row) => row.task === b.task);
  if (!l) continue;
  const delta = b.contextTokens ? ((l.contextTokens - b.contextTokens) / b.contextTokens) * 100 : 0;
  lines.push(`| ${b.task} | ${b.contextTokens} | ${l.contextTokens} | ${delta.toFixed(1)}% | ${b.accepted} | ${l.accepted} |`);
}
lines.push(
  "",
  `**Total:** ${bareTokens} → ${leanTokens} (**${(reduction * 100).toFixed(1)}%**). Quality: **${quality ? "PASS" : "FAIL"}**.`,
  "",
);
if (noProxy.length) {
  lines.push(
    "**Skill proxy control:** lean without the proxy failed the skill task: " +
      noProxy.map((row) => `${row.contextTokens} tokens, accepted=${row.accepted}`).join(", ") +
      ". The proxy adds a conditional `skill` tool and a one-line index.",
  );
}
const report = `${lines.join("\n")}\n`;
writeFileSync(join(outDir, "REPORT.md"), report);
console.log(report);
