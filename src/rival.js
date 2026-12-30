// JACKAL: a named enemy ace who runs when he is losing and comes back better equipped.
export const RIVAL = 'JACKAL';
export const MAX_LEVEL = 4;
export const newRival = () => ({ level: 0, escapes: 0, downed: 0, last: null });

export function rivalDef(level) {
  const l = Math.min(level, MAX_LEVEL);
  return {
    name: RIVAL, hp: 190 + 55 * l, speed: 245 + 8 * l, turn: 0.64 + 0.055 * l, gun: true, gunDamage: 1.1 + 0.1 * l,
    missiles: Math.min(3, 1 + l), flares: 0.3 + 0.07 * l, score: 900 + 300 * l, size: 1.1, color: 0x8b1016,
  };
}

export function greeting(history) {
  if (history.last === 'escaped') return ['again', history.level > 1 ? 'MISS ME? I BROUGHT BETTER TOYS.' : 'MISS ME?'];
  if (history.last === 'downed') return ['again', 'NEW JET. YOU OWE ME ONE.'];
  return ['hello', 'WELL, WELL. A NEW TARGET.'];
}

/** Carry the result of a sortie into the save. */
export function recordRival(history, result) {
  if (result === 'escaped') { history.escapes++; history.level = Math.min(MAX_LEVEL, history.level + 1); }
  else if (result === 'downed') history.downed++;
  else return history;
  history.last = result;
  return history;
}
