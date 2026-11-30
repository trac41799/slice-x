import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { leanConfig, writeConfigRoot } from "./config.js";
import { addChunkMetrics, emptyMetrics, parseChunk } from "./events.js";
import { ensureGitBaseline, gitDiff } from "./git.js";
import { createState, isTaskDone, recordChunk, renderPrompt, shouldStop } from "./state.js";
import { runChunk } from "./run.js";

/**
 * The L2 loop. One chunk is one OpenCode process with a small, fixed tool
 * surface; the next chunk starts from a summary and a diff, never from the
 * previous transcript. Total tokens are the sum over every model call.
 */
export async function runAgent({
  task,
  dir,
  model,
  maxChunks = 8,
  chunkSteps = 8,
  timeoutMs = 300_000,
  deadlineMs = 900_000,
  outDir = join(dir, ".slicex", "l2"),
  pure = true,
  log = () => {},
}) {
  mkdirSync(outDir, { recursive: true });
  ensureGitBaseline(dir);
  const configRoot = writeConfigRoot(
    outDir,
    leanConfig({ model, steps: chunkSteps }),
  );
  const state = createState({ task, dir });
  const metrics = emptyMetrics();
  const chunks = [];
  const logPath = join(outDir, "run.log");

  const startedAt = Date.now();
  while (!shouldStop(state, { maxChunks }) && Date.now() - startedAt < deadlineMs) {
    const prompt = renderPrompt(state);
    const started = Date.now();
    const run = await runChunk({
      dir,
      model,
      prompt,
      configRoot,
      steps: chunkSteps,
      timeoutMs,
      pure,
    });
    const parsed = parseChunk(run.stdout);
    const chunk = {
      index: state.chunk,
      durationMs: Date.now() - started,
      exitCode: run.status,
      spawnError: run.error,
      timedOut: run.timedOut,
      contextTokens: parsed.contextTokens,
      steps: parsed.steps,
      toolCalls: parsed.toolCalls.length,
      finalText: parsed.finalText,
      errors: parsed.errors,
    };
    chunks.push(chunk);
    addChunkMetrics(metrics, parsed);
    recordChunk(state, { ...parsed, diff: gitDiff(dir) });
    appendFileSync(
      logPath,
      `${JSON.stringify({ chunk, toolCalls: parsed.toolCalls.map((call) => ({ tool: call.tool, input: call.input, status: call.status })) })}\n`,
    );
    log(
      `chunk ${state.chunk}: ${parsed.toolCalls.length} calls, ${parsed.contextTokens} tokens, exit ${run.status}`,
    );
    if (isTaskDone(parsed.finalText)) {
      state.status = "done";
      break;
    }
    if (parsed.errors.length && parsed.toolCalls.length === 0) state.stalls += 0;
  }

  if (state.status !== "done") {
    state.status =
      state.stalls >= 2
        ? "stalled"
        : Date.now() - startedAt >= deadlineMs
          ? "deadline"
          : "budget";
  }
  const saved = {
    task: state.task,
    dir: state.dir,
    status: state.status,
    chunks: state.chunk,
    files: [...state.files],
    actions: state.actions,
    lastText: state.lastText,
  };
  writeFileSync(join(outDir, "state.json"), JSON.stringify(saved, null, 2));
  writeFileSync(join(outDir, "metrics.json"), JSON.stringify({ metrics, chunks }, null, 2));
  return { state, metrics, chunks, outDir };
}
