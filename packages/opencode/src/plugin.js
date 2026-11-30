import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_POLICY, SliceXRuntime, assessCapabilities, estimateTokens } from "@slice-x/runtime";
import { artifactDirFor, compactionContext, reduceToolOutput } from "./reduce.js";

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
  const policy = options.policy ?? DEFAULT_POLICY;
  const dataDir = join(ctx.directory ?? ".", ".slicex");
  const artifactDir = artifactDirFor(ctx.directory ?? ".");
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
    "chat.params": async (input) => {
      try {
        ensure(input.sessionID, input.model);
      } catch (error) {
        logError(dataDir, error);
      }
    },

    "tool.execute.after": async (input, output) => {
      try {
        if (typeof output?.output !== "string") return;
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
    },
  };
};

export default {
  id: "slice-x",
  server: SliceXPlugin,
};
