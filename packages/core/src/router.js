import { estimateTokens } from "./tokens.js";

/**
 * A pointer router for AGENTS.md, rules, and skills. render() emits only the
 * pointer table; bodies are loaded by id after a match.
 */
export class ContextRouter {
  constructor({ maxTokens = 2000 } = {}) {
    this.maxTokens = maxTokens;
    this.entries = new Map();
  }

  add({ id, trigger, path, summary = "", body = "" }) {
    if (!id) throw new Error("router entry id is required");
    if (this.entries.has(id)) throw new Error(`duplicate router entry: ${id}`);
    const triggers = Array.isArray(trigger) ? trigger : [trigger];
    this.entries.set(id, { id, triggers, path, summary, body });
  }

  render() {
    const lines = [...this.entries.values()].map(
      (entry) => `- ${entry.id} | ${entry.triggers.join(", ")} | ${entry.path} | ${entry.summary}`,
    );
    const text = lines.join("\n");
    const tokens = estimateTokens(text);
    if (tokens > this.maxTokens) {
      throw new Error(`router budget ${tokens} > ${this.maxTokens}`);
    }
    return { text, tokens, entries: [...this.entries.keys()] };
  }

  match(request) {
    const haystack = String(request ?? "").toLowerCase();
    const scored = [];
    for (const entry of this.entries.values()) {
      let score = 0;
      for (const trigger of entry.triggers) {
        const needle = String(trigger).toLowerCase().trim();
        if (needle && haystack.includes(needle)) score += needle.includes(" ") ? 2 : 1;
      }
      if (score > 0) scored.push({ entry, score });
    }
    scored.sort((a, b) => b.score - a.score || a.entry.id.localeCompare(b.entry.id));
    return scored.map(({ entry }) => ({ ...entry }));
  }

  load(id) {
    const entry = this.entries.get(id);
    return entry ? entry.body : null;
  }

  size() {
    return this.entries.size;
  }
}
