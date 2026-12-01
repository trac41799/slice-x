import { createHash } from "node:crypto";
import { estimateTokens, previewText } from "@slice-x/core";

/**
 * A hard per-request input budget for the OpenCode adapter.
 *
 * The provider receives system + tool schemas + this message view. The planner
 * never edits stored messages: it builds a replacement view, and the plugin
 * splices that view into the request-local array that OpenCode passes to
 * `experimental.chat.messages.transform`.
 *
 * The estimate is a control input. Provider-reported tokens from the previous
 * step are the measured output; `manifest.penalty` closes the loop.
 */

export const TURN_BUDGET_SCHEMA_VERSION = 1;

export const TURN_BUDGET_DEFAULTS = Object.freeze({
  tokens: 16000,
  safetyRatio: 0.9,
  systemTokens: 6000,
  toolTokens: 1500,
  outputTokens: 2048,
  recentMessages: 6,
  boundaryEvery: 8,
  boundarySoftRatio: 0.7,
  recentToolTokens: 3000,
  digestTokens: 300,
  historyTokens: 1800,
  stateTokens: 1400,
  failureTokens: 1000,
  minMessageBudget: 2000,
  mediaTokens: 1200,
  textTokens: 600,
  reasoningTokens: 300,
  duplicateLookback: 12,
});

const FAILURE = new RegExp(
  [
    "Traceback \\(most recent call last\\)",
    "AssertionError",
    "E\\s+assert",
    "FAILED\\b",
    "\\bFAIL\\b",
    "\\bERROR\\b",
    "npm ERR!",
    "ModuleNotFoundError",
    "ImportError",
    "SyntaxError",
    "TypeError",
    "panic:",
    "expected .* but",
    "\\d+ failed",
  ].join("|"),
  "i",
);

const SUCCESS = /(\b0 failed\b|\b\d+ passed\b|all tests passed|BUILD SUCCESS|test result: ok|npm ERR! code 0)/i;
const BENIGN_ERROR = /(error:\s*(none|0)\b|errors?:\s*0\b|0 errors?\b)/i;
const ENV_MARKERS = /(working directory|\bcwd\b|platform|python|venv|virtualenv|powershell|shell|environment|\bOS\b|Windows|Linux|darwin)/i;

function finite(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

function clip(text, chars) {
  const value = String(text ?? "");
  if (value.length <= chars) return value;
  return `${value.slice(0, chars)}…`;
}

function oneLine(text, chars = 160) {
  return clip(String(text ?? "").replace(/\s+/g, " ").trim(), chars);
}

function stableHash(value) {
  return createHash("sha256").update(String(value ?? "")).digest("hex").slice(0, 16);
}

function inputOf(part) {
  return part?.state?.input ?? part?.input ?? {};
}

function outputOf(part) {
  if (part?.state?.output !== undefined) return String(part.state.output);
  if (part?.state?.raw !== undefined) return String(part.state.raw);
  return "";
}

function fileOf(input) {
  return input?.filePath ?? input?.path ?? input?.filename ?? "";
}

function isCommandTool(part) {
  return ["bash", "shell", "exec", "run", "terminal"].includes(part?.tool);
}

/** Human-readable one-line description of a tool call. */
export function describeTool(part) {
  const input = inputOf(part);
  if (part?.tool === "bash") return oneLine(input.command ?? input.cmd ?? "", 120);
  if (part?.tool === "read" || part?.tool === "edit" || part?.tool === "write") {
    return oneLine(fileOf(input), 120);
  }
  if (part?.tool === "grep" || part?.tool === "glob") {
    return oneLine(input.pattern ?? input.query ?? "", 120);
  }
  return oneLine(JSON.stringify(input), 120);
}

/** The recoverable location of a tool result. */
export function handleOf(part) {
  const metadata = part?.metadata?.slicex ?? part?.state?.metadata?.slicex;
  if (metadata?.artifactPath) return metadata.artifactPath;
  if (metadata?.handle) return metadata.handle;
  const input = inputOf(part);
  if (part?.tool === "read") return fileOf(input) || `ledger:${part?.callID ?? "read"}`;
  return `ledger:${part?.callID ?? "call"}`;
}

/** Parts the provider sees as content. Metadata parts are not billed input. */
export function partText(part) {
  if (!part || typeof part !== "object") return "";
  if (part.type === "text" || part.type === "reasoning") return String(part.text ?? "");
  if (part.type === "tool") {
    return `[${part.tool} ${part.callID ?? ""}] ${describeTool(part)}\n${outputOf(part)}`;
  }
  if (part.type === "file") return `[file ${part.filename ?? part.mime ?? "attachment"}]`;
  if (part.type === "agent") return `[agent ${part.name ?? "agent"}]`;
  return "";
}

/** Deterministic estimate; step metadata is deliberately excluded. */
export function estimatePart(part, options = {}) {
  const mediaTokens = finite(options.mediaTokens, TURN_BUDGET_DEFAULTS.mediaTokens);
  if (!part || typeof part !== "object") return 0;
  if (part.type === "text" || part.type === "reasoning") return estimateTokens(part.text ?? "");
  if (part.type === "tool") {
    const shape = `${part.tool ?? "tool"} ${part.callID ?? ""} ${JSON.stringify(inputOf(part))}`;
    return 12 + estimateTokens(shape) + estimateTokens(outputOf(part));
  }
  if (part.type === "file") return mediaTokens;
  if (part.type === "agent") return 20;
  return 0;
}

export function estimateMessage(message, options = {}) {
  if (!message) return 0;
  const parts = Array.isArray(message.parts) ? message.parts : [];
  return 4 + parts.reduce((sum, part) => sum + estimatePart(part, options), 0);
}

export function estimateMessages(messages, options = {}) {
  return (messages ?? []).reduce((sum, message) => sum + estimateMessage(message, options), 0);
}

/** The last provider input measurement carried in the transcript. */
export function lastStepTokens(messages) {
  for (let i = (messages?.length ?? 0) - 1; i >= 0; i -= 1) {
    const message = messages[i];
    const finish = (message?.parts ?? []).findLast?.((part) => part?.type === "step-finish");
    if (finish?.tokens) {
      return (
        (finish.tokens.input ?? 0) +
        (finish.tokens.cache?.read ?? 0) +
        (finish.tokens.cache?.write ?? 0)
      );
    }
    if (message?.info?.role === "assistant" && message.info.tokens) {
      return (
        (message.info.tokens.input ?? 0) +
        (message.info.tokens.cache?.read ?? 0) +
        (message.info.tokens.cache?.write ?? 0)
      );
    }
  }
  return 0;
}

export function digestOutput(text, maxTokens, { handle = "ledger:call", label = "output" } = {}) {
  const value = String(text ?? "");
  const tokens = estimateTokens(value);
  if (tokens <= maxTokens) return { text: value, compacted: false, tokensBefore: tokens, tokensAfter: tokens };
  const marker = `\n[compacted ${label}: ${value.length} chars / ~${tokens} tokens -> ${maxTokens}; full output: ${handle}]\n`;
  const markerTokens = estimateTokens(marker);
  const body = previewText(value, Math.max(1, maxTokens - markerTokens), { headRatio: 0.55 });
  const next = `${body}${marker}`;
  return {
    text: next,
    compacted: true,
    tokensBefore: tokens,
    tokensAfter: estimateTokens(next),
  };
}

/** The newest failing block, with a small lead-in and enough tail to fix it. */
export function detectFailure(text) {
  const value = String(text ?? "");
  if (!value || !FAILURE.test(value)) return null;
  const lines = value.split(/\r?\n/);
  let lastFailure = -1;
  let lastSuccess = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (FAILURE.test(lines[i]) && !BENIGN_ERROR.test(lines[i])) lastFailure = i;
    if (SUCCESS.test(lines[i])) lastSuccess = i;
  }
  if (lastFailure < 0 || lastSuccess > lastFailure) return null;
  const start = Math.max(0, lastFailure - 2);
  const end = Math.min(lines.length, lastFailure + 30);
  const block = lines.slice(start, end).join("\n");
  return {
    text: previewText(block, TURN_BUDGET_DEFAULTS.failureTokens, { headRatio: 0.3 }),
    line: lastFailure + 1,
    hash: stableHash(block),
  };
}

function firstUserText(messages) {
  for (const message of messages ?? []) {
    if (message?.info?.role !== "user") continue;
    const text = (message.parts ?? [])
      .filter((part) => part?.type === "text" && !part.synthetic)
      .map((part) => part.text ?? "")
      .join("\n")
      .trim();
    if (text) return text;
  }
  return "";
}

function constraintsFrom(messages) {
  const found = [];
  const seen = new Set();
  for (const message of messages ?? []) {
    if (message?.info?.role !== "user") continue;
    for (const part of message.parts ?? []) {
      if (part?.type !== "text") continue;
      for (const line of String(part.text ?? "").split(/\r?\n/)) {
        if (!/\b(must|never|do not|don't|only|without|keep|avoid|require|ensure)\b/i.test(line)) continue;
        const value = oneLine(line, 180);
        if (!value || seen.has(value)) continue;
        seen.add(value);
        found.push(value);
      }
    }
  }
  return found.slice(0, 8);
}

function commandsFrom(messages) {
  const rows = [];
  for (const message of messages ?? []) {
    for (const part of message.parts ?? []) {
      if (part?.type !== "tool" || part.tool !== "bash") continue;
      const command = oneLine(inputOf(part).command ?? "", 140);
      const output = outputOf(part);
      const tail = output.split(/\r?\n/).filter(Boolean).slice(-2).join(" | ");
      rows.push(`${command} -> ${oneLine(tail || part?.state?.status || "done", 120)}`);
    }
  }
  return rows.slice(-6);
}

function filesFrom(messages) {
  const files = [];
  const seen = new Set();
  for (const message of messages ?? []) {
    for (const part of message.parts ?? []) {
      if (part?.type !== "tool") continue;
      if (!["read", "edit", "write", "apply_patch", "patch"].includes(part.tool)) continue;
      const file = fileOf(inputOf(part));
      if (!file || seen.has(file)) continue;
      seen.add(file);
      files.push(`${part.tool} ${file}`);
    }
  }
  return files.slice(-12);
}

function handlesFrom(messages) {
  const rows = [];
  for (const message of messages ?? []) {
    for (const part of message.parts ?? []) {
      if (part?.type !== "tool") continue;
      rows.push(`${part.tool} ${describeTool(part)} -> ${handleOf(part)}`);
    }
  }
  return rows.slice(-10);
}

function lastAssistantNote(messages) {
  for (let i = (messages?.length ?? 0) - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (message?.info?.role !== "assistant") continue;
    const text = (message.parts ?? [])
      .filter((part) => part?.type === "text" && !part.synthetic)
      .map((part) => part.text ?? "")
      .join("\n")
      .trim();
    if (text) return oneLine(text, 400);
  }
  return "";
}

function latestFailure(messages) {
  let active = null;
  let sawTool = false;
  for (const message of messages ?? []) {
    for (const part of message?.parts ?? []) {
      if (part?.type !== "tool") continue;
      const output = outputOf(part);
      if (!output) continue;
      sawTool = true;
      const failure = isCommandTool(part) ? detectFailure(output) : null;
      if (failure) {
        active = { ...failure, callID: part.callID };
      } else if (
        isCommandTool(part) &&
        SUCCESS.test(output) &&
        /(test|pytest|npm|passed|failed|error|build)/i.test(output)
      ) {
        active = null;
      }
    }
  }
  return { active, sawTool };
}

/** Deterministic state extraction; no model call, no inference beyond regexes. */
export function extractState(messages, { failure = null } = {}) {
  const latest = latestFailure(messages);
  const active = latest.active ?? (latest.sawTool ? null : failure);
  const goal = oneLine(firstUserText(messages), 500);
  const constraints = constraintsFrom(messages);
  const files = filesFrom(messages);
  const commands = commandsFrom(messages);
  const handles = handlesFrom(messages);
  const note = lastAssistantNote(messages);
  const lines = [
    "[SLICE-X STATE — not a user request; current task state follows]",
    `GOAL: ${goal || "(not set)"}`,
  ];
  if (constraints.length) lines.push(`CONSTRAINTS:\n${constraints.map((c) => `- ${c}`).join("\n")}`);
  if (files.length) lines.push(`FILES:\n${files.map((f) => `- ${f}`).join("\n")}`);
  if (commands.length) lines.push(`COMMANDS:\n${commands.map((c) => `- ${c}`).join("\n")}`);
  if (handles.length) lines.push(`HANDLES (full output on demand):\n${handles.map((h) => `- ${h}`).join("\n")}`);
  const base = lines.join("\n");
  const text = [base, active ? `ACTIVE FAILURE (call ${active.callID ?? "?"}):\n${active.text}` : "", note ? `LAST NOTE: ${note}` : ""]
    .filter(Boolean)
    .join("\n");
  return { text, base, note, failure: active };
}

/**
 * One line for a block of messages that has fallen out of the recent tail.
 * Epochs are committed only at a budget boundary, so the prefix stays stable
 * between boundaries and the provider cache is not rewritten every turn.
 */
export function summarizeEpoch(messages, index = 1) {
  const counts = {};
  const files = new Set();
  const commands = [];
  let failures = 0;
  let user = 0;
  let assistant = 0;
  for (const message of messages ?? []) {
    const role = message?.info?.role;
    if (role === "user") user += 1;
    if (role === "assistant") assistant += 1;
    for (const part of message?.parts ?? []) {
      if (part?.type !== "tool") continue;
      counts[part.tool] = (counts[part.tool] ?? 0) + 1;
      const file = fileOf(inputOf(part));
      if (file) files.add(file);
      if (part.tool === "bash") commands.push(oneLine(inputOf(part).command ?? "", 60));
      if (isCommandTool(part) && detectFailure(outputOf(part))) failures += 1;
    }
  }
  const tools = Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([tool, count]) => `${tool} ${count}`)
    .join(", ");
  const bits = [
    `EPOCH ${index} (${(messages ?? []).length} msgs; ${user} user, ${assistant} assistant)`,
    tools ? `tools: ${tools}` : null,
    files.size ? `files: ${[...files].slice(-6).join(", ")}` : null,
    commands.length ? `commands: ${[...new Set(commands)].slice(-4).join(" | ")}` : null,
    failures ? `failures: ${failures}` : null,
  ].filter(Boolean);
  return clip(bits.join("; "), 400);
}

function fitEpochs(epochs, maxTokens) {
  const kept = [...(epochs ?? [])];
  const header = "[SLICE-X HISTORY — older turns summarized; not a request]";
  const render = () => (kept.length ? `${header}\n${kept.join("\n")}` : "");
  while (estimateTokens(render()) > maxTokens && kept.length > 1) {
    kept.shift();
    kept[0] = "EPOCH 0: earlier epochs merged";
  }
  let text = render();
  if (text && estimateTokens(text) > maxTokens) {
    text = previewText(text, maxTokens, { headRatio: 0.2 });
  }
  return { epochs: kept, text };
}

function gapMessage(turn, count, baseInfo = {}) {
  return {
    info: { ...baseInfo, id: `msg_slicex_gap_${turn}`, role: "user", synthetic: true },
    parts: [
      {
        id: `prt_slicex_gap_${turn}`,
        type: "text",
        synthetic: true,
        text: `[SLICE-X: ${count} older messages compacted between the task and the current step; see STATE and HISTORY above.]`,
      },
    ],
  };
}

function syntheticMessage(turn, kind, text, baseInfo = {}) {
  return {
    info: { ...baseInfo, id: `msg_slicex_${kind}_${turn}`, role: "user", synthetic: true },
    parts: [{ id: `prt_slicex_${kind}_${turn}`, type: "text", synthetic: true, text }],
  };
}

function renderTool(part, { digestTokens, duplicate, duplicateOf }) {
  const output = outputOf(part);
  if (duplicate && duplicateOf) {
    return {
      ...part,
      state: {
        ...(part.state ?? {}),
        output: `[same as call ${duplicateOf.callID} (${duplicateOf.tool}); output unchanged, hash ${stableHash(output)}]`,
      },
    };
  }
  const digest = digestOutput(output, digestTokens, {
    handle: handleOf(part),
    label: part.tool ?? "tool",
  });
  if (!digest.compacted) return part;
  return { ...part, state: { ...(part.state ?? {}), output: digest.text } };
}

function renderMessage(message, index, {
  turn,
  verbatim,
  digestTokens,
  recentToolTokens,
  lastToolCallID,
  textTokens,
  reasoningTokens,
  duplicates,
}) {
  const parts = [];
  let compacted = 0;
  for (const part of message?.parts ?? []) {
    if (!part || typeof part !== "object") continue;
    if (["step-start", "step-finish", "snapshot", "patch", "step_start", "step_finish"].includes(part.type)) {
      continue;
    }
    if (part.type === "reasoning") {
      if (verbatim && estimateTokens(part.text ?? "") <= reasoningTokens) {
        parts.push(part);
      } else {
        compacted += 1;
      }
      continue;
    }
    if (part.type === "text") {
      const tokens = estimateTokens(part.text ?? "");
      if (verbatim || tokens <= textTokens) {
        parts.push(part);
      } else {
        const digest = digestOutput(part.text ?? "", textTokens, {
          handle: `message:${message?.info?.id ?? index}`,
          label: "text",
        });
        parts.push({ ...part, text: digest.text });
        compacted += 1;
      }
      continue;
    }
    if (part.type === "tool") {
      const output = outputOf(part);
      const isPending = ["pending", "running"].includes(part?.state?.status);
      if (isPending) {
        parts.push(part);
        continue;
      }
      const key = `${part.tool}:${JSON.stringify(inputOf(part))}:${stableHash(output)}`;
      const earlier = duplicates.get(key);
      if (earlier && earlier.callID !== part.callID) {
        parts.push(renderTool(part, { digestTokens, duplicate: true, duplicateOf: earlier }));
        compacted += 1;
        continue;
      }
      duplicates.set(key, { callID: part.callID, tool: part.tool });
      const limit = part.callID === lastToolCallID ? recentToolTokens : digestTokens;
      const next = renderTool(part, { digestTokens: limit });
      if (next !== part) compacted += 1;
      parts.push(next);
      continue;
    }
    if (part.type === "file") {
      parts.push({
        id: part.id,
        type: "text",
        synthetic: true,
        text: `[file ${part.filename ?? part.mime ?? "attachment"} omitted from history; re-open if needed]`,
      });
      compacted += 1;
      continue;
    }
    if (part.type === "agent") {
      parts.push({ id: part.id, type: "text", synthetic: true, text: `[agent ${part.name ?? "agent"}]` });
      continue;
    }
  }
  return { message: { info: message.info, parts }, compacted, empty: parts.length === 0 };
}

function buildView({ messages, turn, tailStart, currentUserIndex, history, stateText, options, digestTokens, duplicates }) {
  const view = [];
  const baseInfo = messages[tailStart]?.info ?? messages[0]?.info ?? {};
  let lastToolCallID = null;
  for (let i = messages.length - 1; i >= 0 && !lastToolCallID; i -= 1) {
    for (let j = (messages[i]?.parts ?? []).length - 1; j >= 0; j -= 1) {
      const part = messages[i].parts[j];
      if (part?.type === "tool") {
        lastToolCallID = part.callID;
        break;
      }
    }
  }
  if (history.text) view.push(syntheticMessage(turn, "history", history.text, baseInfo));
  if (stateText) view.push(syntheticMessage(turn, "state", stateText, baseInfo));
  let compacted = 0;
  let dropped = 0;
  if (currentUserIndex >= 0 && currentUserIndex < tailStart) {
    const current = renderMessage(messages[currentUserIndex], currentUserIndex, {
      turn,
      verbatim: true,
      digestTokens,
      recentToolTokens: options.recentToolTokens,
      lastToolCallID,
      textTokens: options.textTokens,
      reasoningTokens: options.reasoningTokens,
      duplicates,
    });
    if (!current.empty) view.push(current.message);
    const gap = tailStart - currentUserIndex - 1;
    if (gap > 0) view.push(gapMessage(turn, gap, baseInfo));
  }
  for (let i = tailStart; i < messages.length; i += 1) {
    const verbatim = i >= messages.length - options.recentMessages;
    const rendered = renderMessage(messages[i], i, {
      turn,
      verbatim,
      digestTokens,
      recentToolTokens: options.recentToolTokens,
      lastToolCallID,
      textTokens: options.textTokens,
      reasoningTokens: options.reasoningTokens,
      duplicates,
    });
    compacted += rendered.compacted;
    if (rendered.empty) {
      dropped += 1;
      continue;
    }
    view.push(rendered.message);
  }
  return { view, compacted, dropped };
}

function fitHistory(epoch, entries, maxTokens) {
  let head = epoch;
  let kept = [...entries];
  const header = "[SLICE-X HISTORY — older turns summarized; not a request]";
  const body = () => [head, ...kept.map((entry) => entry.line)].filter(Boolean).join("\n");
  while (estimateTokens(`${header}\n${body()}`) > maxTokens && kept.length > 4) {
    const drop = Math.max(1, Math.floor(kept.length / 2));
    const removed = kept.splice(0, drop);
    head = `EPOCH: ${removed.length}${head ? " more" : ""} older messages compacted`;
  }
  if (!body()) return { epoch: head, entries: kept, text: "" };
  let text = `${header}\n${body()}`;
  if (estimateTokens(text) > maxTokens) {
    text = previewText(text, maxTokens, { headRatio: 0.15 });
  }
  return { epoch: head, entries: kept, text };
}

/**
 * Build the request-local view. Pure: it does not mutate messages or state.
 *
 * @returns {{messages: object[], history: object[], manifest: object}}
 */
export function planTurnView({
  messages,
  budgetTokens = TURN_BUDGET_DEFAULTS.tokens,
  systemTokens = TURN_BUDGET_DEFAULTS.systemTokens,
  toolTokens = TURN_BUDGET_DEFAULTS.toolTokens,
  systemHash = "",
  turn = 1,
  state = {},
  options = {},
} = {}) {
  const opt = { ...TURN_BUDGET_DEFAULTS, ...options };
  const list = Array.isArray(messages) ? messages : [];
  const budget = Math.max(0, finite(budgetTokens, opt.tokens));
  const beforeTokens = estimateMessages(list, opt) + systemTokens + toolTokens;
  const fromTranscript = lastStepTokens(list);
  const observed = fromTranscript > 0 ? fromTranscript : finite(state.previousObservedTokens, 0);

  let penalty = Math.max(0, finite(state.penalty, 0));
  let lowTurns = Math.max(0, finite(state.lowTurns, 0));
  if (observed > budget) {
    penalty = Math.max(penalty, Math.ceil(((observed - budget) * 11) / 10));
    lowTurns = 0;
  } else if (observed > 0 && observed <= budget * 0.8) {
    lowTurns += 1;
    if (lowTurns >= 2 && penalty > 0) penalty = Math.max(0, Math.floor(penalty * 0.9));
  } else if (observed > 0) {
    lowTurns = 0;
  }

  const effectiveBudget = Math.max(0, budget - penalty);
  const messageBudget = Math.max(
    0,
    Math.floor(effectiveBudget * opt.safetyRatio) - systemTokens - toolTokens,
  );
  const infeasible = messageBudget < opt.minMessageBudget;

  let lastUserIndex = -1;
  for (let i = list.length - 1; i >= 0; i -= 1) {
    if (list[i]?.info?.role === "user") {
      lastUserIndex = i;
      break;
    }
  }
  const tailStart = Math.max(0, Math.min(list.length, list.length - opt.recentMessages));
  let epochs = Array.isArray(state.epochs) ? [...state.epochs] : [];
  let covered = Math.max(0, Math.min(finite(state.historyCovered, 0), tailStart));
  let boundary = false;
  let historyFit = fitEpochs(epochs, opt.historyTokens);

  const extracted = extractState(list, { failure: state.failure ?? null });
  let stateFailure = extracted.failure;
  const failureBudget = Math.min(opt.failureTokens, Math.floor(opt.stateTokens * 0.65));
  const stateTextOf = () => {
    if (!stateFailure) {
      return previewText(
        [extracted.base, extracted.note ? `LAST NOTE: ${extracted.note}` : ""].filter(Boolean).join("\n"),
        opt.stateTokens,
        { headRatio: 0.5 },
      );
    }
    const base = previewText(
      extracted.base,
      Math.max(180, opt.stateTokens - failureBudget - 100),
      { headRatio: 0.6 },
    );
    return [
      base,
      `ACTIVE FAILURE (call ${stateFailure.callID ?? "?"}):\n${stateFailure.text}`,
      extracted.note ? `LAST NOTE: ${extracted.note}` : "",
    ]
      .filter(Boolean)
      .join("\n");
  };
  let stateText = stateTextOf();

  const make = (digestTokens, fit) => {
    const duplicates = new Map();
    const history = { text: fit.text };
    const built = buildView({
      messages: list,
      turn,
      tailStart,
      currentUserIndex: lastUserIndex,
      history,
      stateText,
      options: opt,
      digestTokens,
      duplicates,
    });
    return { ...built, history, fit };
  };

  let digestTokens = opt.digestTokens;
  let rendered = make(digestTokens, historyFit);
  let afterTokens = estimateMessages(rendered.view, opt);

  // Commit a new epoch only at a boundary. Between boundaries the prefix is
  // byte-stable, so the provider cache covers history + system.
  const pressure = afterTokens > messageBudget * opt.boundarySoftRatio;
  const stale = tailStart - covered >= opt.boundaryEvery;
  if ((pressure || stale) && tailStart > covered) {
    epochs = [...epochs, summarizeEpoch(list.slice(covered, tailStart), epochs.length + 1)];
    covered = tailStart;
    boundary = true;
    historyFit = fitEpochs(epochs, opt.historyTokens);
    rendered = make(digestTokens, historyFit);
    afterTokens = estimateMessages(rendered.view, opt);
  }

  let iterations = 0;
  while (afterTokens > messageBudget && iterations < 5) {
    iterations += 1;
    if (historyFit.epochs.length > 1) {
      const keep = Math.max(1, Math.floor(historyFit.epochs.length / 2));
      historyFit = fitEpochs(
        historyFit.epochs.slice(-keep),
        Math.max(400, Math.floor(opt.historyTokens / 2)),
      );
    } else if (digestTokens > 80) {
      digestTokens = Math.max(80, Math.floor(digestTokens / 2));
    } else if (stateText.split("\n").length > 6) {
      if (stateFailure) {
        const lines = stateText.split("\n");
        const index = lines.findIndex((line) => line.startsWith("ACTIVE FAILURE"));
        stateText =
          index > 2
            ? [lines[0], lines[1], ...lines.slice(index)].join("\n")
            : lines.slice(0, 6).join("\n");
      } else {
        stateText = stateText.split("\n").slice(0, 6).join("\n");
      }
    } else {
      break;
    }
    rendered = make(digestTokens, historyFit);
    afterTokens = estimateMessages(rendered.view, opt);
  }

  const overBudget = afterTokens > messageBudget;
  const prefixHash = stableHash(`${systemHash}\n${rendered.history.text}`);
  const historyState = {
    epochs: historyFit.epochs,
    historyCovered: covered,
    boundaryCount: finite(state.boundaryCount, 0) + (boundary ? 1 : 0),
  };
  const manifest = {
    v: TURN_BUDGET_SCHEMA_VERSION,
    turn,
    beforeTokens,
    afterTokens,
    afterTotalTokens: afterTokens + systemTokens + toolTokens,
    budgetTokens: budget,
    effectiveBudget,
    systemTokens,
    toolTokens,
    messageBudget,
    penalty,
    lowTurns,
    previousObservedTokens: observed,
    infeasible,
    overBudget,
    keptMessages: rendered.view.length,
    syntheticMessages: rendered.view.filter((message) =>
      String(message?.info?.id ?? "").startsWith("msg_slicex_"),
    ).length,
    droppedMessages: Math.max(0, list.length - rendered.view.length),
    compactedParts: rendered.compacted,
    historyLines: historyFit.epochs.length,
    historyCovered: covered,
    boundary,
    pinnedFailure: Boolean(stateFailure),
    prefixHash,
  };

  return {
    messages: rendered.view,
    history: historyState,
    manifest,
    failure: stateFailure,
  };
}

/** Splice the planned view into the request-local array OpenCode passes in. */
export function applyTurnBudget(output, {
  budgetTokens = TURN_BUDGET_DEFAULTS.tokens,
  systemTokens = TURN_BUDGET_DEFAULTS.systemTokens,
  toolTokens = TURN_BUDGET_DEFAULTS.toolTokens,
  systemHash = "",
  turn = 1,
  state = {},
  options = {},
  onMetric = null,
} = {}) {
  const messages = output?.messages;
  if (!Array.isArray(messages) || messages.length === 0) return null;
  const sessionID =
    messages.at(-1)?.info?.sessionID ?? messages[0]?.info?.sessionID ?? "unknown";
  const plan = planTurnView({
    messages,
    budgetTokens,
    systemTokens,
    toolTokens,
    systemHash,
    turn,
    state,
    options,
  });
  output.messages.splice(0, output.messages.length, ...plan.messages);
  const metric = {
    ts: new Date().toISOString(),
    sessionID,
    hook: "messages.transform",
    ...plan.manifest,
  };
  if (typeof onMetric === "function") onMetric(metric);
  return { ...plan, metric };
}

/**
 * Keep the agent prompt and the environment pointer, bound the rest. This is
 * deliberately conservative: an environment line saves more steps than the
 * tokens it costs.
 */
export function applySystemBudget(system, {
  maxTokens = 6000,
  keepMarkers = ENV_MARKERS,
  notice = "[catalog omitted to respect the per-turn budget; list it on demand]",
} = {}) {
  if (!Array.isArray(system) || system.length === 0) {
    return { before: 0, after: 0, kept: 0, dropped: 0, truncatedFirst: false, system };
  }
  const before = system.reduce((sum, text) => sum + estimateTokens(text), 0);
  if (!Number.isFinite(maxTokens) || maxTokens <= 0) {
    return { before, after: before, kept: system.length, dropped: 0, truncatedFirst: false, system };
  }
  const first = system[0] ?? "";
  if (estimateTokens(first) >= maxTokens) {
    const limited = previewText(first, Math.max(1, maxTokens));
    system.splice(0, system.length, limited);
    return {
      before,
      after: estimateTokens(limited),
      kept: 1,
      dropped: system.length - 1,
      truncatedFirst: true,
      system,
    };
  }
  const rest = system.slice(1);
  const pinned = rest.filter((text) => keepMarkers.test(text));
  const others = rest.filter((text) => !keepMarkers.test(text));
  const selected = [first];
  let used = estimateTokens(first);
  let dropped = 0;
  for (const text of pinned) {
    const tokens = estimateTokens(text);
    if (used + tokens <= maxTokens) {
      selected.push(text);
      used += tokens;
    } else {
      const room = maxTokens - used;
      if (room > 200) {
        const clipped = previewText(text, room);
        selected.push(clipped);
        used += estimateTokens(clipped);
      }
      dropped += 1;
    }
  }
  for (const text of others) {
    const tokens = estimateTokens(text);
    if (used + tokens <= maxTokens) {
      selected.push(text);
      used += tokens;
    } else {
      dropped += 1;
    }
  }
  if (dropped > 0 && used + estimateTokens(notice) <= maxTokens) {
    selected.push(notice);
    used += estimateTokens(notice);
  }
  system.splice(0, system.length, ...selected);
  return { before, after: used, kept: selected.length, dropped, truncatedFirst: false, system };
}

export function readTurnBudgetOptions(env = process.env) {
  const number = (name, fallback) => {
    const value = Number(env[name]);
    return Number.isFinite(value) && value >= 0 ? value : fallback;
  };
  return {
    tokens: number("SLICE_X_TURN_BUDGET", 0),
    systemTokens: number("SLICE_X_TURN_BUDGET_SYSTEM", TURN_BUDGET_DEFAULTS.systemTokens),
    toolTokens: number("SLICE_X_TURN_BUDGET_TOOLS", TURN_BUDGET_DEFAULTS.toolTokens),
    outputTokens: number("SLICE_X_TURN_BUDGET_OUTPUT", TURN_BUDGET_DEFAULTS.outputTokens),
  };
}

export function createTurnBudgetState() {
  return {
    turn: 0,
    epochs: [],
    historyCovered: 0,
    boundaryCount: 0,
    failure: null,
    previousObservedTokens: 0,
    penalty: 0,
    lowTurns: 0,
    prefixHash: null,
  };
}
