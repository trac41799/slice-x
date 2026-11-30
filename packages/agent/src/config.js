import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The L2 surface. Every disabled tool is a schema the model never receives.
 * `write` and `edit` stay on because they are the cheapest correct way to
 * change a file; bash stays on for tests and inspection.
 */
export const LEAN_TOOLS = {
  bash: true,
  read: true,
  write: true,
  edit: true,
  glob: false,
  grep: false,
  list: false,
  patch: false,
  todowrite: false,
  todoread: false,
  webfetch: false,
  task: false,
  skill: false,
};

export const DEFAULT_AGENT_PROMPT =
  "You are a slice-x worker. Use tools, keep every step small, and never repeat a completed action.";

export function leanConfig({ model, steps = 4, prompt = DEFAULT_AGENT_PROMPT }) {
  return {
    $schema: "https://opencode.ai/config.json",
    model,
    instructions: [],
    mcp: {},
    plugin: [],
    permission: { "*": "allow" },
    agent: {
      slicex: {
        description: "slice-x L2 worker: bounded context, state on disk.",
        mode: "primary",
        model,
        steps,
        prompt,
        tools: { ...LEAN_TOOLS },
      },
    },
  };
}

/**
 * Writes an isolated OpenCode config root. Callers point XDG_CONFIG_HOME at
 * the returned directory, which makes the user's global MCP servers, skills,
 * instructions, and plugins invisible to the L2 worker.
 */
export function writeConfigRoot(root, config) {
  const xdg = join(root, "xdg");
  const opencode = join(xdg, "opencode");
  mkdirSync(opencode, { recursive: true });
  writeFileSync(join(opencode, "opencode.json"), JSON.stringify(config, null, 2));
  return xdg;
}
