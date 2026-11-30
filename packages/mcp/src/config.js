import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";

/**
 * Server entries look like:
 *   "browser": { "command": "npx", "args": ["-y", "@playwright/mcp@latest"] }
 *
 * The proxy only starts a server when the model asks for it, so a large
 * registry costs nothing until it is used.
 */
export function validateConfig(value, source = "config") {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${source}: expected an object`);
  }
  const servers = value.servers ?? {};
  if (typeof servers !== "object" || Array.isArray(servers)) {
    throw new Error(`${source}: "servers" must be an object`);
  }
  const normalized = {};
  for (const [name, entry] of Object.entries(servers)) {
    if (!entry || typeof entry !== "object") {
      throw new Error(`${source}: server "${name}" must be an object`);
    }
    if (typeof entry.command !== "string" || !entry.command.trim()) {
      throw new Error(`${source}: server "${name}" needs a command`);
    }
    const args = entry.args ?? [];
    if (!Array.isArray(args) || args.some((arg) => typeof arg !== "string")) {
      throw new Error(`${source}: server "${name}" args must be strings`);
    }
    const env = entry.env ?? {};
    if (typeof env !== "object" || Array.isArray(env)) {
      throw new Error(`${source}: server "${name}" env must be an object`);
    }
    normalized[name] = {
      command: entry.command,
      args,
      env: Object.fromEntries(Object.entries(env).map(([k, v]) => [k, String(v)])),
      cwd: entry.cwd ?? null,
    };
  }
  const maxTokens = Number(value.maxTokens ?? 4000);
  if (!Number.isFinite(maxTokens) || maxTokens < 200) {
    throw new Error(`${source}: maxTokens must be a number >= 200`);
  }
  let toon;
  if (value.toon === undefined || value.toon === true) toon = "tables";
  else if (value.toon === false) toon = false;
  else if (value.toon === "tables" || value.toon === "auto") toon = value.toon;
  else throw new Error(`${source}: toon must be false, true, "tables", or "auto"`);
  return { maxTokens, toon, servers: normalized };
}

export function configPath({ cwd = process.cwd(), explicit = null } = {}) {
  if (explicit) return resolve(explicit);
  if (process.env.SLICE_X_MCP_CONFIG) return resolve(process.env.SLICE_X_MCP_CONFIG);
  const project = join(cwd, ".slicex", "mcp.json");
  if (existsSync(project)) return project;
  return globalConfigPath();
}

export function globalConfigPath() {
  return join(homedir(), ".slicex", "mcp.json");
}

function readOne(path) {
  if (!existsSync(path)) return null;
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, ""));
  } catch (error) {
    throw new Error(`${path}: ${error.message}`);
  }
  return validateConfig(parsed, path);
}

/**
 * Project servers add to the global registry; a project entry with the same
 * name overrides the global one. A project file does not hide servers the
 * global file defines.
 */
export function loadConfig({ cwd = process.cwd(), explicit = null, global = null } = {}) {
  if (explicit || process.env.SLICE_X_MCP_CONFIG) {
    const path = explicit
      ? resolve(explicit)
      : resolve(process.env.SLICE_X_MCP_CONFIG);
    const loaded = readOne(path);
    return loaded
      ? { path, paths: [path], exists: true, ...loaded }
      : { path, paths: [path], exists: false, maxTokens: 4000, toon: "tables", servers: {} };
  }

  const projectPath = join(cwd, ".slicex", "mcp.json");
  const globalPath = global ? resolve(global) : globalConfigPath();
  const projectConfig = readOne(projectPath);
  const globalConfig = readOne(globalPath);
  const paths = [];
  if (globalConfig) paths.push(globalPath);
  if (projectConfig) paths.push(projectPath);
  if (!projectConfig && !globalConfig) {
    return { path: projectPath, paths, exists: false, maxTokens: 4000, toon: "tables", servers: {} };
  }
  return {
    path: projectConfig ? projectPath : globalPath,
    paths,
    exists: true,
    maxTokens: projectConfig?.maxTokens ?? globalConfig?.maxTokens ?? 4000,
    toon: projectConfig?.toon ?? globalConfig?.toon ?? "tables",
    servers: { ...(globalConfig?.servers ?? {}), ...(projectConfig?.servers ?? {}) },
  };
}

export function artifactDirFor(cwd) {
  return join(cwd, ".slicex", "artifacts");
}

export function resolveServerCwd(entry, baseCwd) {
  if (!entry.cwd) return baseCwd;
  return isAbsolute(entry.cwd) ? entry.cwd : resolve(baseCwd, entry.cwd);
}
