import { closeSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { estimateTokens, previewText } from "./tokens.js";

const SAFE = /[^A-Za-z0-9_.-]+/g;

function safe(value) {
  return String(value ?? "tool").replace(SAFE, "_");
}

/**
 * The execution boundary: one token budget across output, logs, and full
 * searches. Oversized bytes go to an artifact; only a handle, a path, and a
 * head+tail preview cross.
 */
export class ExecutionEnvelope {
  constructor({ maxTokens = 4000, artifactDir = ".slicex/artifacts" } = {}) {
    this.maxTokens = maxTokens;
    this.artifactDir = artifactDir;
  }

  /** Write the full bytes once and return a stable handle plus a unique path. */
  store({ content, tool = "tool", call = 1, extension = "txt" }) {
    mkdirSync(this.artifactDir, { recursive: true });
    const base = `${safe(tool)}-${safe(call)}`;
    let artifactPath = join(this.artifactDir, `${base}.${extension}`);
    let suffix = 2;
    let fd;
    // `wx` makes the create exclusive, so two processes cannot overwrite each
    // other between the existence check and the write.
    for (;;) {
      try {
        fd = openSync(artifactPath, "wx");
        break;
      } catch (error) {
        if (error?.code !== "EEXIST") throw error;
        artifactPath = join(this.artifactDir, `${base}-${suffix}.${extension}`);
        suffix += 1;
      }
    }
    try {
      writeFileSync(fd, content);
    } finally {
      closeSync(fd);
    }
    return { artifactPath, handle: `L4:${tool}:${call}` };
  }

  reduce({ output = "", logs = "", tool = "tool", call = 1 }) {
    const raw = logs ? `${output}\n[logs]\n${logs}` : output;
    const bytes = Buffer.byteLength(raw, "utf8");
    const tokens = estimateTokens(raw);
    if (tokens <= this.maxTokens) {
      return { inline: raw, handle: null, artifactPath: null, tokens, bytes, truncated: false };
    }
    const { artifactPath, handle } = this.store({ content: raw, tool, call, extension: "txt" });
    const header = `[${handle}] result reduced: ${tokens} tokens, ${bytes} bytes\nFull result: ${artifactPath}\n\n`;
    const budget = Math.max(0, this.maxTokens - estimateTokens(header));
    const inline = header + previewText(raw, budget);
    return { inline, handle, artifactPath, tokens, bytes, truncated: true };
  }

  read(artifactPath) {
    return readFileSync(artifactPath, "utf8");
  }
}
