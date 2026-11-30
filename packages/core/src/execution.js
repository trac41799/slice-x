import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { estimateTokens, truncateToTokens } from "./tokens.js";

/**
 * The execution boundary: one token budget across output, logs, and full
 * searches. Oversized bytes go to an artifact; only a handle and preview cross.
 */
export class ExecutionEnvelope {
  constructor({ maxTokens = 4000, artifactDir = ".slicex/artifacts" } = {}) {
    this.maxTokens = maxTokens;
    this.artifactDir = artifactDir;
  }

  reduce({ output = "", logs = "", tool = "tool", call = 1 }) {
    const raw = logs ? `${output}\n[logs]\n${logs}` : output;
    const bytes = Buffer.byteLength(raw, "utf8");
    const tokens = estimateTokens(raw);
    if (tokens <= this.maxTokens) {
      return { inline: raw, handle: null, artifactPath: null, tokens, bytes, truncated: false };
    }
    const handle = `L4:${tool}:${call}`;
    mkdirSync(this.artifactDir, { recursive: true });
    const artifactPath = join(this.artifactDir, `${tool}-${call}.txt`);
    writeFileSync(artifactPath, raw);
    const header = `[${handle}] ${tool} result reduced: ${tokens} tokens, ${bytes} bytes\n`;
    const budget = Math.max(0, this.maxTokens - estimateTokens(header));
    const inline = header + truncateToTokens(raw, budget);
    return { inline, handle, artifactPath, tokens, bytes, truncated: true };
  }

  read(artifactPath) {
    return readFileSync(artifactPath, "utf8");
  }
}
