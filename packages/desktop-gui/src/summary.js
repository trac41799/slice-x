/**
 * Pure summary of the plugin's metrics.jsonl. Shared by the native Desktop panel
 * and the standalone web dashboard.
 */
export function emptyTool() {
  return { calls: 0, reduced: 0, before: 0, after: 0, saved: 0, savedPercent: 0, byTool: {} };
}

export function emptyBudget(budgetTokens) {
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

export function summarizeMetrics(records, { budgetTokens = 16000 } = {}) {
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

  return {
    generatedAt: new Date().toISOString(),
    budgetTokens,
    tool,
    budget,
    system,
    sessions: [...sessions.values()].sort((a, b) => String(b.lastTs).localeCompare(String(a.lastTs))),
  };
}
