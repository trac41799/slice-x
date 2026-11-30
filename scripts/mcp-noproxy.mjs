#!/usr/bin/env node
// Short browser no-proxy control: the lean surface without the mcp tool.
// The page value exists only after JavaScript runs, so without a browser the
// server-side recording stays NONE and the hidden test fails.
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { runApiAgent } from "../packages/agent/src/api-agent.js";

const outDir = resolve(process.argv[2] ?? join(process.env.TEMP ?? ".", "slice-x-mcp", "noproxy"));
const model = process.env.SLICE_X_API_MODEL ?? "nvidia/nemotron-3.5-super-vl:free";
const baseRepo = process.env.SLICE_X_REAL_REPO ?? "C:\\Users\\TracNguyen\\optcompact-src";
mkdirSync(outDir, { recursive: true });
const recordedPath = join(outDir, "recorded.txt");
writeFileSync(recordedPath, "NONE");

const server = createServer((req, res) => {
  if (req.method === "POST" && req.url === "/answer") {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => { writeFileSync(recordedPath, body.trim()); res.end("ok"); });
    return;
  }
  res.setHeader("Content-Type", "text/html");
  res.end(`<!doctype html><html><body><div id="value">loading</div><script>
const v = window.innerWidth + "x" + window.innerHeight;
document.getElementById("value").textContent = v;
fetch("/answer", { method: "POST", body: v });
</script></body></html>`);
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const url = `http://127.0.0.1:${server.address().port}/`;

function copyFilter(source) {
  return !/[/\\](\.git|node_modules|dist|\.slicex)([/\\]|$)/.test(source);
}
const nonce = Date.now().toString(36);
const dir = join(outDir, "lean-no-proxy", `r1-${nonce}`);
mkdirSync(dir, { recursive: true });
cpSync(baseRepo, dir, { recursive: true, filter: copyFilter });

const prompt = `Open ${url} in a browser. The page computes a value with JavaScript and displays it. Write the displayed value exactly to ANSWER.txt. Do not guess; use the browser.`;
writeFileSync(join(dir, "TASK.md"), `# holdout-browser-only\n\n${prompt}\n`);
const hiddenPath = join(outDir, `browser-noproxy-${nonce}.test.mjs`);
writeFileSync(
  hiddenPath,
  `import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
test("the browser-rendered value is in ANSWER.txt", () => {
  const expected = readFileSync(${JSON.stringify(recordedPath)}, "utf8").trim();
  assert.notEqual(expected, "NONE", "no browser executed the page script");
  assert.equal(readFileSync("ANSWER.txt", "utf8").trim(), expected);
});
`,
);

let run;
try {
  run = await runApiAgent({
    mode: "lean",
    task: prompt,
    dir,
    model,
    mcpServers: {},
    maxChunks: 2,
    chunkSteps: 4,
    outDir: join(outDir, "state"),
  });
} finally {
  server.close();
}
const hidden = spawnSync(process.execPath, ["--test", hiddenPath], {
  cwd: dir,
  encoding: "utf8",
  timeout: 60_000,
});
const expected = readFileSync(recordedPath, "utf8").trim();
console.log(
  JSON.stringify(
    {
      tokens: run.metrics.contextTokens,
      steps: run.metrics.steps,
      toolCalls: run.metrics.toolCalls,
      hidden: hidden.status,
      accepted: hidden.status === 0,
      recorded: expected,
    },
    null,
    2,
  ),
);
