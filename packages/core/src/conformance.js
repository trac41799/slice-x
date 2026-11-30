export const CAPABILITY_LEVELS = [
  "L0 — no context management",
  "L1 — result reduction only",
  "L2 — pointer surface, execute contract, router",
  "L3 — L2 plus replaceable history and cache control",
];

/**
 * Declares what an adapter actually implements. Levels are cumulative: an
 * adapter cannot claim L2 without result reduction and the surface/router.
 */
export function assessCapabilities({
  resultReduction = false,
  toolSurface = false,
  router = false,
  history = false,
  cache = false,
} = {}) {
  const hasL1 = Boolean(resultReduction);
  const hasL2 = hasL1 && toolSurface && router;
  const hasL3 = hasL2 && history && cache;
  const level = hasL3 ? 3 : hasL2 ? 2 : hasL1 ? 1 : 0;
  const requirements = {
    "tool-surface": Boolean(toolSurface),
    router: Boolean(router),
    history: Boolean(history),
    cache: Boolean(cache),
  };
  const missing = Object.entries(requirements)
    .filter(([, present]) => !present)
    .map(([name]) => name);
  return { level, label: CAPABILITY_LEVELS[level], missing };
}
