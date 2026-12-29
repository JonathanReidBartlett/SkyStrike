// Flies the jet through the same inputs a player uses (auto-land and tests).
import { attitude } from './flight.js';
import { RUNWAY } from './config.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function steer(p, heading, pitch, throttle) {
  const a = attitude(p);
  const bank = clamp(wrap(heading - a.heading) * 1.8, -0.9, 0.9);
  return {
    roll: clamp((bank - a.bank) * 2.2 + (Math.abs(bank) < 0.08 ? 0.001 : 0), -1, 1),
    pitch: clamp((pitch - a.pitch) * 3, -1, 1),
    throttle, brake: false,
  };
}

/** Holds state across calls: {stage}. Approaches from the south, heading north. */
export function autoland(p, state) {
  if (p.onGround) return { pitch: 0, roll: 0, throttle: 0, brake: true };
  const fixZ = RUNWAY.halfLen + 4000;
  state.stage ??= 'fix';
  if (state.stage === 'fix') {
    const dx = -p.pos.x, dz = fixZ - p.pos.z;
    if (Math.hypot(dx, dz) < 900) state.stage = 'final';
    const pitch = clamp((500 - p.pos.y) / 900, -0.25, 0.22);
    return steer(p, Math.atan2(dx, -dz), pitch, p.speed > 170 ? 0.25 : 0.75);
  }
  p.gear = true;
  const aimZ = RUNWAY.halfLen - 350;
  const dist = p.pos.z - aimZ;
  if (dist < -900 || (dist < 1500 && Math.abs(p.pos.x) > 140)) state.stage = 'fix';
  const heading = clamp(-p.pos.x / 500, -0.6, 0.6);
  const wantAlt = Math.max(0, dist) * 0.09;
  let pitch = clamp((wantAlt - p.pos.y) / 250 - 0.085, -0.13, 0.12);
  if (p.pos.y < 25) pitch = -0.02; // flare
  const want = 105;
  const cmd = steer(p, heading, pitch, clamp(0.3 + (want - p.speed) * 0.03, 0, 0.85));
  cmd.brake = p.speed > want + 30;
  return cmd;
}
