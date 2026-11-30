import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { ExecutionEnvelope, estimateTokens, previewText } from "@slice-x/core";
import { artifactDirFor, resolveServerCwd } from "./config.js";
import { encodeForModel } from "./toon.js";
import { McpClient } from "./upstream.js";

const SAFE = /[^A-Za-z0-9_.-]+/g;

function safe(value) {
  return String(value ?? "tool").replace(SAFE, "_");
}

function textOf(result) {
  const parts = Array.isArray(result?.content) ? result.content : [];
  const text = [];
  const files = [];
  for (const part of parts) {
    if (!part || typeof part !== "object") continue;
    if (part.type === "text") text.push(part.text ?? "");
    else if (part.type === "image") {
      files.push({ kind: "image", mime: part.mimeType ?? "image/png", data: part.data ?? "" });
    } else if (part.type === "resource" && part.resource?.text !== undefined) {
      text.push(part.resource.text);
    } else {
      text.push(JSON.stringify(part));
    }
  }
  if (!parts.length && result !== undefined) text.push(JSON.stringify(result));
  return { text: text.join("\n"), files };
}

function extensionFor(mime) {
  const map = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/webp": ".webp",
    "image/gif": ".gif",
  };
  return map[mime] ?? extname(mime) ?? ".bin";
}

/**
 * One `mcp` tool in front of every upstream server. Results cross the same
 * execution boundary as the L2 runner: small outputs pass, large outputs are
 * written to an artifact and replaced by a handle plus a preview.
 */
export class McpProxy {
  constructor({
    servers = {},
    cwd = process.cwd(),
    maxTokens = 4000,
    toon = "tables",
    artifactDir = artifactDirFor(cwd),
    metricsPath = join(cwd, ".slicex", "metrics.jsonl"),
    sessionID = process.env.SLICE_X_SESSION ?? null,
    clientFactory = (options) => new McpClient(options),
  } = {}) {
    this.servers = servers;
    this.cwd = cwd;
    this.maxTokens = maxTokens;
    this.toon = toon;
    this.artifactDir = artifactDir;
    this.metricsPath = metricsPath;
    this.sessionID = sessionID;
    this.clientFactory = clientFactory;
    this.clients = new Map();
    this.calls = 0;
  }

  async client(name) {
    const entry = this.servers[name];
    if (!entry) {
      const names = Object.keys(this.servers);
      throw new Error(
        `Unknown MCP server: ${name}. Configured: ${names.length ? names.join(", ") : "(none)"}`,
      );
    }
    if (!this.clients.has(name)) {
      const client = this.clientFactory({
        command: entry.command,
        args: entry.args,
        env: entry.env,
        cwd: resolveServerCwd(entry, this.cwd),
      });
      await client.start();
      this.clients.set(name, client);
    }
    return this.clients.get(name);
  }

  metric(value) {
    try {
      mkdirSync(join(this.metricsPath, ".."), { recursive: true });
      appendFileSync(this.metricsPath, `${JSON.stringify(value)}\n`);
    } catch {
      // Metrics must never break a tool call.
    }
  }

  async handle({ server, action = "list", tool, args, callID } = {}) {
    this.calls += 1;
    const id = callID ?? `call_${Date.now().toString(36)}_${this.calls}`;
    try {
      if (action === "servers") {
        const names = Object.keys(this.servers);
        if (!names.length) {
          return {
            text: "No upstream MCP servers configured. Create .slicex/mcp.json with a servers object.",
            isError: false,
          };
        }
        return {
          text: names
            .map((name) => `${name}: ${this.servers[name].command} ${(this.servers[name].args ?? []).join(" ")}`.trim())
            .join("\n"),
          isError: false,
        };
      }

      if (!server) {
        return { text: "server is required for action=list, describe, or call. Use action=servers to list names.", isError: true };
      }

      const client = await this.client(server);

      if (action === "list") {
        const tools = await client.listTools();
        const text = tools.map((entry) => entry.name).join(", ");
        this.metric({
          ts: new Date().toISOString(),
          sessionID: this.sessionID,
          tool: `mcp:${server}`,
          callID: id,
          reduced: false,
          tokensBefore: estimateTokens(text),
          tokensAfter: estimateTokens(text),
          saved: 0,
          handle: null,
        });
        return { text: text || "(no tools)", isError: false };
      }

      if (action === "describe") {
        const tools = await client.listTools();
        const entry = tools.find((value) => value.name === tool);
        if (!entry) return { text: `Tool not found: ${tool}. Use action=list.`, isError: true };
        const schema = entry.inputSchema ?? {};
        const properties = schema.properties ?? {};
        const required = schema.required ?? [];
        const fields = required.map((name) => `${name} (${properties[name]?.type ?? "any"})`);
        return {
          text: `${tool}: ${fields.length ? fields.join(", ") : "no required fields"}`,
          isError: false,
        };
      }

      if (action !== "call") {
        return { text: `Unknown action: ${action}. Use servers, list, describe, or call.`, isError: true };
      }

      const result = await client.callTool(tool, args ?? {});
      const { text: raw, files } = textOf(result);
      const stored = [];
      for (const file of files) {
        if (!file.data) continue;
        mkdirSync(this.artifactDir, { recursive: true });
        const name = `${safe(server)}-${safe(tool)}-${safe(id)}-${stored.length}${extensionFor(file.mime)}`;
        const path = join(this.artifactDir, name);
        writeFileSync(path, Buffer.from(file.data, "base64"));
        stored.push(path);
      }
      const marker = stored.length
        ? `\n[${stored.length} binary part(s) saved: ${stored.map((path) => `"${path}"`).join(", ")}]`
        : "";
      const envelope = new ExecutionEnvelope({ maxTokens: this.maxTokens, artifactDir: this.artifactDir });

      // TOON is a representation change for JSON-shaped results only. The
      // original JSON is always stored, so the encoding stays retrieval-lossless.
      if (!result?.isError && this.toon) {
        const candidate = encodeForModel({
          text: raw,
          structured: result?.structuredContent,
          toon: this.toon,
        });
        if (candidate) {
          const artifact = envelope.store({
            content: JSON.stringify(candidate.value, null, 2),
            tool: `mcp-${safe(server)}`,
            call: safe(id),
            extension: "json",
          });
          const header = `[${artifact.handle}] TOON: ${candidate.before} JSON tokens -> ${candidate.after} TOON tokens\nFull result (JSON): ${artifact.artifactPath}\n\n`;
          const budget = Math.max(0, this.maxTokens - estimateTokens(header));
          const inline =
            estimateTokens(candidate.encoded) <= budget
              ? candidate.encoded
              : previewText(candidate.encoded, budget);
          const text = `${header}${inline}${marker}`;
          const after = estimateTokens(text);
          this.metric({
            ts: new Date().toISOString(),
            sessionID: this.sessionID,
            tool: `mcp:${server}:${tool}`,
            callID: id,
            format: "toon",
            reduced: true,
            tokensBefore: candidate.before,
            tokensAfter: after,
            saved: Math.max(0, candidate.before - after),
            handle: artifact.handle,
          });
          return {
            text,
            isError: false,
            reduced: true,
            format: "toon",
            tokensBefore: candidate.before,
            tokensAfter: after,
            handle: artifact.handle,
            artifactPath: artifact.artifactPath,
          };
        }
      }

      const text = `${result?.isError ? "ERROR: " : ""}${raw}${marker}`;
      const reduced = envelope.reduce({ output: text, tool: `mcp-${safe(server)}`, call: safe(id) });
      this.metric({
        ts: new Date().toISOString(),
        sessionID: this.sessionID,
        tool: `mcp:${server}:${tool}`,
        callID: id,
        format: "text",
        reduced: reduced.truncated,
        tokensBefore: reduced.tokens,
        tokensAfter: estimateTokens(reduced.inline),
        saved: reduced.truncated ? Math.max(0, reduced.tokens - estimateTokens(reduced.inline)) : 0,
        handle: reduced.handle,
      });
      return {
        text: reduced.inline,
        isError: Boolean(result?.isError),
        reduced: reduced.truncated,
        format: "text",
        tokensBefore: reduced.tokens,
        tokensAfter: estimateTokens(reduced.inline),
        handle: reduced.handle,
        artifactPath: reduced.artifactPath,
      };
    } catch (error) {
      return { text: `MCP error: ${error?.message ?? error}`, isError: true };
    }
  }

  close() {
    for (const client of this.clients.values()) client.close();
    this.clients.clear();
  }
}
