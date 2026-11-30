#!/usr/bin/env node
// slice-x session stats: read the L1 metrics ledger and, optionally, the
// session's total context. The tool-boundary saving is not the total-vs-bare
// saving; it is the part the plugin actually removed from tool outputs.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

export function summarizeMetrics(entries, { session = null } = {}) {
  const toolEntries = [];
  let contextSaved = 0;
  let contextRaw = 0;
  let contextView = 0;
  let compactionStarts = 0;
  let compactions = 0;
  for (const entry of entries ?? []) {
    if (entry?.tool) {
      if (session && entry.sessionID && entry.sessionID !== session) continue;
      toolEntries.push(entry);
    } else if (entry?.event === "compacting" || entry?.event === "compacted") {
      if (session && entry.sessionID && entry.sessionID !== session) continue;
      if (entry.event === "compacting") compactionStarts += 1;
      else compactions += 1;
    } else if (entry?.savedTokens !== undefined) {
      contextSaved += Number(entry.savedTokens) || 0;
      contextRaw += Number(entry.rawTokens) || 0;
      contextView += Number(entry.viewTokens) || 0;
    }
  }

  const byTool = {};
  let before = 0;
  let after = 0;
  let saved = 0;
  let reduced = 0;
  for (const entry of toolEntries) {
    before += Number(entry.tokensBefore) || 0;
    after += Number(entry.tokensAfter) || 0;
    const value = Math.max(0, Number(entry.saved) || 0);
    saved += value;
    if (entry.reduced) reduced += 1;
    byTool[entry.tool] ??= { calls: 0, reduced: 0, saved: 0 };
    byTool[entry.tool].calls += 1;
    if (entry.reduced) byTool[entry.tool].reduced += 1;
    byTool[entry.tool].saved += value;
  }

  const calls = toolEntries.length;
  return {
    calls,
    reduced,
    hitRate: calls ? reduced / calls : 0,
    before,
    after,
    saved,
    savedPct: before ? saved / before : 0,
    byTool,
    contextSaved,
    contextRaw,
    contextView,
    contextPct: contextRaw ? contextSaved / contextRaw : 0,
    compactionStarts,
    compactions,
  };
}

export function sumJsonl(file) {
  let context = 0;
  let output = 0;
  let steps = 0;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line.trim()) continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (event.type === "step_finish" && event.part?.tokens) {
      const tokens = event.part.tokens;
      context += (tokens.input ?? 0) + (tokens.cache?.read ?? 0) + (tokens.cache?.write ?? 0);
      output += tokens.output ?? 0;
      steps += 1;
    }
  }
  return { context, output, steps };
}

function opencodeCommand() {
  return process.platform === "win32" ? "opencode.exe" : "opencode";
}

function exportSessionTokens(session) {
  const result = spawnSync(opencodeCommand(), ["export", session], {
    encoding: "utf8",
    timeout: 120_000,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0 || !result.stdout) return null;
  const start = result.stdout.indexOf("{");
  if (start < 0) return null;
  try {
    const data = JSON.parse(result.stdout.slice(start));
    const tokens = data.info?.tokens;
    if (tokens) return (tokens.input ?? 0) + (tokens.cache?.read ?? 0) + (tokens.cache?.write ?? 0);
    let total = 0;
    for (const message of data.messages ?? []) {
      const value = message.info?.tokens;
      if (value) total += (value.input ?? 0) + (value.cache?.read ?? 0) + (value.cache?.write ?? 0);
    }
    return total || null;
  } catch {
    return null;
  }
}

function readJsonl(file) {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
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

function parseArgs(argv) {
  const out = {};
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--json") out.json = true;
    else if (value === "--all") out.all = true;
    else if (value === "--help" || value === "-h") out.help = true;
    else if (value.startsWith("--")) out[value.slice(2)] = argv[++index];
  }
  return out;
}

const pct = (value) => `${(value * 100).toFixed(1)}%`;
const num = (value) => Math.round(value).toLocaleString("en-US");

function printSummary(result) {
  console.log("slice-x session stats");
  console.log(`dir: ${result.dir}`);
  console.log(`session: ${result.session ?? "(all)"}`);
  console.log(
    `tool calls: ${num(result.calls)} (${num(result.reduced)} reduced, ${pct(result.hitRate)})`,
  );
  console.log(
    `tool output: ${num(result.before)} -> ${num(result.after)} (saved ${num(result.saved)}, ${pct(result.savedPct)} of tool output)`,
  );
  if (result.sessionTokens) {
    console.log(
      `session context: ${num(result.sessionTokens)} (input+cache); tool savings = ${pct(result.saved / result.sessionTokens)} of session context`,
    );
  }
  if (result.contextSaved) {
    console.log(
      `context policy: saved ${num(result.contextSaved)} of ${num(result.contextRaw)} (${pct(result.contextPct)})`,
    );
  }
  console.log(
    result.compactions
      ? `compactions: ${num(result.compactions)} finished (${num(result.compactionStarts)} started)`
      : `compactions: none recorded (${
          result.compactionStarts ? `${num(result.compactionStarts)} started, not finished` : "auto triggers near the model context limit; /compact forces one"
        })`,
  );
  const tools = Object.entries(result.byTool).sort((a, b) => b[1].calls - a[1].calls);
  if (tools.length) {
    console.log("by tool:");
    for (const [name, value] of tools) {
      console.log(
        `  ${name}: ${num(value.calls)} calls, ${num(value.reduced)} reduced, ${num(value.saved)} saved`,
      );
    }
  }
}

function readRun(dir) {
  const path = join(dir, "metrics.json");
  if (!existsSync(path)) throw new Error(`No metrics.json in ${dir}`);
  const data = JSON.parse(readFileSync(path, "utf8"));
  const metrics = data.metrics ?? data;
  return {
    dir,
    mode: data.mode ?? "l2",
    model: data.model ?? null,
    contextTokens: metrics.contextTokens ?? 0,
    steps: metrics.steps ?? 0,
    toolCalls: metrics.toolCalls ?? 0,
    chunks: data.state?.chunk ?? data.chunks?.length ?? null,
    cost: metrics.cost ?? 0,
  };
}

function printRun(run) {
  console.log("slice-x L2 run");
  console.log(`dir: ${run.dir}`);
  console.log(`mode: ${run.mode}${run.model ? ` (${run.model})` : ""}`);
  console.log(`context tokens: ${num(run.contextTokens)}`);
  console.log(`steps: ${num(run.steps)}`);
  console.log(`tool calls: ${num(run.toolCalls)}`);
  if (run.chunks !== null) console.log(`chunks: ${num(run.chunks)}`);
  console.log(`cost: $${Number(run.cost).toFixed(6)}`);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log("usage: session-stats [--dir <project>] [--session <id>|--all] [--jsonl <run.jsonl>] [--json]");
    console.log("       session-stats --run <dir-with-metrics.json> [--json]");
    return;
  }
  if (args.run) {
    const run = readRun(resolve(args.run));
    if (args.json) console.log(JSON.stringify(run, null, 2));
    else printRun(run);
    return;
  }

  const dir = resolve(args.dir ?? ".");
  const metricsPath = join(dir, ".slicex", "metrics.jsonl");
  if (!existsSync(metricsPath)) {
    console.error(
      `No slice-x metrics at ${metricsPath}. Install the slice-x plugin in this project (see docs/13-monitoring.md).`,
    );
    process.exitCode = 1;
    return;
  }

  const entries = readJsonl(metricsPath);
  const session = args.all ? null : (args.session ?? process.env.OPENCODE_SESSION_ID ?? null);
  const summary = summarizeMetrics(entries, { session });
  let sessionTokens = null;
  if (args.jsonl) sessionTokens = sumJsonl(resolve(args.jsonl)).context;
  else if (session) sessionTokens = exportSessionTokens(session);

  const result = { dir, session, ...summary, sessionTokens };
  if (args.json) console.log(JSON.stringify(result, null, 2));
  else printSummary(result);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
