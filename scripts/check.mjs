#!/usr/bin/env node
// Dependency-free repository checks. Run: node scripts/check.mjs
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const failures = [];
let passed = 0;

const pass = (label, detail = "") => {
  passed++;
  console.log(`PASS  ${label}${detail ? ` (${detail})` : ""}`);
};
const fail = (label, detail) => {
  failures.push(`${label}: ${detail}`);
  console.log(`FAIL  ${label} :: ${detail}`);
};

function requireFiles(paths) {
  const missing = paths.filter((p) => !existsSync(join(root, p)));
  if (missing.length) fail("required files", missing.join(", "));
  else pass("required files", `${paths.length}`);
}

function walk(dir) {
  const out = [];
  const abs = join(root, dir);
  if (!existsSync(abs)) return out;
  for (const entry of readdirSync(abs)) {
    const rel = join(dir, entry);
    if (statSync(join(root, rel)).isDirectory()) out.push(...walk(rel));
    else out.push(rel);
  }
  return out;
}

function parseJsonFiles(dirs) {
  const files = dirs.flatMap((d) => walk(d).filter((f) => f.endsWith(".json")));
  for (const f of files) {
    try {
      JSON.parse(readFileSync(join(root, f), "utf8"));
    } catch (err) {
      fail("json parse", `${f} — ${err.message}`);
    }
  }
  if (!failures.some((x) => x.startsWith("json parse"))) pass("json parse", `${files.length} files`);
}

function checkSchemas() {
  const files = walk("spec").filter((f) => f.endsWith(".json"));
  for (const f of files) {
    const schema = JSON.parse(readFileSync(join(root, f), "utf8"));
    if (!schema.$schema || !schema.title || !schema.type) fail("schema shape", f);
  }
  pass("schema shape", `${files.length} schemas`);
}

function checkDocLinks() {
  const index = readFileSync(join(root, "docs/README.md"), "utf8");
  const links = [...index.matchAll(/\]\(([^)]+\.md)\)/g)].map((m) => m[1]);
  const missing = links.filter((l) => !existsSync(join(root, "docs", l)));
  if (missing.length) fail("docs index links", missing.join(", "));
  else pass("docs index links", `${links.length}`);
}

function checkAdrs() {
  const files = walk("docs/adr").filter((f) => /\/\d{4}-.+\.md$/.test(f.replaceAll("\\", "/")));
  const nums = files.map((f) => Number(f.match(/(\d{4})-/)[1])).sort((a, b) => a - b);
  const unique = new Set(nums);
  if (unique.size !== nums.length) fail("adr numbering", "duplicate numbers");
  else pass("adr numbering", `${nums.length} records`);
}

function checkPolicies() {
  const files = walk("harness/policies").filter((f) => f.endsWith(".yaml"));
  for (const f of files) {
    const text = readFileSync(join(root, f), "utf8");
    if (!/^version:\s*1$/m.test(text)) fail("policy shape", f);
  }
  pass("policy shape", `${files.length} policies`);
}

function checkMarkers() {
  const files = walk("docs").filter((f) => f.endsWith(".md"));
  const bad = files.filter((f) => /TODO|TBD|FIXME/.test(readFileSync(join(root, f), "utf8")));
  if (bad.length) fail("no placeholders", bad.join(", "));
  else pass("no placeholders", `${files.length} docs`);
}

const required = [
  "README.md",
  "LICENSE",
  "CONTRIBUTING.md",
  "CHANGELOG.md",
  "docs/README.md",
  "docs/00-overview.md",
  "docs/01-principles.md",
  "docs/02-architecture.md",
  "docs/03-context-budget.md",
  "docs/04-execution-plane.md",
  "docs/05-quality-gates.md",
  "docs/06-interfaces.md",
  "docs/07-adoption.md",
  "docs/08-failure-modes.md",
  "docs/09-glossary.md",
  "docs/adr/0001-lossless-ledger.md",
  "docs/adr/0002-non-destructive-compaction.md",
  "docs/adr/0003-execution-boundary.md",
  "docs/adr/0004-cache-ordering.md",
  "docs/adr/0005-quality-noninferiority.md",
  "spec/event.schema.json",
  "spec/task-state.schema.json",
  "spec/manifest.schema.json",
  "harness/README.md",
  "harness/core/ledger/README.md",
  "harness/core/state/README.md",
  "harness/core/budget/README.md",
  "harness/core/assembler/README.md",
  "harness/core/evidence/README.md",
  "harness/core/execution/README.md",
  "harness/adapters/anthropic/README.md",
  "harness/adapters/openai/README.md",
  "harness/adapters/local/README.md",
  "harness/policies/default.yaml",
  "harness/policies/strict.yaml",
  "harness/evals/needles/basic.json",
  "harness/evals/noninferiority/README.md",
  "examples/minimal-loop/README.md",
];

requireFiles(required);
parseJsonFiles(["spec", "harness/evals"]);
checkSchemas();
checkDocLinks();
checkAdrs();
checkPolicies();
checkMarkers();

const readme = readFileSync(join(root, "README.md"), "utf8");
if (readme.includes("SLICE-X") && readme.includes("Execution")) pass("readme identity");
else fail("readme identity", "missing SLICE-X or execution plane");

console.log(`\nRESULT ${passed}/${passed + failures.length} checks passed`);
if (failures.length) {
  console.log("Failures:");
  for (const f of failures) console.log(`  - ${f}`);
  process.exit(1);
}
