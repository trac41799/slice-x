import { effectiveCaps, validatePolicy } from "./policy.js";

const EVICT_RANK = {
  raw_tool_output: 0,
  thinking: 1,
  duplicate: 2,
  old_turn: 3,
  retrieved_chunk: 4,
  checkpoint: 7,
  state: 8,
  protected: 9,
};

function rank(candidate) {
  const base = EVICT_RANK[candidate.kind] ?? 4;
  return base + (Number.isFinite(candidate.score) ? candidate.score : 0.5);
}

/**
 * Admission and caps. Deterministic: protected first, then the highest-retention
 * candidates per bucket; the eviction ladder decides what leaves first.
 */
export class Budget {
  constructor(policy, { windowTokens = 0 } = {}) {
    this.policy = validatePolicy(policy);
    this.windowTokens = windowTokens;
  }

  limits(usableTokens) {
    const caps = effectiveCaps(this.policy, this.windowTokens || 1);
    const usable = usableTokens ?? caps.usable;
    const scale = caps.usable > 0 ? usable / caps.usable : 0;
    return {
      usable,
      buckets: {
        pinned: caps.buckets.pinned * scale,
        recent: caps.buckets.recent * scale,
        jit: caps.buckets.jit * scale,
        slack: caps.buckets.slack * scale,
      },
      items: caps.items,
    };
  }

  admit(candidates, { usableTokens } = {}) {
    const limits = this.limits(usableTokens);
    const selected = [];
    const excluded = [];
    const buckets = { pinned: [], recent: [], jit: [] };

    for (const candidate of candidates ?? []) {
      const bucket = ["pinned", "recent", "jit"].includes(candidate.bucket)
        ? candidate.bucket
        : "jit";
      buckets[bucket].push({ ...candidate, bucket });
    }

    for (const bucket of ["pinned", "recent", "jit"]) {
      const cap = limits.buckets[bucket];
      const protectedItems = buckets[bucket].filter((c) => c.protected);
      const normal = buckets[bucket]
        .filter((c) => !c.protected)
        .sort((a, b) => {
          if (bucket === "recent") return (b.order ?? 0) - (a.order ?? 0);
          return rank(b) - rank(a);
        });
      let used = protectedItems.reduce((n, c) => n + c.tokens, 0);
      for (const item of protectedItems) selected.push(item);
      for (const item of normal) {
        if (used + item.tokens <= cap) {
          selected.push(item);
          used += item.tokens;
        } else {
          excluded.push({
            ...item,
            reason: `evicted:${item.kind}${item.score !== undefined ? `:score=${item.score}` : ""}`,
          });
        }
      }
    }

    const usage = { pinned: 0, recent: 0, jit: 0, slack: 0 };
    for (const item of selected) usage[item.bucket] += item.tokens;
    usage.slack = Math.max(0, limits.usable - usage.pinned - usage.recent - usage.jit);
    const overBudget =
      usage.pinned > limits.buckets.pinned ||
      usage.recent > limits.buckets.recent ||
      usage.jit > limits.buckets.jit;

    return { selected, excluded, usage, limits, overBudget };
  }
}
