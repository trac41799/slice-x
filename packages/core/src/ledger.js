import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { estimateTokens } from "./tokens.js";

function freezeEvent(event) {
  if (event.args && typeof event.args === "object") Object.freeze(event.args);
  if (event.evidence) Object.freeze(event.evidence);
  if (event.range) Object.freeze(event.range);
  return Object.freeze(event);
}

/**
 * Append-only event log. SQLite is a production option; the JSONL form is the
 * dependency-free reference and is the default for the pilot.
 */
export class Ledger {
  constructor({ path = null, clock = () => new Date() } = {}) {
    this.path = path;
    this.clock = clock;
    this.events = [];
    if (path && existsSync(path)) {
      for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
        if (line.trim()) this.events.push(freezeEvent(JSON.parse(line)));
      }
    }
  }

  static load(path) {
    return new Ledger({ path });
  }

  append(input) {
    const seq = this.lastSeq() + 1;
    const tokens =
      Number.isFinite(input.tokens) && input.tokens >= 0
        ? input.tokens
        : estimateTokens(input.text ?? input.preview ?? input.thinking ?? "");
    const event = freezeEvent({
      ...input,
      seq,
      ts: input.ts ?? this.clock().toISOString(),
      tokens,
    });
    this.events.push(event);
    if (this.path) {
      mkdirSync(dirname(this.path), { recursive: true });
      appendFileSync(this.path, JSON.stringify(event) + "\n");
    }
    return event;
  }

  slice({ from = 1, to = Number.MAX_SAFE_INTEGER, types = null, limit = null } = {}) {
    let out = this.events.filter(
      (e) => e.seq >= from && e.seq <= to && (!types || types.includes(e.type)),
    );
    if (limit !== null) out = out.slice(0, limit);
    return out;
  }

  query(text, k = 5) {
    const needle = String(text ?? "").toLowerCase().trim();
    if (!needle) return [];
    const words = needle.split(/\s+/).filter((w) => w.length >= 3);
    const scored = [];
    for (const event of this.events) {
      const haystack = `${event.text ?? ""} ${event.preview ?? ""} ${event.thinking ?? ""}`.toLowerCase();
      if (!haystack) continue;
      let score = 0;
      if (haystack.includes(needle)) score += 10;
      for (const word of words) if (haystack.includes(word)) score += 2;
      if (score > 0) scored.push({ event, score });
    }
    scored.sort((a, b) => b.score - a.score || b.event.seq - a.event.seq);
    return scored.slice(0, k).map((x) => x.event);
  }

  get(seq) {
    return this.events.find((e) => e.seq === seq);
  }

  lastSeq() {
    return this.events.length ? this.events[this.events.length - 1].seq : 0;
  }

  all() {
    return [...this.events];
  }

  persist() {
    if (!this.path) return;
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, this.events.map((e) => JSON.stringify(e)).join("\n") + "\n");
  }
}
