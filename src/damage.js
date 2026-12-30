// Battle damage: as the hull gives way, individual systems fail.
export const FAILURES = {
  engine: 'RIGHT ENGINE OUT',
  leak: 'FUEL LEAK',
  gear: 'HYDRAULICS: EMERGENCY GEAR ONLY',
  controls: 'FLIGHT CONTROLS DAMAGED',
  radar: 'RADAR OUT',
};
const THRESHOLDS = [70, 45, 25];

/** Call after the hull drops. Returns the systems that just failed. */
export function breakSystems(p, before, after, random = Math.random) {
  const broke = [];
  for (const t of THRESHOLDS) {
    if (before > t && after <= t && after > 0) {
      const pool = Object.keys(FAILURES).filter((k) => !p.fail[k]);
      const k = pool[Math.floor(random() * pool.length)];
      if (k) { p.fail[k] = true; broke.push(k); }
    }
  }
  return broke;
}

export const LEAK_RATE = 0.45; // % of internal fuel per second
