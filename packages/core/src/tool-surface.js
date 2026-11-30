import { estimateTokens } from "./tokens.js";

/**
 * The model-facing tool surface. Only the pointer index is rendered into the
 * prompt; full schemas are returned by select() and never by index().
 */
export class ToolSurface {
  constructor({ maxIndexTokens = 1000, maxEntries = 16 } = {}) {
    this.maxIndexTokens = maxIndexTokens;
    this.maxEntries = maxEntries;
    this.tools = new Map();
  }

  register({ name, summary, schema = {}, handler = null }) {
    if (!name || typeof name !== "string") throw new Error("tool name is required");
    if (!summary || typeof summary !== "string") throw new Error(`tool ${name}: summary is required`);
    if (this.tools.has(name)) throw new Error(`duplicate tool: ${name}`);
    if (this.tools.size >= this.maxEntries) {
      throw new Error(`tool surface maxEntries ${this.maxEntries} exceeded`);
    }
    this.tools.set(name, { name, summary: summary.replace(/\s+/g, " ").trim(), schema, handler });
  }

  names() {
    return [...this.tools.keys()];
  }

  index() {
    const entries = [...this.tools.values()].map(({ name, summary }) => ({ name, summary }));
    const text = entries.map((entry) => `- ${entry.name}: ${entry.summary}`).join("\n");
    const tokens = estimateTokens(text);
    if (tokens > this.maxIndexTokens) {
      throw new Error(`tool index budget ${tokens} > ${this.maxIndexTokens}`);
    }
    return { text, tokens, entries };
  }

  select(name) {
    const tool = this.tools.get(name);
    return tool ? { ...tool } : null;
  }
}
