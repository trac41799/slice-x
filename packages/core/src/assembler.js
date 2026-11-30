import { createHash } from "node:crypto";
import { estimateTokens } from "./tokens.js";

const BUCKET_ORDER = { pinned: 0, recent: 1, jit: 2 };

/**
 * Renders the selected items in immutable-first order and emits the per-turn
 * manifest. The manifest is strict; richer telemetry belongs in metrics.jsonl.
 */
export class Assembler {
  render({ turn, model, usableTokens, selected = [], excluded = [], checkpoint = null }) {
    const ordered = [...selected].sort(
      (a, b) => (BUCKET_ORDER[a.bucket] ?? 9) - (BUCKET_ORDER[b.bucket] ?? 9),
    );
    const segments = ordered.map((item) => ({
      id: item.id,
      bucket: item.bucket,
      tokens: item.tokens,
      text: item.content ?? "",
    }));
    const text = segments
      .map((segment) => `[${segment.bucket}] ${segment.id}\n${segment.text}`)
      .join("\n\n");

    const buckets = { pinned: 0, recent: 0, jit: 0, slack: 0 };
    for (const item of ordered) buckets[item.bucket] += item.tokens;
    buckets.slack = Math.max(0, usableTokens - buckets.pinned - buckets.recent - buckets.jit);

    const pinned = ordered.filter((item) => item.bucket === "pinned");
    const prefix = createHash("sha256");
    for (const item of pinned) prefix.update(`${item.id}\u0000${item.content ?? ""}\u0000`);
    const cachePrefixHash = prefix.digest("hex");

    const manifest = {
      turn,
      model,
      usableTokens,
      buckets,
      included: ordered.map((item) => ({
        id: item.id,
        tokens: item.tokens,
        reason: item.reason ?? "admitted",
      })),
      excluded: (excluded ?? []).map((item) => ({
        id: item.id,
        tokens: item.tokens,
        reason: item.reason ?? "evicted",
      })),
      checkpoint: checkpoint ?? null,
      cachePrefixHash,
    };

    return {
      prompt: { text, segments, tokens: estimateTokens(text), cachePrefixHash },
      manifest,
    };
  }
}
