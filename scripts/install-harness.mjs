#!/usr/bin/env node
// Render or apply the slice-x registration for each supported harness.
//
// Default is a dry run: nothing is written and no harness config is touched.
// Use --write to apply the selected harness. Every harness gets the same
// portable MCP proxy; OpenCode additionally gets the native plugin (which
// compresses built-in tool output, not only MCP results).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { globalConfigPath } from "../packages/mcp/src/config.js";
import { detectHarnesses, guiSuggestion } from "./detect-harness.mjs";

export const HARNESSES = ["opencode", "codex", "claude", "antigravity", "pi"];
export const repoRoot = fileURLToPath(new URL("..", import.meta.url));
export const serverEntry = join(repoRoot, "packages", "mcp", "src", "server.js");
export const statsScript = join(repoRoot, "scripts", "session-stats.mjs");
export const guiScript = join(repoRoot, "scripts", "slicex-gui.mjs");
export const pluginEntry = join(repoRoot, "packages", "opencode", "src", "plugin.js");
export const claudeHookEntry = join(repoRoot, "packages", "claude", "hook.mjs");
export const piExtensionEntry = join(repoRoot, "packages", "pi", "src", "extension.js");

const home = homedir();

export function opencodePlugin() {
  return `export { default } from "${pathToFileURL(pluginEntry).href}";\n`;
}

export function opencodeCommand() {
  return `---
description: Show slice-x token savings for the current session
---
Run this read-only command with the shell tool and show its output verbatim:

\`node "${statsScript}" --dir .\`

If it reports no metrics, say the slice-x plugin is not installed in this project and stop. Do not edit files or invent numbers. The script itself calls \`opencode export\` when it needs the session total; do not call it separately.
`;
}

export function opencodeGuiCommand() {
  return `---
description: Open the optional slice-x savings dashboard
---
Run this read-only command with the shell tool and report the URL:

\`node "${guiScript}" --dir . --port 17873 --detach\`

The dashboard reads \`.slicex/metrics.jsonl\` and optional run logs; it does not edit files. Open the URL in the OpenCode desktop browser or a normal browser.
`;
}

export function opencodeMcp() {
  return {
    type: "local",
    command: ["node", serverEntry],
    enabled: true,
  };
}

export function antigravityEntry() {
  return { command: "node", args: [serverEntry] };
}

export function claudeHookCommand() {
  return `node "${claudeHookEntry}"`;
}

export function claudeSettingsPath() {
  return join(home, ".claude", "settings.json");
}

/** Add the PostToolUse hook once; leave every existing hook untouched. */
export function mergeClaudeHook(settings, command = claudeHookCommand()) {
  const data = settings && typeof settings === "object" ? structuredClone(settings) : {};
  data.hooks ??= {};
  const list = Array.isArray(data.hooks.PostToolUse) ? data.hooks.PostToolUse : [];
  const exists = list.some((entry) =>
    (entry?.hooks ?? []).some(
      (hook) =>
        typeof hook?.command === "string" &&
        hook.command.replace(/\\/g, "/").includes("packages/claude/hook.mjs"),
    ),
  );
  if (!exists) {
    list.push({ matcher: "*", hooks: [{ type: "command", command, timeout: 30 }] });
  }
  data.hooks.PostToolUse = list;
  return data;
}

export function piExtensionPath() {
  return join(home, ".pi", "agent", "extensions", "slicex.ts");
}

export function piExtensionShim() {
  return `export { default } from "${pathToFileURL(piExtensionEntry).href}";\n`;
}

export function mergeAntigravity(existing, { force = false } = {}) {
  const data = existing && typeof existing === "object" ? structuredClone(existing) : {};
  data.mcpServers ??= {};
  if (!data.mcpServers.slicex || force) data.mcpServers.slicex = antigravityEntry();
  return data;
}

export function harnessCommand(harness) {
  if (harness === "codex") return ["codex", ["mcp", "add", "slicex", "--", "node", serverEntry]];
  if (harness === "claude") {
    return ["claude", ["mcp", "add", "--scope", "user", "slicex", "--", "node", serverEntry]];
  }
  if (harness === "pi") return ["pi", ["mcp", "add", "slicex", "--", "node", serverEntry]];
  return null;
}

export function quote(value) {
  return /[\s"]/g.test(value) ? `"${value.replaceAll('"', '\\"')}"` : value;
}

export function commandLine(harness) {
  const entry = harnessCommand(harness);
  if (!entry) return null;
  return [entry[0], ...entry[1].map(quote)].join(" ");
}

export function render(harness) {
  if (harness === "opencode") {
    return [
      `plugin:  ${join(home, ".config", "opencode", "plugins", "slice-x.ts")}`,
      `command: ${join(home, ".config", "opencode", "command", "slicex-stats.md")}`,
      `optional dashboard: node "${guiScript}" --dir . --open`,
      `optional gui command: ${join(home, ".config", "opencode", "command", "slicex-gui.md")} (use --gui)`,
      "optional opencode.json block:",
      JSON.stringify({ mcp: { slicex: opencodeMcp() } }, null, 2),
    ].join("\n");
  }
  if (harness === "antigravity") {
    return [
      `config: ${antigravityConfigPath()}`,
      JSON.stringify({ mcpServers: { slicex: antigravityEntry() } }, null, 2),
      `optional dashboard: node "${guiScript}" --dir . --open (open in the integrated browser)`,
    ].join("\n");
  }
  if (harness === "claude") {
    return [
      `command: ${commandLine(harness)}`,
      `hook: ${claudeSettingsPath()} -> ${claudeHookCommand()}`,
      "dashboard: terminal stats only; use session-stats.mjs",
    ].join("\n");
  }
  if (harness === "pi") {
    return [
      `command: ${commandLine(harness)}`,
      `extension: ${piExtensionPath()}`,
      "dashboard: terminal stats only; use session-stats.mjs",
    ].join("\n");
  }
  return [`command: ${commandLine(harness)}`, "dashboard: terminal stats only; use session-stats.mjs"].join("\n");
}

export function antigravityConfigPath() {
  return join(home, ".gemini", "config", "mcp_config.json");
}

function readJsonLoose(path) {
  if (!existsSync(path)) return null;
  const raw = readFileSync(path, "utf8").replace(/^\uFEFF/, "");
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error(`${path}: ${error.message}`);
  }
}

function normalize(servers) {
  const out = {};
  for (const [name, entry] of Object.entries(servers ?? {})) {
    if (!entry || typeof entry !== "object") continue;
    const command = Array.isArray(entry.command) ? entry.command[0] : entry.command;
    const args = Array.isArray(entry.command) ? entry.command.slice(1) : entry.args ?? [];
    if (typeof command !== "string") continue;
    out[name] = {
      command,
      args: args.filter((value) => typeof value === "string"),
      ...(entry.env || entry.environment ? { env: entry.env ?? entry.environment } : {}),
    };
  }
  return out;
}

export function importServers(harness, project = process.cwd()) {
  try {
    if (harness === "codex") {
      const result = spawnSync("codex mcp list --json", {
        encoding: "utf8",
        shell: true,
        timeout: 60_000,
      });
      if (result.status !== 0) return {};
      const list = JSON.parse(result.stdout);
      return normalize(
        Object.fromEntries(
          list.filter((entry) => entry.transport?.type === "stdio").map((entry) => [entry.name, entry.transport]),
        ),
      );
    }
    if (harness === "claude") {
      const user = readJsonLoose(join(home, ".claude.json")) ?? {};
      const projectFile = readJsonLoose(join(project, ".mcp.json")) ?? {};
      return normalize({ ...(user.mcpServers ?? {}), ...(projectFile.mcpServers ?? {}) });
    }
    if (harness === "pi") {
      const data = readJsonLoose(join(home, ".pi", "agent", "mcp.json")) ?? {};
      return normalize(data.mcpServers ?? {});
    }
    if (harness === "antigravity") {
      const data = readJsonLoose(antigravityConfigPath()) ?? {};
      return normalize(data.mcpServers ?? {});
    }
    if (harness === "opencode") {
      const data = readJsonLoose(join(home, ".config", "opencode", "opencode.json")) ?? {};
      return normalize(data.mcp ?? {});
    }
  } catch (error) {
    console.error(`import ${harness}: ${error.message}`);
  }
  return {};
}

export function starterConfig(harness, project = process.cwd()) {
  const imported = importServers(harness, project);
  const servers = Object.fromEntries(Object.entries(imported).filter(([name]) => name !== "slicex"));
  return { maxTokens: 4000, servers };
}

export function writeStarter(harness, project = process.cwd()) {
  const path = join(project, ".slicex", "mcp.json");
  if (existsSync(path)) return { path, created: false };
  const config = starterConfig(harness, project);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`);
  return { path, created: true, servers: Object.keys(config.servers).length };
}

/** Existing entries win; the proxy is never registered as its own upstream. */
export function mergeRegistry(existing = {}, imported = {}) {
  const servers = { ...existing };
  delete servers.slicex;
  for (const [name, entry] of Object.entries(imported)) {
    if (name === "slicex") continue;
    servers[name] ??= entry;
  }
  return servers;
}

/** Merge the harness's current servers into the global registry. Existing
 * global entries win, so re-running the installer never overwrites an edit. */
export function writeGlobalStarter(harness) {
  const path = globalConfigPath();
  const existing = readJsonLoose(path) ?? { maxTokens: 4000, servers: {} };
  const servers = mergeRegistry(existing.servers ?? {}, importServers(harness));
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify({ maxTokens: existing.maxTokens ?? 4000, servers }, null, 2)}\n`);
  return { path, servers: Object.keys(servers).length };
}

function run(command, { tolerate = [] } = {}) {
  const result = spawnSync(command, { encoding: "utf8", shell: true, timeout: 120_000 });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  if (result.status !== 0 && !tolerate.some((text) => output.includes(text))) {
    throw new Error(`command failed: ${command}`);
  }
}

function backup(path) {
  const target = `${path}.slicex.bak`;
  if (existsSync(path) && !existsSync(target)) writeFileSync(target, readFileSync(path));
  return target;
}

export function apply(harness, { project = process.cwd(), force = false, gui = false } = {}) {
  if (harness === "opencode") {
    const plugin = join(home, ".config", "opencode", "plugins", "slice-x.ts");
    const command = join(home, ".config", "opencode", "command", "slicex-stats.md");
    mkdirSync(dirname(plugin), { recursive: true });
    mkdirSync(dirname(command), { recursive: true });
    writeFileSync(plugin, opencodePlugin());
    writeFileSync(command, opencodeCommand());
    const written = [plugin, command];
    let guiCommand = null;
    if (gui) {
      guiCommand = join(home, ".config", "opencode", "command", "slicex-gui.md");
      mkdirSync(dirname(guiCommand), { recursive: true });
      writeFileSync(guiCommand, opencodeGuiCommand());
      written.push(guiCommand);
    }
    const starter = writeStarter(harness, project);
    const global = writeGlobalStarter(harness);
    return { written, gui: guiCommand, starter, global };
  }
  if (harness === "antigravity") {
    const path = antigravityConfigPath();
    const existing = readJsonLoose(path) ?? {};
    const next = mergeAntigravity(existing, { force });
    mkdirSync(dirname(path), { recursive: true });
    const saved = existsSync(path) ? backup(path) : null;
    writeFileSync(path, `${JSON.stringify(next, null, 2)}\n`);
    const starter = writeStarter(harness, project);
    const global = writeGlobalStarter(harness);
    return { written: [path], backup: saved, starter, global };
  }
  if (harness === "claude") {
    run(commandLine(harness), { tolerate: ["already exists"] });
    const settingsPath = claudeSettingsPath();
    const existing = readJsonLoose(settingsPath) ?? {};
    const next = mergeClaudeHook(existing, claudeHookCommand());
    mkdirSync(dirname(settingsPath), { recursive: true });
    const saved = existsSync(settingsPath) ? backup(settingsPath) : null;
    writeFileSync(settingsPath, `${JSON.stringify(next, null, 2)}\n`);
    const starter = writeStarter(harness, project);
    const global = writeGlobalStarter(harness);
    return { written: [settingsPath], backup: saved, starter, global };
  }
  if (harness === "pi") {
    run(commandLine(harness));
    const extension = piExtensionPath();
    mkdirSync(dirname(extension), { recursive: true });
    const saved = existsSync(extension) ? backup(extension) : null;
    writeFileSync(extension, piExtensionShim());
    const starter = writeStarter(harness, project);
    const global = writeGlobalStarter(harness);
    return { written: [extension], backup: saved, starter, global };
  }
  run(commandLine(harness), { tolerate: ["already exists", "already configured"] });
  const starter = writeStarter(harness, project);
  const global = writeGlobalStarter(harness);
  return { written: [`${harness} mcp config`], starter, global };
}

export function plan(harnesses, { project = process.cwd() } = {}) {
  const out = {};
  for (const harness of harnesses) {
    out[harness] = {
      render: render(harness),
      starter: join(project, ".slicex", "mcp.json"),
      servers: Object.keys(starterConfig(harness, project).servers),
    };
  }
  return out;
}

function parseArgs(argv) {
  const out = { harness: "all", project: process.cwd(), write: false, json: false, gui: false };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--write") out.write = true;
    else if (value === "--json") out.json = true;
    else if (value === "--force") out.force = true;
    else if (value === "--gui") out.gui = true;
    else if (value === "--harness") out.harness = argv[++index];
    else if (value === "--project") out.project = resolve(argv[++index]);
  }
  return out;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const harnesses = args.harness === "all" ? HARNESSES : [args.harness];
  const unknown = harnesses.filter((name) => !HARNESSES.includes(name));
  if (unknown.length) {
    console.error(`unknown harness: ${unknown.join(", ")}. Choose ${HARNESSES.join(", ")} or all.`);
    process.exitCode = 1;
    return;
  }
  const suggestion = guiSuggestion(detectHarnesses());
  if (args.write) {
    const results = {};
    for (const harness of harnesses) {
      results[harness] = apply(harness, {
        project: args.project,
        force: args.force,
        gui: args.gui,
      });
    }
    console.log(JSON.stringify({ ...results, gui: suggestion }, null, 2));
    if (!args.json) {
      console.error(`GUI: ${suggestion.message}`);
      console.error("Budget: tool savings are automatic; the 16K per-turn cap is opt-in (SLICE_X_TURN_BUDGET=16000).");
    }
    return;
  }
  const out = plan(harnesses, { project: args.project });
  if (args.json) {
    console.log(JSON.stringify({ ...out, gui: suggestion }, null, 2));
    return;
  }
  for (const harness of harnesses) {
    console.log(`\n=== ${harness} ===`);
    console.log(out[harness].render);
    console.log(`starter config: ${out[harness].starter}`);
    console.log(`importable servers: ${out[harness].servers.length}`);
  }
  console.log(`\nGUI: ${suggestion.message}`);
  console.log("Budget: tool savings are automatic; the 16K per-turn cap is opt-in (SLICE_X_TURN_BUDGET=16000).");
  console.log("\nDry run. Re-run with --write to apply. Add --gui for the optional OpenCode dashboard command.");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) main();
