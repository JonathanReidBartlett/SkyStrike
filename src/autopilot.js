// Flies the jet through the same inputs a player uses (auto-land and tests).
import { attitude } from './flight.js';
import { RUNWAY, FLIGHT } from './config.js';
import { LANDING, CARRIER, toLanding, fromLanding, deckY } from './bases.js';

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

/** Flies the angled deck: a long straight final, on the glideslope, into the wires. */
function carrierLand(p, state, deck) {
  const axis = -CARRIER.angle;
  const fix = fromLanding(-3800);
  const { s, off } = toLanding(p.pos);
  const d = LANDING.aim - s; // metres still to run
  const deckNow = deckY(CARRIER.z, deck?.t ?? 0, deck?.sea ?? 0) + FLIGHT.gearHeight;
  state.stage ??= 'fix';
  if (state.stage === 'fix') {
    const dx = fix.x - p.pos.x, dz = fix.z - p.pos.z;
    if (Math.hypot(dx, dz) < 700) state.stage = 'final';
    return steer(p, Math.atan2(dx, -dz), clamp((deckNow + 260 - p.pos.y) / 900, -0.25, 0.22), p.speed > 170 ? 0.25 : 0.75);
  }
  p.gear = true;
  p.hook = true;
  if (d < -150 || (d < 1200 && Math.abs(off) > 90)) state.stage = 'fix'; // wave off
  // Lean into a crosswind: the longer we sit off the centreline, the more we crab.
  state.crab = clamp((state.crab ?? 0) + off / 60 / 3000, -0.25, 0.25);
  const want = deckNow + Math.max(0, d) * LANDING.slope;
  const pitch = clamp((want - p.pos.y) / 160 - LANDING.slope, -0.13, 0.12);
  const cmd = steer(p, axis - clamp(off / 260 + state.crab, -0.6, 0.6), pitch, clamp(0.3 + (106 - p.speed) * 0.03, 0, 0.9));
  cmd.brake = p.speed > 135;
  return cmd;
}

/** Holds state across calls: {stage}. Ashore it approaches from the south, heading north. */
export function autoland(p, state, base = 'land', deck = null) {
  if (p.onGround) {
    if (p.surface === 'carrier') return { pitch: 0, roll: 0, throttle: p.trap ? 0 : 1, brake: true };
    // Kick out the crab and steer back to the centreline as we roll out.
    const want = clamp(-p.pos.x / 120, -0.3, 0.3);
    return { pitch: 0, roll: clamp((want - attitude(p).heading) * 5, -1, 1), throttle: 0, brake: true };
  }
  if (base === 'carrier') return carrierLand(p, state, deck);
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
  if (dist < 3000) state.crab = clamp((state.crab ?? 0) + p.pos.x / 60 / 4000, -0.25, 0.25);
  const heading = clamp(-p.pos.x / 500 - (state.crab ?? 0), -0.6, 0.6);
  const wantAlt = Math.max(0, dist) * 0.09;
  let pitch = clamp((wantAlt - p.pos.y) / 250 - 0.085, -0.13, 0.12);
  if (p.pos.y < 25) pitch = -0.02; // flare
  const want = 108;
  const cmd = steer(p, heading, pitch, clamp(0.3 + (want - p.speed) * 0.03, 0, 0.85));
  cmd.brake = p.speed > want + 30;
  return cmd;
}
