#!/usr/bin/env node
// Deterministic surface-budget check using the measured OpenCode catalog sizes.
import { ContextRouter, ToolSurface, estimateTokens } from "../packages/core/src/index.js";

const EXECUTE_SCHEMA = {
  type: "object",
  properties: { code: { type: "string", description: "Code to run against the tool catalog." } },
  required: ["code"],
};

const SUMMARIES = [
  "shell command execution",
  "read a file",
  "find files by glob",
  "search file contents",
  "edit a file",
  "write a file",
  "delegate a subagent task",
  "fetch a URL",
  "write a todo list",
  "search the web",
  "load a skill",
  "ask the user a question",
  "internal helper",
];
const FILLER = "z".repeat(2400);

const surface = new ToolSurface({ maxEntries: 16, maxIndexTokens: 4000 });
const oldSchemas = [];
for (const [i, summary] of SUMMARIES.entries()) {
  const schema = {
    type: "object",
    properties: {
      a: { type: "string", description: FILLER },
      b: { type: "string", description: FILLER },
    },
  };
  oldSchemas.push(JSON.stringify(schema));
  surface.register({ name: `tool_${i}`, summary, schema, handler: async () => i });
}

const router = new ContextRouter({ maxTokens: 2000 });
const oldBodies = [];
for (let i = 0; i < 20; i += 1) {
  const body = "r".repeat(3400);
  oldBodies.push(body);
  router.add({
    id: `rule_${i}`,
    trigger: [`topic_${i}`],
    path: `rules/rule_${i}.md`,
    summary: `when to use topic ${i}`,
    body,
  });
}

const oldToolTokens = estimateTokens(oldSchemas.join("\n"));
const index = surface.index();
const newToolTokens = index.tokens + estimateTokens(JSON.stringify(EXECUTE_SCHEMA));
const oldSystemTokens = estimateTokens(oldBodies.join("\n"));
const newRouterTokens = router.render().tokens;

console.log("surface       old_tokens new_tokens reduction");
console.log(`tools        ${String(oldToolTokens).padStart(10)} ${String(newToolTokens).padStart(10)} ${(((oldToolTokens - newToolTokens) / oldToolTokens) * 100).toFixed(1)}%`);
console.log(`router       ${String(oldSystemTokens).padStart(10)} ${String(newRouterTokens).padStart(10)} ${(((oldSystemTokens - newRouterTokens) / oldSystemTokens) * 100).toFixed(1)}%`);
console.log(`combined     ${String(oldToolTokens + oldSystemTokens).padStart(10)} ${String(newToolTokens + newRouterTokens).padStart(10)} ${(((oldToolTokens + oldSystemTokens - newToolTokens - newRouterTokens) / (oldToolTokens + oldSystemTokens)) * 100).toFixed(1)}%`);

const failures = [];
if (newToolTokens > 1500) failures.push(`tool surface ${newToolTokens} > 1500`);
if (newRouterTokens > 2000) failures.push(`router ${newRouterTokens} > 2000`);
if (oldToolTokens < 10000) failures.push(`old tool tokens ${oldToolTokens} < 10000`);
if (oldSystemTokens < 10000) failures.push(`old system tokens ${oldSystemTokens} < 10000`);
if (failures.length) {
  console.error("FAIL:", failures.join("; "));
  process.exit(1);
}
console.log("PASS: surface and router are inside the spec budgets");
