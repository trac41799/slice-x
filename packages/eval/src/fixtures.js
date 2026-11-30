import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const REFERENCE = Array.from(
  { length: 180 },
  (_, i) =>
    `Reference note ${i + 1}: the service keeps a bounded queue, retries transient failures, and records the outcome. ` +
    `This paragraph is intentionally repetitive background material for the pilot; it is not the task specification.`,
).join("\n");

function docs(needle, spec) {
  const page = (title, body) => `# ${title}\n\n${body}\n\n## Reference material\n\n${REFERENCE}\n`;
  return {
    "docs/spec.md": page(
      "Task specification",
      `${spec}\n\nExact acceptance needle: ${needle}\n\nInclude the needle in a comment in the implementation file.`,
    ),
    "docs/architecture.md": page("Architecture notes", "The module is pure and has no runtime dependencies."),
    "docs/operations.md": page("Operations notes", "Run the test command from the project root."),
    "docs/history.md": page("History notes", "Earlier revisions used a different API shape."),
  };
}

function basePackage(name) {
  return JSON.stringify(
    {
      name,
      private: true,
      type: "module",
      scripts: { test: "node --test test" },
    },
    null,
    2,
  );
}

const TASKS = [
  {
    id: "range",
    needle: "RANGE_INCLUSIVE_7",
    prompt:
      "Read docs/spec.md first; consult the other docs only if the spec is ambiguous. Implement src/range.js so the inclusive range behavior in docs/spec.md is correct. Do not modify test/. Run npm test until it passes. Reply DONE when green.",
    files: {
      "package.json": basePackage("pilot-range"),
      "src/range.js": `/**
 * Return the integers from start to end.
 * TODO: the current implementation is wrong for inclusive ranges.
 */
export function range(start, end, step = 1) {
  const out = [];
  for (let value = start; value < end; value += step) out.push(value);
  return out;
}
`,
      "test/range.test.js": `import test from "node:test";
import assert from "node:assert/strict";
import { range } from "../src/range.js";

test("includes the end value", () => {
  assert.deepEqual(range(1, 5), [1, 2, 3, 4, 5]);
});

test("supports a positive step", () => {
  assert.deepEqual(range(0, 10, 2), [0, 2, 4, 6, 8, 10]);
});

test("supports a negative step", () => {
  assert.deepEqual(range(5, 1, -1), [5, 4, 3, 2, 1]);
});

test("returns an empty array when the direction disagrees with the step", () => {
  assert.deepEqual(range(1, 5, -1), []);
});
`,
      ...docs(
        "RANGE_INCLUSIVE_7",
        "range(start, end, step) returns every integer from start through end, inclusive. A positive step counts upward; a negative step counts downward. If the direction disagrees with the step, return an empty array. The step is never zero.",
      ),
    },
  },
  {
    id: "csv",
    needle: "CSV_QUOTE_ESCAPE",
    prompt:
      "Read docs/spec.md first; consult the other docs only if the spec is ambiguous. Implement src/csv.js so quoted fields and escaped quotes follow docs/spec.md. Do not modify test/. Run npm test until it passes. Reply DONE when green.",
    files: {
      "package.json": basePackage("pilot-csv"),
      "src/csv.js": `/**
 * Parse one CSV line into fields.
 * TODO: quotes and escaped quotes are not handled.
 */
export function parseCsvLine(line) {
  return line.split(",");
}
`,
      "test/csv.test.js": `import test from "node:test";
import assert from "node:assert/strict";
import { parseCsvLine } from "../src/csv.js";

test("splits plain fields", () => {
  assert.deepEqual(parseCsvLine("a,b,c"), ["a", "b", "c"]);
});

test("keeps commas inside quotes", () => {
  assert.deepEqual(parseCsvLine('"a,b",c'), ["a,b", "c"]);
});

test("unescapes doubled quotes", () => {
  assert.deepEqual(parseCsvLine('"say ""hi""",x'), ['say "hi"', "x"]);
});

test("keeps empty trailing fields", () => {
  assert.deepEqual(parseCsvLine("a,,"), ["a", "", ""]);
});
`,
      ...docs(
        "CSV_QUOTE_ESCAPE",
        "parseCsvLine splits on commas outside double quotes. A doubled quote inside a quoted field becomes one literal quote. Empty fields are preserved, including a trailing empty field.",
      ),
    },
  },
  {
    id: "retry",
    needle: "RETRY_CAP_3",
    prompt:
      "Read docs/spec.md first; consult the other docs only if the spec is ambiguous. Implement src/retry.js so retries stop at the documented cap and rethrow the last error. Do not modify test/. Run npm test until it passes. Reply DONE when green.",
    files: {
      "package.json": basePackage("pilot-retry"),
      "src/retry.js": `/**
 * Retry an async function.
 * TODO: the current implementation retries forever.
 */
export async function retry(fn, { attempts = 3 } = {}) {
  for (;;) {
    try {
      return await fn();
    } catch {
      // retry forever
    }
  }
}
`,
      "test/retry.test.js": `import test from "node:test";
import assert from "node:assert/strict";
import { retry } from "../src/retry.js";

test("returns the first success", async () => {
  let calls = 0;
  const value = await retry(async () => {
    calls += 1;
    if (calls < 3) throw new Error("transient");
    return "ok";
  });
  assert.equal(value, "ok");
  assert.equal(calls, 3);
});

test("stops at the attempt cap and rethrows", async () => {
  let calls = 0;
  await assert.rejects(
    () =>
      retry(async () => {
        calls += 1;
        throw new Error("always");
      }),
    /always/,
  );
  assert.equal(calls, 3);
});
`,
      ...docs(
        "RETRY_CAP_3",
        "retry(fn, { attempts }) calls fn at most attempts times. It returns the first successful value. If every attempt fails it rethrows the last error. The default cap is three attempts.",
      ),
    },
  },
  {
    id: "semver",
    needle: "SEMVER_PRE_RELEASE",
    prompt:
      "Read docs/spec.md first; consult the other docs only if the spec is ambiguous. Implement src/semver.js so version comparison matches docs/spec.md, including pre-release ordering. Do not modify test/. Run npm test until it passes. Reply DONE when green.",
    files: {
      "package.json": basePackage("pilot-semver"),
      "src/semver.js": `/**
 * Compare two semantic versions.
 * TODO: pre-release versions are compared as plain strings.
 */
export function compareVersions(a, b) {
  return a.localeCompare(b);
}
`,
      "test/semver.test.js": `import test from "node:test";
import assert from "node:assert/strict";
import { compareVersions } from "../src/semver.js";

test("orders numeric components", () => {
  assert.equal(compareVersions("1.2.3", "1.2.4"), -1);
  assert.equal(compareVersions("2.0.0", "1.9.9"), 1);
  assert.equal(compareVersions("1.0.0", "1.0.0"), 0);
});

test("a pre-release is lower than its release", () => {
  assert.equal(compareVersions("1.0.0-alpha", "1.0.0"), -1);
  assert.equal(compareVersions("1.0.0", "1.0.0-beta"), 1);
});

test("orders pre-release identifiers", () => {
  assert.equal(compareVersions("1.0.0-alpha.1", "1.0.0-alpha.2"), -1);
  assert.equal(compareVersions("1.0.0-alpha", "1.0.0-beta"), -1);
});
`,
      ...docs(
        "SEMVER_PRE_RELEASE",
        "compareVersions returns -1, 0, or 1. Compare major, minor, and patch numerically. A version with a pre-release suffix is lower than the same version without one. Pre-release identifiers are compared left to right; numeric identifiers compare numerically and lower than non-numeric identifiers.",
      ),
    },
  },
];

export function taskList() {
  return TASKS.map((task) => ({ id: task.id, needle: task.needle, prompt: task.prompt }));
}

export function writeTask(root, taskId) {
  const task = TASKS.find((entry) => entry.id === taskId);
  if (!task) throw new Error(`unknown task: ${taskId}`);
  mkdirSync(root, { recursive: true });
  for (const [path, content] of Object.entries(task.files)) {
    const full = join(root, path);
    mkdirSync(join(full, ".."), { recursive: true });
    writeFileSync(full, content);
  }
  writeFileSync(
    join(root, "TASK.md"),
    `# ${task.id}\n\n${task.prompt}\n\nThe exact acceptance needle is in docs/spec.md.\n`,
  );
  return task;
}

export function taskById(taskId) {
  return TASKS.find((entry) => entry.id === taskId) ?? null;
}
