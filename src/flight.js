import * as THREE from 'three';
import { FLIGHT, G, RUNWAY } from './config.js';
import { heightAt, getTheme } from './terrain.js';
import { LEAK_RATE } from './damage.js';
import { PLANES } from './planes.js';
import { CARRIER, LANDING, CATAPULT, toLanding, deckY, onDeck, hitsIsland, startOf } from './bases.js';

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const tq = new THREE.Quaternion();
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const forwardOf = (q, out = new THREE.Vector3()) => out.set(0, 0, -1).applyQuaternion(q);

export function createPlane(fuel = 100, from = 'land', spec = PLANES[0]) {
  const s = startOf(from);
  return {
    spec, pos: new THREE.Vector3(s.x, s.y, s.z),
    surface: from, cat: from === 'carrier' ? 'ready' : null, catT: 0, trap: null, hook: false,
    quat: new THREE.Quaternion(),
    speed: 0, throttle: 0, fuel, hp: 100, perf: 1, fail: {}, tanks: 0, ext: 0,
    gear: true, gearPos: 1, stick: { pitch: 0, roll: 0, brake: false }, onGround: true, stalled: false, vspeed: 0,
  };
}

/** Mach number: the speed of sound falls as you climb. */
export const mach = (p) => p.speed / (340.3 - 0.0039 * clamp(p.pos.y, 0, 11000));

export function attitude(p) {
  const f = forwardOf(p.quat);
  const r = new THREE.Vector3(1, 0, 0).applyQuaternion(p.quat);
  const u = new THREE.Vector3(0, 1, 0).applyQuaternion(p.quat);
  return {
    heading: Math.atan2(f.x, -f.z),
    pitch: Math.asin(clamp(f.y, -1, 1)),
    bank: Math.atan2(-r.y, u.y),
  };
}

export const onRunway = (pos) => Math.abs(pos.x) <= RUNWAY.halfWidth && Math.abs(pos.z) <= RUNWAY.halfLen + 60;

/**
 * Advance the jet by dt. input: {pitch, roll (-1..1), throttle (0..1), brake}.
 * Returns null, 'takeoff', 'touchdown' or {crash: reason}.
 */
export function stepPlane(p, input, dt, env = {}) {
  p.throttle = p.fuel > 0 ? clamp(input.throttle, 0, p.fail.engine ? 0.92 : 1) : 0;
  const spec = p.spec;
  const ab = p.throttle > 0.92 && !spec.noAfterburner;
  p.stick = { pitch: input.pitch, roll: input.roll, brake: !!input.brake };
  // 2.2 s to travel; without hydraulics the gear free-falls slowly
  p.gearPos = clamp(p.gearPos + (p.gear ? dt : -dt) / (p.fail.gear ? 6 : 2.2), 0, 1);
  const burn = dt * (ab ? FLIGHT.abBurn : FLIGHT.idleBurn + p.throttle * FLIGHT.throttleBurn);
  p.fuel = Math.max(0, p.fuel - burn - (p.fail.leak && !p.onGround ? LEAK_RATE * dt : 0));
  p.ext = Math.max(0, p.ext - burn); // external tanks are drained first
  const perf = p.perf * (1 - FLIGHT.tankPenalty * p.tanks);
  const thrust = (ab ? spec.abThrust : Math.min(1, p.throttle / 0.92) * spec.milThrust) * perf * (p.fail.engine ? 0.7 : 1);
  const drag = spec.drag * (1 + FLIGHT.tankDrag * p.tanks) * p.speed * p.speed + (p.gear ? 0.0001 * p.speed * p.speed : 0) + (input.brake ? spec.airbrake : 0);
  const fwd = forwardOf(p.quat);
  // env.deck is set when the mission has a carrier: {t, sea}
  const deckAt = (z) => deckY(z, env.deck.t, env.deck.sea) + FLIGHT.gearHeight;

  if (p.cat) {
    p.pos.y = deckAt(p.pos.z);
    p.vspeed = 0;
    if (p.cat === 'ready') {
      // The shot comes a moment after the pilot runs the engines up.
      p.catT = p.throttle >= 0.9 ? p.catT + dt : 0;
      if (p.catT < 1.2) return null;
      p.cat = 'stroke';
      return 'catapult';
    }
    p.speed += CATAPULT.accel * dt;
    p.pos.z -= p.speed * dt;
    if (p.speed >= CATAPULT.endSpeed || p.pos.z <= CARRIER.z - CARRIER.halfLen + 8) {
      p.cat = null;
      p.onGround = false;
      p.speed = Math.max(p.speed, CATAPULT.endSpeed);
      p.pos.y += 1.5;
      p.quat.setFromAxisAngle(X, 0.13);
      return 'takeoff';
    }
    return null;
  }

  if (p.trap) { // hooked: the wire stops the jet in under 100 m
    p.speed = Math.max(0, p.speed - p.trap.decel * dt);
    const { heading } = attitude(p);
    p.quat.setFromAxisAngle(Y, -heading);
    forwardOf(p.quat, fwd);
    p.pos.addScaledVector(fwd, p.speed * dt);
    p.pos.y = deckAt(p.pos.z);
    p.vspeed = 0;
    return null;
  }

  if (p.onGround) {
    const rolling = p.speed > 0.1 ? 1.2 : 0;
    p.speed = Math.max(0, p.speed + (thrust * 0.6 - drag - rolling - (input.brake ? FLIGHT.wheelBrake : 0)) * dt);
    const steer = -input.roll * 0.45 * clamp(p.speed / 25, 0, 1) * clamp(60 / Math.max(p.speed, 60), 0, 1);
    p.quat.premultiply(tq.setFromAxisAngle(Y, steer * dt));
    const { heading, pitch } = attitude(p);
    let np = pitch;
    if (p.speed > spec.rotate && input.pitch > 0.1) np = Math.min(0.26, pitch + input.pitch * 0.35 * dt);
    else np = Math.max(0, pitch - 0.4 * dt);
    p.quat.setFromEuler(new THREE.Euler(np, -heading, 0, 'YXZ'));
    forwardOf(p.quat, fwd);
    p.pos.x += fwd.x * p.speed * dt;
    p.pos.z += fwd.z * p.speed * dt;
    p.vspeed = 0;
    if (p.surface === 'carrier') { // rolling along the deck after a missed wire
      p.pos.y = deckAt(p.pos.z);
      if (!onDeck(p.pos) || (np > 0.07 && p.speed > spec.rotate)) {
        p.onGround = false;
        p.pos.y += 0.6;
        return 'takeoff';
      }
      return null;
    }
    p.pos.y = FLIGHT.gearHeight;
    if (!onRunway(p.pos) && p.speed > 30) return { crash: 'Ran off the runway' };
    if (np > 0.07 && p.speed > spec.rotate) {
      p.onGround = false;
      p.pos.y += 0.6;
      return 'takeoff';
    }
    return null;
  }

  p.speed = clamp(p.speed + (thrust - drag - G * 0.75 * fwd.y) * dt, 0, 420);
  // a jet that stalls slower also keeps its controls slower
  const low = spec.stall / PLANES[0].stall;
  const authority = clamp((p.speed - 30 * low) / (90 * low), 0.15, 1) * perf * (p.fail.controls ? 0.65 : 1);
  p.quat.multiply(tq.setFromAxisAngle(X, input.pitch * FLIGHT.pitchRate * spec.pitch * authority * dt));
  p.quat.multiply(tq.setFromAxisAngle(Z, -input.roll * FLIGHT.rollRate * spec.roll * authority * dt));

  const att = attitude(p);
  // Banking turns the jet, so the stick alone is enough to steer on a phone.
  p.quat.premultiply(tq.setFromAxisAngle(Y, -Math.sin(att.bank) * Math.min(0.42, 55 / Math.max(p.speed, 60)) * spec.pitch * dt));
  // Gentle self-leveling when the stick is released.
  if (Math.abs(input.roll) < 0.08 && Math.abs(att.pitch) < 1.2) {
    p.quat.multiply(tq.setFromAxisAngle(Z, clamp(att.bank, -1, 1) * 1.6 * dt));
  }
  p.stalled = p.speed < spec.stall;
  if (p.stalled) p.quat.multiply(tq.setFromAxisAngle(X, -(att.pitch > -0.6 ? 0.55 : 0) * dt));
  if (env.turb) {
    p.quat.multiply(tq.setFromAxisAngle(Z, (Math.random() - 0.5) * env.turb * 1.6 * dt));
    p.quat.multiply(tq.setFromAxisAngle(X, (Math.random() - 0.5) * env.turb * 0.7 * dt));
  }
  p.quat.normalize();

  forwardOf(p.quat, fwd);
  const sink = p.speed < spec.stall * 1.2 ? (spec.stall * 1.2 - p.speed) * 0.55 : 0;
  const prevY = p.pos.y;
  p.pos.addScaledVector(fwd, p.speed * dt);
  p.pos.y -= sink * dt;
  if (env.wind) p.pos.x += env.wind * dt;
  p.vspeed = (p.pos.y - prevY) / Math.max(dt, 1e-4);

  if (env.deck) {
    if (hitsIsland(p.pos)) return { crash: "Flew into the carrier's island" };
    if (onDeck(p.pos) && p.pos.y <= deckAt(p.pos.z)) {
      const dy = deckAt(p.pos.z);
      if (prevY < dy - 3.5) return { crash: 'Ramp strike: too low behind the ship' };
      if (p.vspeed > -0.5) { p.pos.y = dy; return null; } // skimming the deck
      return deckTouchdown(p, dy);
    }
  }

  const ground = heightAt(p.pos.x, p.pos.z);
  if (p.pos.y <= ground + FLIGHT.gearHeight) {
    const a = attitude(p);
    const sea = getTheme().water && ground <= 0.5 && !(Math.abs(p.pos.x) < 700 && Math.abs(p.pos.z) < 2600);
    if (!onRunway(p.pos)) return { crash: sea ? 'Went into the sea' : 'Hit the ground' };
    if (p.gearPos < 0.9) return { crash: 'Landed with the gear up' };
    if (p.vspeed < -16) return { crash: 'Came down too hard' };
    if (Math.abs(a.bank) > 0.3) return { crash: 'Wing hit the runway' };
    if (a.pitch < -0.14) return { crash: 'Nose hit first' };
    if (p.speed > 150) return { crash: 'Too fast to land' };
    p.onGround = true;
    p.surface = 'land';
    p.pos.y = FLIGHT.gearHeight;
    return 'touchdown';
  }
  return null;
}

/** A descending jet has reached the deck: trap, bolter or crash. */
function deckTouchdown(p, y) {
  const a = attitude(p);
  if (p.gearPos < 0.9) return { crash: 'Landed with the gear up' };
  if (p.vspeed < -18) return { crash: 'Hit the deck too hard' };
  if (Math.abs(a.bank) > 0.3) return { crash: 'Wing hit the deck' };
  if (a.pitch < -0.14) return { crash: 'Nose hit first' };
  if (p.speed > 140) return { crash: 'Far too fast for the deck' };
  const { s, off } = toLanding(p.pos);
  if (s < -6 || s > LANDING.length || Math.abs(off) > LANDING.halfWidth) return { crash: 'Missed the landing area' };
  p.onGround = true;
  p.surface = 'carrier';
  p.pos.y = y;
  p.quat.setFromAxisAngle(Y, -a.heading);
  if (p.hook && s <= LANDING.wires.at(-1) && p.speed <= 130) {
    const wire = LANDING.wires.findIndex((w) => w >= s) + 1;
    p.trap = { wire, decel: (p.speed * p.speed) / (2 * 85) };
    return 'trap';
  }
  return 'bolter';
}
