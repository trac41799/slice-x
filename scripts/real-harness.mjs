#!/usr/bin/env node
// Reproducible S2 ("revert the fix") real-harness runs.
//
//   node scripts/real-harness.mjs prepare --repo <git-repo> --fix <sha> \
//     --sources a.py,b.py --out <dir> [--ref <dir>] [--tests a.py] [--lean]
//   node scripts/real-harness.mjs analyze <log...>
//   node scripts/real-harness.mjs pair --file pairs.json --task t \
//     --bare bare.log --lean lean.log [--quality-ok] [--tests-unchanged]
//   node scripts/real-harness.mjs report pairs.json [--json]
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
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
} from "../packages/eval/src/real-harness.js";

function fail(message) {
  console.error(message);
  process.exit(2);
}

function options(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const value = argv[i];
    if (value.startsWith("--")) {
      const key = value.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        out[key] = next;
        i += 1;
      } else {
        out[key] = true;
      }
    } else {
      out._.push(value);
    }
  }
  return out;
}

function git(repo, args) {
  const result = spawnSync("git", ["-C", repo, ...args], { stdio: "inherit" });
  if (result.status !== 0) fail(`git ${args.join(" ")} failed`);
}

function list(value) {
  return String(value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function prepare(argv) {
  const args = options(argv);
  for (const key of ["repo", "fix", "sources", "out"]) {
    if (!args[key]) fail(`prepare needs --${key}`);
  }
  const repo = resolve(args.repo);
  const out = resolve(args.out);
  mkdirSync(out, { recursive: true });

  const tar = resolve(out, ".fix.tar");
  git(repo, ["archive", "--format=tar", "-o", tar, args.fix]);
  const extract = spawnSync("tar", ["-xf", tar, "-C", out], { stdio: "inherit" });
  if (extract.status !== 0) fail("tar extract of the fix tree failed");

  const parentTar = resolve(out, ".parent.tar");
  git(repo, ["archive", "--format=tar", "-o", parentTar, `${args.fix}^`, ...list(args.sources)]);
  const restore = spawnSync("tar", ["-xf", parentTar, "-C", out], { stdio: "inherit" });
  if (restore.status !== 0) fail("tar extract of the parent sources failed");

  if (args.ref) {
    const ref = resolve(args.ref);
    mkdirSync(ref, { recursive: true });
    const refTar = resolve(out, ".ref.tar");
    git(repo, ["archive", "--format=tar", "-o", refTar, args.fix, ...list(args.tests)]);
    const refExtract = spawnSync("tar", ["-xf", refTar, "-C", ref], { stdio: "inherit" });
    if (refExtract.status !== 0) fail("tar extract of the reference tests failed");
  }

  if (args.lean) {
    for (const name of [".opencode", "AGENTS.md"]) {
      const path = resolve(out, name);
      if (existsSync(path)) renameSync(path, `${path}.hidden`);
    }
  }
  console.log(JSON.stringify({ out, fix: args.fix, sources: list(args.sources) }));
}

function analyze(argv) {
  const args = options(argv);
  const rows = args._.map((path) => {
    const metrics = parseStepTokens(decodeLog(readFileSync(path)));
    return { path, ...metrics, stats: stepStats(metrics) };
  });
  console.log(JSON.stringify(rows, null, 2));
}

function pair(argv) {
  const args = options(argv);
  const file = resolve(args.file ?? "pairs.json");
  const bare = parseStepTokens(decodeLog(readFileSync(args.bare)));
  const lean = parseStepTokens(decodeLog(readFileSync(args.lean)));
  if (!isUsableArm(bare)) fail(`${args.bare} has no step_finish events; a provider failure is not a run`);
  if (!isUsableArm(lean)) fail(`${args.lean} has no step_finish events; a provider failure is not a run`);
  const pairs = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
  const row = {
    task: args.task,
    bare,
    lean,
    qualityOk: !args["quality-fail"],
    testsUnchanged: !args["tests-changed"],
    testsVerified: !args["tests-unverified"],
    ...compareArm(bare, lean),
  };
  const index = pairs.findIndex((item) => item.task === row.task);
  if (index >= 0) pairs[index] = row;
  else pairs.push(row);
  writeFileSync(file, `${JSON.stringify(pairs, null, 2)}\n`);
  console.log(JSON.stringify(row, null, 2));
}

function hash(argv) {
  const args = options(argv);
  const paths = list(args.paths);
  const actual = hashFiles(resolve(args.root), paths);
  if (args.expect) {
    const expected = JSON.parse(decodeLog(readFileSync(resolve(args.expect))));
    const ok = verifyHashes(resolve(args.root), paths, expected);
    console.log(ok ? "UNCHANGED" : "CHANGED");
    process.exit(ok ? 0 : 1);
  } else {
    console.log(JSON.stringify(actual, null, 2));
  }
}

function report(argv) {
  const args = options(argv);
  const file = args._[0] ?? args.file;
  if (!file) fail("report needs a pairs file");
  const pairs = JSON.parse(readFileSync(resolve(file), "utf8"));
  const summary = aggregate(pairs);
  const interval = bootstrapPercent(pairs);
  const verdict = gate(summary);
  const output = { ...summary, interval, gate: verdict };
  if (args.json) {
    console.log(JSON.stringify(output, null, 2));
  } else {
    console.log(`tasks ${summary.tasks}  bare ${summary.bareTotal}  lean ${summary.leanTotal}  ${summary.percent.toFixed(1)}%  steps ${summary.bareSteps}->${summary.leanSteps}`);
    for (const row of summary.rows) {
      const hashState = !row.testsUnchanged ? "CHANGED" : row.testsVerified ? "unchanged" : "unverified";
      const p50 = row.bareP50 || row.leanP50 ? `  p50 ${row.bareP50}->${row.leanP50}` : "";
      const p95 = row.bareP95 || row.leanP95 ? `  p95 ${row.bareP95}->${row.leanP95}` : "";
      console.log(`  ${row.task.padEnd(28)} ${row.percent.toFixed(1).padStart(7)}%  steps ${row.bareSteps}->${row.leanSteps}${p50}${p95}  quality ${row.qualityOk ? "ok" : "FAIL"}  tests ${hashState}`);
    }
    console.log(`bootstrap 95% [${interval.lo.toFixed(1)}%, ${interval.hi.toFixed(1)}%] over ${interval.resamples} resamples`);
    console.log(`gate ${verdict.verified ? "PASS" : "FAIL"}${verdict.reasons.length ? `: ${verdict.reasons.join("; ")}` : ""}`);
    console.log(`consistency ${verdict.regressionFree ? "PASS" : "FAIL"}: ${verdict.regressions.length ? verdict.regressions.join(", ") : "no task regressions"}`);
  }
  process.exit(verdict.verified ? 0 : 1);
}

const [command, ...rest] = process.argv.slice(2);
const commands = { prepare, analyze, pair, hash, report };
if (!commands[command]) {
  fail("usage: real-harness.mjs <prepare|analyze|pair|hash|report> ...");
}
commands[command](rest);

