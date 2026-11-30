import { estimateTokens, truncateToTokens } from "./tokens.js";

function oneLine(text, maxChars = 240) {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  return clean.length > maxChars ? clean.slice(0, maxChars - 1) + "…" : clean;
}

/**
 * L2/L3 representations. A checkpoint is a bounded view over a ledger range.
 * It never reads another checkpoint, so summaries cannot compound.
 */
export class Layers {
  constructor(ledger, { maxTokens = 8000, l3MaxTokens = 4000 } = {}) {
    this.ledger = ledger;
    this.maxTokens = maxTokens;
    this.l3MaxTokens = l3MaxTokens;
    this.checkpoints = [];
    this.counter = 0;
  }

  checkpoint(range, { stateSnapshot = null, id = null } = {}) {
    const [from, to] = range;
    const events = this.ledger.slice({ from, to }).filter((e) => e.type !== "checkpoint");
    const userTurns = events.filter((e) => e.type === "user_turn");
    const errors = events.filter((e) => e.type === "error" && !e.resolved);
    const decisions = events.filter((e) => e.type === "decision");
    const artifacts = events.filter((e) => e.type === "artifact");
    const tools = events.filter((e) => e.type === "tool_result");
    const calls = events.filter((e) => e.type === "tool_call");

    const lines = [`CHECKPOINT ${from}-${to}`];
    if (userTurns.length) {
      lines.push("USER:");
      for (const event of userTurns.slice(-8)) lines.push(`- ${oneLine(event.text, 400)}`);
    }
    if (calls.length) {
      const files = calls
        .map((event) => event.args?.filePath ?? event.args?.path ?? null)
        .filter(Boolean)
        .slice(-12);
      if (files.length) lines.push(`FILES TOUCHED: ${[...new Set(files)].join(", ")}`);
    }
    if (tools.length) {
      lines.push("TOOL EVIDENCE:");
      for (const event of tools.slice(-6)) {
        lines.push(`- ${event.tool ?? "tool"} ${event.handle ?? ""}: ${oneLine(event.preview, 320)}`);
      }
    }
    if (decisions.length) {
      lines.push("DECISIONS:");
      for (const event of decisions.slice(-8)) lines.push(`- ${oneLine(event.text, 300)}`);
    }
    if (errors.length) {
      lines.push("OPEN ERRORS:");
      for (const event of errors.slice(-6)) lines.push(`- ${oneLine(event.text, 300)}`);
    }
    if (artifacts.length) {
      lines.push("ARTIFACTS:");
      for (const event of artifacts.slice(-8)) lines.push(`- ${event.path} (${event.bytes ?? 0} bytes)`);
    }
    if (tools.length) {
      lines.push(`TOOL RESULTS: ${tools.length} (full bytes retained in L0/L4)`);
    }
    const handles = tools.map((e) => e.handle).filter(Boolean);
    const summary = truncateToTokens(lines.join("\n"), this.maxTokens);
    this.counter += 1;
    const checkpoint = {
      id: id ?? `ckpt-${this.counter}`,
      range: [from, to],
      summary,
      tokens: estimateTokens(summary),
      stateSnapshot,
      artifactHandles: handles.slice(0, 32),
      openLoops: errors.map((e) => oneLine(e.text, 200)),
      createdAt: new Date().toISOString(),
    };
    this.checkpoints.push(checkpoint);
    return checkpoint;
  }

  latest() {
    return this.checkpoints.length ? this.checkpoints[this.checkpoints.length - 1] : null;
  }

  get(id) {
    return this.checkpoints.find((c) => c.id === id) ?? null;
  }

  build(level, from = []) {
    const selected = from.length
      ? from.map((id) => this.get(id)).filter(Boolean)
      : this.latest()
        ? [this.latest()]
        : [];
    const text = selected.map((c) => c.summary).join("\n\n");
    const max = level === "L3" ? this.l3MaxTokens : this.maxTokens;
    const bounded = truncateToTokens(text, max);
    return { level, text: bounded, tokens: estimateTokens(bounded), sources: selected.map((c) => c.id) };
  }

  index(level = "L3") {
    return this.checkpoints.map((c) => ({
      id: c.id,
      level,
      range: c.range,
      tokens: c.tokens,
      createdAt: c.createdAt,
    }));
  }
}
