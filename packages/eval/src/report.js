function safeJson(line) {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

export function parseRun(stdout) {
  const result = {
    contextTokens: 0,
    inputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    cost: 0,
    steps: 0,
    toolCalls: 0,
    finalText: "",
    errors: [],
    baselineTokens: 0,
    fixedTokens: 0,
    workingTokens: 0,
  };
  const stepContexts = [];
  for (const raw of String(stdout ?? "").split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const event = safeJson(raw);
    if (!event) continue;
    if (event.type === "step_finish" && event.part?.tokens) {
      const t = event.part.tokens;
      result.steps += 1;
      result.inputTokens += t.input ?? 0;
      result.cacheReadTokens += t.cache?.read ?? 0;
      result.cacheWriteTokens += t.cache?.write ?? 0;
      result.outputTokens += t.output ?? 0;
      result.reasoningTokens += t.reasoning ?? 0;
      result.cost += event.part.cost ?? 0;
      const context = (t.input ?? 0) + (t.cache?.read ?? 0) + (t.cache?.write ?? 0);
      stepContexts.push(context);
      result.contextTokens += context;
    } else if (event.type === "tool_use") {
      result.toolCalls += 1;
    } else if (event.type === "text" && event.part?.text) {
      result.finalText += event.part.text;
    } else if (event.type === "error") {
      result.errors.push(event.error?.data?.message ?? event.error?.name ?? "unknown error");
    }
  }
  result.baselineTokens = stepContexts[0] ?? 0;
  result.fixedTokens = result.baselineTokens * result.steps;
  result.workingTokens = Math.max(0, result.contextTokens - result.fixedTokens);
  return result;
}

function armSummary(rows) {
  const tasks = rows.length;
  const accepted = rows.filter((r) => r.accepted).length;
  const contextTokens = rows.reduce((n, r) => n + (r.contextTokens ?? 0), 0);
  const workingTokens = rows.reduce((n, r) => n + (r.workingTokens ?? r.contextTokens ?? 0), 0);
  const fixedTokens = rows.reduce((n, r) => n + (r.fixedTokens ?? 0), 0);
  const outputTokens = rows.reduce((n, r) => n + (r.outputTokens ?? 0), 0);
  const durationMs = rows.reduce((n, r) => n + (r.durationMs ?? 0), 0);
  const steps = rows.reduce((n, r) => n + (r.steps ?? 0), 0);
  const toolCalls = rows.reduce((n, r) => n + (r.toolCalls ?? 0), 0);
  const needle = rows.filter((r) => r.needle).length;
  return {
    tasks,
    accepted,
    acceptanceRate: tasks ? accepted / tasks : 0,
    contextTokens,
    workingTokens,
    fixedTokens,
    contextPerAccepted: accepted ? contextTokens / accepted : null,
    outputTokens,
    durationMs,
    steps,
    toolCalls,
    needle,
  };
}

export function summarize(results) {
  const bareRows = results.filter((r) => r.arm === "bare");
  const pluginRows = results.filter((r) => r.arm === "plugin");
  const bare = armSummary(bareRows);
  const plugin = armSummary(pluginRows);
  const contextReduction =
    bare.contextTokens > 0 ? (bare.contextTokens - plugin.contextTokens) / bare.contextTokens : 0;
  const workingReduction =
    bare.workingTokens > 0 ? (bare.workingTokens - plugin.workingTokens) / bare.workingTokens : 0;
  const nonInferior = plugin.accepted >= bare.accepted;
  const efficiency = plugin.contextTokens < bare.contextTokens;
  return {
    bare,
    plugin,
    contextReduction,
    workingReduction,
    nonInferior,
    efficiency,
    decision: !nonInferior
      ? "FAIL — quality regressed"
      : efficiency
        ? "PASS — non-inferior with lower context"
        : "NULL — non-inferior, no context saving",
  };
}

function pct(value) {
  return `${(value * 100).toFixed(1)}%`;
}

function num(value) {
  return value === null || value === undefined ? "n/a" : Math.round(value).toLocaleString("en-US");
}

export function renderReport({ results, model, generatedAt = new Date().toISOString(), title = "SLICE-X Pilot", capabilities = null }) {
  const summary = summarize(results);
  const tasks = [...new Set(results.map((r) => r.task))];
  const lines = [];
  lines.push(`# ${title}`);
  lines.push("");
  lines.push(`**Generated:** ${generatedAt} · **Model:** \`${model}\` · **Tasks:** ${tasks.length} · **Runs:** ${results.length}`);
  lines.push("");
  lines.push("## Decision");
  lines.push("");
  lines.push(`**${summary.decision}**`);
  lines.push("");
  if (capabilities) {
    lines.push(
      `**Capability:** ${capabilities.label}. Code Mode conformance: ${capabilities.level >= 2 ? "true" : "false"}.`,
    );
    if (capabilities.level < 2) lines.push("No L2 total-token pass is emitted for this adapter.");
    lines.push("");
  }
  lines.push(
    `Plugin acceptance ${summary.plugin.accepted}/${summary.plugin.tasks} vs bare ${summary.bare.accepted}/${summary.bare.tasks}; ` +
      `Context reduction ${pct(summary.contextReduction)} (${num(summary.bare.contextTokens)} → ${num(summary.plugin.contextTokens)} tokens); ` +
      `working-set reduction ${pct(summary.workingReduction)} (${num(summary.bare.workingTokens)} → ${num(summary.plugin.workingTokens)}), ` +
      `with ${num(summary.bare.fixedTokens)} fixed harness tokens unchanged.`,
  );
  lines.push("");
  lines.push("## Per task");
  lines.push("");
  lines.push("| Task | Bare accepted | Plugin accepted | Bare context | Plugin context | Δ context | Bare steps | Plugin steps |");
  lines.push("|---|---|---|---:|---:|---:|---:|---:|");
  for (const task of tasks) {
    const bare = results.find((r) => r.task === task && r.arm === "bare") ?? {};
    const plugin = results.find((r) => r.task === task && r.arm === "plugin") ?? {};
    const delta =
      bare.contextTokens > 0
        ? pct((plugin.contextTokens - bare.contextTokens) / bare.contextTokens)
        : "n/a";
    lines.push(
      `| ${task} | ${bare.accepted ? "yes" : "no"} | ${plugin.accepted ? "yes" : "no"} | ${num(bare.contextTokens)} | ${num(plugin.contextTokens)} | ${delta} | ${num(bare.steps)} | ${num(plugin.steps)} |`,
    );
  }
  lines.push("");
  lines.push("## Totals");
  lines.push("");
  lines.push("| Arm | Accepted | Context tokens | Working set | Fixed overhead | Context / accepted | Output | Steps | Tool calls | Needle |");
  lines.push("|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|");
  for (const [name, arm] of [["bare", summary.bare], ["plugin", summary.plugin]]) {
    lines.push(
      `| ${name} | ${arm.accepted}/${arm.tasks} | ${num(arm.contextTokens)} | ${num(arm.workingTokens)} | ${num(arm.fixedTokens)} | ${num(arm.contextPerAccepted)} | ${num(arm.outputTokens)} | ${arm.steps} | ${arm.toolCalls} | ${arm.needle}/${arm.tasks} |`,
    );
  }
  lines.push("");
  lines.push("## Caveats");
  lines.push("");
  lines.push(
    `- This is a **directional pilot** (${tasks.length} paired tasks, one model), not the release non-inferiority gate (N≥1,000, 2pp).`,
  );
  lines.push("- Context tokens are the sum of per-step `input + cache.read + cache.write` from OpenCode's JSON event stream, not a billed-dollar figure.");
  lines.push("- Acceptance is the fixture's `node --test` result; the needle is a secondary retention check.");
  lines.push("- Terminal-Bench 4.0 is reported separately in `docs/qa/terminal-bench.md`; it is not this pilot.");
  lines.push("");
  return lines.join("\n");
}
