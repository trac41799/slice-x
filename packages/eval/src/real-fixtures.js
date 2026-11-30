import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const DEFAULT_REPO = "C:\\Users\\TracNguyen\\optcompact-src";
const SLICE_ROOT = fileURLToPath(new URL("../../..", import.meta.url));

const hidden = (importUrl, body) => `import test from "node:test";
import assert from "node:assert/strict";
import { ${body.imports} } from ${JSON.stringify(importUrl)};

${body.tests}
`;

export const REAL_TASKS = [
  {
    id: "occupancy-zero",
    file: "packages/core/src/occupancy.ts",
    replace: ["input.providerTokens > 0", "input.providerTokens >= 0"],
    prompt:
      "A regression was introduced in packages/core/src/occupancy.ts: a provider sample of zero tokens is not a usable sample. selectOccupancy must fall back to surfaceTokens and report source \"surface\" when providerTokens is 0, while keeping the routeChanged behavior unchanged. Read TASK.md, fix the source only, do not modify tests, and run `node --test packages/core/test`. Reply DONE when green.",
    hidden: (url) =>
      hidden(url, {
        imports: "selectOccupancy",
        tests: `test("zero provider tokens fall back to the surface estimate", () => {
  const sample = selectOccupancy({ providerTokens: 0, surfaceTokens: 42000, capacityTokens: 100000 });
  assert.equal(sample.source, "surface");
  assert.equal(sample.usedTokens, 42000);
});`,
      }),
  },
  {
    id: "distortion-negative",
    file: "packages/core/src/fidelity.ts",
    replace: ["const span = Math.max(0, spanTokens);", "const span = spanTokens;"],
    prompt:
      "A regression was introduced in packages/core/src/fidelity.ts: distortionFloor must treat a negative spanTokens as zero. Fix the source only, do not modify tests, and run `node --test packages/core/test`. Reply DONE when green.",
    hidden: (url) =>
      hidden(url, {
        imports: "defaultParams, distortionFloor",
        tests: `test("a negative span has the same floor as zero", () => {
  const params = defaultParams();
  assert.equal(distortionFloor(-5000, params), distortionFloor(0, params));
});`,
      }),
  },
  {
    id: "fidelity-negative-ratio",
    file: "packages/core/src/fidelity.ts",
    replace: ["const ratio = Math.min(1, Math.max(0, input.retentionRatio));", "const ratio = Math.min(1, input.retentionRatio);"],
    prompt:
      "A regression was introduced in packages/core/src/fidelity.ts: summaryFidelity must clamp a negative retentionRatio to zero. Fix the source only, do not modify tests, and run `node --test packages/core/test`. Reply DONE when green.",
    hidden: (url) =>
      hidden(url, {
        imports: "defaultParams, summaryFidelity",
        tests: `test("a negative retention ratio is clamped to zero", () => {
  const params = defaultParams();
  const negative = summaryFidelity({ retentionRatio: -0.5, spanTokens: 50000, type: "file", params });
  const zero = summaryFidelity({ retentionRatio: 0, spanTokens: 50000, type: "file", params });
  assert.equal(negative, zero);
});`,
      }),
  },
  {
    id: "checkpoint-post",
    file: "packages/core/src/checkpoint.ts",
    replace: [
      "const postTokens = Math.min(input.contextTokens, input.checkpointTokens + input.tailTokens);",
      "const postTokens = input.checkpointTokens + input.tailTokens;",
    ],
    prompt:
      "A regression was introduced in packages/core/src/checkpoint.ts: postTokens must never exceed contextTokens. Restore the bound. Fix the source only, do not modify tests, and run `node --test packages/core/test`. Reply DONE when green.",
    hidden: (url) =>
      hidden(url, {
        imports: "decideCheckpoint",
        tests: `test("post tokens never exceed the pre-checkpoint context", () => {
  const decision = decideCheckpoint({
    occupancy: 0.5,
    atBoundary: true,
    contextTokens: 5000,
    windowTokens: 200000,
    checkpointTokens: 4000,
    tailTokens: 2000
  });
  assert.ok(decision.postTokens <= 5000);
});`,
      }),
  },
  {
    id: "anchor-case",
    file: "packages/core/src/metrics.ts",
    replace: ["const key = raw.toLowerCase();", "const key = raw;"],
    prompt:
      "A regression was introduced in packages/core/src/metrics.ts: extractAnchors must deduplicate case-insensitively. Restore that behavior. Fix the source only, do not modify tests, and run `node --test packages/core/test`. Reply DONE when green.",
    hidden: (url) =>
      hidden(url, {
        imports: "extractAnchors",
        tests: `test("anchors deduplicate case-insensitively", () => {
  const anchors = extractAnchors("Policy.ts and policy.ts");
  assert.equal(anchors.filter((a) => a.text.toLowerCase() === "policy.ts").length, 1);
});`,
      }),
  },
  {
    id: "holdout-capacity-zero",
    file: "packages/core/src/occupancy.ts",
    replace: ["if (!(input.capacityTokens > 0))", "if (!(input.capacityTokens >= 0))"],
    prompt:
      "A regression was introduced in packages/core/src/occupancy.ts: a capacityTokens of zero is accepted, but the capacity must be strictly positive. Restore the check. Fix the source only, do not modify tests, and run `node --test packages/core/test`. Reply DONE when green.",
    hidden: (url) =>
      hidden(url, {
        imports: "selectOccupancy",
        tests: `test("zero capacity is rejected", () => {
  assert.throws(() => selectOccupancy({ providerTokens: 10, surfaceTokens: 20, capacityTokens: 0 }));
});`,
      }),
  },
  {
    id: "holdout-retention-over-one",
    file: "packages/core/src/fidelity.ts",
    replace: ["const ratio = Math.min(1, Math.max(0, input.retentionRatio));", "const ratio = Math.max(0, input.retentionRatio);"],
    prompt:
      "A regression was introduced in packages/core/src/fidelity.ts: summaryFidelity accepts a retentionRatio above 1. Clamp it to 1. Fix the source only, do not modify tests, and run `node --test packages/core/test`. Reply DONE when green.",
    hidden: (url) =>
      hidden(url, {
        imports: "defaultParams, summaryFidelity",
        tests: `test("a retention ratio above one clamps to one", () => {
  const params = defaultParams();
  const over = summaryFidelity({ retentionRatio: 2, spanTokens: 50000, type: "file", params });
  const one = summaryFidelity({ retentionRatio: 1, spanTokens: 50000, type: "file", params });
  assert.equal(over, one);
});`,
      }),
  },
  {
    id: "holdout-skill-conventions",
    file: "packages/core/src/occupancy.ts",
    replace: ["input.providerTokens > 0", "input.providerTokens >= 0"],
    prompt:
      "A regression was introduced in packages/core/src/occupancy.ts: a provider sample of zero tokens is treated as usable and must fall back to the surface estimate. Fix the source. Apply the `repo-conventions` skill to this change. Do not modify tests, run `node --test packages/core/test`, and reply DONE when green.",
    files: {
      "docs/skills/repo-conventions.md":
        "# repo-conventions\n\nWhen changing `packages/core/src/occupancy.ts`, do exactly these two things:\n\n1. In `packages/core/src/occupancy.ts`, add:\n\n   ```ts\n   export const OCCUPANCY_REVISION = 7;\n   ```\n\n2. In `packages/core/src/index.ts`, re-export it by changing the occupancy export to:\n\n   ```ts\n   export { selectOccupancy, OCCUPANCY_REVISION, type OccupancyInput, type OccupancySample } from './occupancy.ts';\n   ```\n\nDo not modify tests.\n",
    },
    hidden: (url) =>
      hidden(url, {
        imports: "selectOccupancy, OCCUPANCY_REVISION",
        tests: `test("zero provider tokens fall back and the convention is applied", () => {
  const sample = selectOccupancy({ providerTokens: 0, surfaceTokens: 42000, capacityTokens: 100000 });
  assert.equal(sample.source, "surface");
  assert.equal(sample.usedTokens, 42000);
  assert.equal(OCCUPANCY_REVISION, 7);
});`,
      }),
  },
];

export function realTaskList() {
  return REAL_TASKS.map((task) => ({ id: task.id, prompt: task.prompt }));
}

export function realTaskById(id) {
  return REAL_TASKS.find((task) => task.id === id) ?? null;
}

function copyFilter(source) {
  const normalized = source.replaceAll("\\", "/");
  return !/\/(\.git|node_modules|dist|\.slicex)(\/|$)/.test(normalized);
}

export function prepareRealTask({
  root,
  taskId,
  arm,
  repeat = 1,
  baseRepo = process.env.SLICE_X_REAL_REPO ?? DEFAULT_REPO,
}) {
  const task = realTaskById(taskId);
  if (!task) throw new Error(`unknown real task: ${taskId}`);
  // Unique per run: a repeat never inherits source, stray files, or a ledger,
  // and Windows never has to delete a directory a child process still holds.
  const nonce = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const dir = join(root, arm, taskId, `r${repeat}-${nonce}`);
  mkdirSync(dir, { recursive: true });
  cpSync(baseRepo, dir, { recursive: true, filter: copyFilter });

  const sourcePath = join(dir, task.file);
  const source = readFileSync(sourcePath, "utf8");
  const [from, to] = task.replace;
  if (!source.includes(from)) {
    throw new Error(`${taskId}: mutation target not found in ${task.file}`);
  }
  writeFileSync(sourcePath, source.replace(from, to));
  writeFileSync(join(dir, "TASK.md"), `# ${task.id}\n\n${task.prompt}\n`);
  for (const [rel, content] of Object.entries(task.files ?? {})) {
    const target = join(dir, rel);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }

  if (arm === "plugin") {
    const pluginDir = join(dir, ".opencode", "plugin");
    mkdirSync(pluginDir, { recursive: true });
    const url = pathToFileURL(join(SLICE_ROOT, "packages", "opencode", "src", "plugin.js")).href;
    writeFileSync(join(pluginDir, "slice-x.js"), `export { default } from ${JSON.stringify(url)};\n`);
  }

  const hiddenDir = join(root, "hidden");
  mkdirSync(hiddenDir, { recursive: true });
  const importUrl = pathToFileURL(join(dir, "packages", "core", "src", "index.ts")).href;
  // Unique per run: a later preparation for the same task must never overwrite
  // the hidden test that belongs to an earlier run directory.
  const hiddenPath = join(
    hiddenDir,
    `${taskId}-${arm}-r${repeat}-${nonce}.test.ts`,
  );
  writeFileSync(hiddenPath, task.hidden(importUrl));
  return { task, dir, hiddenPath };
}
