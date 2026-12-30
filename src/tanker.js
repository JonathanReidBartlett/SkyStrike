// Probe-and-drogue refuelling, the Navy way: a KC-130 trails a basket and you fly your probe into it.
import * as THREE from 'three';
import { forwardOf } from './flight.js';
import { radio } from './wingman.js';

export const TANKER = { speed: 125, alt: 1400, radius: 6000, rate: 5, reach: 90, maxClosure: 22 };
export const DROGUE = new THREE.Vector3(-13, -7, 36); // trails from the left wing pod
export const PROBE = new THREE.Vector3(1.3, 0.7, -7.5); // right side of the nose
const CENTRE = { x: -TANKER.radius, z: -3500 };
const Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

export function createTanker() {
  const t = { angle: 0, pos: new THREE.Vector3(), dir: new THREE.Vector3(), quat: new THREE.Quaternion(), speed: TANKER.speed };
  place(t);
  return t;
}
/** It flies a wide, gentle left-hand orbit, so it never leaves the area. */
function place(t) {
  const c = Math.cos(t.angle), s = Math.sin(t.angle);
  t.pos.set(CENTRE.x + TANKER.radius * c, TANKER.alt, CENTRE.z - TANKER.radius * s);
  t.dir.set(-s, 0, -c);
  const bank = Math.atan((TANKER.speed * TANKER.speed) / (TANKER.radius * 9.81));
  t.quat.setFromAxisAngle(Y, t.angle).multiply(new THREE.Quaternion().setFromAxisAngle(Z, bank));
}

export const droguePos = (t) => DROGUE.clone().applyQuaternion(t.quat).add(t.pos);
export const probePos = (p) => PROBE.clone().applyQuaternion(p.quat).add(p.pos);
export const fuelCap = (g) => 100 + (g.plane.tanks ? g.kit.extraFuel : 0);

export function toggleProbe(g) {
  const p = g.plane;
  if (!g.tanker || p.onGround) return false;
  p.probe = !p.probe;
  if (!p.probe) g.contact = false;
  g.events.push({ type: 'message', text: p.probe ? 'PROBE OUT' : 'PROBE IN' });
  return true;
}

export function stepTanker(g, input, dt) {
  const t = g.tanker, p = g.plane;
  if (!t) return;
  t.angle += (TANKER.speed / TANKER.radius) * dt;
  place(t);
  g.bounceT -= dt;
  if (!p.probe || p.onGround) { g.contact = false; return; }
  const hold = () => {
    p.quat.copy(t.quat);
    p.pos.copy(droguePos(t)).sub(PROBE.clone().applyQuaternion(p.quat));
    p.speed = t.speed;
    p.vspeed = 0;
    p.stalled = false;
  };

  if (g.contact) {
    // Any firm input breaks you out of the basket.
    if (Math.abs(input.pitch) > 0.6 || Math.abs(input.roll) > 0.6 || input.brake) {
      g.contact = false;
      g.bounceT = 2;
      g.events.push({ type: 'message', text: 'DISCONNECT' });
      return;
    }
    hold();
    const add = Math.min(TANKER.rate * dt, Math.max(0, fuelCap(g) - p.fuel));
    const internal = p.fuel - p.ext;
    p.fuel += add;
    if (internal >= 100) p.ext += add; // the internal tanks fill first
    g.taken += add;
    if (p.fuel >= fuelCap(g) - 0.01) {
      g.contact = false;
      p.probe = false;
      radio(g, 'complete', 'FUEL COMPLETE, DISCONNECT', 'TEXACO');
    }
    return;
  }

  const gap = droguePos(t).sub(probePos(p)), d = gap.length();
  const lined = forwardOf(p.quat).angleTo(t.dir) < 0.45;
  if (d > TANKER.reach || !lined || g.bounceT > 0 || p.fuel >= fuelCap(g) - 1) return;
  const closure = p.speed - t.speed;
  if (Math.abs(closure) < 45) {
    // Capture assist: the closer you are, the harder the basket draws you in.
    const pull = 1 - d / TANKER.reach;
    p.pos.addScaledVector(gap, Math.min(1, pull * 2 * dt));
    p.speed -= closure * Math.min(1, pull * 1.2 * dt);
  }
  if (d < 7) {
    if (Math.abs(p.speed - t.speed) > TANKER.maxClosure) {
      g.bounceT = 3;
      g.events.push({ type: 'message', text: 'TOO FAST - BACK OFF AND TRY AGAIN' });
    } else {
      g.contact = true;
      hold();
      radio(g, 'contact', 'CONTACT', 'TEXACO');
    }
  }
}
