import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  DEFAULT_POLICY,
  estimateTokens,
  truncateToTokens,
} from "@slice-x/core";
import { SliceXRuntime } from "@slice-x/runtime";

function partsText(parts = []) {
  return parts
    .map((part) => {
      if (part.type === "text" || part.type === "reasoning") return part.text ?? "";
      if (part.type === "tool" && part.state?.output) return part.state.output;
      return "";
    })
    .filter(Boolean)
    .join("\n");
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export function createSession({
  policy = DEFAULT_POLICY,
  model = "unknown",
  windowTokens = 0,
  dataDir = null,
  directory = ".",
} = {}) {
  const resolvedDir = dataDir ?? join(directory, ".slicex");
  mkdirSync(resolvedDir, { recursive: true });
  return {
    policy,
    model,
    windowTokens,
    dataDir: resolvedDir,
    directory,
    runtime: new SliceXRuntime({ policy, model, windowTokens }),
    seen: new Set(),
    turn: 0,
    baselineTokens: 0,
    lastInjectedCheckpoint: null,
    lastPlan: null,
  };
}

function ingest(session, messages) {
  let call = 0;
  for (const message of messages) {
    const role = message.info?.role;
    for (const part of message.parts ?? []) {
      if (!part?.id || session.seen.has(part.id)) continue;
      session.seen.add(part.id);
      call += 1;
      if (part.type === "text") {
        session.runtime.observe({
          type: role === "user" ? "user_turn" : "model_turn",
          text: part.text ?? "",
          provenance: role ?? "unknown",
          trust: role === "user" ? "user" : "system",
        });
      } else if (part.type === "reasoning") {
        session.runtime.observe({
          type: "model_turn",
          thinking: part.text ?? "",
          provenance: "assistant",
          trust: "system",
        });
      } else if (part.type === "tool") {
        const output = part.state?.output ?? "";
        session.runtime.observe({
          type: "tool_result",
          call,
          tool: part.tool ?? "tool",
          preview: truncateToTokens(output, 500),
          handle: `L4:opencode:${part.callID ?? call}`,
          provenance: "tool",
          trust: "untrusted_data",
          tokens: estimateTokens(output),
        });
      } else if (part.type === "file" && part.filename) {
        session.runtime.observe({
          type: "artifact",
          path: part.filename,
          bytes: part.url?.length ?? 0,
          mediaType: part.mime ?? "application/octet-stream",
          provenance: "user",
          trust: "untrusted_data",
        });
      }
    }
  }
}

function writeJsonl(dir, name, value) {
  try {
    appendFileSync(join(dir, name), JSON.stringify(value) + "\n");
  } catch {
    // A metric write must never break the turn.
  }
}

function messageItem(message, index, total, session, lastUserId) {
  const tokens = Math.max(1, estimateTokens(partsText(message.parts)));
  const keep = session.policy.truncation.keepRecentMessages;
  const recent = index >= total - keep || message.info?.id === lastUserId;
  return {
    id: `msg:${message.info?.id ?? index}`,
    bucket: recent ? "recent" : "jit",
    kind: "old_turn",
    tokens,
    order: index,
    protected: message.info?.id === lastUserId,
    reason: recent ? "recent-verbatim" : "older-turn",
    content: partsText(message.parts),
  };
}

function truncateOldParts(message, policy, keepIndex) {
  if (keepIndex) return message;
  const copy = clone(message);
  for (const part of copy.parts ?? []) {
    if (part.type === "tool" && part.state?.output) {
      const maxChars = policy.truncation.toolOutputChars;
      if (part.state.output.length > maxChars) {
        part.state.output =
          part.state.output.slice(0, maxChars) +
          `\n[truncated by slice-x; full output is in .slicex/ledger.jsonl]`;
      }
    } else if (part.type === "text" && (part.text?.length ?? 0) > policy.truncation.textChars) {
      part.text = part.text.slice(0, policy.truncation.textChars) + "\n[truncated by slice-x]";
    }
  }
  return copy;
}

function stateMessage(session, plan, anchor) {
  const checkpoint = plan.checkpoint;
  const lines = [
    "[SLICE-X CONTEXT NOTE — not a user request; do not reply to this note]",
    session.runtime.state.toText(),
  ];
  if (checkpoint && checkpoint.id !== session.lastInjectedCheckpoint) {
    lines.push("", `ACTIVE CHECKPOINT ${checkpoint.id} (${checkpoint.range[0]}-${checkpoint.range[1]})`, checkpoint.summary);
    session.lastInjectedCheckpoint = checkpoint.id;
  }
  lines.push(
    "",
    "The complete append-only ledger is .slicex/ledger.jsonl if a detail is missing.",
  );
  const text = truncateToTokens(lines.join("\n"), 2000);
  const info = clone(anchor.info);
  info.id = `msg_slicex_${session.turn}`;
  info.time = { created: Date.now() };
  delete info.summary;
  return {
    info,
    parts: [
      {
        id: `prt_slicex_${session.turn}`,
        sessionID: info.sessionID,
        messageID: info.id,
        type: "text",
        text,
        synthetic: true,
      },
    ],
  };
}

/**
 * Applies a SLICE-X view to an OpenCode message list. The ledger receives every
 * part first; only then is the view cut. The current user message is protected.
 */
export function transformMessages(session, messages, { usedTokens = null } = {}) {
  const list = Array.isArray(messages) ? messages : [];
  if (!list.length) return { messages: list, manifest: null, metrics: null, plan: null };
  const cleaned = list.filter((m) => !String(m.info?.id ?? "").startsWith("msg_slicex_"));
  ingest(session, cleaned);
  session.turn += 1;

  const lastAssistant = [...cleaned]
    .reverse()
    .find((m) => m.info?.role === "assistant" && m.info?.tokens);
  const providerTokens = lastAssistant
    ? (lastAssistant.info.tokens.input ?? 0) +
      (lastAssistant.info.tokens.cache?.read ?? 0) +
      (lastAssistant.info.tokens.cache?.write ?? 0)
    : null;
  if (!session.baselineTokens && providerTokens) session.baselineTokens = providerTokens;
  const rawTokens =
    usedTokens ??
    providerTokens ??
    cleaned.reduce((n, m) => n + estimateTokens(partsText(m.parts)), 0);
  const lastUser = [...cleaned].reverse().find((m) => m.info?.role === "user");
  const lastUserId = lastUser?.info?.id ?? null;

  const plan = session.runtime.planTurn({
    turn: session.turn,
    usedTokens: rawTokens,
    baselineTokens: session.baselineTokens,
    atBoundary: true,
  });
  session.lastPlan = plan;

  if (plan.decision.action !== "checkpoint" || !plan.checkpoint) {
    const items = cleaned.map((m, i) => messageItem(m, i, cleaned.length, session, lastUserId));
    items.unshift({
      id: "L1:state",
      bucket: "pinned",
      kind: "state",
      tokens: Math.max(1, session.runtime.state.tokenCount()),
      protected: true,
      reason: "always",
      content: session.runtime.state.toText(),
    });
    const rendered = session.runtime.assembler.render({
      turn: session.turn,
      model: session.model,
      usableTokens: Math.max(1, session.runtime.usable),
      selected: items,
      excluded: [],
      checkpoint: plan.checkpoint?.id ?? null,
    });
    const metrics = {
      ts: new Date().toISOString(),
      turn: session.turn,
      rawTokens,
      providerTokens,
      baselineTokens: session.baselineTokens,
      viewTokens: rawTokens,
      savedTokens: 0,
      occupancyBefore: plan.metrics?.occupancyBefore ?? 0,
      occupancyAfter: plan.metrics?.occupancyBefore ?? 0,
      action: plan.decision.action,
      driver: plan.decision.driver,
      reason: plan.decision.reason,
      checkpoint: plan.checkpoint?.id ?? null,
      messagesBefore: cleaned.length,
      messagesAfter: cleaned.length,
      dropped: 0,
    };
    writeJsonl(session.dataDir, "manifests.jsonl", rendered.manifest);
    writeJsonl(session.dataDir, "metrics.jsonl", metrics);
    return { messages: cleaned, manifest: rendered.manifest, metrics, plan };
  }

  if (!session.windowTokens) {
    const items = cleaned.map((m, i) => messageItem(m, i, cleaned.length, session, lastUserId));
    items.unshift({
      id: "L1:state",
      bucket: "pinned",
      kind: "state",
      tokens: Math.max(1, session.runtime.state.tokenCount()),
      protected: true,
      reason: "always",
      content: session.runtime.state.toText(),
    });
    const rendered = session.runtime.assembler.render({
      turn: session.turn,
      model: session.model,
      usableTokens: Math.max(1, session.runtime.usable),
      selected: items,
      excluded: [],
      checkpoint: plan.checkpoint?.id ?? null,
    });
    const metrics = {
      ts: new Date().toISOString(),
      turn: session.turn,
      rawTokens,
      viewTokens: rawTokens,
      savedTokens: 0,
      action: "keep",
      driver: plan.decision.driver,
      reason: "missing-meter",
      checkpoint: null,
      messagesBefore: cleaned.length,
      messagesAfter: cleaned.length,
    };
    writeJsonl(session.dataDir, "manifests.jsonl", rendered.manifest);
    writeJsonl(session.dataDir, "metrics.jsonl", metrics);
    return { messages: cleaned, manifest: rendered.manifest, metrics, plan };
  }

  const candidates = cleaned.map((m, i) => messageItem(m, i, cleaned.length, session, lastUserId));
  candidates.unshift({
    id: "L1:state",
    bucket: "pinned",
    kind: "state",
    tokens: Math.max(1, session.runtime.state.tokenCount()),
    protected: true,
    reason: "always",
    content: session.runtime.state.toText(),
  });
  if (plan.checkpoint) {
    candidates.push({
      id: `L2:${plan.checkpoint.id}`,
      bucket: "pinned",
      kind: "checkpoint",
      tokens: plan.checkpoint.tokens,
      protected: true,
      reason: "active-checkpoint",
      content: plan.checkpoint.summary,
    });
  }

  const admitted = session.runtime.budget.admit(candidates, {
    usableTokens: session.runtime.usable,
  });
  const selectedIds = new Set(admitted.selected.map((item) => item.id));
  if (lastUserId) selectedIds.add(`msg:${lastUserId}`);

  const keepRecent = session.policy.truncation.keepRecentMessages;
  const keepBudget = Math.min(
    session.policy.compaction.keepRecentCap,
    session.policy.compaction.keepRecentRatio * Math.max(1, session.runtime.usable),
  );
  const keepFlags = new Array(cleaned.length).fill(false);
  let keptTokens = 0;
  for (let i = cleaned.length - 1; i >= 0; i -= 1) {
    const message = cleaned[i];
    const tokens = estimateTokens(partsText(message.parts));
    const withinCount = i >= cleaned.length - keepRecent;
    const isCurrentUser = message.info?.id === lastUserId;
    if (isCurrentUser || i === cleaned.length - 1 || (withinCount && keptTokens + tokens <= keepBudget)) {
      keepFlags[i] = true;
      keptTokens += tokens;
    }
  }
  const kept = cleaned.map((message, index) =>
    truncateOldParts(message, session.policy, keepFlags[index]),
  );
  const truncated = kept.filter((message, index) => {
    return JSON.stringify(message.parts) !== JSON.stringify(cleaned[index].parts);
  }).length;

  const stateView = lastUser ? stateMessage(session, plan, lastUser) : null;
  const view = stateView ? [...kept, stateView] : kept;
  const viewTokens = view.reduce((n, m) => n + estimateTokens(partsText(m.parts)), 0);

  const selectedItems = admitted.selected.filter((item) => !item.id.startsWith("msg:"));
  for (const message of kept) {
    selectedItems.push({
      id: `msg:${message.info?.id}`,
      bucket: "recent",
      kind: "old_turn",
      tokens: Math.max(1, estimateTokens(partsText(message.parts))),
      reason: "selected-view",
      content: "",
    });
  }
  const excludedItems = [];
  const rendered = session.runtime.assembler.render({
    turn: session.turn,
    model: session.model,
    usableTokens: Math.max(1, session.runtime.usable),
    selected: selectedItems,
    excluded: excludedItems,
    checkpoint: plan.checkpoint?.id ?? null,
  });

  const metrics = {
    ts: new Date().toISOString(),
    turn: session.turn,
    rawTokens,
    providerTokens,
    baselineTokens: session.baselineTokens,
    viewTokens,
    savedTokens: Math.max(0, rawTokens - viewTokens),
    occupancyBefore: session.runtime.usable ? rawTokens / session.runtime.usable : 0,
    occupancyAfter: session.runtime.usable ? viewTokens / session.runtime.usable : 0,
    action: plan.decision.action,
    driver: plan.decision.driver,
    reason: plan.decision.reason,
    checkpoint: plan.checkpoint?.id ?? null,
    messagesBefore: cleaned.length,
    messagesAfter: view.length,
    dropped: 0,
    truncated,
  };
  writeJsonl(session.dataDir, "manifests.jsonl", rendered.manifest);
  writeJsonl(session.dataDir, "metrics.jsonl", metrics);
  return { messages: view, manifest: rendered.manifest, metrics, plan };
}
