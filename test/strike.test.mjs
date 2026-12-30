// Ground targets, bombs, air defences and battle damage.
import test from 'node:test';
import assert from 'node:assert';
import { createGame, stepGame, threats, releaseVelocity } from '../src/game.js';
import { autoland, steer } from '../src/autopilot.js';
import { impactPoint, lineOfSight } from '../src/ground.js';
import { breakSystems, FAILURES } from '../src/damage.js';
import { heightAt } from '../src/terrain.js';

const DT = 1 / 60;
function run(g, control, seconds, until = () => false) {
  for (let t = 0; t < seconds; t += DT) {
    stepGame(g, control(g), DT);
    g.events.length = 0;
    if (until(g)) return true;
  }
  return false;
}
/** Level bombing: fly at each target and release when the pipper is on it. */
function bomber(g) {
  const p = g.plane;
  if (p.onGround) return { pitch: p.speed > 95 ? 0.6 : 0, roll: 0, throttle: 1 };
  const t = g.ground.find((x) => x.def.required && !x.dead);
  if (!t) return steer(p, 0, 0, 0.6);
  const dx = t.pos.x - p.pos.x, dz = t.pos.z - p.pos.z, d = Math.hypot(dx, dz);
  g.extend = g.extend && d < 5000 ? true : d < 700;
  const heading = g.extend ? Math.atan2(-dx, dz) : Math.atan2(dx, -dz);
  const cmd = steer(p, heading, Math.max(-0.2, Math.min(0.25, (t.pos.y + 600 - p.pos.y) / 800)), p.speed > 200 ? 0.45 : 0.8);
  const hit = impactPoint(p.pos, releaseVelocity(p));
  return { ...cmd, firePressed: !!hit && Math.hypot(hit.x - t.pos.x, hit.z - t.pos.z) < 36 };
}

test('the pipper predicts where bombs land', () => {
  const g = createGame('strike'), p = g.plane;
  Object.assign(p, { onGround: false, speed: 200, gear: false, gearPos: 0 });
  p.pos.set(0, 800, 0);
  const hit = impactPoint(p.pos, releaseVelocity(p));
  stepGame(g, { pitch: 0, roll: 0, throttle: 0.7, firePressed: true }, DT);
  assert.strictEqual(g.bombs.length, 1);
  let last;
  run(g, () => ({ pitch: 0, roll: 0, throttle: 0.7 }), 30, () => { last = g.bombs[0]?.pos.clone() ?? last; return !g.bombs.length; });
  assert.ok(Math.hypot(last.x - hit.x, last.z - hit.z) < 25, `${last.z} vs ${hit.z}`);
});

test('the strike range can be bombed out and the jet brought home', () => {
  const g = createGame('strike');
  for (const t of g.ground) if (!t.def.required) t.dead = true; // defences off for this check
  assert.ok(run(g, bomber, 400, () => g.phase === 'return' || g.phase === 'failed'), `left ${g.ground.filter((t) => !t.dead).map((t) => t.type)}`);
  assert.strictEqual(g.phase, 'return', g.reason);
});

test('a SAM fires at a jet it can see and not at one hidden by terrain', () => {
  const g = createGame('strike'), sam = g.ground.find((t) => t.type === 'sam'), p = g.plane;
  const eye = { x: sam.pos.x, y: sam.pos.y + 14, z: sam.pos.z };
  Object.assign(p, { onGround: false, speed: 200 });
  p.pos.set(sam.pos.x, sam.pos.y + 1500, sam.pos.z + 3000);
  assert.ok(lineOfSight(eye, p.pos));
  let tracked = false, launched = false;
  for (let i = 0; i < 400; i++) {
    stepGame(g, { pitch: 0, roll: 0, throttle: 0.6 }, DT);
    p.pos.set(sam.pos.x, sam.pos.y + 1500, sam.pos.z + 3000);
    tracked ||= threats(g).sam;
    launched ||= g.missiles.some((m) => m.site === sam);
  }
  assert.ok(tracked && launched);
  // somewhere within range, low down, there is a hill to hide behind
  let hidden = false;
  for (let a = 0; a < 6.3 && !hidden; a += 0.1) for (let r = 1500; r < 6000; r += 250) {
    const x = sam.pos.x + Math.cos(a) * r, z = sam.pos.z + Math.sin(a) * r;
    if (!lineOfSight(eye, { x, y: heightAt(x, z) + 80, z })) { hidden = true; break; }
  }
  assert.ok(hidden, 'no terrain masking available around the SAM');
});

test('systems fail as the hull drops, and each failure bites', () => {
  const p = { fail: {} };
  assert.strictEqual(breakSystems(p, 100, 80).length, 0);
  assert.strictEqual(breakSystems(p, 80, 20).length, 3);
  assert.strictEqual(Object.keys(p.fail).length, 3);
  assert.ok(Object.keys(FAILURES).length >= 5);
  const fly = (fail) => {
    const g = createGame(1);
    Object.assign(g.plane, { onGround: false, speed: 220, gear: false, gearPos: 0, fail });
    g.plane.pos.set(0, 2000, 0);
    run(g, () => ({ pitch: 0, roll: 0, throttle: 1 }), 20);
    return g.plane;
  };
  const ok = fly({});
  assert.ok(fly({ engine: true }).speed < ok.speed * 0.85);
  assert.ok(fly({ leak: true }).fuel < ok.fuel - 5);
});

test('a jet with one engine and emergency gear can still get home', () => {
  const g = createGame(1);
  Object.assign(g.plane, { onGround: false, speed: 180, gear: false, gearPos: 0, fail: { engine: true, gear: true } });
  g.plane.pos.set(0, 500, 3000);
  g.phase = 'return';
  const state = {};
  run(g, () => autoland(g.plane, state), 300, () => g.phase === 'won' || g.phase === 'failed');
  assert.strictEqual(g.phase, 'won', g.reason);
});
