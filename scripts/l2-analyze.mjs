#!/usr/bin/env node
// Post-hoc analysis for an L2 paired run. Reads <out>/results.json.
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const dir = resolve(process.argv[2] ?? ".");
const rows = JSON.parse(readFileSync(join(dir, "results.json"), "utf8"));
const pairs = [];
for (const bare of rows.filter((row) => row.arm === "bare")) {
  const l2 = rows.find(
    (row) => row.arm === "l2" && row.task === bare.task && row.repeat === bare.repeat,
  );
  if (l2) pairs.push({ bare, l2 });
}

const sum = (key, arm) => pairs.reduce((n, pair) => n + (pair[arm][key] ?? 0), 0);
const bareTokens = sum("contextTokens", "bare");
const l2Tokens = sum("contextTokens", "l2");
const bareSteps = sum("steps", "bare");
const l2Steps = sum("steps", "l2");
const barePerStep = bareSteps ? bareTokens / bareSteps : 0;
const l2PerStep = l2Steps ? l2Tokens / l2Steps : 0;
const reduction = bareTokens ? (bareTokens - l2Tokens) / bareTokens : 0;
const stepEffect = (l2Steps - bareSteps) * barePerStep;
const perStepEffect = l2Steps * (l2PerStep - barePerStep);

const deltas = pairs.map(({ bare, l2 }) =>
  bare.contextTokens ? (l2.contextTokens - bare.contextTokens) / bare.contextTokens : 0,
);
const mean = deltas.reduce((a, b) => a + b, 0) / (deltas.length || 1);
const sorted = [...deltas].sort((a, b) => a - b);
const median = sorted.length
  ? sorted.length % 2
    ? sorted[(sorted.length - 1) / 2]
    : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2
  : 0;

function bootstrap(values, rounds = 5000) {
  if (!values.length) return [0, 0];
  const means = [];
  for (let i = 0; i < rounds; i += 1) {
    let total = 0;
    for (let j = 0; j < values.length; j += 1) {
      total += values[Math.floor(Math.random() * values.length)];
    }
    means.push(total / values.length);
  }
  means.sort((a, b) => a - b);
  return [means[Math.floor(rounds * 0.025)], means[Math.floor(rounds * 0.975)]];
}
const ci = bootstrap(deltas);
const quality = pairs.length > 0 && pairs.every(({ l2 }) => l2.accepted);

console.log(`pairs: ${pairs.length}`);
console.log(`quality: ${quality ? "PASS" : "FAIL"} (${pairs.filter((p) => p.l2.accepted).length}/${pairs.length} L2 accepted)`);
console.log(`bare: ${bareTokens.toLocaleString("en-US")} tokens, ${bareSteps} steps, ${Math.round(barePerStep).toLocaleString("en-US")}/step`);
console.log(`l2:   ${l2Tokens.toLocaleString("en-US")} tokens, ${l2Steps} steps, ${Math.round(l2PerStep).toLocaleString("en-US")}/step`);
console.log(`total reduction: ${(reduction * 100).toFixed(1)}%`);
console.log(`decomposition: step effect ${Math.round(stepEffect).toLocaleString("en-US")}, per-step effect ${Math.round(perStepEffect).toLocaleString("en-US")}`);
console.log(`pair deltas: mean ${(mean * 100).toFixed(1)}%, median ${(median * 100).toFixed(1)}%, bootstrap 95% CI [${(ci[0] * 100).toFixed(1)}%, ${(ci[1] * 100).toFixed(1)}%]`);
for (const { bare, l2 } of pairs) {
  const delta = bare.contextTokens ? ((l2.contextTokens - bare.contextTokens) / bare.contextTokens) * 100 : 0;
  console.log(`  ${bare.task} r${bare.repeat}: ${bare.contextTokens} -> ${l2.contextTokens} (${delta.toFixed(1)}%), accepted ${l2.accepted}`);
}
