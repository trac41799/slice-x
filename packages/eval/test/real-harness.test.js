import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  parseStepTokens,
  stepStats,
  compareArm,
  aggregate,
  bootstrapPercent,
  gate,
  hashFiles,
  verifyHashes,
  decodeLog,
  isUsableArm,
} from "../src/real-harness.js";

function finish(tokens) {
  return JSON.stringify({ type: "step_finish", part: { tokens } });
}

function log(tokensList) {
  return [
    JSON.stringify({ type: "step_start" }),
    ...tokensList.map(finish),
    JSON.stringify({ type: "text", part: { text: "done" } }),
  ].join("\n");
}

test("parseStepTokens sums every step and every provider token class", () => {
  const input = log([
    { input: 100, output: 10, reasoning: 5, cache: { read: 1000, write: 20 } },
    { input: 50, output: 7, reasoning: 3, cache: { read: 2000, write: 0 } },
  ]);
  const metrics = parseStepTokens(input);
  assert.equal(metrics.steps, 2);
  assert.equal(metrics.input, 150);
  assert.equal(metrics.cacheRead, 3000);
  assert.equal(metrics.cacheWrite, 20);
  assert.equal(metrics.output, 17);
  assert.equal(metrics.reasoning, 8);
  assert.equal(metrics.total, 3195);
});

test("parseStepTokens ignores malformed lines and tolerates utf16 BOM", () => {
  const input = "\uFEFF" + log([{ input: 10, output: 1, cache: { read: 0, write: 0 } }]) + "\nnot json\n";
  const metrics = parseStepTokens(input);
  assert.equal(metrics.steps, 1);
  assert.equal(metrics.total, 11);
});

test("stepStats reports the per-step context distribution", () => {
  const input = log([
    { input: 10, output: 1, cache: { read: 0, write: 0 } },
    { input: 20, output: 1, cache: { read: 0, write: 0 } },
    { input: 30, output: 1, cache: { read: 0, write: 0 } },
    { input: 40, output: 1, cache: { read: 0, write: 0 } },
    { input: 100, output: 1, cache: { read: 0, write: 0 } },
  ]);
  const metrics = parseStepTokens(input);
  assert.equal(metrics.stepsDetail.length, 5);
  assert.deepEqual(metrics.stepsDetail.map((step) => step.context), [10, 20, 30, 40, 100]);
  const stats = stepStats(metrics, { budgetTokens: 50 });
  assert.equal(stats.count, 5);
  assert.equal(stats.p50, 30);
  assert.equal(stats.p95, 100);
  assert.equal(stats.max, 100);
  assert.equal(stats.overBudget, 1);
});

test("compareArm reports percent and step delta against bare", () => {
  const bare = parseStepTokens(log([{ input: 1000, output: 100 }]));
  const lean = parseStepTokens(log([{ input: 100, output: 10 }, { input: 100, output: 10 }]));
  const row = compareArm(bare, lean);
  assert.equal(row.bareTotal, 1100);
  assert.equal(row.leanTotal, 220);
  assert.equal(row.stepDelta, 1);
  assert.equal(row.percent, -80);
});

test("aggregate sums tasks and flags regressions and quality failures", () => {
  const pairs = [
    { task: "win", bare: { total: 1000, steps: 10 }, lean: { total: 100, steps: 5 }, qualityOk: true, testsUnchanged: true },
    { task: "loss", bare: { total: 1000, steps: 10 }, lean: { total: 1200, steps: 12 }, qualityOk: true, testsUnchanged: true },
    { task: "broken", bare: { total: 1000, steps: 10 }, lean: { total: 100, steps: 5 }, qualityOk: false, testsUnchanged: true },
  ];
  const result = aggregate(pairs);
  assert.equal(result.tasks, 3);
  assert.equal(result.bareTotal, 3000);
  assert.equal(result.leanTotal, 1400);
  assert.equal(result.percent, -53.333333333333336);
  assert.deepEqual(result.regressions, ["loss"]);
  assert.deepEqual(result.qualityFailures, ["broken"]);
  assert.deepEqual(result.dirtyTests, []);
});

test("bootstrapPercent is seeded, paired, and brackets the point estimate", () => {
  const pairs = [
    { bare: { total: 1000 }, lean: { total: 100 } },
    { bare: { total: 1000 }, lean: { total: 900 } },
    { bare: { total: 1000 }, lean: { total: 300 } },
  ];
  const a = bootstrapPercent(pairs, { resamples: 400, seed: 7 });
  const b = bootstrapPercent(pairs, { resamples: 400, seed: 7 });
  assert.deepEqual(a, b);
  assert.ok(a.lo <= a.point + 1e-9);
  assert.ok(a.point <= a.hi + 1e-9);
  assert.ok(a.lo >= -100);
});

test("gate separates the aggregate target from per-task consistency", () => {
  const ok = {
    percent: -55,
    tasks: 3,
    regressions: [],
    qualityFailures: [],
    dirtyTests: [],
  };
  assert.equal(gate(ok).verified, true);
  assert.equal(gate(ok).regressionFree, true);
  assert.equal(gate({ ...ok, percent: -49.9 }).verified, false);
  assert.equal(gate({ ...ok, tasks: 2 }).verified, false);
  assert.equal(gate({ ...ok, qualityFailures: ["t"] }).verified, false);
  assert.equal(gate({ ...ok, dirtyTests: ["t"] }).verified, false);

  const withRegression = gate({ ...ok, regressions: ["loss"] });
  assert.equal(withRegression.verified, true);
  assert.equal(withRegression.regressionFree, false);
  assert.deepEqual(withRegression.regressions, ["loss"]);
});

test("decodeLog handles the UTF-16LE logs written by the Windows harness", () => {
  const text = log([{ input: 5, output: 1 }]);
  const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, "utf16le")]);
  assert.equal(decodeLog(utf16), text);
  assert.equal(decodeLog(Buffer.from(text, "utf8")), text);
  assert.equal(decodeLog(utf16).replace(/^\uFEFF/, ""), text);
});

test("prepare restores parent sources, keeps fix tests, and hides project instructions", () => {
  const repo = mkdtempSync(join(tmpdir(), "slicex-prep-"));
  const task = mkdtempSync(join(tmpdir(), "slicex-task-"));
  const ref = mkdtempSync(join(tmpdir(), "slicex-ref-"));
  const git = (args) => {
    const result = spawnSync("git", ["-C", repo, "-c", "user.name=Test", "-c", "user.email=t@example.com", ...args]);
    assert.equal(result.status, 0, String(result.stderr));
  };
  const init = spawnSync("git", ["init", repo]);
  assert.equal(init.status, 0, String(init.stderr));
  mkdirSync(join(repo, "src"));
  mkdirSync(join(repo, "tests"));
  mkdirSync(join(repo, ".opencode"));
  writeFileSync(join(repo, "src", "app.py"), "VALUE = 1\n");
  writeFileSync(join(repo, "tests", "test_app.py"), "from src.app import VALUE\nassert VALUE == 2\n");
  writeFileSync(join(repo, ".opencode", "config.json"), "{}\n");
  writeFileSync(join(repo, "AGENTS.md"), "project rules\n");
  git(["add", "."]);
  git(["commit", "-m", "parent"]);
  writeFileSync(join(repo, "src", "app.py"), "VALUE = 2\n");
  writeFileSync(join(repo, "tests", "test_app.py"), "from src.app import VALUE\nassert VALUE == 2\n# fix test\n");
  git(["add", "."]);
  git(["commit", "-m", "fix"]);

  const script = fileURLToPath(new URL("../../../scripts/real-harness.mjs", import.meta.url));
  const prepared = spawnSync(process.execPath, [script, "prepare", "--repo", repo, "--fix", "HEAD", "--sources", "src/app.py", "--out", task, "--ref", ref, "--tests", "tests/test_app.py", "--lean"], { encoding: "utf8" });
  assert.equal(prepared.status, 0, prepared.stderr);

  assert.equal(readFileSync(join(task, "src", "app.py"), "utf8").replace(/\r\n/g, "\n"), "VALUE = 1\n");
  assert.match(readFileSync(join(task, "tests", "test_app.py"), "utf8"), /fix test/);
  assert.equal(
    readFileSync(join(ref, "tests", "test_app.py"), "utf8").replace(/\r\n/g, "\n"),
    readFileSync(join(repo, "tests", "test_app.py"), "utf8").replace(/\r\n/g, "\n"),
  );
  assert.equal(existsSync(join(task, ".opencode")), false);
  assert.equal(existsSync(join(task, ".opencode.hidden")), true);
  assert.equal(existsSync(join(task, "AGENTS.md")), false);
  assert.equal(existsSync(join(task, "AGENTS.md.hidden")), true);
});

test("aggregate distinguishes changed tests from unverified tests", () => {
  const base = { task: "t", bare: { total: 10, steps: 1 }, lean: { total: 5, steps: 1 }, qualityOk: true };
  const unverified = aggregate([{ ...base, testsUnchanged: true, testsVerified: false }]);
  assert.deepEqual(unverified.dirtyTests, ["t"]);
  const changed = aggregate([{ ...base, testsUnchanged: false, testsVerified: true }]);
  assert.deepEqual(changed.dirtyTests, ["t"]);
  const ok = aggregate([{ ...base, testsUnchanged: true, testsVerified: true }]);
  assert.deepEqual(ok.dirtyTests, []);
});

test("a provider-failure log is not a usable arm", () => {
  assert.equal(isUsableArm(parseStepTokens("")), false);
  assert.equal(isUsableArm(parseStepTokens(log([{ input: 1, output: 0 }]))), true);
});

test("hashFiles and verifyHashes compare test files byte for byte", () => {
  const root = mkdtempSync(join(tmpdir(), "slicex-hash-"));
  const ref = mkdtempSync(join(tmpdir(), "slicex-ref-"));
  mkdirSync(join(root, "tests"), { recursive: true });
  mkdirSync(join(ref, "tests"), { recursive: true });
  writeFileSync(join(root, "tests", "a.py"), "assert True\n");
  writeFileSync(join(ref, "tests", "a.py"), "assert True\n");
  writeFileSync(join(ref, "tests", "b.py"), "assert False\n");

  const before = hashFiles(ref, ["tests/a.py"]);
  assert.equal(verifyHashes(root, ["tests/a.py"], before), true);

  writeFileSync(join(root, "tests", "a.py"), "assert False\n");
  assert.equal(verifyHashes(root, ["tests/a.py"], before), false);
  assert.deepEqual(Object.keys(hashFiles(root, ["tests/a.py"])), ["tests/a.py"]);
});
