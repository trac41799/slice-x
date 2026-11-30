#!/usr/bin/env node
// Test upstream: a tiny MCP server over stdio. No dependencies.
const tools = [
  {
    name: "echo",
    description: "Echo text back.",
    inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
  },
  {
    name: "big",
    description: "Return a large text payload.",
    inputSchema: { type: "object", properties: { size: { type: "number" } } },
  },
  {
    name: "shot",
    description: "Return an image part.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "json",
    description: "Return a uniform JSON payload.",
    inputSchema: { type: "object", properties: {} },
  },
];

function reply(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (data) => {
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
    const { id, method, params } = message;
    if (method === "initialize") {
      reply({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "echo", version: "1.0.0" },
        },
      });
    } else if (method === "tools/list") {
      reply({ jsonrpc: "2.0", id, result: { tools } });
    } else if (method === "tools/call") {
      const name = params?.name;
      const args = params?.arguments ?? {};
      if (name === "echo") {
        reply({
          jsonrpc: "2.0",
          id,
          result: { content: [{ type: "text", text: String(args.text ?? "") }] },
        });
      } else if (name === "big") {
        const size = Math.min(Number(args.size ?? 20000), 200000);
        reply({
          jsonrpc: "2.0",
          id,
          result: { content: [{ type: "text", text: "x".repeat(size) }] },
        });
      } else if (name === "json") {
        const value = {
          rows: Array.from({ length: 50 }, (_, index) => ({
            id: index,
            name: `user-${index}`,
            active: index % 2 === 0,
            score: index * 1.5,
          })),
          total: 50,
        };
        reply({
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: JSON.stringify(value) }],
            structuredContent: value,
          },
        });
      } else if (name === "shot") {
        reply({
          jsonrpc: "2.0",
          id,
          result: {
            content: [
              { type: "text", text: "screenshot" },
              { type: "image", mimeType: "image/png", data: Buffer.from("fake-png").toString("base64") },
            ],
          },
        });
      } else {
        reply({
          jsonrpc: "2.0",
          id,
          result: { content: [{ type: "text", text: `unknown: ${name}` }], isError: true },
        });
      }
    }
  }
});
