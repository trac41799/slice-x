import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadConfig, validateConfig } from "../src/config.js";
import { McpProxy } from "../src/proxy.js";
import { mergeRegistry } from "../../../scripts/install-harness.mjs";

const dir = () => mkdtempSync(join(tmpdir(), "slicex-mcp-"));
const fixture = fileURLToPath(new URL("./fixtures/echo-server.mjs", import.meta.url));
const serverPath = fileURLToPath(new URL("../src/server.js", import.meta.url));

function fakeClient({ tools = [], result } = {}) {
  return {
    async start() {},
    async listTools() {
      return tools;
    },
    async callTool() {
      return result;
    },
    close() {},
  };
}

test("config validation rejects a server without a command", () => {
  assert.throws(() => validateConfig({ servers: { bad: { args: [] } } }), /needs a command/);
  const ok = validateConfig({ servers: { good: { command: "node", args: ["x"] } }, maxTokens: 900 });
  assert.equal(ok.maxTokens, 900);
  assert.equal(ok.toon, "tables");
  assert.equal(ok.servers.good.command, "node");
  assert.equal(validateConfig({ toon: false }).toon, false);
  assert.equal(validateConfig({ toon: "auto" }).toon, "auto");
  assert.throws(() => validateConfig({ toon: "nope" }), /toon must be/);
});

test("config loads from <cwd>/.slicex/mcp.json and from an explicit path", () => {
  const cwd = dir();
  mkdirSync(join(cwd, ".slicex"));
  writeFileSync(
    join(cwd, ".slicex", "mcp.json"),
    JSON.stringify({ servers: { echo: { command: "node", args: ["server.js"] } } }),
  );
  const project = loadConfig({ cwd });
  assert.equal(project.exists, true);
  assert.equal(project.servers.echo.command, "node");

  const explicit = join(cwd, "other.json");
  writeFileSync(explicit, JSON.stringify({ maxTokens: 700, servers: {} }));
  const loaded = loadConfig({ cwd, explicit });
  assert.equal(loaded.maxTokens, 700);
});

test("project servers add to the global registry; a project name wins", () => {
  const cwd = dir();
  const globalDir = dir();
  mkdirSync(join(cwd, ".slicex"));
  writeFileSync(
    join(globalDir, "mcp.json"),
    JSON.stringify({ servers: { a: { command: "global-a" }, b: { command: "global-b" } } }),
  );
  writeFileSync(
    join(cwd, ".slicex", "mcp.json"),
    JSON.stringify({ servers: { b: { command: "project-b" }, c: { command: "project-c" } } }),
  );
  const loaded = loadConfig({ cwd, global: join(globalDir, "mcp.json") });
  assert.deepEqual(Object.keys(loaded.servers).sort(), ["a", "b", "c"]);
  assert.equal(loaded.servers.a.command, "global-a");
  assert.equal(loaded.servers.b.command, "project-b");
  assert.equal(loaded.paths.length, 2);
});

test("global registry keeps existing entries and drops the proxy itself", () => {
  const merged = mergeRegistry(
    { keep: { command: "old" }, slicex: { command: "node", args: [] } },
    { keep: { command: "new" }, add: { command: "a" }, slicex: { command: "x" } },
  );
  assert.equal(merged.keep.command, "old");
  assert.equal(merged.add.command, "a");
  assert.equal("slicex" in merged, false);
});

test("JSON MCP results are TOON-encoded and the JSON artifact is kept", async () => {
  const cwd = dir();
  const rows = Array.from({ length: 50 }, (_, index) => ({
    id: index,
    name: `user-${index}`,
    active: index % 2 === 0,
    score: index * 1.5,
  }));
  const value = { rows, total: rows.length };
  const proxy = new McpProxy({
    cwd,
    maxTokens: 4000,
    servers: { data: { command: "node", args: [fixture] } },
    clientFactory: () =>
      fakeClient({
        tools: [{ name: "data", inputSchema: {} }],
        result: {
          content: [{ type: "text", text: JSON.stringify(value) }],
          structuredContent: value,
        },
      }),
  });
  const result = await proxy.handle({ server: "data", action: "call", tool: "data", args: {} });
  assert.equal(result.format, "toon");
  assert.match(result.text, /TOON:/);
  assert.match(result.text, /Full result \(JSON\):/);
  assert.equal(JSON.parse(readFileSync(result.artifactPath, "utf8")).total, rows.length);
  const entry = JSON.parse(readFileSync(join(cwd, ".slicex", "metrics.jsonl"), "utf8").trim().split("\n").at(-1));
  assert.equal(entry.format, "toon");
  assert.ok(entry.saved > 0);
});

test("nested tool schemas are not TOON-encoded by default", async () => {
  const cwd = dir();
  const value = {
    tools: Array.from({ length: 20 }, (_, index) => ({
      name: `tool_${index}`,
      description: `Does operation ${index}`,
      inputSchema: {
        type: "object",
        properties: { path: { type: "string" } },
        required: ["path"],
      },
    })),
  };
  const proxy = new McpProxy({
    cwd,
    maxTokens: 4000,
    servers: { tools: { command: "node", args: [fixture] } },
    clientFactory: () =>
      fakeClient({
        tools: [{ name: "tools", inputSchema: {} }],
        result: {
          content: [{ type: "text", text: JSON.stringify(value) }],
          structuredContent: value,
        },
      }),
  });
  const result = await proxy.handle({ server: "tools", action: "call", tool: "tools", args: {} });
  assert.equal(result.format, "text");
  assert.doesNotMatch(result.text, /TOON:/);
});

test("toon:false keeps the text path", async () => {
  const cwd = dir();
  const proxy = new McpProxy({
    cwd,
    maxTokens: 4000,
    toon: false,
    servers: { data: { command: "node", args: [fixture] } },
    clientFactory: () =>
      fakeClient({
        tools: [{ name: "data", inputSchema: {} }],
        result: { content: [{ type: "text", text: JSON.stringify({ rows: [1, 2, 3] }) }] },
      }),
  });
  const result = await proxy.handle({ server: "data", action: "call", tool: "data", args: {} });
  assert.equal(result.format, "text");
  assert.doesNotMatch(result.text, /TOON:/);
});

test("servers action lists configured names", async () => {
  const proxy = new McpProxy({
    cwd: dir(),
    servers: { echo: { command: "node", args: [fixture] } },
    clientFactory: () => fakeClient(),
  });
  const result = await proxy.handle({ action: "servers" });
  assert.equal(result.isError, false);
  assert.match(result.text, /echo: node/);
});

test("unknown server is an error, not a crash", async () => {
  const proxy = new McpProxy({ cwd: dir(), servers: {} });
  const result = await proxy.handle({ server: "nope", action: "list" });
  assert.equal(result.isError, true);
  assert.match(result.text, /Unknown MCP server/);
});

test("large call results cross the execution boundary and record metrics", async () => {
  const cwd = dir();
  const proxy = new McpProxy({
    cwd,
    maxTokens: 1000,
    servers: { big: { command: "node", args: [fixture] } },
    clientFactory: () =>
      fakeClient({
        tools: [{ name: "big", inputSchema: {} }],
        result: { content: [{ type: "text", text: "y".repeat(20000) }] },
      }),
  });
  const result = await proxy.handle({ server: "big", action: "call", tool: "big", args: {} });
  assert.equal(result.reduced, true);
  assert.match(result.text, /result reduced/);
  assert.ok(existsSync(result.artifactPath));
  const lines = readFileSync(join(cwd, ".slicex", "metrics.jsonl"), "utf8").trim().split("\n");
  const entry = JSON.parse(lines.at(-1));
  assert.equal(entry.tool, "mcp:big:big");
  assert.equal(entry.reduced, true);
  assert.ok(entry.saved > 0);
});

test("image parts are stored, and base64 never enters the model text", async () => {
  const cwd = dir();
  const proxy = new McpProxy({
    cwd,
    servers: { shot: { command: "node", args: [fixture] } },
    clientFactory: () =>
      fakeClient({
        tools: [{ name: "shot", inputSchema: {} }],
        result: {
          content: [
            { type: "text", text: "screenshot" },
            { type: "image", mimeType: "image/png", data: Buffer.from("fake-png").toString("base64") },
          ],
        },
      }),
  });
  const result = await proxy.handle({ server: "shot", action: "call", tool: "shot", args: {} });
  assert.match(result.text, /binary part\(s\) saved/);
  assert.doesNotMatch(result.text, /ZmFrZS1wbmc=/);
  const saved = result.text.match(/"([^"]+\.png)"/)?.[1];
  assert.ok(saved && existsSync(saved));
});

function connect(child) {
  const pending = new Map();
  let buffer = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (data) => {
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
        continue;
      }
      const waiter = pending.get(message.id);
      if (!waiter) continue;
      pending.delete(message.id);
      clearTimeout(waiter.timer);
      waiter.resolve(message);
    }
  });
  return (message) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(message.id);
        reject(new Error(`timeout: ${message.method}`));
      }, 15000);
      pending.set(message.id, { resolve, reject, timer });
      child.stdin.write(`${JSON.stringify(message)}\n`);
    });
}

test("the stdio server completes initialize, tools/list, and a reduced tools/call", async () => {
  const cwd = dir();
  const config = join(cwd, "mcp.json");
  writeFileSync(
    config,
    JSON.stringify({ maxTokens: 800, servers: { echo: { command: process.execPath, args: [fixture] } } }),
  );
  const child = spawn(process.execPath, [serverPath, "--config", config, "--cwd", cwd], {
    stdio: ["pipe", "pipe", "pipe"],
  });
  const send = connect(child);
  try {
    const init = await send({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test", version: "1" } },
    });
    assert.equal(init.result.serverInfo.name, "slice-x");

    const list = await send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
    assert.equal(list.result.tools[0].name, "mcp");

    const call = await send({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "mcp", arguments: { server: "echo", action: "call", tool: "big", args: { size: 16000 } } },
    });
    assert.equal(call.result.isError, false);
    assert.match(call.result.content[0].text, /result reduced/);

    const toon = await send({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "mcp", arguments: { server: "echo", action: "call", tool: "json", args: {} } },
    });
    assert.equal(toon.result.isError, false);
    assert.match(toon.result.content[0].text, /TOON:/);
    assert.match(toon.result.content[0].text, /Full result \(JSON\):/);
  } finally {
    child.stdin.end();
    child.kill();
  }
});
