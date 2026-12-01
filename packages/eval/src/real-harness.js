// Paired real-harness measurement for the OpenCode lean profile.
// Pure functions only: parsing, aggregation, bootstrap, hashing and the gate.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function tokenFields(tokens) {
  return {
    input: Number(tokens?.input ?? 0),
    cacheRead: Number(tokens?.cache?.read ?? 0),
    cacheWrite: Number(tokens?.cache?.write ?? 0),
    output: Number(tokens?.output ?? 0),
    reasoning: Number(tokens?.reasoning ?? 0),
  };
}

// Accepts the raw `opencode run --format json` log, a string or an array of
// lines. A line may be a JSON string or an already-parsed object.
export function parseStepTokens(input) {
  const lines = Array.isArray(input) ? input : String(input).replace(/^\uFEFF/, "").split(/\r?\n/);
  const sum = {
    steps: 0,
    input: 0,
    cacheRead: 0,
    cacheWrite: 0,
    output: 0,
    reasoning: 0,
    total: 0,
    stepsDetail: [],
  };
  for (const line of lines) {
    if (!line) continue;
    let event = line;
    if (typeof line === "string") {
      try {
        event = JSON.parse(line);
      } catch {
        continue;
      }
    }
    if (event?.type !== "step_finish" || !event.part?.tokens) continue;
    const fields = tokenFields(event.part.tokens);
    sum.steps += 1;
    for (const key of ["input", "cacheRead", "cacheWrite", "output", "reasoning"]) {
      sum[key] += fields[key];
    }
    const context = fields.input + fields.cacheRead + fields.cacheWrite;
    const total = context + fields.output + fields.reasoning;
    sum.total += total;
    sum.stepsDetail.push({ index: sum.steps, context, total, ...fields });
  }
  return sum;
}

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  // Nearest-rank percentile: p95 of five values is the maximum, not the
  // fourth value. This matches the way the gate states a per-step ceiling.
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[index];
}

/** Per-step context distribution, used by the budget-compliance gate. */
export function stepStats(metrics, { budgetTokens = 0 } = {}) {
  const detail = Array.isArray(metrics?.stepsDetail) ? metrics.stepsDetail : [];
  const values = detail.map((step) => step.context);
  return {
    count: values.length,
    min: values.length ? Math.min(...values) : 0,
    p50: percentile(values, 0.5),
    p90: percentile(values, 0.9),
    p95: percentile(values, 0.95),
    max: values.length ? Math.max(...values) : 0,
    mean: values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0,
    overBudget: budgetTokens > 0 ? values.filter((value) => value > budgetTokens).length : 0,
  };
}

// The Windows harness writes UTF-16LE with a BOM via Tee-Object; the same
// parser must also accept plain UTF-8 pipeline output.
export function decodeLog(buffer) {
  if (typeof buffer === "string") return buffer.replace(/^\uFEFF/, "");
  const bytes = Buffer.from(buffer);
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return bytes.subarray(2).toString("utf16le");
  }
  return bytes.toString("utf8").replace(/^\uFEFF/, "");
}

export function isUsableArm(metrics) {
  return Boolean(metrics) && Number(metrics.steps) > 0 && Number(metrics.total) > 0;
}

export function compareArm(bare, lean) {
  const percent = bare.total === 0 ? 0 : ((lean.total - bare.total) / bare.total) * 100;
  return {
    bareTotal: bare.total,
    leanTotal: lean.total,
    percent,
    bareSteps: bare.steps,
    leanSteps: lean.steps,
    stepDelta: lean.steps - bare.steps,
    bareP50: stepStats(bare).p50,
    leanP50: stepStats(lean).p50,
    bareP95: stepStats(bare).p95,
    leanP95: stepStats(lean).p95,
    bareMax: stepStats(bare).max,
    leanMax: stepStats(lean).max,
  };
}

export function aggregate(pairs) {
  const rows = pairs.map((pair) => ({
    task: pair.task,
    ...compareArm(pair.bare, pair.lean),
    qualityOk: pair.qualityOk !== false,
    testsUnchanged: pair.testsUnchanged !== false,
    testsVerified: pair.testsVerified !== false,
  }));
  const bareTotal = rows.reduce((sum, row) => sum + row.bareTotal, 0);
  const leanTotal = rows.reduce((sum, row) => sum + row.leanTotal, 0);
  const percent = bareTotal === 0 ? 0 : ((leanTotal - bareTotal) / bareTotal) * 100;
  return {
    tasks: rows.length,
    bareTotal,
    leanTotal,
    percent,
    bareSteps: rows.reduce((sum, row) => sum + row.bareSteps, 0),
    leanSteps: rows.reduce((sum, row) => sum + row.leanSteps, 0),
    stepDelta: rows.reduce((sum, row) => sum + row.stepDelta, 0),
    rows,
    regressions: rows.filter((row) => row.leanTotal > row.bareTotal).map((row) => row.task),
    qualityFailures: rows.filter((row) => !row.qualityOk).map((row) => row.task),
    dirtyTests: rows.filter((row) => !row.testsUnchanged || !row.testsVerified).map((row) => row.task),
  };
}

function mulberry32(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Paired bootstrap over tasks: resample whole tasks with replacement. The
// point estimate is the observed aggregate; the interval says how much the
// sample size itself could move it.
export function bootstrapPercent(pairs, { resamples = 2000, seed = 42 } = {}) {
  const totals = pairs.map((pair) => ({ bare: pair.bare.total, lean: pair.lean.total }));
  const bareTotal = totals.reduce((sum, row) => sum + row.bare, 0);
  const leanTotal = totals.reduce((sum, row) => sum + row.lean, 0);
  const point = bareTotal === 0 ? 0 : ((leanTotal - bareTotal) / bareTotal) * 100;
  if (totals.length === 0) return { point: 0, lo: 0, hi: 0, resamples, seed };
  const random = mulberry32(seed);
  const draws = [];
  for (let i = 0; i < resamples; i += 1) {
    let bare = 0;
    let lean = 0;
    for (let j = 0; j < totals.length; j += 1) {
      const pick = totals[Math.floor(random() * totals.length)];
      bare += pick.bare;
      lean += pick.lean;
    }
    draws.push(bare === 0 ? 0 : ((lean - bare) / bare) * 100);
  }
  draws.sort((a, b) => a - b);
  const at = (q) => draws[Math.min(draws.length - 1, Math.max(0, Math.floor(q * draws.length)))];
  return { point, lo: at(0.025), hi: at(0.975), resamples, seed };
}

// The target is aggregate: at least 50% fewer tokens, quality held, tests
// untouched, on at least three paired tasks. Per-task regressions are reported
// separately as consistency, not folded into the target. A uniform claim needs
// both.
export function gate(report, { minTasks = 3, threshold = -50 } = {}) {
  const reasons = [];
  if ((report.tasks ?? 0) < minTasks) reasons.push(`sample: ${report.tasks ?? 0} < ${minTasks} tasks`);
  if (!(report.percent <= threshold)) reasons.push(`aggregate: ${Number(report.percent ?? 0).toFixed(1)}% > ${threshold}%`);
  if ((report.qualityFailures ?? []).length) reasons.push(`quality: ${report.qualityFailures.join(", ")}`);
  if ((report.dirtyTests ?? []).length) reasons.push(`tests changed or unverified: ${report.dirtyTests.join(", ")}`);
  const regressions = report.regressions ?? [];
  return {
    verified: reasons.length === 0,
    regressionFree: regressions.length === 0,
    regressions,
    reasons,
  };
}

export function hashFiles(root, paths) {
  const out = {};
  for (const path of paths) {
    out[path] = createHash("sha256").update(readFileSync(join(root, path))).digest("hex");
  }
  return out;
}

export function verifyHashes(root, paths, expected) {
  return paths.every((path) => {
    const actual = hashFiles(root, [path])[path];
    return expected[path] === actual;
  });
}
