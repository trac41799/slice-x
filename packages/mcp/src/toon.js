import { encode } from "@toon-format/toon";
import { estimateTokens } from "@slice-x/core";

const MIN_ROWS = 8;

function isFlatRow(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return Object.values(value).every(
    (entry) =>
      entry === null ||
      typeof entry === "string" ||
      typeof entry === "number" ||
      typeof entry === "boolean",
  );
}

function sameKeys(rows) {
  const keys = Object.keys(rows[0]).sort().join("\u0000");
  return rows.every((row) => Object.keys(row).sort().join("\u0000") === keys);
}

function isTable(value) {
  return Array.isArray(value) && value.length >= MIN_ROWS && value.every(isFlatRow) && sameKeys(value);
}

/**
 * Default eligibility: a uniform, flat table is where the measured TOON gain
 * is real. Nested schemas, primitives, and prose are excluded even when the
 * estimator says they are slightly smaller.
 *
 * A root array of flat rows qualifies; so does an object whose array
 * properties are all flat tables and whose remaining values are primitives
 * (e.g. `{ rows: [...], total: 50 }`).
 */
export function isUniformTable(value) {
  if (isTable(value)) return true;
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  let found = false;
  for (const entry of Object.values(value)) {
    if (Array.isArray(entry)) {
      if (!isTable(entry)) return false;
      found = true;
    } else if (entry !== null && typeof entry === "object") {
      return false;
    }
  }
  return found;
}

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
 * Return a TOON encoding only when the payload is eligible and the encoding is
 * smaller than the text the model would otherwise receive. `toon` is one of
 * false, "tables" (default), or "auto" (shape gate off, size gate on).
 */
export function encodeForModel({ text, structured, toon = "tables" } = {}) {
  if (toon === false) return null;
  const mode = toon === true ? "tables" : toon;
  if (mode !== "tables" && mode !== "auto") return null;
  const value = structured && typeof structured === "object" ? structured : parseJsonText(text);
  if (!value) return null;
  if (mode === "tables" && !isUniformTable(value)) return null;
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
