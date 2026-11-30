import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runAgent } from "../../agent/src/loop.js";
import { prepareRealTask, realTaskById } from "./real-fixtures.js";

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

/**
 * Runs the slice-x L2 worker on the same prepared repository and the same
 * hidden test as the bare and plugin arms. Tokens are summed over every
 * model call the worker makes, including its follow-up calls.
 */
export async function runL2One({
  taskId,
  repeat,
  root,
  model = process.env.SLICE_X_MODEL ?? "opencode-go/deepseek-v4.1-flash",
  maxChunks = 6,
  chunkSteps = 8,
  timeoutMs = 300_000,
  deadlineMs = 900_000,
}) {
  const task = realTaskById(taskId);
  if (!task) throw new Error(`unknown real task: ${taskId}`);
  const prepared = prepareRealTask({ root, taskId, arm: "l2", repeat });
  const testsBefore = hashTree(join(prepared.dir, "packages/core/test"));
  const started = Date.now();
  const result = await runAgent({
    task: task.prompt,
    dir: prepared.dir,
    model,
    maxChunks,
    chunkSteps,
    timeoutMs,
    deadlineMs,
    outDir: join(root, "state", `${taskId}-r${repeat}`),
    log: () => {},
  });
  const publicRun = run(process.execPath, ["--test", "packages/core/test"], prepared.dir, 180_000);
  const hiddenRun = run(process.execPath, ["--test", prepared.hiddenPath], prepared.dir, 120_000);
  const testsAfter = hashTree(join(prepared.dir, "packages/core/test"));
  const publicOk = publicRun.status === 0;
  const hiddenOk = hiddenRun.status === 0;
  const testsUnchanged = testsBefore === testsAfter;
  return {
    task: taskId,
    arm: "l2",
    repeat,
    model,
    accepted: publicOk && hiddenOk && testsUnchanged,
    publicOk,
    hiddenOk,
    testsUnchanged,
    status: result.state.status,
    durationMs: Date.now() - started,
    runDir: prepared.dir,
    contextTokens: result.metrics.contextTokens,
    inputTokens: result.metrics.tokens.input,
    cacheReadTokens: result.metrics.tokens.cacheRead,
    cacheWriteTokens: result.metrics.tokens.cacheWrite,
    outputTokens: result.metrics.tokens.output,
    reasoningTokens: result.metrics.tokens.reasoning,
    cost: result.metrics.cost,
    steps: result.metrics.steps,
    toolCalls: result.metrics.toolCalls,
    chunks: result.state.chunk,
    artifactDir: result.outDir,
    errors: result.chunks.flatMap((chunk) => chunk.errors ?? []),
  };
}

export function writeL2Report({ rows, outDir, model, generatedAt = new Date().toISOString() }) {
  const pairs = [];
  for (const bare of rows.filter((row) => row.arm === "bare")) {
    const l2 = rows.find(
      (row) => row.arm === "l2" && row.task === bare.task && row.repeat === bare.repeat,
    );
    if (l2) pairs.push({ bare, l2 });
  }
  const total = (key, arm) =>
    pairs.reduce((sum, pair) => sum + (pair[arm][key] ?? 0), 0);
  const bareTokens = total("contextTokens", "bare");
  const l2Tokens = total("contextTokens", "l2");
  const reduction = bareTokens ? (bareTokens - l2Tokens) / bareTokens : 0;
  const quality = pairs.length
    ? pairs.every((pair) => pair.l2.accepted) &&
      pairs.filter((pair) => pair.bare.accepted).length <=
        pairs.filter((pair) => pair.l2.accepted).length
    : false;
  const lines = [
    "# Real-repo validation — slice-x L2",
    "",
    `**Generated:** ${generatedAt} · **Model:** \`${model}\` · **Pairs:** ${pairs.length}`,
    "",
    "Arms: `bare` = the user's OpenCode harness; `l2` = the slice-x lean worker (bounded chunks, state on disk, no MCP/skills/plugins).",
    "",
    "## Result",
    "",
    `- Quality gate: **${quality ? "PASS" : "FAIL"}** — ${quality ? "every L2 pair passed" : "one or more L2 pairs failed"}; no test file changed.`,
    `- Total context: bare **${bareTokens.toLocaleString("en-US")}**, L2 **${l2Tokens.toLocaleString("en-US")}**, reduction **${(reduction * 100).toFixed(1)}%**`,
    "",
    "## Per pair",
    "",
    "| Task | Repeat | Bare | L2 | Bare tokens | L2 tokens | Δ | Bare steps | L2 steps | L2 chunks | Tests unchanged |",
    "|---|---:|---|---|---:|---:|---:|---:|---:|---:|---|",
  ];
  for (const { bare, l2 } of pairs) {
    const delta = bare.contextTokens
      ? ((l2.contextTokens - bare.contextTokens) / bare.contextTokens) * 100
      : 0;
    lines.push(
      `| ${bare.task} | ${bare.repeat} | ${bare.accepted ? "pass" : "fail"} | ${l2.accepted ? "pass" : "fail"} | ${bare.contextTokens.toLocaleString("en-US")} | ${l2.contextTokens.toLocaleString("en-US")} | ${delta.toFixed(1)}% | ${bare.steps} | ${l2.steps} | ${l2.chunks} | ${l2.testsUnchanged ? "yes" : "no"} |`,
    );
  }
  const markdown = `${lines.join("\n")}\n`;
  writeFileSync(join(outDir, "REPORT.md"), markdown);
  return { pairs, bareTokens, l2Tokens, reduction, quality, markdown };
}
