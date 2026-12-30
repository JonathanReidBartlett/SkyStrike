// Surface targets, air defences and free-fall bombs. No DOM access.
import { heightAt } from './terrain.js';

export const GROUND = {
  radar:  { name: 'RADAR STATION', hp: 120, score: 500, radius: 12, required: true },
  depot:  { name: 'FUEL DEPOT', hp: 160, score: 450, radius: 18, required: true },
  bunker: { name: 'COMMAND BUNKER', hp: 200, score: 700, radius: 14, required: true },
  sam:    { name: 'SAM SITE', hp: 130, score: 600, radius: 12, range: 6500, floor: 60, track: 3, ammo: 4 },
  aaa:    { name: 'AAA GUN', hp: 80, score: 300, radius: 9, range: 1700, floor: 20 },
};

export const makeTarget = ([type, x, z], id) => ({
  id, type, def: GROUND[type], pos: { x, y: heightAt(x, z), z }, hp: GROUND[type].hp, dead: false,
  trackT: 0, cooldown: 3, missiles: GROUND[type].ammo ?? 0,
});

/** True when no terrain stands between the two points: how you hide from a radar. */
export function lineOfSight(a, b, steps = 40) {
  for (let i = 1; i < steps; i++) {
    const k = i / steps;
    if (heightAt(a.x + (b.x - a.x) * k, a.z + (b.z - a.z) * k) > a.y + (b.y - a.y) * k) return false;
  }
  return true;
}

export const BOMB_GRAVITY = 9.81;

/** Where a bomb released now would land (the CCIP pipper). Returns {x, y, z, t} or null. */
export function impactPoint(pos, vel, dt = 0.1) {
  let { x, y, z } = pos, vy = vel.y;
  for (let t = 0; t < 40; t += dt) {
    const py = y;
    vy -= BOMB_GRAVITY * dt;
    x += vel.x * dt; y += vy * dt; z += vel.z * dt;
    const h = heightAt(x, z);
    if (y <= h) {
      const k = py === y ? 0 : Math.min(1, Math.max(0, (y - h) / (py - y)));
      return { x: x - vel.x * dt * k, y: h, z: z - vel.z * dt * k, t };
    }
  }
  return null;
}

/** Full damage inside the target's footprint, fading out to nothing at the splash radius. */
export const blastDamage = (dist, radius, splash, damage) => damage * Math.min(1, Math.max(0, 1 - (dist - radius) / splash));
