#!/usr/bin/env node
// Verifies that the per-turn budget spec still points at real code and tests.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const defaultRoot = fileURLToPath(new URL("..", import.meta.url));
const specPath = "docs/spec/per-turn-budget.spec.md";
const codePath = "packages/opencode/src/turn-budget.js";

export function extractAnchors(text) {
  const match = String(text ?? "").match(/```json spec-anchors\r?\n([\s\S]*?)```/);
  if (!match) throw new Error(`missing \`json spec-anchors\` block in ${specPath}`);
  const parsed = JSON.parse(match[1]);
  if (!parsed || !Array.isArray(parsed.anchors)) {
    throw new Error("spec-anchors must contain an anchors array");
  }
  return parsed;
}

export function checkSpecDrift({ rootDir = defaultRoot } = {}) {
  const failures = [];
  const specFile = join(rootDir, specPath);
  if (!existsSync(specFile)) {
    return { ok: false, count: 0, failures: [`missing spec: ${specPath}`] };
  }
  let parsed;
  try {
    parsed = extractAnchors(readFileSync(specFile, "utf8"));
  } catch (error) {
    return { ok: false, count: 0, failures: [error.message] };
  }

  const codeFile = join(rootDir, codePath);
  if (!existsSync(codeFile)) {
    failures.push(`missing code file: ${codePath}`);
  } else {
    const code = readFileSync(codeFile, "utf8");
    const match = code.match(/TURN_BUDGET_SCHEMA_VERSION\s*=\s*(\d+)/);
    if (!match) {
      failures.push(`missing TURN_BUDGET_SCHEMA_VERSION in ${codePath}`);
    } else if (Number(match[1]) !== Number(parsed.schemaVersion)) {
      failures.push(
        `schemaVersion ${parsed.schemaVersion} != TURN_BUDGET_SCHEMA_VERSION ${match[1]}`,
      );
    }
  }

  const ids = new Set();
  for (const anchor of parsed.anchors) {
    const id = anchor?.id ?? "(no id)";
    if (!anchor?.file) {
      failures.push(`${id}: missing file`);
      continue;
    }
    ids.add(id);
    const file = join(rootDir, anchor.file);
    if (!existsSync(file)) {
      failures.push(`${id}: missing file ${anchor.file}`);
      continue;
    }
    const text = readFileSync(file, "utf8");
    if (anchor.symbol && !text.includes(anchor.symbol)) {
      failures.push(`${id}: symbol not found: ${anchor.symbol}`);
    }
    if (anchor.test) {
      const testFile = join(rootDir, anchor.test);
      if (!existsSync(testFile)) {
        failures.push(`${id}: missing test ${anchor.test}`);
      } else if (anchor.testName) {
        const testText = readFileSync(testFile, "utf8");
        if (!testText.includes(anchor.testName)) {
          failures.push(`${id}: test not found: ${anchor.testName}`);
        }
      }
    }
  }

  return {
    ok: failures.length === 0,
    count: parsed.anchors.length,
    ids: [...ids],
    failures,
  };
}

if (process.argv[1] && process.argv[1].endsWith("spec-drift.mjs")) {
  const result = checkSpecDrift();
  if (!result.ok) {
    console.error(`FAIL spec drift (${result.count} anchors)`);
    for (const failure of result.failures) console.error(`  - ${failure}`);
    process.exit(1);
  }
  console.log(`PASS spec drift (${result.count} anchors)`);
  console.log(`  requirements: ${result.ids.join(", ")}`);
}
