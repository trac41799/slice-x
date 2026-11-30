/**
 * Deterministic token estimation. The runtime uses this for budgets; the
 * measurement harness uses provider-reported tokens for evidence.
 */

export function estimateTokens(value) {
  if (value === null || value === undefined) return 0;
  const text = typeof value === "string" ? value : JSON.stringify(value);
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

export function truncateToTokens(text, maxTokens) {
  if (maxTokens <= 0) return "";
  if (estimateTokens(text) <= maxTokens) return text;
  const marker = "\n[truncated]";
  const budgetChars = Math.max(0, maxTokens * 4 - marker.length);
  return text.slice(0, budgetChars) + marker;
}

export function deepClone(value) {
  return value === undefined ? value : structuredClone(value);
}
