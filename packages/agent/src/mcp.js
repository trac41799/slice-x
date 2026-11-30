import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

function clip(text, limit = 8000) {
  const value = String(text ?? "");
  return value.length <= limit ? value : `${value.slice(0, limit)}\n... [${value.length - limit} chars omitted]`;
}

/**
 * Minimal MCP stdio client: newline-delimited JSON-RPC 2.0. It starts the
 * server lazily, initializes once, and exposes list/describe/call.
 */
export class McpClient {
  constructor({ command, args = [], cwd, env = {}, timeoutMs = 120_000 }) {
    this.command = command;
    this.args = args;
    this.cwd = cwd;
    this.env = env;
    this.timeoutMs = timeoutMs;
    this.nextId = 1;
    this.pending = new Map();
    this.buffer = "";
    this.child = null;
  }

  async start() {
    this.child = spawn(this.command, this.args, {
      cwd: this.cwd,
      env: { ...process.env, ...this.env },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    this.child.stdout.setEncoding("utf8");
    this.child.stderr.setEncoding("utf8");
    this.child.stdout.on("data", (data) => {
      this.buffer += data;
      this.drain();
    });
    this.child.stderr.on("data", () => {
      // Servers log to stderr; never let it block the protocol.
    });
    this.child.on("exit", () => {
      for (const { reject, timer } of this.pending.values()) {
        clearTimeout(timer);
        reject(new Error("MCP server exited"));
      }
      this.pending.clear();
    });
    await this.request("initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "slice-x", version: "0.3.0" },
    });
    this.notify("notifications/initialized", {});
  }

  drain() {
    let index;
    while ((index = this.buffer.indexOf("\n")) >= 0) {
      const line = this.buffer.slice(0, index).trim();
      this.buffer = this.buffer.slice(index + 1);
      if (!line) continue;
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        continue;
      }
      if (message.id && this.pending.has(message.id)) {
        const waiter = this.pending.get(message.id);
        this.pending.delete(message.id);
        clearTimeout(waiter.timer);
        if (message.error) waiter.reject(new Error(message.error.message ?? "MCP error"));
        else waiter.resolve(message.result);
      }
    }
  }

  write(message) {
    this.child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  notify(method, params) {
    this.write({ jsonrpc: "2.0", method, params });
  }

  request(method, params) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP timeout: ${method}`));
      }, this.timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.write({ jsonrpc: "2.0", id, method, params });
    });
  }

  async listTools() {
    const result = await this.request("tools/list", {});
    return result?.tools ?? [];
  }

  async callTool(name, args) {
    return await this.request("tools/call", { name, arguments: args ?? {} });
  }

  close() {
    const child = this.child;
    if (!child) return;
    try {
      if (process.platform === "win32" && child.pid) {
        spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
          stdio: "ignore",
          timeout: 10_000,
        });
      } else {
        child.kill();
      }
    } catch {
      // Already gone.
    }
  }
}

/**
 * Lazy proxy over named servers. The model sees one `mcp` tool; the server
 * process starts only when the model asks for it.
 */
export class McpProxy {
  constructor({ servers, cwd }) {
    this.servers = servers ?? {};
    this.cwd = cwd;
    this.clients = new Map();
  }

  async client(name) {
    const config = this.servers[name];
    if (!config) throw new Error(`Unknown MCP server: ${name}. Available: ${Object.keys(this.servers).join(", ")}`);
    if (!this.clients.has(name)) {
      const client = new McpClient({ ...config, cwd: this.cwd });
      await client.start();
      this.clients.set(name, client);
    }
    return this.clients.get(name);
  }

  async handle({ server, action, tool, args }) {
    try {
      const client = await this.client(server);
      if (action === "list") {
        const tools = await client.listTools();
        return tools.map((entry) => entry.name).join(", ");
      }
      if (action === "describe") {
        const tools = await client.listTools();
        const entry = tools.find((value) => value.name === tool);
        if (!entry) return `Tool not found: ${tool}. Use action=list.`;
        const schema = entry.inputSchema ?? {};
        const properties = schema.properties ?? {};
        const required = schema.required ?? [];
        const fields = required.map(
          (name) => `${name} (${properties[name]?.type ?? "any"})`,
        );
        return `${tool}: ${fields.length ? fields.join(", ") : "no required fields"}`;
      }
      if (action === "call") {
        const result = await client.callTool(tool, args ?? {});
        const content = Array.isArray(result?.content)
          ? result.content.map((part) => part.text ?? JSON.stringify(part)).join("\n")
          : JSON.stringify(result);
        const text = result?.isError ? `ERROR: ${content}` : content;
        if (text.length > 1200) {
          const id = `${server}-${tool}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
          const artifactDir = join(this.cwd, ".slicex", "mcp");
          mkdirSync(artifactDir, { recursive: true });
          writeFileSync(join(artifactDir, `${id}.txt`), text);
          return `${clip(text, 700)}\n... [${text.length - 700} chars omitted; full output: .slicex/mcp/${id}.txt]`;
        }
        return clip(text, 1200);
      }
      return `Unknown action: ${action}. Use list, describe, or call.`;
    } catch (error) {
      return `MCP error: ${error.message}`;
    }
  }

  close() {
    for (const client of this.clients.values()) client.close();
    this.clients.clear();
  }
}
