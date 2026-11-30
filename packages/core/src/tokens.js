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

/**
 * Head+tail preview. Failures usually live at one end of a log or a test
 * transcript, so keeping only the head loses the most important line.
 */
export function previewText(text, maxTokens, { headRatio = 0.6 } = {}) {
  if (maxTokens <= 0) return "";
  if (estimateTokens(text) <= maxTokens) return text;
  const marker = "\n[... omitted ...]\n";
  const budgetChars = Math.max(0, maxTokens * 4 - marker.length);
  const headChars = Math.max(0, Math.floor(budgetChars * headRatio));
  const tailChars = Math.max(0, budgetChars - headChars);
  let head = text.slice(0, headChars);
  let tail = tailChars ? text.slice(-tailChars) : "";
  // Do not split a surrogate pair at either cut.
  const last = head.charCodeAt(head.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) head = head.slice(0, -1);
  const first = tail.charCodeAt(0);
  if (first >= 0xdc00 && first <= 0xdfff) tail = tail.slice(1);
  return head + marker + tail;
}

export function deepClone(value) {
  return value === undefined ? value : structuredClone(value);
}
