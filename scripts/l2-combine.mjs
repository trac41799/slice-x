#!/usr/bin/env node
// Combines a bare results file and an L2 results file into one paired set.
// Usage: node scripts/l2-combine.mjs <bare.json> <l2.json> <outDir>
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const [barePath, l2Path, outArg] = process.argv.slice(2);
if (!barePath || !l2Path || !outArg) {
  console.error("usage: node scripts/l2-combine.mjs <bare.json> <l2.json> <outDir>");
  process.exit(2);
}
const outDir = resolve(outArg);
mkdirSync(outDir, { recursive: true });
const bare = JSON.parse(readFileSync(resolve(barePath), "utf8"))
  .filter((row) => row.arm === "bare" && row.steps > 0 && row.contextTokens > 0)
  .map((row) => ({ ...row, arm: "bare" }));
const l2 = JSON.parse(readFileSync(resolve(l2Path), "utf8")).filter(
  (row) => row.arm === "l2",
);
const rows = [...bare, ...l2];
writeFileSync(join(outDir, "results.json"), JSON.stringify(rows, null, 2));
console.log(`combined ${bare.length} bare + ${l2.length} l2 rows -> ${join(outDir, "results.json")}`);
