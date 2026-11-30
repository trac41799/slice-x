const STOP = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "when", "then",
  "must", "should", "will", "have", "has", "are", "was", "were", "not", "但",
]);

function significant(text) {
  return String(text ?? "")
    .toLowerCase()
    .split(/[^a-z0-9_.-]+/)
    .filter((w) => w.length >= 4 && !STOP.has(w));
}

export function recall(ledger, text, k = 5) {
  return ledger.query(text, k);
}

export function sufficient(promptText, state) {
  const text = String(promptText ?? "").toLowerCase();
  const gaps = [];
  for (const acceptance of state?.acceptance ?? []) {
    const words = significant(acceptance);
    if (words.length && !words.some((w) => text.includes(w))) {
      gaps.push(`missing acceptance: ${acceptance}`);
    }
  }
  for (const constraint of state?.constraints ?? []) {
    const words = significant(constraint.text);
    const id = constraint.id?.toLowerCase();
    if (words.length && !words.some((w) => text.includes(w)) && !(id && text.includes(id))) {
      gaps.push(`missing constraint: ${constraint.text}`);
    }
  }
  return gaps;
}

export function verify(output, state) {
  const text = String(output ?? "").toLowerCase();
  const gaps = [];
  for (const acceptance of state?.acceptance ?? []) {
    const words = significant(acceptance);
    if (words.length && !words.every((w) => text.includes(w))) {
      gaps.push(`unsatisfied acceptance: ${acceptance}`);
    }
  }
  return { ok: gaps.length === 0, gaps };
}

const PATTERNS = [
  { kind: "error", weight: 3, regex: /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+){2,}\b|\bE[A-Z]{3,}\b/g },
  {
    kind: "path",
    weight: 2,
    regex: /(?:[A-Za-z]:)?(?:[\\/])?(?:[\w@.-]+[\\/])*[\w@.-]+\.(?:ts|tsx|js|jsx|mjs|cjs|py|rs|go|java|md|json|ya?ml|toml|sql|sh|ps1|html|css)\b/g,
  },
  { kind: "symbol", weight: 1.5, regex: /\b[a-z][a-z0-9]*(?:[A-Z][a-z0-9]*)+\b|\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/g },
  { kind: "number", weight: 1, regex: /\b\d[\d,]*(?:\.\d+)?\s?(?:%|ms|s|tokens?|turns?|kb|mb|gb)/gi },
];

export function extractAnchors(text) {
  const seen = new Set();
  const anchors = [];
  for (const pattern of PATTERNS) {
    pattern.regex.lastIndex = 0;
    for (const match of String(text ?? "").matchAll(pattern.regex)) {
      const value = match[0];
      const key = `${pattern.kind}:${value.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      anchors.push({ kind: pattern.kind, value, weight: pattern.weight });
    }
  }
  return anchors;
}

export function anchorRetentionScore(text, anchors) {
  if (!anchors?.length) return 1;
  const haystack = String(text ?? "").toLowerCase();
  let total = 0;
  let kept = 0;
  for (const anchor of anchors) {
    total += anchor.weight ?? 1;
    if (haystack.includes(anchor.value.toLowerCase())) kept += anchor.weight ?? 1;
  }
  return total === 0 ? 1 : kept / total;
}

export const evidence = { recall, sufficient, verify, extractAnchors, anchorRetentionScore };
