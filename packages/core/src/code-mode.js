import { ExecutionEnvelope } from "./execution.js";
import { estimateTokens, truncateToTokens } from "./tokens.js";

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
let counter = 0;

export class CodeModeError extends Error {
  constructor(message, { artifact = null, handle = null, tokens = 0 } = {}) {
    super(message);
    this.name = "CodeModeError";
    this.artifact = artifact;
    this.handle = handle;
    this.tokens = tokens;
  }
}

/**
 * Reference Code Mode executor. Tool calls happen inside the code and their
 * payloads do not become model messages; only the returned value crosses the
 * boundary, bounded by the execution envelope.
 *
 * This is a measurement and capability boundary, not a security sandbox.
 * Production must run the code in an isolate or container.
 */
export class CodeMode {
  constructor({ surface, maxResultTokens = 500, artifactDir = ".slicex/code-mode" } = {}) {
    if (!surface) throw new Error("code mode requires a tool surface");
    this.surface = surface;
    this.maxResultTokens = maxResultTokens;
    this.artifactDir = artifactDir;
  }

  async execute(code) {
    const tools = {};
    let toolCalls = 0;
    for (const name of this.surface.names()) {
      const definition = this.surface.select(name);
      tools[name] = async (...args) => {
        toolCalls += 1;
        return definition.handler ? definition.handler(...args) : null;
      };
    }
    const fn = new AsyncFunction("tools", code);
    let value;
    try {
      value = await fn(tools);
    } catch (error) {
      counter += 1;
      const envelope = new ExecutionEnvelope({
        maxTokens: this.maxResultTokens,
        artifactDir: this.artifactDir,
      });
      const full = `${error?.stack ?? error?.message ?? String(error)}`;
      const reduced = envelope.reduce({ output: full, tool: "code-mode-error", call: counter });
      const message = truncateToTokens(String(error?.message ?? error), 80);
      throw new CodeModeError(`${message} [${reduced.handle}]`, {
        artifact: reduced.artifactPath,
        handle: reduced.handle,
        tokens: estimateTokens(reduced.inline),
      });
    }
    const text =
      typeof value === "string" ? value : value === undefined ? "" : JSON.stringify(value);
    counter += 1;
    const envelope = new ExecutionEnvelope({
      maxTokens: this.maxResultTokens,
      artifactDir: this.artifactDir,
    });
    const reduced = envelope.reduce({ output: text, tool: "code-mode", call: counter });
    if (reduced.truncated) {
      return {
        value: reduced.inline,
        tokens: estimateTokens(reduced.inline),
        artifact: reduced.artifactPath,
        handle: reduced.handle,
        toolCalls,
      };
    }
    return { value: reduced.inline, tokens: estimateTokens(reduced.inline), toolCalls };
  }
}
