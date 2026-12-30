import * as THREE from 'three';
import { FLIGHT, G, RUNWAY } from './config.js';
import { heightAt } from './terrain.js';

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const tq = new THREE.Quaternion();
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const forwardOf = (q, out = new THREE.Vector3()) => out.set(0, 0, -1).applyQuaternion(q);

export function createPlane(fuel = 100) {
  return {
    pos: new THREE.Vector3(0, FLIGHT.gearHeight, RUNWAY.halfLen - 100),
    quat: new THREE.Quaternion(),
    speed: 0, throttle: 0, fuel, hp: 100, perf: 1, tanks: 0, ext: 0,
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
  p.throttle = p.fuel > 0 ? clamp(input.throttle, 0, 1) : 0;
  const ab = p.throttle > 0.92;
  p.stick = { pitch: input.pitch, roll: input.roll, brake: !!input.brake };
  p.gearPos = clamp(p.gearPos + (p.gear ? dt : -dt) / 2.2, 0, 1); // 2.2 s to travel
  const burn = dt * (ab ? FLIGHT.abBurn : FLIGHT.idleBurn + p.throttle * FLIGHT.throttleBurn);
  p.fuel = Math.max(0, p.fuel - burn);
  p.ext = Math.max(0, p.ext - burn); // external tanks are drained first
  const perf = p.perf * (1 - FLIGHT.tankPenalty * p.tanks);
  const thrust = (ab ? FLIGHT.abThrust : (p.throttle / 0.92) * FLIGHT.milThrust) * perf;
  const drag = FLIGHT.drag * (1 + FLIGHT.tankDrag * p.tanks) * p.speed * p.speed + (p.gear ? 0.0001 * p.speed * p.speed : 0) + (input.brake ? FLIGHT.airbrake : 0);
  const fwd = forwardOf(p.quat);

  if (p.onGround) {
    const rolling = p.speed > 0.1 ? 1.2 : 0;
    p.speed = Math.max(0, p.speed + (thrust * 0.6 - drag - rolling - (input.brake ? FLIGHT.wheelBrake : 0)) * dt);
    const steer = -input.roll * 0.45 * clamp(p.speed / 25, 0, 1) * clamp(60 / Math.max(p.speed, 60), 0, 1);
    p.quat.premultiply(tq.setFromAxisAngle(Y, steer * dt));
    const { heading, pitch } = attitude(p);
    let np = pitch;
    if (p.speed > FLIGHT.rotateSpeed && input.pitch > 0.1) np = Math.min(0.26, pitch + input.pitch * 0.35 * dt);
    else np = Math.max(0, pitch - 0.4 * dt);
    p.quat.setFromEuler(new THREE.Euler(np, -heading, 0, 'YXZ'));
    forwardOf(p.quat, fwd);
    p.pos.x += fwd.x * p.speed * dt;
    p.pos.z += fwd.z * p.speed * dt;
    p.pos.y = FLIGHT.gearHeight;
    p.vspeed = 0;
    if (!onRunway(p.pos) && p.speed > 30) return { crash: 'Ran off the runway' };
    if (np > 0.07 && p.speed > FLIGHT.rotateSpeed) {
      p.onGround = false;
      p.pos.y += 0.6;
      return 'takeoff';
    }
    return null;
  }

  p.speed = clamp(p.speed + (thrust - drag - G * 0.75 * fwd.y) * dt, 0, 420);
  const authority = clamp((p.speed - 30) / 90, 0.15, 1) * perf;
  p.quat.multiply(tq.setFromAxisAngle(X, input.pitch * FLIGHT.pitchRate * authority * dt));
  p.quat.multiply(tq.setFromAxisAngle(Z, -input.roll * FLIGHT.rollRate * authority * dt));

  const att = attitude(p);
  // Banking turns the jet, so the stick alone is enough to steer on a phone.
  p.quat.premultiply(tq.setFromAxisAngle(Y, -Math.sin(att.bank) * Math.min(0.42, 55 / Math.max(p.speed, 60)) * dt));
  // Gentle self-leveling when the stick is released.
  if (Math.abs(input.roll) < 0.08 && Math.abs(att.pitch) < 1.2) {
    p.quat.multiply(tq.setFromAxisAngle(Z, clamp(att.bank, -1, 1) * 1.6 * dt));
  }
  p.stalled = p.speed < FLIGHT.stallSpeed;
  if (p.stalled) p.quat.multiply(tq.setFromAxisAngle(X, -(att.pitch > -0.6 ? 0.55 : 0) * dt));
  if (env.turb) {
    p.quat.multiply(tq.setFromAxisAngle(Z, (Math.random() - 0.5) * env.turb * 1.6 * dt));
    p.quat.multiply(tq.setFromAxisAngle(X, (Math.random() - 0.5) * env.turb * 0.7 * dt));
  }
  p.quat.normalize();

  forwardOf(p.quat, fwd);
  const sink = p.speed < FLIGHT.stallSpeed * 1.2 ? (FLIGHT.stallSpeed * 1.2 - p.speed) * 0.55 : 0;
  const prevY = p.pos.y;
  p.pos.addScaledVector(fwd, p.speed * dt);
  p.pos.y -= sink * dt;
  if (env.wind) p.pos.x += env.wind * dt;
  p.vspeed = (p.pos.y - prevY) / Math.max(dt, 1e-4);

  const ground = heightAt(p.pos.x, p.pos.z);
  if (p.pos.y <= ground + FLIGHT.gearHeight) {
    const a = attitude(p);
    if (!onRunway(p.pos)) return { crash: 'Hit the ground' };
    if (p.gearPos < 0.9) return { crash: 'Landed with the gear up' };
    if (p.vspeed < -16) return { crash: 'Came down too hard' };
    if (Math.abs(a.bank) > 0.3) return { crash: 'Wing hit the runway' };
    if (a.pitch < -0.14) return { crash: 'Nose hit first' };
    if (p.speed > 150) return { crash: 'Too fast to land' };
    p.onGround = true;
    p.pos.y = FLIGHT.gearHeight;
    return 'touchdown';
  }
  return null;
}
