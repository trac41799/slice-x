#!/usr/bin/env node
// Claude Code PostToolUse hook. Returns updatedToolOutput, which replaces any
// tool result before the model sees it. The shape of tool_response is
// preserved; only long string leaves are shortened.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { estimateTokens, truncateToTokens } from "@slice-x/core";

const DEFAULT_MAX = Number(process.env.SLICE_X_MAX_TOKENS ?? 4000);
const SAFE = /[^A-Za-z0-9_.-]+/g;

function safe(value) {
  return String(value ?? "tool").replace(SAFE, "_");
}

function collectStrings(value, path = [], out = []) {
  if (typeof value === "string") out.push({ path, value });
  else if (Array.isArray(value)) value.forEach((entry, index) => collectStrings(entry, [...path, index], out));
  else if (value && typeof value === "object") {
    for (const [key, entry] of Object.entries(value)) collectStrings(entry, [...path, key], out);
  }
  return out;
}

function setPath(root, path, value) {
  let cursor = root;
  for (let index = 0; index < path.length - 1; index += 1) cursor = cursor[path[index]];
  cursor[path.at(-1)] = value;
}

function writeArtifact(baseDir, tool, call, raw, json) {
  mkdirSync(baseDir, { recursive: true });
  const name = `claude-${safe(tool)}-${safe(call)}.${json ? "json" : "txt"}`;
  const path = join(baseDir, name);
  writeFileSync(path, raw);
  return path;
}

function metric(path, value) {
  try {
    mkdirSync(join(path, ".."), { recursive: true });
    appendFileSync(path, `${JSON.stringify(value)}\n`);
  } catch {
    // Never block a tool call for metrics.
  }
}

/**
 * Shape-preserving reduction. Strings are shortened in place; objects and
 * arrays keep their keys and types, which Claude validates before accepting
 * updatedToolOutput.
 */
export function reduceResponse(response, { maxTokens = DEFAULT_MAX, tool = "tool", call = "call", cwd = process.cwd() } = {}) {
  if (response === undefined || response === null) return null;
  const serialized = typeof response === "string" ? response : JSON.stringify(response);
  const before = estimateTokens(serialized);
  if (before <= maxTokens) return null;

  const artifactDir = join(cwd, ".slicex", "artifacts");
  const artifactPath = writeArtifact(artifactDir, tool, call, serialized, typeof response !== "string");
  const handle = `L4:claude:${safe(tool)}:${safe(call)}`;
  const header = `[${handle}] ${tool} result reduced: ${before} tokens. Full result: ${artifactPath}\n\n`;

  if (typeof response === "string") {
    const value = header + truncateToTokens(response, Math.max(80, maxTokens - estimateTokens(header)));
    return {
      value,
      tokensBefore: before,
      tokensAfter: estimateTokens(value),
      handle,
      artifactPath,
      reduced: true,
    };
  }

  const clone = structuredClone(response);
  const leaves = collectStrings(clone);
  let target = Math.max(200, maxTokens * 4 - header.length);
  const totalChars = leaves.reduce((sum, leaf) => sum + leaf.value.length, 0) || 1;
  const scale = Math.min(1, target / totalChars);
  for (const leaf of leaves) {
    const keep = Math.max(80, Math.floor(leaf.value.length * scale));
    if (keep < leaf.value.length) leaf.value = `${leaf.value.slice(0, keep)}\n[slice-x truncated]`;
    setPath(clone, leaf.path, leaf.value);
  }
  // JSON escaping can push the estimate over budget; halve the largest leaf
  // until it fits. Bounded so a pathological result still returns.
  for (let attempt = 0; attempt < 24 && estimateTokens(JSON.stringify(clone)) > maxTokens; attempt += 1) {
    const sorted = collectStrings(clone).sort((a, b) => b.value.length - a.value.length);
    const leaf = sorted[0];
    if (!leaf || leaf.value.length <= 80) break;
    setPath(clone, leaf.path, `${leaf.value.slice(0, Math.floor(leaf.value.length / 2))}\n[slice-x truncated]`);
  }
  const largest = collectStrings(clone).sort((a, b) => b.value.length - a.value.length)[0];
  if (largest && header.length < maxTokens * 4) {
    setPath(clone, largest.path, header + largest.value);
  }
  const after = estimateTokens(JSON.stringify(clone));
  return { value: clone, tokensBefore: before, tokensAfter: after, handle, artifactPath, reduced: true };
}

function main() {
  let raw = "";
  try {
    raw = process.stdin.isTTY ? "" : readFileSync(0, "utf8");
  } catch {
    raw = "";
  }
  if (!raw.trim()) return;
  let input;
  try {
    input = JSON.parse(raw);
  } catch {
    return;
  }
  if (input.hook_event_name && input.hook_event_name !== "PostToolUse") return;
  const cwd = input.cwd ?? process.cwd();
  const result = reduceResponse(input.tool_response, {
    maxTokens: DEFAULT_MAX,
    tool: input.tool_name ?? "tool",
    call: input.tool_use_id ?? "call",
    cwd,
  });
  if (!result) return;
  metric(join(cwd, ".slicex", "metrics.jsonl"), {
    ts: new Date().toISOString(),
    sessionID: input.session_id ?? null,
    tool: `claude:${input.tool_name ?? "tool"}`,
    callID: input.tool_use_id ?? null,
    reduced: true,
    tokensBefore: result.tokensBefore,
    tokensAfter: result.tokensAfter,
    saved: Math.max(0, result.tokensBefore - result.tokensAfter),
    handle: result.handle,
  });
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PostToolUse",
        updatedToolOutput: result.value,
      },
    }),
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
