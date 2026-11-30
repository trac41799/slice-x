#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { loadConfig } from "./config.js";
import { McpProxy } from "./proxy.js";

export const VERSION = "0.3.0";

const TOOLS = [
  {
    name: "mcp",
    description:
      "Use a configured upstream MCP server through slice-x. action=servers lists configured names; action=list shows a server's tools; action=describe shows one tool's required fields; action=call invokes it. Large results are replaced by a handle and a preview path.",
    inputSchema: {
      type: "object",
      properties: {
        server: { type: "string", description: "Configured server name." },
        action: { type: "string", enum: ["servers", "list", "describe", "call"] },
        tool: { type: "string", description: "Upstream tool name for describe or call." },
        args: { type: "object", additionalProperties: true, description: "Arguments for call." },
      },
      required: ["action"],
    },
  },
];

function parseArgs(argv) {
  const out = {};
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--help" || value === "-h") out.help = true;
    else if (value === "--version" || value === "-v") out.version = true;
    else if (value === "--config") out.config = argv[++index];
    else if (value === "--cwd") out.cwd = argv[++index];
    else if (value === "--max-tokens") out.maxTokens = Number(argv[++index]);
    else if (value === "--session") out.session = argv[++index];
  }
  return out;
}

function reply(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function error(id, code, message) {
  reply({ jsonrpc: "2.0", id, error: { code, message } });
}

export function startServer({ cwd, config, maxTokens, session } = {}) {
  const workdir = resolve(cwd ?? process.cwd());
  const loaded = loadConfig({ cwd: workdir, explicit: config ?? null });
  const proxy = new McpProxy({
    servers: loaded.servers,
    cwd: workdir,
    maxTokens: maxTokens ?? loaded.maxTokens,
    toon: loaded.toon,
    sessionID: session ?? process.env.SLICE_X_SESSION ?? null,
  });

  let buffer = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", async (data) => {
    buffer += data;
    let index;
    while ((index = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (!line) continue;
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        error(null, -32700, "Parse error");
        continue;
      }
      try {
        await dispatch(message);
      } catch (failure) {
        error(message.id ?? null, -32603, String(failure?.message ?? failure));
      }
    }
  });

  async function dispatch(message) {
    const { id, method, params } = message;
    if (method === "initialize") {
      return reply({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: params?.protocolVersion ?? "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "slice-x", version: VERSION },
        },
      });
    }
    if (method === "notifications/initialized" || method === "initialized") return;
    if (method === "ping") return reply({ jsonrpc: "2.0", id, result: {} });
    if (method === "tools/list") return reply({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
    if (method === "tools/call") {
      const name = params?.name;
      if (name !== "mcp") return error(id, -32602, `Unknown tool: ${name}`);
      const args = params?.arguments ?? {};
      const result = await proxy.handle({
        server: args.server,
        action: args.action,
        tool: args.tool,
        args: args.args,
        callID: args.callID,
      });
      return reply({
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: result.text }],
          isError: Boolean(result.isError),
        },
      });
    }
    if (method === "shutdown") {
      proxy.close();
      return reply({ jsonrpc: "2.0", id, result: null });
    }
    if (method === "exit") {
      proxy.close();
      process.exit(0);
    }
    error(id, -32601, `Method not found: ${method}`);
  }

  const shutdown = () => {
    proxy.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  process.stdin.on("end", shutdown);
  return proxy;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log("usage: slicex-mcp [--config <path>] [--cwd <dir>] [--max-tokens <n>] [--session <id>]");
    console.log("       reads .slicex/mcp.json, then ~/.slicex/mcp.json");
    return;
  }
  if (args.version) {
    console.log(VERSION);
    return;
  }
  startServer({ cwd: args.cwd, config: args.config, maxTokens: args.maxTokens, session: args.session });
}

const entry = process.argv[1] ? realpathSync(resolve(process.argv[1])) : null;
if (entry && import.meta.url === pathToFileURL(entry).href) main();
