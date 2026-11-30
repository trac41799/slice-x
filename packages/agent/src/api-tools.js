import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative } from "node:path";

export function clip(text, limit = 8000) {
  const value = String(text ?? "");
  if (value.length <= limit) return value;
  return `${value.slice(0, limit)}\n... [${value.length - limit} chars omitted]`;
}

const fn = (name, description, properties, required = []) => ({
  type: "function",
  function: {
    name,
    description,
    parameters: { type: "object", properties, required },
  },
});

const bashTool = fn(
  "bash",
  "Run a PowerShell command in the repository.",
  { command: { type: "string" } },
  ["command"],
);
const writeTool = fn(
  "write",
  "Write a complete file.",
  { filePath: { type: "string" }, content: { type: "string" } },
  ["filePath", "content"],
);
const editTool = fn(
  "edit",
  "Replace one exact string in a file.",
  {
    filePath: { type: "string" },
    oldString: { type: "string" },
    newString: { type: "string" },
  },
  ["filePath", "oldString", "newString"],
);
const readTool = (withSymbol) =>
  fn(
    "read",
    withSymbol
      ? "Read a file, a line window, or one named symbol."
      : "Read a file with line numbers.",
    {
      filePath: { type: "string" },
      offset: { type: "number", description: "1-based first line" },
      limit: { type: "number", description: "maximum lines" },
      ...(withSymbol
        ? { symbol: { type: "string", description: "function/type/const name to return" } }
        : {}),
    },
    ["filePath"],
  );

/** The conventional already-lean baseline: four tools, no symbol read. */
export const BASE_TOOLS = [bashTool, readTool(false), writeTool, editTool];
/** The L2 lean surface: the symbol read is the content-level pointer. */
export const LEAN_TOOLS = [bashTool, readTool(true), writeTool, editTool];

export const SKILL_TOOL = fn(
  "skill",
  "Load a named skill before applying it.",
  { name: { type: "string" } },
  ["name"],
);

export const MCP_TOOL = fn(
  "mcp",
  "Use an on-demand MCP server. action=list shows its tools; describe shows one tool's input schema; call invokes it.",
  {
    server: { type: "string" },
    action: { type: "string", enum: ["list", "describe", "call"] },
    tool: { type: "string" },
    args: { type: "object", additionalProperties: true, description: "Tool arguments" },
  },
  ["server", "action"],
);

export const FULL_TOOLS = [
  ...LEAN_TOOLS,
  fn("glob", "List files matching a glob.", { pattern: { type: "string" } }, ["pattern"]),
  fn("grep", "Search file contents with a regular expression.", { pattern: { type: "string" }, path: { type: "string" } }, ["pattern"]),
  fn("list", "List a directory.", { path: { type: "string" } }, []),
  fn("patch", "Apply a patch.", { patch: { type: "string" } }, ["patch"]),
  fn("todowrite", "Replace the todo list.", { todos: { type: "array", items: { type: "string" } } }, ["todos"]),
  fn("todoread", "Read the todo list.", {}, []),
  fn("webfetch", "Fetch a URL as text.", { url: { type: "string" } }, ["url"]),
  fn("task", "Delegate a subtask.", { description: { type: "string" } }, ["description"]),
  SKILL_TOOL,
  MCP_TOOL,
];

const GLOBAL_SKILLS = join(process.env.USERPROFILE ?? process.env.HOME, ".agents", "skills");

export function skillCatalogue() {
  const out = [];
  try {
    for (const entry of readdirSync(GLOBAL_SKILLS, { withFileTypes: true })) {
      if (entry.isDirectory()) out.push({ name: entry.name, description: "Available skill." });
    }
  } catch {
    // No global catalogue is fine; the repo skill is still listed.
  }
  out.push({ name: "repo-conventions", description: "Project conventions for source changes." });
  out.push({ name: "browser-only", description: "Browser automation recipe for the playwright MCP." });
  return out;
}

export function bareSystem(dir, catalogue = skillCatalogue(), mcpServers = []) {
  const skills = catalogue.map((skill) => `- ${skill.name}: ${skill.description}`).join("\n");
  const mcp = mcpServers.length
    ? `\nMCP servers: ${mcpServers.join(", ")}. Use the mcp tool with action=list/describe/call.`
    : "";
  return `You are a coding agent working in ${dir}.

You have these skills (load one with the skill tool before applying it):
${skills}

If the task names a skill, call the skill tool with that name before any other tool.
Use the available tools. Do not install packages or run build scripts. The repository is TypeScript source; run only \`node --test packages/core/test\` for verification. Do not modify tests. Reply DONE when the task is complete and the tests pass.${mcp}`;
}

export function leanSystem() {
  return "You are slice-x L2, a coding agent. Work in small chunks. Use the tools. If the task names a skill, call the skill tool before editing. If the task names a function or type, pass it as the read symbol argument instead of reading the whole file. If the task requires a browser or another MCP capability, use the mcp tool. Do not install packages or run build scripts; run only `node --test packages/core/test`. Reply DONE when the task is complete and tests pass.";
}

export function leanBareSystem() {
  return "You are slice-x L2, a coding agent. Work in small chunks. Use the tools. If the task names a skill, call the skill tool before editing. If the task requires a browser or another MCP capability, use the mcp tool. Do not install packages or run build scripts; run only `node --test packages/core/test`. Reply DONE when the task is complete and tests pass.";
}

function abs(dir, filePath) {
  const value = String(filePath);
  return isAbsolute(value) ? value : join(dir, value);
}

function readFile(dir, filePath, offset, limit, compress = false, symbol = "") {
  const path = abs(dir, filePath);
  if (!existsSync(path)) return `File not found: ${filePath}`;
  try {
    if (statSync(path).isDirectory()) return `Path is a directory: ${filePath}. Use the list tool.`;
    const lines = readFileSync(path, "utf8").split(/\r?\n/);
    const hasWindow = offset !== undefined || limit !== undefined;
    if (symbol && !hasWindow) {
      const escaped = String(symbol).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const pattern = new RegExp(
        `^(?:export\\s+)?(?:async\\s+)?(?:function|class|interface|type|const)\\s+${escaped}\\b`,
      );
      const start = lines.findIndex((line) => pattern.test(line));
      if (start >= 0) {
        let end = lines.length;
        for (let index = start + 1; index < lines.length; index += 1) {
          if (/^(?:export\s+)?(?:async\s+)?(?:function|class|interface|type|const)\s+/.test(lines[index])) {
            end = index;
            break;
          }
        }
        return clip(
          lines
            .slice(start, end)
            .map((line, index) => `${start + index + 1}: ${line}`)
            .join("\n"),
          4000,
        );
      }
    }
    if (compress && !hasWindow && lines.length > 40) {
      const symbols = [];
      lines.forEach((line, index) => {
        const match = line.match(
          /^(?:export\s+)?(?:async\s+)?(function|class|interface|type|const)\s+([A-Za-z0-9_]+)/,
        );
        if (match) symbols.push({ kind: match[1], name: match[2], line: index + 1 });
      });
      symbols.sort((a, b) => (a.kind === "const" ? 1 : 0) - (b.kind === "const" ? 1 : 0) || a.line - b.line);
      return clip(
        `file: ${filePath} (${lines.length} lines)\nSYMBOLS:\n${symbols
          .slice(0, 30)
          .map((symbol) => `- ${symbol.name} [${symbol.line}]`)
          .join("\n") || "(none)"}\n... read a window with offset/limit ...\n${lines
          .slice(0, 20)
          .map((line, index) => `${index + 1}: ${line}`)
          .join("\n")}`,
        4000,
      );
    }
    const start = Math.max(0, Number(offset ?? 1) - 1);
    const slice = lines.slice(start, start + Number(limit ?? 200));
    return clip(slice.map((line, index) => `${start + index + 1}: ${line}`).join("\n"), 8000);
  } catch (error) {
    return `Read failed: ${error.message}`;
  }
}

/**
 * Test output is mostly passing-test noise. The lean arm keeps the counts and
 * the failure evidence, not the full TAP stream.
 */
export function summarizeTestOutput(command, output) {
  if (!/\b(node\s+--test|npm\s+(run\s+)?test|pnpm\s+test|yarn\s+test|npx\s+.*test)/.test(command)) {
    return output;
  }
  const text = String(output ?? "");
  const pass = text.match(/ℹ pass (\d+)/)?.[1] ?? text.match(/# pass (\d+)/)?.[1];
  const fail = text.match(/ℹ fail (\d+)/)?.[1] ?? text.match(/# fail (\d+)/)?.[1];
  const exit = text.match(/\[exit (\d+)\]/)?.[1];
  if (pass === undefined || fail === undefined) return output;
  if (Number(fail) === 0) {
    return `Tests: ${pass} pass, 0 fail${exit ? ` (exit ${exit})` : ""}.`;
  }
  const failures = text
    .split(/\r?\n/)
    .filter((line) => /✖|not ok|AssertionError|expected|actual|Error/.test(line))
    .slice(0, 20)
    .join("\n");
  return `Tests: ${pass} pass, ${fail} fail${exit ? ` (exit ${exit})` : ""}.\n${failures}`;
}

function writeFile(dir, filePath, content) {
  try {
    const path = abs(dir, filePath);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
    return `Wrote ${filePath} (${String(content).length} chars).`;
  } catch (error) {
    return `Write failed: ${error.message}`;
  }
}

function editFile(dir, filePath, oldString, newString) {
  try {
    const path = abs(dir, filePath);
    if (!existsSync(path)) return `File not found: ${filePath}`;
    if (statSync(path).isDirectory()) return `Path is a directory: ${filePath}.`;
    const text = readFileSync(path, "utf8");
    if (text.includes(oldString)) {
      writeFileSync(path, text.replace(oldString, newString));
      return `Edited ${filePath}.`;
    }
    const normalized = text.replaceAll("\r\n", "\n");
    if (normalized.includes(oldString)) {
      writeFileSync(path, normalized.replace(oldString, newString));
      return `Edited ${filePath} (normalized line endings).`;
    }
    return `ERROR: oldString not found in ${filePath}. Read the file and use the exact text.`;
  } catch (error) {
    return `Edit failed: ${error.message}`;
  }
}

function runBash(dir, command) {
  const child = spawnSync("powershell.exe", ["-NoProfile", "-Command", command], {
    cwd: dir,
    encoding: "utf8",
    timeout: 120_000,
    maxBuffer: 32 * 1024 * 1024,
  });
  return clip(`${child.stdout ?? ""}${child.stderr ?? ""}\n[exit ${child.status ?? "error"}]`, 8000);
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (["node_modules", ".git", "dist", ".slicex"].includes(entry)) continue;
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

function grep(dir, pattern, path = ".") {
  let regex;
  try {
    regex = new RegExp(pattern);
  } catch {
    return `Invalid regex: ${pattern}`;
  }
  const root = abs(dir, path);
  const files = statSync(root).isDirectory() ? walk(root) : [root];
  const hits = [];
  for (const file of files) {
    if (hits.length >= 100) break;
    let text;
    try {
      text = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    text.split(/\r?\n/).forEach((line, index) => {
      if (regex.test(line)) hits.push(`${relative(dir, file)}:${index + 1}: ${clip(line, 200)}`);
    });
  }
  return hits.length ? hits.join("\n") : "No matches.";
}

function globFiles(dir, pattern) {
  const regex = new RegExp(
    "^" + pattern.replaceAll("\\", "/").replace(/[.+^${}()|[\]\\]/g, "\\$&").replaceAll("**", ".*").replaceAll("*", "[^/]*") + "$",
  );
  const hits = walk(dir)
    .map((file) => relative(dir, file).replaceAll("\\", "/"))
    .filter((file) => regex.test(file))
    .slice(0, 100);
  return hits.length ? hits.join("\n") : "No files.";
}

export async function executeTool({ name, args = {}, dir, state = {} }) {
  const compress = (tool, output) => {
    const text = String(output ?? "");
    if (!state.compress || text.length <= 1500) return output;
    if (String(args.filePath ?? "").includes(".slicex/artifacts/")) return output;
    if (String(args.command ?? "").includes(".slicex/artifacts/")) return output;
    const id = `${tool}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const rel = `.slicex/artifacts/${id}.txt`;
    try {
      const path = join(dir, rel);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text);
    } catch {
      return output;
    }
    return `${text.slice(0, 700)}\n... [${text.length - 1000} chars omitted; full output: ${rel}] ...\n${text.slice(-300)}`;
  };

  switch (name) {
    case "bash": {
      const command = String(args.command ?? "");
      const output = runBash(dir, command);
      return compress("bash", state.compress ? summarizeTestOutput(command, output) : output);
    }
    case "read":
      return compress(
        "read",
        readFile(
          dir,
          String(args.filePath ?? ""),
          args.offset,
          args.limit,
          state.compress,
          String(args.symbol ?? ""),
        ),
      );
    case "write":
      return writeFile(dir, String(args.filePath ?? ""), String(args.content ?? ""));
    case "edit":
      return editFile(dir, String(args.filePath ?? ""), String(args.oldString ?? ""), String(args.newString ?? ""));
    case "grep":
      return compress("grep", grep(dir, String(args.pattern ?? ""), String(args.path ?? ".")));
    case "glob":
      return compress("glob", globFiles(dir, String(args.pattern ?? "*")));
    case "list": {
      const path = abs(dir, String(args.path ?? "."));
      try {
        return readdirSync(path).join("\n");
      } catch (error) {
        return `List failed: ${error.message}`;
      }
    }
    case "todowrite":
      state.todos = Array.isArray(args.todos) ? args.todos : [];
      return `Todos: ${state.todos.length}`;
    case "todoread":
      return JSON.stringify(state.todos ?? []);
    case "webfetch": {
      try {
        const res = await fetch(String(args.url ?? ""), { signal: AbortSignal.timeout(20_000) });
        return compress("webfetch", clip(await res.text(), 8000));
      } catch (error) {
        return `Fetch failed: ${error.message}`;
      }
    }
    case "task":
      return "Subagents are not available in this harness.";
    case "patch":
      return "Use edit or write instead of patch.";
    case "skill": {
      const name = String(args.name ?? "");
      const repo = join(dir, "docs", "skills", `${name}.md`);
      const global = join(GLOBAL_SKILLS, name, "SKILL.md");
      for (const path of [repo, global]) {
        if (existsSync(path)) return clip(readFileSync(path, "utf8"), 8000);
      }
      return `Skill not found: ${name}`;
    }
    case "mcp":
      return state.mcp
        ? await state.mcp.handle(args)
        : "MCP is not enabled for this run.";
    default:
      return `Unknown tool: ${name}`;
  }
}
