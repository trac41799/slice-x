#!/usr/bin/env node
// Detect which registered harness is present and whether an optional desktop
// dashboard makes sense for it. Pure enough to test with an injected home and
// `which`.
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const CANDIDATES = [
  {
    id: "opencode",
    name: "OpenCode",
    command: "opencode",
    paths: [".config/opencode", ".local/share/opencode"],
    env: ["OPENCODE", "OPENCODE_CONFIG"],
    gui: true,
  },
  {
    id: "claude",
    name: "Claude Code",
    command: "claude",
    paths: [".claude"],
    env: ["CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT"],
    gui: false,
  },
  {
    id: "codex",
    name: "Codex",
    command: "codex",
    paths: [".codex"],
    env: ["CODEX_HOME"],
    gui: false,
  },
  {
    id: "antigravity",
    name: "Antigravity",
    command: "antigravity",
    paths: [".antigravity", ".config/Antigravity"],
    env: ["ANTIGRAVITY"],
    gui: true,
  },
  {
    id: "pi",
    name: "Pi",
    command: "pi",
    paths: [".pi"],
    env: ["PI_HOME"],
    gui: false,
  },
];

function defaultWhich(command) {
  const probe = process.platform === "win32" ? "where" : "which";
  const result = spawnSync(probe, [command], { stdio: "ignore", windowsHide: true });
  return result.status === 0;
}

export function detectHarnesses({ home = homedir(), env = process.env, which = defaultWhich } = {}) {
  return CANDIDATES.map((candidate) => {
    const evidence = [];
    try {
      if (which(candidate.command)) evidence.push(`command:${candidate.command}`);
    } catch {
      // A missing probe is not a detection.
    }
    for (const path of candidate.paths) {
      if (existsSync(join(home, path))) evidence.push(`path:~/${path.replaceAll("\\", "/")}`);
    }
    for (const name of candidate.env) {
      if (env?.[name]) evidence.push(`env:${name}`);
    }
    return {
      id: candidate.id,
      name: candidate.name,
      detected: evidence.length > 0,
      evidence,
      gui: candidate.gui,
    };
  });
}

export function guiSuggestion(detected, { repoRoot = fileURLToPath(new URL("..", import.meta.url)) } = {}) {
  const gui = (detected ?? []).filter((item) => item.detected && item.gui);
  const cli = (detected ?? []).filter((item) => item.detected && !item.gui);
  const script = join(repoRoot, "scripts", "slicex-gui.mjs");
  if (gui.length) {
    return {
      kind: "gui",
      harnesses: gui.map((item) => item.id),
      message: `Detected ${gui.map((item) => item.name).join(", ")}. Optional dashboard: node "${script}" --dir . --open`,
    };
  }
  if (cli.length) {
    return {
      kind: "cli",
      harnesses: cli.map((item) => item.id),
      message: `Detected ${cli.map((item) => item.name).join(", ")}. No desktop GUI hook is registered; use node "scripts/session-stats.mjs" --dir . for terminal stats.`,
    };
  }
  return {
    kind: "none",
    harnesses: [],
    message: "No supported harness detected. Install one, then run the optional dashboard.",
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const detected = detectHarnesses();
  const suggestion = guiSuggestion(detected);
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify({ detected, suggestion }, null, 2));
  } else {
    console.log("Detected harnesses:");
    for (const item of detected) {
      const mark = item.detected ? "[x]" : "[ ]";
      const gui = item.gui ? "GUI" : "CLI";
      const evidence = item.evidence.length ? ` (${item.evidence.join(", ")})` : "";
      console.log(`  ${mark} ${item.name.padEnd(14)} ${gui.padEnd(3)}${evidence}`);
    }
    console.log(`\n${suggestion.message}`);
  }
}
