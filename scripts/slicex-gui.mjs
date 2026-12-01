#!/usr/bin/env node
// Optional, read-only dashboard for slice-x metrics.
//
// It reads .slicex/metrics.jsonl (tool-boundary savings and per-turn budget
// records) and, when given a run log, the provider step_finish stream. It
// binds to 127.0.0.1 only and never writes to the project.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { decodeLog, parseStepTokens, stepStats } from "../packages/eval/src/real-harness.js";

export function readJsonl(path) {
  if (!path || !existsSync(path)) return [];
  const records = [];
  const text = readFileSync(path, "utf8").replace(/^\uFEFF/, "");
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      records.push(JSON.parse(line));
    } catch {
      // A partial write must not break the dashboard.
    }
  }
  return records;
}

function emptyTool() {
  return { calls: 0, reduced: 0, before: 0, after: 0, saved: 0, savedPercent: 0, byTool: {} };
}

function emptyBudget(budgetTokens) {
  return {
    tokens: budgetTokens,
    turns: 0,
    overBudget: 0,
    infeasible: 0,
    boundaries: 0,
    maxBefore: 0,
    maxAfterTotal: 0,
    headroom: budgetTokens,
    lastTurn: null,
    lastPrefix: null,
  };
}

/**
 * Pure summarizer. Records are the JSONL lines written by the plugin:
 * - tool: { tool, reduced, tokensBefore, tokensAfter, saved }
 * - budget: { hook: "messages.transform", ... }
 * - system: { hook: "system.transform", before, after }
 */
export function summarizeMetrics(records, { logText = "", budgetTokens = 16000 } = {}) {
  const tool = emptyTool();
  const budget = emptyBudget(budgetTokens);
  const system = { calls: 0, before: 0, after: 0, saved: 0 };
  const sessions = new Map();

  const session = (id) => {
    const key = id || "unknown";
    if (!sessions.has(key)) {
      sessions.set(key, {
        sessionID: key,
        toolCalls: 0,
        toolSaved: 0,
        budgetTurns: 0,
        maxAfterTotal: 0,
        overBudget: 0,
        boundaries: 0,
        lastTs: "",
      });
    }
    return sessions.get(key);
  };

  for (const record of records ?? []) {
    if (!record || typeof record !== "object") continue;
    const ts = typeof record.ts === "string" ? record.ts : "";
    if (record.hook === "messages.transform") {
      const after = Number(record.afterTotalTokens ?? 0);
      budget.turns += 1;
      budget.maxBefore = Math.max(budget.maxBefore, Number(record.beforeTokens ?? 0));
      budget.maxAfterTotal = Math.max(budget.maxAfterTotal, after);
      if (record.overBudget) budget.overBudget += 1;
      if (record.infeasible) budget.infeasible += 1;
      if (record.boundary) budget.boundaries += 1;
      if (record.turn !== undefined) budget.lastTurn = record.turn;
      if (record.prefixHash) budget.lastPrefix = record.prefixHash;
      const row = session(record.sessionID);
      row.budgetTurns += 1;
      row.maxAfterTotal = Math.max(row.maxAfterTotal, after);
      if (record.overBudget) row.overBudget += 1;
      if (record.boundary) row.boundaries += 1;
      if (ts > row.lastTs) row.lastTs = ts;
      continue;
    }
    if (record.hook === "system.transform") {
      system.calls += 1;
      system.before += Number(record.before ?? 0);
      system.after += Number(record.after ?? 0);
      continue;
    }
    if (record.tool && Number.isFinite(Number(record.tokensBefore))) {
      const before = Number(record.tokensBefore ?? 0);
      const after = Number(record.tokensAfter ?? 0);
      const saved = Math.max(0, Number(record.saved ?? before - after));
      tool.calls += 1;
      tool.before += before;
      tool.after += after;
      tool.saved += saved;
      if (record.reduced) tool.reduced += 1;
      const key = String(record.tool);
      tool.byTool[key] ??= { calls: 0, saved: 0, before: 0, after: 0 };
      tool.byTool[key].calls += 1;
      tool.byTool[key].before += before;
      tool.byTool[key].after += after;
      tool.byTool[key].saved += saved;
      const row = session(record.sessionID);
      row.toolCalls += 1;
      row.toolSaved += saved;
      if (ts > row.lastTs) row.lastTs = ts;
    }
  }

  tool.savedPercent = tool.before > 0 ? (tool.saved / tool.before) * 100 : 0;
  system.saved = Math.max(0, system.before - system.after);
  budget.headroom = budget.tokens - budget.maxAfterTotal;

  let steps = null;
  if (logText) {
    try {
      const metrics = parseStepTokens(decodeLog(logText));
      steps = {
        steps: metrics.steps,
        total: metrics.total,
        input: metrics.input,
        cacheRead: metrics.cacheRead,
        cacheWrite: metrics.cacheWrite,
        output: metrics.output,
        reasoning: metrics.reasoning,
        context: stepStats(metrics, { budgetTokens }),
      };
    } catch {
      steps = null;
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    budgetTokens,
    tool,
    budget,
    system,
    sessions: [...sessions.values()].sort((a, b) => String(b.lastTs).localeCompare(String(a.lastTs))),
    steps,
  };
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[ch]);
}

function page() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>slice-x dashboard</title>
<style>
  :root { color-scheme: dark light; }
  body { margin: 0; font: 14px/1.45 ui-sans-serif, system-ui, sans-serif; background: #0f1218; color: #e6edf3; }
  main { max-width: 1100px; margin: 0 auto; padding: 28px 20px 60px; }
  h1 { margin: 0 0 4px; font-size: 22px; }
  .sub { color: #8b949e; margin-bottom: 22px; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 12px; margin-bottom: 24px; }
  .card { background: #161b22; border: 1px solid #30363d; border-radius: 10px; padding: 14px 16px; }
  .card .k { color: #8b949e; font-size: 12px; text-transform: uppercase; letter-spacing: .04em; }
  .card .v { font-size: 24px; font-weight: 650; margin-top: 4px; }
  .card .n { color: #8b949e; font-size: 12px; margin-top: 4px; }
  table { width: 100%; border-collapse: collapse; background: #161b22; border: 1px solid #30363d; border-radius: 10px; overflow: hidden; margin-bottom: 24px; }
  th, td { text-align: left; padding: 9px 12px; border-bottom: 1px solid #21262d; }
  th { color: #8b949e; font-size: 12px; text-transform: uppercase; letter-spacing: .04em; }
  tr:last-child td { border-bottom: 0; }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
  .ok { color: #3fb950; } .warn { color: #d29922; } .bad { color: #f85149; }
  .empty { border: 1px dashed #30363d; border-radius: 10px; padding: 26px; color: #8b949e; text-align: center; }
  code { background: #21262d; padding: 2px 6px; border-radius: 5px; }
  footer { color: #6e7681; font-size: 12px; margin-top: 16px; }
</style>
</head>
<body>
<main>
  <h1>slice-x dashboard</h1>
  <div class="sub">Read-only local view. <span id="dir"></span> · updated <span id="updated">-</span> · budget <span id="budget"></span></div>
  <div class="cards">
    <div class="card"><div class="k">Tool tokens saved</div><div class="v" id="tool-saved">0</div><div class="n" id="tool-percent">0% of tool output</div></div>
    <div class="card"><div class="k">Budgeted turns</div><div class="v" id="budget-turns">0</div><div class="n" id="budget-over">0 over budget</div></div>
    <div class="card"><div class="k">Max per-turn context</div><div class="v" id="budget-max">0</div><div class="n" id="budget-headroom">-</div></div>
    <div class="card"><div class="k">Provider steps</div><div class="v" id="steps">-</div><div class="n" id="steps-total">-</div></div>
  </div>
  <h2>Tool boundary</h2>
  <div id="tool-table"></div>
  <h2>Per-turn budget</h2>
  <div id="budget-table"></div>
  <h2>Sessions</h2>
  <div id="session-table"></div>
  <footer>Local only: 127.0.0.1. Reads <code>.slicex/metrics.jsonl</code> and an optional run log; never edits the project.</footer>
</main>
<script>
const fmt = (n) => new Intl.NumberFormat().format(Math.round(Number(n) || 0));
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function table(headers, rows) {
  if (!rows.length) return '<div class="empty">No records yet. Run a session with the plugin installed, then refresh.</div>';
  return '<table><thead><tr>' + headers.map((h, i) => '<th class="' + (i ? 'num' : '') + '">' + h + '</th>').join('') + '</tr></thead><tbody>' +
    rows.map((r) => '<tr>' + r.map((v, i) => '<td class="' + (i ? 'num' : '') + '">' + v + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
}
async function refresh() {
  try {
    const res = await fetch('/api/summary', { cache: 'no-store' });
    const s = await res.json();
    document.querySelector('#dir').textContent = s.dir || '';
    document.querySelector('#updated').textContent = s.generatedAt || '-';
    document.querySelector('#budget').textContent = fmt(s.budgetTokens) + ' tokens';
    document.querySelector('#tool-saved').textContent = fmt(s.tool.saved);
    document.querySelector('#tool-percent').textContent = (s.tool.savedPercent || 0).toFixed(1) + '% of ' + fmt(s.tool.before) + ' tool tokens';
    document.querySelector('#budget-turns').textContent = fmt(s.budget.turns);
    const over = s.budget.overBudget || 0;
    const overEl = document.querySelector('#budget-over');
    overEl.textContent = over + ' over budget · ' + (s.budget.boundaries || 0) + ' boundaries';
    overEl.className = over ? 'n bad' : 'n ok';
    document.querySelector('#budget-max').textContent = fmt(s.budget.maxAfterTotal);
    const headroomEl = document.querySelector('#budget-headroom');
    if (!s.budget.turns) {
      headroomEl.textContent = 'budget off; set SLICE_X_TURN_BUDGET=16000';
      headroomEl.className = 'n warn';
    } else {
      headroomEl.textContent = s.budget.headroom >= 0 ? fmt(s.budget.headroom) + ' headroom' : fmt(-s.budget.headroom) + ' over';
      headroomEl.className = 'n';
    }
    document.querySelector('#steps').textContent = s.steps ? fmt(s.steps.steps) : 'no log';
    document.querySelector('#steps-total').textContent = s.steps ? fmt(s.steps.total) + ' total tokens · p95 ' + fmt(s.steps.context.p95) : 'pass --log <run.log> for provider totals';
    document.querySelector('#tool-table').innerHTML = table(['Tool', 'Calls', 'Before', 'After', 'Saved'], Object.entries(s.tool.byTool || {}).map(([name, v]) => [esc(name), fmt(v.calls), fmt(v.before), fmt(v.after), fmt(v.saved)]));
    document.querySelector('#budget-table').innerHTML = table(['Turn', 'Before', 'After total', 'Budget', 'Boundary', 'Over'], (s.budgetRows || []).map((r) => [fmt(r.turn), fmt(r.beforeTokens), fmt(r.afterTotalTokens), fmt(r.budgetTokens), r.boundary ? 'yes' : '-', r.overBudget ? '<span class="bad">yes</span>' : 'no']));
    document.querySelector('#session-table').innerHTML = table(['Session', 'Tool calls', 'Tool saved', 'Budget turns', 'Max context', 'Over'], (s.sessions || []).map((r) => [esc(r.sessionID), fmt(r.toolCalls), fmt(r.toolSaved), fmt(r.budgetTurns), fmt(r.maxAfterTotal), fmt(r.overBudget)]));
  } catch (error) {
    document.querySelector('#updated').textContent = 'offline: ' + error.message;
  }
}
refresh();
setInterval(refresh, 2000);
</script>
</body>
</html>`;
}

export function createDashboardServer({
  dir = process.cwd(),
  metricsPath = null,
  logPath = null,
  budgetTokens = 16000,
  port = 0,
} = {}) {
  const root = resolve(dir);
  const metrics = metricsPath ? resolve(metricsPath) : join(root, ".slicex", "metrics.jsonl");
  const log = logPath ? resolve(logPath) : null;
  const server = createServer((request, response) => {
    if (request.url === "/" || request.url.startsWith("/?")) {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      response.end(page());
      return;
    }
    if (request.url === "/api/summary") {
      try {
        const records = readJsonl(metrics);
        const logText = log && existsSync(log) ? readFileSync(log) : "";
        const summary = {
          ...summarizeMetrics(records, { logText, budgetTokens }),
          dir: root,
          metricsPath: metrics,
          logPath: log,
          budgetRows: records.filter((r) => r?.hook === "messages.transform").slice(-40).reverse(),
        };
        response.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
        response.end(JSON.stringify(summary));
      } catch (error) {
        response.writeHead(500, { "content-type": "application/json" });
        response.end(JSON.stringify({ error: error.message }));
      }
      return;
    }
    if (request.url === "/favicon.ico") {
      response.writeHead(204);
      response.end();
      return;
    }
    response.writeHead(404, { "content-type": "text/plain" });
    response.end("not found");
  });
  return new Promise((resolvePromise, reject) => {
    server.on("error", reject);
    server.listen(port, "127.0.0.1", () => {
      const address = server.address();
      resolvePromise({
        server,
        url: `http://127.0.0.1:${address.port}`,
        metricsPath: metrics,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

function openBrowser(url) {
  const command =
    process.platform === "win32"
      ? ["cmd", ["/c", "start", "", url]]
      : process.platform === "darwin"
        ? ["open", [url]]
        : ["xdg-open", [url]];
  try {
    const child = spawn(command[0], command[1], { detached: true, stdio: "ignore", windowsHide: true });
    child.unref();
  } catch {
    // The URL is printed; opening is a convenience.
  }
}

function parseArgs(argv) {
  const out = { dir: ".", port: 0, budget: 16000, open: false, once: false, detach: false };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--open") out.open = true;
    else if (value === "--once" || value === "--json") out.once = true;
    else if (value === "--detach") out.detach = true;
    else if (value === "--dir") out.dir = argv[++index];
    else if (value === "--metrics") out.metrics = argv[++index];
    else if (value === "--log") out.log = argv[++index];
    else if (value === "--port") out.port = Number(argv[++index]) || 0;
    else if (value === "--budget") out.budget = Number(argv[++index]) || 16000;
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const dir = resolve(args.dir ?? ".");
  const metricsPath = args.metrics ? resolve(args.metrics) : join(dir, ".slicex", "metrics.jsonl");
  const logPath = args.log ? resolve(args.log) : null;
  if (args.once) {
    const records = readJsonl(metricsPath);
    const logText = logPath && existsSync(logPath) ? readFileSync(logPath) : "";
    console.log(JSON.stringify(summarizeMetrics(records, { logText, budgetTokens: args.budget }), null, 2));
    return;
  }
  if (args.detach) {
    const port = args.port || 17873;
    const childArgs = process.argv.slice(2).filter((value) => value !== "--detach" && value !== "--open");
    if (!childArgs.includes("--port")) childArgs.push("--port", String(port));
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), ...childArgs], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    });
    child.unref();
    console.log(`http://127.0.0.1:${port}`);
    return;
  }
  const { url, close } = await createDashboardServer({
    dir,
    metricsPath,
    logPath,
    budgetTokens: args.budget,
    port: args.port,
  });
  console.log(`slice-x dashboard: ${url}`);
  if (args.open) openBrowser(url);
  const shutdown = () => close().then(() => process.exit(0));
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
