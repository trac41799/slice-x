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
  const files = walk("harness/policies").filter((f) => f.endsWith(".json"));
  const issues = [];
  for (const f of files) {
    let p;
    try {
      p = JSON.parse(readFileSync(join(root, f), "utf8"));
    } catch (err) {
      issues.push(`${f}: ${err.message}`);
      continue;
    }
    if (p.version !== 1) issues.push(`${f}: version must be 1`);
    const { softRatio, hardRatio, emergencyRatio } = p.compaction;
    if (!(softRatio < hardRatio && hardRatio < emergencyRatio)) {
      issues.push(`${f}: require soft < hard < emergency`);
    }
    const bucketSum = Object.values(p.budget.buckets).reduce((a, b) => a + b, 0);
    if (Math.abs(bucketSum - 1) > 1e-9) issues.push(`${f}: buckets sum to ${bucketSum}`);
    for (const window of [65536, 131072, 262144]) {
      const usable = window * p.budget.usableRatio;
      const c = p.budget.caps;
      const r = p.budget.capRatios;
      const effective = {
        l1: Math.min(c.l1Tokens, r.l1 * usable),
        l3: Math.min(c.l3IndexTokens, r.l3Index * usable),
        l2: Math.min(c.l2CheckpointTokens, r.l2Checkpoint * usable),
        surface: Math.min(c.toolSurfaceTokens, r.toolSurface * usable),
        inline: Math.min(c.inlineResultTokens, r.inlineResult * usable),
        keep: Math.min(p.compaction.keepRecentCap, p.compaction.keepRecentRatio * usable),
      };
      const pinned = effective.l1 + effective.l3 + effective.l2 + effective.surface;
      const lhs = pinned + effective.keep + effective.inline;
      const rhs = (p.compaction.hardRatio - 0.1) * usable;
      if (lhs > rhs) {
        issues.push(
          `${f}@${window}: compaction storm risk ${lhs.toFixed(0)} > ${rhs.toFixed(0)}`
        );
      }
    }
  }
  if (issues.length) fail("policy budget", issues.join("; "));
  else pass("policy budget", `${files.length} profiles × 3 windows`);
}

function checkMarkers() {
  const files = walk("docs").filter((f) => f.endsWith(".md"));
  const bad = files.filter((f) => /TODO|TBD|FIXME/.test(readFileSync(join(root, f), "utf8")));
  if (bad.length) fail("no placeholders", bad.join(", "));
  else pass("no placeholders", `${files.length} docs`);
}

function checkRuntime() {
  const manifests = [
    "packages/core/src/index.js",
    "packages/runtime/src/index.js",
    "packages/opencode/src/plugin.js",
    "packages/mcp/src/server.js",
  ];
  const missing = manifests.filter((f) => !existsSync(join(root, f)));
  if (missing.length) {
    fail("runtime entrypoints", missing.join(", "));
    return;
  }
  pass("runtime entrypoints", `${manifests.length}`);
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
  "docs/10-plugin.md",
  "docs/spec/runtime.spec.md",
  "docs/spec/x-plane.spec.md",
  "docs/plan/runtime-plan.md",
  "docs/11-conformance.md",
  "docs/12-l2-runner.md",
  "docs/13-monitoring.md",
  "docs/14-distribution.md",
  "docs/15-gui.md",
  "docs/integrations/opencode.md",
  "docs/qa/pilot-2026-11-30.md",
  "docs/qa/spec-review-2026-11-30.md",
  "docs/qa/real-validation-2026-11-30.md",
  "docs/qa/rca-real-token-2026-11-30.md",
  "docs/qa/l2-validation-2026-11-30.md",
  "docs/qa/l2-holdout-2026-11-30.md",
  "docs/qa/l2-mcp-2026-11-30.md",
  "docs/qa/context-compaction-2026-11-30.md",
  "docs/qa/distribution-2026-11-30.md",
  "docs/qa/toon-2026-11-30.md",
  "docs/qa/terminal-bench.md",
  "docs/adr/0011-opencode-tool-boundary.md",
  "docs/adr/0012-baseline-adjusted-occupancy.md",
  "docs/adr/0013-total-tokens-and-l1.md",
  "docs/adr/0014-l2-lean-runner.md",
  "docs/adr/0001-lossless-ledger.md",
  "docs/adr/0002-non-destructive-compaction.md",
  "docs/adr/0003-execution-boundary.md",
  "docs/adr/0004-cache-ordering.md",
  "docs/adr/0005-quality-noninferiority.md",
  "docs/adr/0006-cache-breakpoint-placement.md",
  "docs/adr/0007-two-tier-noninferiority.md",
  "docs/adr/0008-graduated-compaction.md",
  "docs/adr/0009-optcompact-scheduler.md",
  "docs/adr/0010-one-plugin-composed.md",
  "docs/integrations/optcompact.md",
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
  "harness/adapters/optcompact/README.md",
  "harness/policies/default.json",
  "harness/policies/strict.json",
  "harness/evals/needles/basic.json",
  "harness/evals/noninferiority/README.md",
  "examples/minimal-loop/README.md",
  "package.json",
  "packages/core/package.json",
  "packages/core/src/index.js",
  "packages/core/src/ledger.js",
  "packages/core/src/state.js",
  "packages/core/src/budget.js",
  "packages/core/src/layers.js",
  "packages/core/src/assembler.js",
  "packages/core/src/scheduler.js",
  "packages/core/src/evidence.js",
  "packages/core/src/execution.js",
  "packages/core/src/tool-surface.js",
  "packages/core/src/code-mode.js",
  "packages/core/src/router.js",
  "packages/core/src/conformance.js",
  "packages/runtime/package.json",
  "packages/runtime/src/index.js",
  "packages/runtime/src/runtime.js",
  "packages/opencode/package.json",
  "packages/opencode/src/index.js",
  "packages/opencode/src/session.js",
  "packages/opencode/src/plugin.js",
  "packages/opencode/src/reduce.js",
  "packages/eval/package.json",
  "packages/eval/src/index.js",
  "packages/eval/src/real-fixtures.js",
  "packages/eval/src/real-runner.js",
  "packages/eval/src/real-cli.js",
  "packages/eval/src/l2-runner.js",
  "packages/eval/src/l2-cli.js",
  "packages/agent/package.json",
  "packages/agent/src/index.js",
  "packages/agent/src/config.js",
  "packages/agent/src/events.js",
  "packages/agent/src/state.js",
  "packages/agent/src/git.js",
  "packages/agent/src/run.js",
  "packages/agent/src/loop.js",
  "packages/agent/src/cli.js",
  "packages/agent/src/api.js",
  "packages/agent/src/api-tools.js",
  "packages/agent/src/api-agent.js",
  "packages/agent/src/mcp.js",
  "packages/claude/package.json",
  "packages/claude/hook.mjs",
  "packages/claude/test/hook.test.js",
  "packages/pi/package.json",
  "packages/pi/src/extension.js",
  "packages/pi/test/extension.test.js",
  "packages/mcp/package.json",
  "packages/mcp/src/index.js",
  "packages/mcp/src/config.js",
  "packages/mcp/src/upstream.js",
  "packages/mcp/src/proxy.js",
  "packages/mcp/src/server.js",
  "packages/mcp/src/toon.js",
  "packages/mcp/test/proxy.test.js",
  "packages/mcp/test/toon.test.js",
  "scripts/install-harness.mjs",
  "scripts/slicex-gui.mjs",
  "scripts/detect-harness.mjs",
  "scripts/dist-check.mjs",
  "scripts/session-stats.mjs",
  "scripts/api-eval.mjs",
  "scripts/mcp-eval.mjs",
  "scripts/mcp-noproxy.mjs",
  "scripts/floor-eval.mjs",
  "scripts/l2-analyze.mjs",
  "scripts/l2-combine.mjs",
  "scripts/test.mjs",
];

requireFiles(required);
parseJsonFiles(["spec", "harness/evals", "harness/policies"]);
checkSchemas();
checkDocLinks();
checkAdrs();
checkPolicies();
checkMarkers();
checkRuntime();

const readme = readFileSync(join(root, "README.md"), "utf8");
if (readme.includes("SLICE-X") && readme.includes("Execution")) pass("readme identity");
else fail("readme identity", "missing SLICE-X or execution plane");

console.log(`\nRESULT ${passed}/${passed + failures.length} checks passed`);
if (failures.length) {
  console.log("Failures:");
  for (const f of failures) console.log(`  - ${f}`);
  process.exit(1);
}
