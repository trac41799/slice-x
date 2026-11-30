#!/usr/bin/env node
// Browser-only MCP holdout: a page value that exists only after JavaScript
// runs in a browser. The page POSTs the value to the local server; the hidden
// test compares ANSWER.txt with that recorded value. A non-browser guess cannot
// pass because the recording stays NONE.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { runApiAgent } from "../packages/agent/src/api-agent.js";

function arg(name, fallback = null) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

const outDir = resolve(arg("out", join(process.env.TEMP ?? ".", "slice-x-mcp", `run-${Date.now().toString(36)}`)));
const model = arg("model", "nvidia/nemotron-3.5-super-vl:free");
const baseRepo = process.env.SLICE_X_REAL_REPO ?? "C:\\Users\\TracNguyen\\optcompact-src";
mkdirSync(outDir, { recursive: true });

const W = 800 + Math.floor(Math.random() * 400);
const H = 600 + Math.floor(Math.random() * 300);
let recorded = "NONE";
let currentRecordedPath = null;

function recordedPathFor(label) {
  return join(outDir, `recorded-${label}.txt`);
}

const html = `<!doctype html><html><body><div id="value">loading</div><script>
const v = window.innerWidth + "x" + window.innerHeight;
document.getElementById("value").textContent = v;
fetch("/answer", { method: "POST", body: v });
</script></body></html>`;

const server = createServer((req, res) => {
  if (req.method === "POST" && req.url === "/answer") {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      recorded = body.trim();
      if (currentRecordedPath) writeFileSync(currentRecordedPath, recorded);
      res.end("ok");
    });
    return;
  }
  if (req.url === "/answer") {
    res.end(recorded);
    return;
  }
  res.setHeader("Content-Type", "text/html");
  res.end(html);
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const port = server.address().port;
const url = `http://127.0.0.1:${port}/`;

function copyFilter(source) {
  return !/[/\\](\.git|node_modules|dist|\.slicex)([/\\]|$)/.test(source);
}

function hashTree(dir) {
  const hash = createHash("sha256");
  const walk = (value) => {
    for (const entry of readdirSync(value)) {
      const abs = join(value, entry);
      if (statSync(abs).isDirectory()) walk(abs);
      else {
        hash.update(abs.slice(dir.length));
        hash.update(readFileSync(abs));
      }
    }
  };
  walk(dir);
  return hash.digest("hex");
}

function prepare(arm, prompt) {
  const nonce = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const dir = join(outDir, arm, "browser-only", `r1-${nonce}`);
  mkdirSync(dir, { recursive: true });
  cpSync(baseRepo, dir, { recursive: true, filter: copyFilter });
  writeFileSync(join(dir, "TASK.md"), `# holdout-browser-only\n\n${prompt}\n`);
  mkdirSync(join(dir, "docs", "skills"), { recursive: true });
  writeFileSync(
    join(dir, "docs", "skills", "browser-only.md"),
    `# browser-only\n\nUse the playwright MCP with these exact calls, in order:\n\n1. \`mcp({server:"playwright",action:"call",tool:"browser_navigate",args:{url:"${url}"}})\`\n2. \`mcp({server:"playwright",action:"call",tool:"browser_evaluate",args:{function:"() => document.getElementById('value').textContent"}})\`\n3. \`write({filePath:"ANSWER.txt",content:"<the value>"})\`\n\nDo not call list or describe; the page must render in the browser.\n`,
  );
  const hiddenDir = join(outDir, "hidden");
  mkdirSync(hiddenDir, { recursive: true });
  const hiddenPath = join(hiddenDir, `browser-${arm}-${nonce}.test.mjs`);
  const expectedPath = JSON.stringify(recordedPathFor(arm));
  writeFileSync(
    hiddenPath,
    `import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
test("the browser-rendered value is in ANSWER.txt", async () => {
  let expected = "NONE";
  for (let i = 0; i < 20 && expected === "NONE"; i += 1) {
    try { expected = readFileSync(${expectedPath}, "utf8").trim(); } catch {}
    if (expected === "NONE") await new Promise((r) => setTimeout(r, 250));
  }
  assert.notEqual(expected, "NONE", "no browser executed the page script");
  assert.equal(readFileSync("ANSWER.txt", "utf8").trim(), expected);
});
`,
  );
  return { dir, hiddenPath };
}

const mcpServers = {
  playwright: {
    command: process.platform === "win32" ? "cmd" : "npx",
    args:
      process.platform === "win32"
        ? ["/c", "npx", "-y", "@playwright/mcp", "--headless", "--viewport-size", `${W},${H}`]
        : ["-y", "@playwright/mcp", "--headless", "--viewport-size", `${W},${H}`],
    timeoutMs: 240_000,
  },
};

const prompt = `Open ${url} in a browser. The page computes a value with JavaScript and displays it. Write the displayed value exactly to ANSWER.txt. Load the browser-only skill first; it has the exact calls. Do not guess; use the browser.`;
const browserSkill = {
  name: "browser-only",
  path: "docs/skills/browser-only.md",
  description: "playwright navigate/evaluate/write recipe",
};

async function one({ label, mode, withMcp }) {
  recorded = "NONE";
  currentRecordedPath = recordedPathFor(label);
  writeFileSync(currentRecordedPath, "NONE");
  const { dir, hiddenPath } = prepare(label, prompt);
  const before = hashTree(join(dir, "packages/core/test"));
  const run = await runApiAgent({
    mode,
    task: prompt,
    dir,
    model,
    skills: withMcp ? [browserSkill] : [],
    mcpServers: withMcp ? mcpServers : {},
    maxSteps: 12,
    maxChunks: 4,
    chunkSteps: 8,
    outDir: join(outDir, "state", label),
  });
  const hidden = spawnSync(process.execPath, ["--test", hiddenPath], {
    cwd: dir,
    encoding: "utf8",
    timeout: 120_000,
  });
  const unchanged = before === hashTree(join(dir, "packages/core/test"));
  const accepted = hidden.status === 0 && unchanged;
  console.log(
    `${label}: accepted=${accepted} tokens=${run.metrics.contextTokens} steps=${run.metrics.steps} tools=${run.metrics.toolCalls} hidden=${hidden.status} tests=${unchanged} recorded=${recorded}`,
  );
  return {
    label,
    mode,
    accepted,
    contextTokens: run.metrics.contextTokens,
    steps: run.metrics.steps,
    toolCalls: run.metrics.toolCalls,
    recorded,
    hiddenOk: hidden.status === 0,
    testsUnchanged: unchanged,
  };
}

const rows = [];
try {
  rows.push(await one({ label: "bare", mode: "bare", withMcp: true }));
  rows.push(await one({ label: "lean", mode: "lean", withMcp: true }));
  rows.push(await one({ label: "lean-no-proxy", mode: "lean", withMcp: false }));
} finally {
  server.close();
}

const report = [
  "# Browser-only MCP holdout",
  "",
  `**Model:** \`${model}\` · **Viewport:** ${W}x${H}`,
  "",
  "| Arm | Accepted | Tokens | Steps | Tools | Hidden |",
  "|---|---|---:|---:|---:|---|",
  ...rows.map(
    (row) =>
      `| ${row.label} | ${row.accepted} | ${row.contextTokens} | ${row.steps} | ${row.toolCalls} | ${row.hiddenOk} |`,
  ),
  "",
  "The page value exists only after JavaScript runs; the page POSTs it to the local server and the hidden test compares `ANSWER.txt` with that recording. A non-browser guess cannot pass.",
  "",
].join("\n");
writeFileSync(join(outDir, "REPORT.md"), report);
writeFileSync(join(outDir, "results.json"), JSON.stringify(rows, null, 2));
console.log(report);
