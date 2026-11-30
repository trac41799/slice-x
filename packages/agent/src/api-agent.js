import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chat } from "./api.js";
import {
  bareSystem,
  clip,
  executeTool,
  FULL_TOOLS,
  LEAN_TOOLS,
  leanSystem,
  SKILL_TOOL,
  skillCatalogue,
} from "./api-tools.js";
import { ensureGitBaseline, gitDiff } from "./git.js";
import { createState, isTaskDone, recordChunk, renderPrompt } from "./state.js";

function emptyMetrics() {
  return {
    promptTokens: 0,
    completionTokens: 0,
    contextTokens: 0,
    steps: 0,
    toolCalls: 0,
    cost: 0,
  };
}

function addUsage(metrics, usage) {
  metrics.promptTokens += usage.prompt_tokens ?? 0;
  metrics.completionTokens += usage.completion_tokens ?? 0;
  metrics.contextTokens += (usage.prompt_tokens ?? 0) + (usage.completion_tokens ?? 0);
  metrics.cost += usage.cost ?? 0;
  metrics.steps += 1;
}

function safeArgs(raw) {
  try {
    return JSON.parse(raw || "{}");
  } catch {
    return {};
  }
}

async function callWithRetry(args) {
  let last;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      return await chat(args);
    } catch (error) {
      last = error;
      await new Promise((resolve) => setTimeout(resolve, 2000 * (attempt + 1)));
    }
  }
  throw last;
}

function leanPrompt(state, skills) {
  const base = renderPrompt(state, { maxChars: 10_000 });
  if (!skills.length) return base;
  const list = skills
    .map((skill) => `- ${skill.name}: ${skill.description ?? `read ${skill.path}`}`)
    .join("\n");
  return `${base}\n\nON-DEMAND SKILLS:\n${list}\nCall the skill tool with the skill name before editing when the task names it.`;
}

/**
 * Conventional full-surface harness: 12 tools, a real skill catalogue, and the
 * whole transcript on every call. This is the "bare" side of the second-harness
 * A/B. It is deliberately not lean.
 */
export async function runBare({
  task,
  dir,
  model = "openai/gpt-4o-mini",
  maxSteps = 12,
}) {
  const metrics = emptyMetrics();
  const catalogue = skillCatalogue();
  const messages = [
    { role: "system", content: bareSystem(dir, catalogue) },
    { role: "user", content: task },
  ];
  const state = { todos: [], actions: [] };
  let finalText = "";

  for (let step = 0; step < maxSteps; step += 1) {
    const response = await callWithRetry({ messages, tools: FULL_TOOLS, model });
    addUsage(metrics, response.usage);
    const message = response.message;
    messages.push(message);
    if (message.content) finalText = message.content;

    if (message.tool_calls?.length) {
      for (const toolCall of message.tool_calls) {
        metrics.toolCalls += 1;
        const args = safeArgs(toolCall.function.arguments);
        const output = await executeTool({ name: toolCall.function.name, args, dir, state }).catch(
          (error) => `Tool error: ${error.message}`,
        );
        state.actions.push(`${toolCall.function.name} ${JSON.stringify(args).slice(0, 160)}`);
        messages.push({ role: "tool", tool_call_id: toolCall.id, content: clip(output, 8000) });
      }
      if (isTaskDone(finalText)) break;
    } else {
      if (isTaskDone(finalText)) break;
      messages.push({
        role: "user",
        content: "Continue with a tool call, or reply DONE if the task is complete and tests pass.",
      });
    }
  }

  return { metrics, state, finalText, diff: gitDiff(dir) };
}

/**
 * Lean harness: four tools, no skill tool, a bounded state prompt per chunk,
 * and a one-line on-demand skill index. The transcript is reset each chunk.
 */
export async function runLean({
  task,
  dir,
  model = "openai/gpt-4o-mini",
  skills = [],
  maxChunks = 6,
  chunkSteps = 6,
}) {
  const metrics = emptyMetrics();
  const state = createState({ task, dir });
  let finalText = "";

  for (let chunk = 0; chunk < maxChunks; chunk += 1) {
    const tools = skills.length ? [...LEAN_TOOLS, SKILL_TOOL] : LEAN_TOOLS;
    const messages = [
      { role: "system", content: leanSystem() },
      { role: "user", content: leanPrompt(state, skills) },
    ];
    const calls = [];

    for (let step = 0; step < chunkSteps; step += 1) {
      const response = await callWithRetry({ messages, tools, model });
      addUsage(metrics, response.usage);
      const message = response.message;
      messages.push(message);
      if (message.content) finalText = message.content;

      if (!message.tool_calls?.length) break;
      for (const toolCall of message.tool_calls) {
        metrics.toolCalls += 1;
        const args = safeArgs(toolCall.function.arguments);
        const output = await executeTool({ name: toolCall.function.name, args, dir, state }).catch(
          (error) => `Tool error: ${error.message}`,
        );
        calls.push({
          tool: toolCall.function.name,
          input: args,
          output,
          status: "completed",
        });
        messages.push({ role: "tool", tool_call_id: toolCall.id, content: clip(output, 8000) });
      }
      if (isTaskDone(finalText)) break;
    }

    recordChunk(state, { toolCalls: calls, finalText, diff: gitDiff(dir) });
    if (isTaskDone(finalText)) {
      state.status = "done";
      break;
    }
  }

  if (state.status !== "done") {
    state.status = state.stalls >= 2 ? "stalled" : "budget";
  }
  return { metrics, state, finalText, diff: gitDiff(dir) };
}

export async function runApiAgent({
  mode,
  task,
  dir,
  model = "openai/gpt-4o-mini",
  skills = [],
  maxSteps = 12,
  maxChunks = 6,
  chunkSteps = 6,
  outDir,
}) {
  if (!outDir) throw new Error("outDir is required");
  mkdirSync(outDir, { recursive: true });
  ensureGitBaseline(dir);
  const started = Date.now();
  const result =
    mode === "bare"
      ? await runBare({ task, dir, model, maxSteps })
      : await runLean({ task, dir, model, skills, maxChunks, chunkSteps });
  const record = {
    mode,
    model,
    task,
    dir,
    durationMs: Date.now() - started,
    ...result,
  };
  writeFileSync(join(outDir, "metrics.json"), JSON.stringify(record, null, 2));
  return record;
}
