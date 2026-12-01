import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { DEFAULT_POLICY, SliceXRuntime, assessCapabilities, estimateTokens } from "@slice-x/runtime";
import { artifactDirFor, compactionContext, reduceToolOutput } from "./reduce.js";
import {
  applySystemBudget,
  applyTurnBudget,
  createTurnBudgetState,
  readTurnBudgetOptions,
} from "./turn-budget.js";

export const CAPABILITIES = assessCapabilities({ resultReduction: true });

function logError(dir, error) {
  try {
    mkdirSync(dir, { recursive: true });
    appendFileSync(
      join(dir, "plugin-errors.jsonl"),
      JSON.stringify({ ts: new Date().toISOString(), message: String(error?.message ?? error) }) + "\n",
    );
  } catch {
    // Never mask the original failure.
  }
}

function writeMetric(dir, value) {
  try {
    mkdirSync(dir, { recursive: true });
    appendFileSync(join(dir, "metrics.jsonl"), JSON.stringify(value) + "\n");
  } catch {
    // Metrics must never break a tool call.
  }
}

/**
 * OpenCode adapter. Context is reduced at the tool boundary (where it is
 * created), and the preservation contract is injected into native compaction.
 * It does not rewrite message history: OpenCode's message hook cannot remove
 * earlier turns, so a rewrite would only add tokens.
 */
export const SliceXPlugin = async (ctx, options = {}) => {
  // A kill switch is needed for a clean A/B: the OpenCode loader may discover a
  // global plugin and a project plugin in the same run.
  if (process.env.SLICE_X_DISABLE === "1") return {};

  // Deduplicate instances for the same project directory. Different projects
  // still get their own hooks.
  const directory = resolve(ctx.directory ?? ".");
  const seen = (globalThis.__sliceXPluginDirs ??= new Set());
  if (seen.has(directory)) return {};
  seen.add(directory);

  const policy = options.policy ?? DEFAULT_POLICY;
  const turnBudget = { ...readTurnBudgetOptions(), ...(options.turnBudget ?? {}) };
  const dataDir = process.env.SLICE_X_HOME
    ? resolve(process.env.SLICE_X_HOME)
    : join(directory, ".slicex");
  const artifactDir = process.env.SLICE_X_HOME
    ? join(dataDir, "artifacts")
    : artifactDirFor(directory);
  const sessions = new Map();

  const ensure = (sessionID, model = null) => {
    let session = sessions.get(sessionID);
    if (!session) {
      const configured = Number(process.env.SLICE_X_WINDOW) > 0 ? Number(process.env.SLICE_X_WINDOW) : 0;
      session = {
        model: model ? `${model.providerID}/${model.id ?? model.modelID ?? "unknown"}` : "unknown",
        windowTokens: model?.limit?.context ?? configured,
        runtime: new SliceXRuntime({
          policy,
          model: model ? `${model.providerID}/${model.id ?? model.modelID ?? "unknown"}` : "unknown",
          windowTokens: model?.limit?.context ?? configured,
        }),
        turn: 0,
        turnBudget: createTurnBudgetState(),
        systemTokens: 0,
        systemHash: "",
        compacting: false,
      };
      sessions.set(sessionID, session);
    } else if (model?.limit?.context) {
      session.windowTokens = model.limit.context;
      session.runtime.windowTokens = model.limit.context;
      session.runtime.usable = model.limit.context * policy.budget.usableRatio;
    }
    return session;
  };

  return {
    "chat.params": async (input, output) => {
      try {
        ensure(input.sessionID, input.model);
        if (turnBudget.tokens > 0 && output && turnBudget.outputTokens > 0) {
          output.maxOutputTokens =
            output.maxOutputTokens === undefined
              ? turnBudget.outputTokens
              : Math.min(output.maxOutputTokens, turnBudget.outputTokens);
        }
      } catch (error) {
        logError(dataDir, error);
      }
    },

    "experimental.chat.system.transform": async (input, output) => {
      try {
        if (!turnBudget.tokens || !Array.isArray(output?.system)) return;
        const sessionID = input?.sessionID;
        if (!sessionID) return;
        const session = ensure(sessionID, input.model);
        const result = applySystemBudget(output.system, { maxTokens: turnBudget.systemTokens });
        session.systemTokens = result.after;
        session.systemHash = createHash("sha256")
          .update(output.system.join("\n"))
          .digest("hex")
          .slice(0, 16);
        writeMetric(dataDir, {
          ts: new Date().toISOString(),
          sessionID,
          hook: "system.transform",
          before: result.before,
          after: result.after,
          kept: result.kept,
          dropped: result.dropped,
        });
      } catch (error) {
        logError(dataDir, error);
      }
    },

    "experimental.chat.messages.transform": async (_input, output) => {
      try {
        if (!turnBudget.tokens || !Array.isArray(output?.messages) || !output.messages.length) {
          return;
        }
        const sessionID =
          output.messages.at(-1)?.info?.sessionID ?? output.messages[0]?.info?.sessionID;
        if (!sessionID) return;
        const session = ensure(sessionID);
        // Native compaction also fires this hook; its input is a summary
        // source, not the live request. Never compact it a second time.
        if (session.compacting) {
          session.compacting = false;
          return;
        }
        const result = applyTurnBudget(output, {
          budgetTokens: turnBudget.tokens,
          systemTokens: session.systemTokens || turnBudget.systemTokens,
          toolTokens: turnBudget.toolTokens,
          systemHash: session.systemHash,
          turn: session.turnBudget.turn + 1,
          state: session.turnBudget,
          onMetric: (metric) => writeMetric(dataDir, metric),
        });
        if (!result) return;
        session.turnBudget = {
          ...session.turnBudget,
          ...result.history,
          failure: result.failure,
          previousObservedTokens: result.manifest.previousObservedTokens,
          penalty: result.manifest.penalty,
          lowTurns: result.manifest.lowTurns,
          prefixHash: result.manifest.prefixHash,
          turn: session.turnBudget.turn + 1,
        };
      } catch (error) {
        logError(dataDir, error);
      }
    },

    "tool.execute.after": async (input, output) => {
      try {
        if (typeof output?.output !== "string") return;
        // Another instance already wrapped this result.
        if (output.metadata?.slicex) return;
        // Bounded reads are how the model deliberately pages a file; slicing
        // them forces a second read and costs more than it saves.
        if (input.tool === "read") return;
        const session = ensure(input.sessionID);
        const before = estimateTokens(output.output);
        const result = reduceToolOutput({
          output: output.output,
          tool: input.tool,
          callID: input.callID,
          maxTokens: policy.execution.resultTokensMax,
          artifactDir,
        });
        if (result.reduced) {
          output.output = result.text;
          output.metadata = {
            ...(output.metadata ?? {}),
            slicex: {
              handle: result.handle,
              artifactPath: result.artifactPath,
              tokensBefore: result.tokensBefore,
              tokensAfter: result.tokensAfter,
            },
          };
        }
        session.turn += 1;
        session.runtime.observe({
          type: "tool_result",
          call: session.turn,
          tool: input.tool,
          preview: result.reduced ? result.text.slice(0, 2000) : output.output.slice(0, 2000),
          handle: result.handle ?? undefined,
          provenance: "tool",
          trust: "untrusted_data",
          tokens: result.tokensAfter,
        });
        writeMetric(dataDir, {
          ts: new Date().toISOString(),
          sessionID: input.sessionID,
          tool: input.tool,
          callID: input.callID,
          reduced: result.reduced,
          tokensBefore: result.reduced ? result.tokensBefore : before,
          tokensAfter: result.tokensAfter,
          saved: result.reduced ? Math.max(0, result.tokensBefore - result.tokensAfter) : 0,
          handle: result.handle,
        });
      } catch (error) {
        logError(dataDir, error);
      }
    },

    "experimental.session.compacting": async (input, output) => {
      try {
        const session = ensure(input.sessionID);
        session.compacting = true;
        const state = session.runtime.state.get();
        const checkpoint = session.runtime.layers.latest();
        output.context.push(...compactionContext(state, checkpoint));
        writeMetric(dataDir, {
          ts: new Date().toISOString(),
          sessionID: input.sessionID,
          event: "compacting",
          checkpoint: checkpoint?.id ?? null,
        });
      } catch (error) {
        logError(dataDir, error);
      }
    },

    event: async ({ event }) => {
      try {
        if (event?.type === "session.compacted") {
          writeMetric(dataDir, {
            ts: new Date().toISOString(),
            event: "compacted",
            sessionID: event.properties?.sessionID ?? null,
          });
        }
      } catch (error) {
        logError(dataDir, error);
      }
    },

    dispose: async () => {
      for (const session of sessions.values()) {
        try {
          session.runtime.ledger.persist();
        } catch (error) {
          logError(dataDir, error);
        }
      }
      seen.delete(directory);
    },
  };
};

export default {
  id: "slice-x",
  server: SliceXPlugin,
};
