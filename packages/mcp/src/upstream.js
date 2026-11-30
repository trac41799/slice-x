import { spawn, spawnSync } from "node:child_process";

/**
 * Minimal MCP stdio client: newline-delimited JSON-RPC 2.0. This is the same
 * protocol shape used by the validated L2 runner, kept local so the portable
 * package has no dependency on the evaluated agent.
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
    if (!this.child?.stdin?.writable) throw new Error("MCP server is not running");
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
