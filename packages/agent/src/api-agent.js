import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chat } from "./api.js";
import {
  bareSystem,
  BASE_TOOLS,
  clip,
  executeTool,
  FULL_TOOLS,
  LEAN_TOOLS,
  leanBareSystem,
  leanSystem,
  MCP_TOOL,
  SKILL_TOOL,
  skillCatalogue,
} from "./api-tools.js";
import { McpProxy } from "./mcp.js";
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

function leanPrompt(state, skills, mcpServers = []) {
  const base = renderPrompt(state, { maxChars: 10_000, rules: false, includeDiff: false });
  const extras = [];
  if (skills.length) {
    const list = skills
      .map((skill) => `- ${skill.name}: ${skill.description ?? `read ${skill.path}`}`)
      .join("\n");
    extras.push(`ON-DEMAND SKILLS:\n${list}\nCall the skill tool with the skill name before editing when the task names it.`);
  }
  if (mcpServers.length) {
    const list = mcpServers
      .map((name) => `- ${name}: call mcp({server:"${name}",action:"list"}) to see its tools.`)
      .join("\n");
    extras.push(`ON-DEMAND MCP SERVERS:\n${list}\nDescribe a tool before calling it when the task needs a browser or another MCP capability.`);
  }
  return extras.length ? `${base}\n\n${extras.join("\n\n")}` : base;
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
  mcpServers = {},
}) {
  const metrics = emptyMetrics();
  const catalogue = skillCatalogue();
  const mcpNames = Object.keys(mcpServers);
  const messages = [
    { role: "system", content: bareSystem(dir, catalogue, mcpNames) },
    { role: "user", content: task },
  ];
  const state = {
    todos: [],
    actions: [],
    mcp: mcpNames.length ? new McpProxy({ servers: mcpServers, cwd: dir }) : null,
  };
  let finalText = "";

  try {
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
  } finally {
    state.mcp?.close();
  }

  return { metrics, state, finalText, diff: gitDiff(dir) };
}

/**
 * Lean harness: four tools, bounded state per chunk, and conditional
 * skill/MCP tools. The transcript is reset each chunk.
 */
export async function runLean({
  task,
  dir,
  model = "openai/gpt-4o-mini",
  skills = [],
  mcpServers = {},
  maxChunks = 6,
  chunkSteps = 6,
}) {
  const metrics = emptyMetrics();
  const state = createState({ task, dir });
  state.compress = true;
  const mcpNames = Object.keys(mcpServers);
  state.mcp = mcpNames.length ? new McpProxy({ servers: mcpServers, cwd: dir }) : null;
  let finalText = "";

  try {
    for (let chunk = 0; chunk < maxChunks; chunk += 1) {
      const tools = [
        ...LEAN_TOOLS,
        ...(skills.length ? [SKILL_TOOL] : []),
        ...(mcpNames.length ? [MCP_TOOL] : []),
      ];
      const messages = [
        { role: "system", content: leanSystem() },
        { role: "user", content: leanPrompt(state, skills, mcpNames) },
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
  } finally {
    state.mcp?.close();
  }

  if (state.status !== "done") {
    state.status = state.stalls >= 2 ? "stalled" : "budget";
  }
  return { metrics, state, finalText, diff: gitDiff(dir) };
}

/**
 * Already-lean bare control: the same four tools and small system prompt as L2,
 * but a conventional full transcript with no reset, state, skills, or MCP.
 * This measures the 50% floor: what happens when the baseline is already lean.
 */
export async function runLeanBare({
  task,
  dir,
  model = "openai/gpt-4o-mini",
  maxSteps = 12,
}) {
  const metrics = emptyMetrics();
  const messages = [
    { role: "system", content: leanBareSystem() },
    { role: "user", content: task },
  ];
  const state = { todos: [], actions: [] };
  let finalText = "";

  for (let step = 0; step < maxSteps; step += 1) {
    const response = await callWithRetry({ messages, tools: BASE_TOOLS, model });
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

export async function runApiAgent({
  mode,
  task,
  dir,
  model = "openai/gpt-4o-mini",
  skills = [],
  mcpServers = {},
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
      ? await runBare({ task, dir, model, maxSteps, mcpServers })
      : mode === "lean-bare"
        ? await runLeanBare({ task, dir, model, maxSteps })
        : await runLean({ task, dir, model, skills, mcpServers, maxChunks, chunkSteps });
  if (result.state) delete result.state.mcp;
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
