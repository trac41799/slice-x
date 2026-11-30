/** Default policy, mirrored from harness/policies/default.json. */
export const DEFAULT_POLICY = Object.freeze({
  version: 1,
  profile: "default",
  budget: {
    usableRatio: 0.7,
    buckets: { pinned: 0.25, recent: 0.3, jit: 0.35, slack: 0.1 },
    caps: {
      l1Tokens: 4000,
      l3IndexTokens: 4000,
      l2CheckpointTokens: 8000,
      inlineResultTokens: 4000,
      toolSurfaceTokens: 4000,
    },
    capRatios: {
      l1: 0.05,
      l3Index: 0.05,
      l2Checkpoint: 0.12,
      inlineResult: 0.03,
      toolSurface: 0.05,
    },
  },
  compaction: {
    softRatio: 0.45,
    hardRatio: 0.65,
    emergencyRatio: 0.85,
    keepRecentRatio: 0.18,
    keepRecentCap: 20000,
    absoluteCeiling: 150000,
    summarizeFrom: "ledger",
    alignToTruncationStep: true,
  },
  truncation: {
    toolOutputChars: 500,
    textChars: 10000,
    keepRecentMessages: 8,
    stepMessages: 8,
  },
  media: { evictAfterMessages: 8 },
  cache: { order: "immutable_first", reminders: "tail", refreshOn: ["session_start", "compaction", "history_clear"] },
  execution: {
    surfaceTokensMax: 4000,
    sandbox: "isolate",
    network: "deny",
    credentials: "proxy",
    resultTokensMax: 4000,
    maxFullSchemasPerTurn: 2,
    workspace: "read-only",
    maxSteps: 50,
    maxWallClockS: 300,
  },
  quality: {
    baseline: "best_unmanaged",
    smoke: { n: 30, marginPp: 5 },
    release: { n: 1000, marginPp: 2 },
    criticalFactRecall: 1.0,
    cacheHitFirstRequestMin: 0.7,
    cacheHitSteadyMin: 0.9,
    recallCallsPerTask: [0.2, 2.0],
  },
});

export function effectiveCaps(policy, windowTokens) {
  const usable = Math.max(0, windowTokens * policy.budget.usableRatio);
  const caps = policy.budget.caps;
  const ratios = policy.budget.capRatios;
  return {
    usable,
    buckets: {
      pinned: usable * policy.budget.buckets.pinned,
      recent: usable * policy.budget.buckets.recent,
      jit: usable * policy.budget.buckets.jit,
      slack: usable * policy.budget.buckets.slack,
    },
    items: {
      l1: Math.min(caps.l1Tokens, ratios.l1 * usable),
      l3: Math.min(caps.l3IndexTokens, ratios.l3Index * usable),
      l2: Math.min(caps.l2CheckpointTokens, ratios.l2Checkpoint * usable),
      surface: Math.min(caps.toolSurfaceTokens, ratios.toolSurface * usable),
      inline: Math.min(caps.inlineResultTokens, ratios.inlineResult * usable),
      keep: Math.min(policy.compaction.keepRecentCap, policy.compaction.keepRecentRatio * usable),
    },
  };
}

export function validatePolicy(policy) {
  if (!policy || policy.version !== 1) throw new Error("policy: version must be 1");
  const { softRatio, hardRatio, emergencyRatio } = policy.compaction ?? {};
  if (!(softRatio < hardRatio && hardRatio < emergencyRatio)) {
    throw new Error("policy: require soft < hard < emergency");
  }
  const bucketSum = Object.values(policy.budget.buckets).reduce((a, b) => a + b, 0);
  if (Math.abs(bucketSum - 1) > 1e-9) throw new Error(`policy: buckets sum to ${bucketSum}`);
  for (const window of [65536, 131072, 262144]) {
    const { usable, items } = effectiveCaps(policy, window);
    const lhs = items.l1 + items.l3 + items.l2 + items.surface + items.keep + items.inline;
    const rhs = (hardRatio - 0.1) * usable;
    if (lhs > rhs) {
      throw new Error(
        `policy: compaction storm at ${window}: ${lhs.toFixed(0)} > ${rhs.toFixed(0)}`,
      );
    }
  }
  return policy;
}
