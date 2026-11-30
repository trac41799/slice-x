import { join } from "node:path";
import { ExecutionEnvelope, estimateTokens } from "@slice-x/core";

const SAFE = /[^A-Za-z0-9_.-]+/g;

/**
 * Reduce a tool result before it enters the conversation. The full bytes are
 * written to an artifact; the model receives a handle, a preview, and the path.
 */
export function reduceToolOutput({
  output,
  tool = "tool",
  callID = "call",
  maxTokens = 4000,
  artifactDir,
}) {
  const envelope = new ExecutionEnvelope({ maxTokens, artifactDir });
  const safeTool = String(tool).replace(SAFE, "_");
  const safeCall = String(callID).replace(SAFE, "_");
  const reduced = envelope.reduce({
    output,
    tool: safeTool,
    call: safeCall,
  });
  return {
    text: reduced.inline,
    reduced: reduced.truncated,
    tokensBefore: estimateTokens(output),
    tokensAfter: estimateTokens(reduced.inline),
    handle: reduced.handle,
    artifactPath: reduced.artifactPath,
  };
}

/**
 * The contract handed to the harness summarizer when native compaction runs.
 * It is a view over L0, not a replacement for it.
 */
export function compactionContext(state, checkpoint = null) {
  const lines = [
    "SLICE-X preservation contract (apply verbatim):",
    `GOAL: ${state.goal || "(not set)"}`,
    `CONSTRAINTS: ${state.constraints?.map((c) => c.text).join("; ") || "(none)"}`,
    `ACCEPTANCE: ${state.acceptance?.join("; ") || "(none)"}`,
    `OPEN ERRORS: ${state.openErrors?.map((e) => e.text).join("; ") || "(none)"}`,
    `NEXT ACTION: ${state.nextAction || "(none)"}`,
    "Preserve all user messages verbatim. Do not drop constraints, acceptance criteria, unresolved errors, or the active decision list.",
    "Keep tool-call/result pairs together. Put detailed tool output behind a handle instead of copying it into the summary.",
  ];
  if (checkpoint) {
    lines.push(`ACTIVE CHECKPOINT ${checkpoint.id}:`, checkpoint.summary);
  }
  return lines;
}

export function artifactDirFor(directory) {
  return join(directory, ".slicex", "artifacts");
}
