import test from "node:test";
import assert from "node:assert/strict";
import { McpClient, McpProxy } from "../src/mcp.js";

const FAKE = `
const readline = require("node:readline");
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (!msg.id) return;
  let result = {};
  if (msg.method === "initialize") {
    result = { protocolVersion: "2024-11-05", capabilities: {}, serverInfo: { name: "fake", version: "1" } };
  }
  if (msg.method === "tools/list") {
    result = { tools: [{ name: "echo", description: "echo", inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] } }] };
  }
  if (msg.method === "tools/call") {
    result = { content: [{ type: "text", text: String(msg.params.arguments?.text ?? "") }] };
  }
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }) + "\\n");
});
`;

test("the stdio MCP client initializes, lists, and calls", async () => {
  const client = new McpClient({ command: process.execPath, args: ["-e", FAKE] });
  try {
    await client.start();
    const tools = await client.listTools();
    assert.equal(tools[0].name, "echo");
    const result = await client.callTool("echo", { text: "hello" });
    assert.equal(result.content[0].text, "hello");
  } finally {
    client.close();
  }
});

test("the proxy exposes list, describe, and call", async () => {
  const proxy = new McpProxy({
    servers: { fake: { command: process.execPath, args: ["-e", FAKE] } },
    cwd: process.cwd(),
  });
  try {
    const list = await proxy.handle({ server: "fake", action: "list" });
    assert.match(list, /echo/);
    const describe = await proxy.handle({ server: "fake", action: "describe", tool: "echo" });
    assert.match(describe, /text/);
    const call = await proxy.handle({
      server: "fake",
      action: "call",
      tool: "echo",
      args: { text: "proxy" },
    });
    assert.equal(call, "proxy");
  } finally {
    proxy.close();
  }
});

test("an unknown server returns an error string, not a throw", async () => {
  const proxy = new McpProxy({ servers: {}, cwd: process.cwd() });
  const out = await proxy.handle({ server: "missing", action: "list" });
  assert.match(out, /Unknown MCP server/);
  proxy.close();
});
