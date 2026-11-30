import { deepClone, estimateTokens, truncateToTokens } from "./tokens.js";

const CONSTRAINT = /\b(must|never|only|do not|don't|cannot|required)\b/i;

function emptyState() {
  return {
    goal: "",
    constraints: [],
    acceptance: [],
    decisions: [],
    open: [],
    openErrors: [],
    plan: [],
    lastObservation: "",
    nextAction: "Start the task",
    artifacts: [],
  };
}

/**
 * L1 task state. Bounded, derived only from trusted sources, and spilled to L2
 * instead of dropping protected fields.
 */
export class StateStore {
  constructor({ maxTokens = 4000, spillAt = 3500, maxInlineDecisions = 4 } = {}) {
    this.maxTokens = maxTokens;
    this.spillAt = spillAt;
    this.maxInlineDecisions = maxInlineDecisions;
    this.state = emptyState();
    this.constraintSeq = 0;
    this.spillSeq = 0;
  }

  init({ goal, acceptance = [] } = {}) {
    this.state = emptyState();
    this.state.goal = goal ?? "";
    this.state.acceptance = [...new Set(acceptance.filter(Boolean))];
    this.state.nextAction = "Start the task";
    return this;
  }

  get() {
    return this.state;
  }

  snapshot() {
    return deepClone(this.state);
  }

  patch(partial) {
    for (const [key, value] of Object.entries(partial)) {
      if (value !== undefined) this.state[key] = value;
    }
    return this;
  }

  tokenCount() {
    return estimateTokens(JSON.stringify(this.state));
  }

  observe(event) {
    if (!event) return;
    const trusted = event.trust === "user" || event.trust === "system" || event.provenance === "user";
    if (event.type === "user_turn" && trusted) {
      this.#readUserText(event.text ?? "", event.seq);
      return;
    }
    if (event.type === "decision") {
      this.state.decisions.push({
        id: event.id ?? `d${this.state.decisions.length + 1}`,
        what: event.text ?? "",
        why: "recorded in the ledger",
        evidence: event.evidence ?? [],
      });
      return;
    }
    if (event.type === "error") {
      if (event.resolved) {
        if (event.resolvesSeq) {
          this.state.openErrors = this.state.openErrors.filter((e) => e.seq !== event.resolvesSeq);
        } else {
          this.state.openErrors = this.state.openErrors.filter((e) => e.text !== event.text);
        }
      } else {
        this.state.openErrors.push({
          id: event.id ?? `E${event.seq}`,
          seq: event.seq,
          text: event.text ?? "",
        });
      }
      return;
    }
    if (event.type === "artifact" && event.path) {
      if (!this.state.artifacts.includes(event.path)) this.state.artifacts.push(event.path);
    }
  }

  #readUserText(text, seq) {
    const lines = text.split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      if (/^goal\s*:/i.test(line)) {
        this.state.goal = line.replace(/^goal\s*:/i, "").trim();
        continue;
      }
      const acceptance = line.match(/^(?:acceptance|done when|success)\s*:\s*(.+)$/i);
      if (acceptance) {
        const value = acceptance[1].trim();
        if (value && !this.state.acceptance.includes(value)) this.state.acceptance.push(value);
        continue;
      }
      const bullet = line.replace(/^[-*]\s*/, "");
      if (CONSTRAINT.test(bullet) && !this.state.constraints.some((c) => c.text === bullet)) {
        this.constraintSeq += 1;
        this.state.constraints.push({ id: `c${this.constraintSeq}`, text: bullet, source: seq });
      }
    }
    if (!this.state.goal && lines.length) {
      this.state.goal = lines[0].slice(0, 500);
    }
    if (!this.state.acceptance.length && /acceptance|done when/i.test(text)) {
      // A one-line request may carry acceptance without a newline.
      const match = text.match(/(?:acceptance|done when)\s*:\s*([^.]*)/i);
      if (match?.[1]?.trim()) this.state.acceptance.push(match[1].trim());
    }
  }

  toText() {
    const s = this.state;
    const lines = [
      `GOAL: ${s.goal || "(not set)"}`,
      `CONSTRAINTS: ${s.constraints.map((c) => c.text).join("; ") || "(none)"}`,
      `ACCEPTANCE: ${s.acceptance.join("; ") || "(none)"}`,
      `PLAN: ${s.plan.join("; ") || "(none)"}`,
      `NEXT: ${s.nextAction || "(none)"}`,
    ];
    if (s.openErrors.length) lines.push(`OPEN ERRORS: ${s.openErrors.map((e) => e.text).join("; ")}`);
    if (s.decisions.length) {
      lines.push(
        `DECISIONS: ${s.decisions.map((d) => `${d.id}: ${d.what}`).join("; ")}`,
      );
    }
    if (s.decisionsHandle) lines.push(`DECISIONS HANDLE: ${s.decisionsHandle}`);
    if (s.artifactsHandle) lines.push(`ARTIFACTS HANDLE: ${s.artifactsHandle}`);
    if (s.artifacts.length) lines.push(`ARTIFACTS: ${s.artifacts.join("; ")}`);
    return lines.join("\n");
  }

  spill() {
    if (this.tokenCount() <= this.spillAt) {
      return { handle: this.state.decisionsHandle ?? null, spilled: 0, tokens: this.tokenCount() };
    }
    const total = this.state.decisions.length;
    const keep = Math.min(this.maxInlineDecisions, total);
    this.state.decisions = this.state.decisions.slice(total - keep);
    const spilled = total - this.state.decisions.length;
    if (spilled > 0 || !this.state.decisionsHandle) {
      this.spillSeq += 1;
      this.state.decisionsHandle = `L2:state:${this.spillSeq}`;
    }
    let guard = 0;
    while (this.tokenCount() > this.maxTokens && guard < 20) {
      guard += 1;
      if (this.state.decisions.length) this.state.decisions.pop();
      else if (this.state.plan.length) this.state.plan.pop();
      else if (this.state.lastObservation) {
        this.state.lastObservation = truncateToTokens(this.state.lastObservation, 40);
      } else if (this.state.artifacts.length > 1) {
        this.state.artifacts.pop();
      } else break;
    }
    return { handle: this.state.decisionsHandle, spilled, tokens: this.tokenCount() };
  }
}
