/**
 * Two schedulers behind one interface. Static is the fallback and the default;
 * OptCompact is the adaptive driver when the meter and window are available.
 */
export class StaticScheduler {
  constructor(policy) {
    this.policy = policy;
    this.driver = "static";
  }

  decide({ occupancy, atBoundary = true, contextTokens = 0, windowTokens = 0 }) {
    if (!windowTokens || !Number.isFinite(windowTokens) || windowTokens <= 0) {
      return {
        action: "keep",
        checkpoint: false,
        urgency: "none",
        reason: "missing-meter",
        driver: this.driver,
        occupancy: 0,
      };
    }
    const { softRatio, hardRatio, emergencyRatio } = this.policy.compaction;
    const value = Number.isFinite(occupancy) ? occupancy : 0;
    if (value >= hardRatio) {
      if (value >= emergencyRatio) {
        return {
          action: "checkpoint",
          checkpoint: true,
          urgency: "emergency",
          reason: "emergency",
          driver: this.driver,
          occupancy: value,
        };
      }
      if (!atBoundary) {
        return {
          action: "defer",
          checkpoint: false,
          urgency: "normal",
          reason: "wait-for-boundary",
          driver: this.driver,
          occupancy: value,
        };
      }
      return {
        action: "checkpoint",
        checkpoint: true,
        urgency: "normal",
        reason: "hard",
        driver: this.driver,
        occupancy: value,
        contextTokens,
      };
    }
    if (value >= softRatio) {
      return {
        action: "tighten",
        checkpoint: false,
        urgency: "none",
        reason: "soft",
        driver: this.driver,
        occupancy: value,
      };
    }
    return {
      action: "keep",
      checkpoint: false,
      urgency: "none",
      reason: "below-soft",
      driver: this.driver,
      occupancy: value,
    };
  }
}

export class OptCompactScheduler {
  constructor(policy, driver) {
    this.policy = policy;
    this.driver = driver;
    this.fallback = new StaticScheduler(policy);
  }

  decide(input) {
    const { occupancy, atBoundary, contextTokens, windowTokens } = input;
    try {
      const checkpointTokens = this.policy.budget.caps.l2CheckpointTokens;
      const tailTokens = this.policy.compaction.keepRecentCap;
      const raw = this.driver.decideCheckpoint
        ? this.driver.decideCheckpoint({
            occupancy,
            atBoundary,
            contextTokens,
            windowTokens,
            checkpointTokens,
            tailTokens,
          })
        : this.driver.decide(input);
      const action =
        raw.action === "checkpoint" || raw.action === "compact" ? "checkpoint" : raw.action;
      return {
        action,
        checkpoint: action === "checkpoint",
        urgency: raw.urgency ?? "normal",
        reason: raw.reason ?? "optcompact",
        driver: "optcompact",
        occupancy,
        ratio: raw.ratio ?? 0,
        targetOccupancy: raw.targetOccupancy ?? null,
      };
    } catch (error) {
      const fallback = this.fallback.decide(input);
      return {
        ...fallback,
        driver: "static",
        reason: `fallback:${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }
}
