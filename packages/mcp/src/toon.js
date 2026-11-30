import { encode } from "@toon-format/toon";
import { estimateTokens } from "@slice-x/core";

/** Only JSON objects and arrays are worth encoding; primitives are too small. */
export function parseJsonText(text) {
  const trimmed = String(text ?? "").trim();
  if (!trimmed || (trimmed[0] !== "{" && trimmed[0] !== "[")) return null;
  try {
    const value = JSON.parse(trimmed);
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

/**
 * Return a TOON encoding only when it is smaller than the JSON text the model
 * would otherwise receive. The original value is returned so the caller can
 * store the lossless JSON artifact.
 */
export function encodeForModel({ text, structured, toon = true } = {}) {
  if (!toon) return null;
  const value = structured && typeof structured === "object" ? structured : parseJsonText(text);
  if (!value) return null;
  const before = estimateTokens(text && text.trim() ? text : JSON.stringify(value));
  let encoded;
  try {
    encoded = encode(value);
  } catch {
    return null;
  }
  const after = estimateTokens(encoded);
  if (after >= before) return null;
  return { value, encoded, before, after };
}
