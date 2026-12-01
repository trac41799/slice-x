import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { SliceXRpc } from "./rpc.js";
import { summarizeMetrics } from "./summary.js";

export function readJsonl(path) {
  if (!path || !existsSync(path)) return [];
  const records = [];
  const text = readFileSync(path, "utf8").replace(/^\uFEFF/, "");
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      records.push(JSON.parse(line));
    } catch {
      // A partial write must not break the panel.
    }
  }
  return records;
}

export function metricsPathFor(directory, env = process.env) {
  const home = env.SLICE_X_HOME ? resolve(env.SLICE_X_HOME) : null;
  return home ? join(home, "metrics.jsonl") : join(directory, ".slicex", "metrics.jsonl");
}

/**
 * V2 server plugin: registers the summary RPC the Desktop GUI panel calls.
 * The V1 plugin still owns the request hooks and writes the same metrics file.
 */
export default {
  id: "@slice-x/opencode.desktop",
  async setup(ctx) {
    if (!ctx?.rpc?.register) {
      throw new Error("slice-x desktop: this OpenCode does not expose ctx.rpc");
    }
    await ctx.rpc.register(SliceXRpc, {
      summary: async () => {
        const file = metricsPathFor(ctx.location?.directory ?? process.cwd());
        const records = readJsonl(file);
        const summary = summarizeMetrics(records, {
          budgetTokens: Number(process.env.SLICE_X_TURN_BUDGET) || 16000,
        });
        summary.recentTurns = records
          .filter((record) => record?.hook === "messages.transform")
          .slice(-10)
          .reverse()
          .map((record) => ({
            turn: record.turn,
            beforeTokens: record.beforeTokens,
            afterTotalTokens: record.afterTotalTokens,
            budgetTokens: record.budgetTokens,
            boundary: Boolean(record.boundary),
            overBudget: Boolean(record.overBudget),
          }));
        return { summary };
      },
    });
  },
};
