import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { ExecutionEnvelope, estimateTokens } from "@slice-x/core";

/**
 * Pi extension: `tool_result` fires after any tool, including MCP tools, and
 * may replace `content`. Text parts are reduced through the same execution
 * boundary as the other adapters; image parts pass through untouched.
 */
export function createToolResultHandler({ maxTokens = 4000 } = {}) {
  return async (event, ctx) => {
    try {
      const cwd = ctx?.cwd ?? process.cwd();
      const parts = Array.isArray(event?.content) ? event.content : [];
      const text = parts
        .filter((part) => part?.type === "text")
        .map((part) => part.text ?? "")
        .join("\n");
      if (!text || estimateTokens(text) <= maxTokens) return;

      const envelope = new ExecutionEnvelope({
        maxTokens,
        artifactDir: join(cwd, ".slicex", "artifacts"),
      });
      const reduced = envelope.reduce({
        output: text,
        tool: `pi-${event.toolName ?? "tool"}`,
        call: event.toolCallId ?? "call",
      });
      if (!reduced.truncated) return;

      const next = [];
      let wrote = false;
      for (const part of parts) {
        if (part?.type !== "text") {
          next.push(part);
          continue;
        }
        if (!wrote) {
          next.push({ ...part, text: reduced.inline });
          wrote = true;
        }
      }
      try {
        mkdirSync(join(cwd, ".slicex"), { recursive: true });
        appendFileSync(
          join(cwd, ".slicex", "metrics.jsonl"),
          `${JSON.stringify({
            ts: new Date().toISOString(),
            sessionID: ctx?.sessionId ?? null,
            tool: `pi:${event.toolName ?? "tool"}`,
            callID: event.toolCallId ?? null,
            reduced: true,
            tokensBefore: reduced.tokens,
            tokensAfter: estimateTokens(reduced.inline),
            saved: Math.max(0, reduced.tokens - estimateTokens(reduced.inline)),
            handle: reduced.handle,
          })}\n`,
        );
      } catch {
        // Metrics must never break a tool call.
      }
      return { content: next };
    } catch {
      // Fall back to the original result.
      return;
    }
  };
}

export default function slicex(pi) {
  pi.on("tool_result", createToolResultHandler({ maxTokens: Number(process.env.SLICE_X_MAX_TOKENS ?? 4000) }));
}
