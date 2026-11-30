import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  Assembler,
  Budget,
  DEFAULT_POLICY,
  Layers,
  Ledger,
  StateStore,
  StaticScheduler,
  estimateTokens,
  evidence,
  truncateToTokens,
} from "@slice-x/core";

function formatEvent(event) {
  if (event.type === "tool_result") {
    const handle = event.handle ? ` (${event.handle})` : "";
    return `TOOL ${event.tool ?? "result"}${handle}: ${truncateToTokens(event.preview ?? "", 400)}`;
  }
  if (event.type === "error") return `ERROR: ${event.text ?? ""}`;
  if (event.type === "decision") return `DECISION ${event.id ?? ""}: ${event.text ?? ""}`;
  if (event.type === "artifact") return `ARTIFACT: ${event.path} (${event.bytes ?? 0} bytes)`;
  return `${event.type.toUpperCase()}: ${truncateToTokens(event.text ?? event.thinking ?? "", 600)}`;
}

/**
 * Composes the six planes behind one lifecycle. The runtime never mutates L0;
 * a checkpoint writes a view and appends a checkpoint event that references it.
 */
export class SliceXRuntime {
  constructor({
    policy = DEFAULT_POLICY,
    model = "unknown",
    windowTokens = 0,
    dataDir = null,
    ledger = null,
    state = null,
    layers = null,
    budget = null,
    assembler = null,
    scheduler = null,
    clock = () => new Date(),
  } = {}) {
    this.policy = policy;
    this.model = model;
    this.windowTokens = windowTokens;
    this.usable = Math.max(0, windowTokens * policy.budget.usableRatio);
    this.dataDir = dataDir;
    this.clock = clock;
    this.ledger = ledger ?? new Ledger({ clock });
    this.state = state ?? new StateStore({ maxTokens: policy.budget.caps.l1Tokens });
    this.layers = layers ?? new Layers(this.ledger, { maxTokens: policy.budget.caps.l2CheckpointTokens });
    this.budget = budget ?? new Budget(policy, { windowTokens });
    this.assembler = assembler ?? new Assembler();
    this.scheduler = scheduler ?? new StaticScheduler(policy);
    this.turns = 0;
    this.turn = 0;
    this.checkpoints = 0;
    this.metrics = [];
    if (dataDir) mkdirSync(dataDir, { recursive: true });
  }

  observe(input) {
    const event = this.ledger.append(input);
    this.state.observe(event);
    return event;
  }

  #lastContentSeq() {
    const events = this.ledger.all();
    for (let i = events.length - 1; i >= 0; i -= 1) {
      if (events[i].type !== "checkpoint") return events[i].seq;
    }
    return 0;
  }

  #maybeCheckpoint(decision) {
    const latest = this.layers.latest();
    const contentSeq = this.#lastContentSeq();
    const keep = Math.max(0, this.policy.truncation.keepRecentMessages);
    const end = contentSeq - keep;
    const start = latest ? latest.range[1] + 1 : 1;
    if (end < start) return null;
    const step = Math.max(1, this.policy.truncation.stepMessages);
    if (latest && end - latest.range[1] < step && decision?.urgency !== "emergency") return null;
    const checkpoint = this.layers.checkpoint([start, end], { stateSnapshot: this.state.snapshot() });
    this.ledger.append({
      type: "checkpoint",
      id: checkpoint.id,
      range: checkpoint.range,
      text: checkpoint.summary,
      provenance: "runtime",
      trust: "system",
      tokens: checkpoint.tokens,
    });
    this.checkpoints += 1;
    return checkpoint;
  }

  #candidates() {
    const items = [];
    const stateTokens = Math.max(1, this.state.tokenCount());
    items.push({
      id: "L1:state",
      bucket: "pinned",
      kind: "state",
      tokens: stateTokens,
      protected: true,
      reason: "always",
      content: this.state.toText(),
    });
    const latest = this.layers.latest();
    if (latest) {
      items.push({
        id: `L2:${latest.id}`,
        bucket: "pinned",
        kind: "checkpoint",
        tokens: latest.tokens,
        protected: true,
        reason: "active-checkpoint",
        content: latest.summary,
      });
    }
    const contentEvents = this.ledger.all().filter((e) => e.type !== "checkpoint");
    const keep = Math.max(0, this.policy.truncation.keepRecentMessages);
    const recent = contentEvents.slice(-keep);
    const recentSeqs = new Set(recent.map((e) => e.seq));
    recent.forEach((event, index) => {
      items.push({
        id: `E:${event.seq}`,
        bucket: "recent",
        kind: "old_turn",
        tokens: Math.max(1, event.tokens ?? estimateTokens(event.text ?? event.preview ?? "")),
        order: index + 1,
        reason: "recent-verbatim",
        content: formatEvent(event),
      });
    });
    const goal = this.state.get().goal || this.model;
    const recalled = evidence.recall(this.ledger, goal, 8).filter((event) => {
      if (event.type === "checkpoint" || recentSeqs.has(event.seq)) return false;
      if (latest && event.seq >= latest.range[0] && event.seq <= latest.range[1]) return false;
      return true;
    });
    for (const event of recalled) {
      items.push({
        id: `JIT:${event.seq}`,
        bucket: "jit",
        kind: "retrieved_chunk",
        tokens: Math.min(
          Math.max(1, event.tokens ?? estimateTokens(event.text ?? event.preview ?? "")),
          this.policy.execution.resultTokensMax,
        ),
        score: 0.6,
        reason: "recall",
        content: formatEvent(event),
      });
    }
    return items;
  }

  #write(name, value) {
    if (!this.dataDir) return;
    appendFileSync(join(this.dataDir, name), JSON.stringify(value) + "\n");
  }

  planTurn({ turn = null, atBoundary = true, usedTokens = null, baselineTokens = 0, systemTokens = 0 } = {}) {
    this.turn = turn ?? this.turn + 1;
    const rawTokens =
      usedTokens ??
      this.ledger.all().reduce((sum, event) => sum + (event.tokens ?? 0), 0) + systemTokens;
    const capacity = this.usable > baselineTokens ? this.usable - baselineTokens : this.usable;
    const working = Math.max(0, rawTokens - baselineTokens);
    const occupancy = capacity > 0 ? working / capacity : 0;

    let decision;
    try {
      decision = this.scheduler.decide({
        occupancy,
        atBoundary,
        contextTokens: rawTokens,
        windowTokens: this.windowTokens,
      });
    } catch (error) {
      decision = new StaticScheduler(this.policy).decide({
        occupancy,
        atBoundary,
        contextTokens: rawTokens,
        windowTokens: this.windowTokens,
      });
      decision.driver = "static";
      decision.reason = `fallback:${error instanceof Error ? error.message : String(error)}`;
    }

    if (this.state.tokenCount() > this.policy.compaction.keepRecentCap) this.state.spill();
    let checkpoint = decision.action === "checkpoint" ? this.#maybeCheckpoint(decision) : null;
    if (!checkpoint) checkpoint = this.layers.latest();

    const candidates = this.#candidates();
    const admitted = this.budget.admit(candidates, { usableTokens: this.usable });
    const { prompt, manifest } = this.assembler.render({
      turn: this.turn,
      model: this.model,
      usableTokens: Math.max(1, this.usable),
      selected: admitted.selected,
      excluded: admitted.excluded,
      checkpoint: checkpoint?.id ?? null,
    });

    const metrics = {
      ts: this.clock().toISOString(),
      turn: this.turn,
      model: this.model,
      rawTokens,
      baselineTokens,
      workingTokens: working,
      promptTokens: prompt.tokens,
      savedTokens: Math.max(0, rawTokens - prompt.tokens),
      occupancyBefore: occupancy,
      occupancyAfter:
        capacity > 0 ? Math.max(0, (prompt.tokens - baselineTokens) / capacity) : 0,
      action: decision.action,
      driver: decision.driver,
      reason: decision.reason,
      checkpoint: checkpoint?.id ?? null,
      included: manifest.included.length,
      excluded: manifest.excluded.length,
      overBudget: admitted.overBudget,
    };
    this.turns += 1;
    this.metrics.push(metrics);
    this.#write("manifests.jsonl", manifest);
    this.#write("metrics.jsonl", metrics);
    return { decision, prompt, manifest, checkpoint, metrics, limits: admitted.limits };
  }

  sessionReport() {
    const totals = this.metrics.reduce(
      (acc, m) => {
        acc.rawTokens += m.rawTokens;
        acc.promptTokens += m.promptTokens;
        acc.savedTokens += m.savedTokens;
        return acc;
      },
      { rawTokens: 0, promptTokens: 0, savedTokens: 0 },
    );
    return {
      turns: this.turns,
      checkpoints: this.checkpoints,
      ledgerEvents: this.ledger.all().length,
      ...totals,
      reduction: totals.rawTokens > 0 ? totals.savedTokens / totals.rawTokens : 0,
    };
  }
}
