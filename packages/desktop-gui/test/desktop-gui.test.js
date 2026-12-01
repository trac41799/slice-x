import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { metricsPathFor, readJsonl } from "../src/server.js";
import { SliceXRpc } from "../src/rpc.js";
import { summarizeMetrics } from "../src/summary.js";

function records() {
  return [
    { ts: "2026-12-01T00:00:00.000Z", sessionID: "ses_1", tool: "bash", reduced: true, tokensBefore: 1000, tokensAfter: 200, saved: 800 },
    { ts: "2026-12-01T00:00:01.000Z", sessionID: "ses_1", tool: "read", reduced: false, tokensBefore: 100, tokensAfter: 100, saved: 0 },
    { ts: "2026-12-01T00:00:02.000Z", sessionID: "ses_1", hook: "system.transform", before: 5000, after: 5000 },
    { ts: "2026-12-01T00:00:03.000Z", sessionID: "ses_1", hook: "messages.transform", turn: 1, beforeTokens: 20000, afterTotalTokens: 12000, budgetTokens: 16000, overBudget: false, boundary: false },
    { ts: "2026-12-01T00:00:04.000Z", sessionID: "ses_1", hook: "messages.transform", turn: 2, beforeTokens: 30000, afterTotalTokens: 17000, budgetTokens: 16000, overBudget: true, boundary: true },
  ];
}

test("the shared summary calculates tool and budget totals", () => {
  const summary = summarizeMetrics(records(), { budgetTokens: 16000 });
  assert.equal(summary.tool.calls, 2);
  assert.equal(summary.tool.saved, 800);
  assert.equal(summary.budget.turns, 2);
  assert.equal(summary.budget.overBudget, 1);
  assert.equal(summary.budget.boundaries, 1);
  assert.equal(summary.budget.maxAfterTotal, 17000);
  assert.equal(summary.budget.headroom, -1000);
  assert.equal(summary.sessions.length, 1);
});

test("the summary RPC validates its input and output", () => {
  const input = SliceXRpc.methods.summary.input["~standard"].validate(undefined);
  assert.equal(input.issues, undefined);
  const output = SliceXRpc.methods.summary.output["~standard"].validate({ summary: {} });
  assert.equal(output.issues, undefined);
  const bad = SliceXRpc.methods.summary.output["~standard"].validate({});
  assert.ok(bad.issues.length);
});

test("the server setup registers the summary RPC and reads the project metrics", async () => {
  const dir = mkdtempSync(join(tmpdir(), "slicex-desktop-"));
  const oldHome = process.env.SLICE_X_HOME;
  delete process.env.SLICE_X_HOME;
  try {
    mkdirSync(join(dir, ".slicex"), { recursive: true });
    writeFileSync(join(dir, ".slicex", "metrics.jsonl"), records().map((record) => JSON.stringify(record)).join("\n") + "\n");
    const plugin = (await import("../src/server.js")).default;
    let handlers = null;
    const ctx = {
      location: { directory: dir },
      rpc: {
        register: async (definition, registered) => {
          assert.equal(definition.id, "slice-x.desktop");
          handlers = registered;
        },
      },
    };
    await plugin.setup(ctx);
    assert.ok(handlers?.summary);
    const output = await handlers.summary({});
    assert.equal(output.summary.tool.saved, 800);
    assert.equal(output.summary.recentTurns.length, 2);
    assert.equal(readJsonl(join(dir, ".slicex", "metrics.jsonl")).length, 5);
  } finally {
    if (oldHome === undefined) delete process.env.SLICE_X_HOME;
    else process.env.SLICE_X_HOME = oldHome;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("SLICE_X_HOME wins over the project .slicex path", () => {
  const path = metricsPathFor("C:/project", { SLICE_X_HOME: "C:/run" });
  assert.match(path.replaceAll("\\", "/"), /C:\/run\/metrics\.jsonl$/);
});

test("the CJS GUI entry uses the same RPC id and panel id", () => {
  const gui = readFileSync(new URL("../gui.cjs", import.meta.url), "utf8");
  assert.match(gui, /id: "slice-x\.desktop"/);
  assert.match(gui, /const PANEL_ID = "slicex"/);
  assert.match(gui, /ctx\.add\(Panel/);
  assert.match(gui, /ctx\.add\(Command/);
});
