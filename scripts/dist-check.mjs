#!/usr/bin/env node
// Distribution checks: every harness template renders, the Antigravity merge is
// non-destructive, and the portable MCP server completes a real handshake.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  HARNESSES,
  antigravityEntry,
  claudeHookCommand,
  claudeSettingsPath,
  commandLine,
  mergeAntigravity,
  mergeClaudeHook,
  opencodeCommand,
  opencodePlugin,
  piExtensionPath,
  piExtensionShim,
  render,
  serverEntry,
} from "./install-harness.mjs";

let passed = 0;
const check = (label, fn) => {
  fn();
  passed += 1;
  console.log(`PASS  ${label}`);
};

check("all five harnesses render", () => {
  for (const harness of HARNESSES) {
    const text = render(harness);
    assert.ok(text && !text.includes("undefined"), `${harness}: empty render`);
    if (harness === "opencode") {
      assert.match(text, /plugins[\\/]slice-x\.ts/);
      assert.match(text, /slicex-stats\.md/);
    } else {
      assert.match(text, /slicex/);
    }
  }
});

check("the MCP entry points at the portable server", () => {
  assert.ok(existsSync(serverEntry), "server entry exists");
  assert.match(commandLine("codex"), /packages[\\/]mcp[\\/]src[\\/]server\.js/);
  assert.match(commandLine("claude"), /--scope user/);
  assert.match(commandLine("pi"), /pi mcp add slicex/);
});

check("OpenCode templates carry the plugin and the stats command", () => {
  assert.match(opencodePlugin(), /^export \{ default \} from "file:/);
  assert.match(opencodeCommand(), /session-stats\.mjs/);
  assert.match(opencodeCommand(), /--dir \./);
});

check("Antigravity merge keeps existing servers and adds slicex", () => {
  const before = { mcpServers: { existing: { command: "node", args: ["x.js"] } } };
  const after = mergeAntigravity(before);
  assert.deepEqual(after.mcpServers.existing, before.mcpServers.existing);
  assert.deepEqual(after.mcpServers.slicex, antigravityEntry());
  assert.deepEqual(before, { mcpServers: { existing: { command: "node", args: ["x.js"] } } });
});

check("Claude Code merge adds one PostToolUse hook and keeps existing hooks", () => {
  const before = {
    permissions: { allow: [] },
    hooks: {
      PostToolUse: [
        { matcher: "Agent", hooks: [{ type: "command", command: "python guard.py post" }] },
      ],
    },
  };
  const after = mergeClaudeHook(before);
  assert.deepEqual(after.permissions, before.permissions);
  assert.equal(after.hooks.PostToolUse[0].hooks[0].command, "python guard.py post");
  const slicexHooks = after.hooks.PostToolUse.flatMap((entry) => entry.hooks).filter((hook) =>
    hook.command.replace(/\\/g, "/").includes("packages/claude/hook.mjs"),
  );
  assert.equal(slicexHooks.length, 1);
  assert.match(claudeHookCommand(), /packages[\\/]claude[\\/]hook\.mjs/);
  assert.match(claudeSettingsPath(), /settings\.json$/);
});

check("Pi extension shim points at the workspace extension", () => {
  assert.match(piExtensionShim(), /^export \{ default \} from "file:/);
  assert.match(piExtensionPath(), /extensions[\\/]slicex\.ts$/);
});

check("the distribution files contain no hardcoded user profile path", () => {
  const home = homedir();
  for (const file of ["scripts/install-harness.mjs", "docs/14-distribution.md"]) {
    const path = fileURLToPath(new URL(`../${file}`, import.meta.url));
    if (!existsSync(path)) continue;
    const text = readFileSync(path, "utf8");
    assert.ok(!text.includes(home), `${file} contains the local user profile path`);
  }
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
      const timer = setTimeout(() => reject(new Error(`timeout: ${message.method}`)), 15000);
      pending.set(message.id, { resolve, reject, timer });
      child.stdin.write(`${JSON.stringify(message)}\n`);
    });
}

async function handshake() {
  const cwd = mkdtempSync(join(tmpdir(), "slicex-dist-"));
  const fixture = fileURLToPath(new URL("../packages/mcp/test/fixtures/echo-server.mjs", import.meta.url));
  const config = join(cwd, "mcp.json");
  writeFileSync(config, JSON.stringify({ maxTokens: 800, servers: { echo: { command: process.execPath, args: [fixture] } } }));
  const child = spawn(process.execPath, [serverEntry, "--config", config, "--cwd", cwd], {
    stdio: ["pipe", "pipe", "pipe"],
  });
  const send = connect(child);
  try {
    const init = await send({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "dist-check", version: "1" } },
    });
    assert.equal(init.result.serverInfo.name, "slice-x");

    const list = await send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
    assert.deepEqual(list.result.tools.map((tool) => tool.name), ["mcp"]);

    const call = await send({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "mcp", arguments: { server: "echo", action: "call", tool: "big", args: { size: 16000 } } },
    });
    assert.equal(call.result.isError, false);
    assert.match(call.result.content[0].text, /result reduced/);
  } finally {
    child.stdin.end();
    child.kill();
  }
}

handshake()
  .then(() => {
    passed += 1;
    console.log("PASS  portable MCP handshake with reduction");
    console.log(`\nRESULT ${passed}/${passed} distribution checks passed`);
  })
  .catch((error) => {
    console.error(`FAIL  portable MCP handshake :: ${error.message}`);
    process.exitCode = 1;
  });
