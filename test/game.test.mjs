// Headless checks: the flight model can take off and land, and rounds progress.
import test from 'node:test';
import assert from 'node:assert';
import { createGame, stepGame, threats, eject } from '../src/game.js';
import { autoland, steer } from '../src/autopilot.js';
import { getRound, CAMPAIGN_LENGTH } from '../src/config.js';

const DT = 1 / 60;
function run(g, control, seconds, until) {
  for (let t = 0; t < seconds; t += DT) {
    stepGame(g, control(g), DT);
    g.events.length = 0;
    if (until(g)) return true;
  }
  return false;
}
const takeoff = (g) => ({ pitch: g.plane.speed > 95 ? 0.6 : 0, roll: 0, throttle: 1 });
const climb = (g) => (g.plane.onGround ? takeoff(g) : steer(g.plane, 0, 0.2, 0.9));

test('round 1 can be flown from takeoff to landing', () => {
  const g = createGame(1);
  assert.ok(run(g, climb, 120, () => g.phase === 'return'), `stuck in ${g.phase}: ${g.reason}`);
  const state = {};
  run(g, () => autoland(g.plane, state), 300, () => g.phase === 'won' || g.phase === 'failed');
  assert.strictEqual(g.phase, 'won', `${g.reason || g.phase} at ${g.plane.pos.toArray().map(Math.round)}`);
});

test('sitting still is not a win and nothing crashes', () => {
  const g = createGame(1);
  run(g, () => ({ pitch: 0, roll: 0, throttle: 0 }), 5, () => false);
  assert.strictEqual(g.phase, 'takeoff');
});

test('enemies spawn and every round runs without errors', () => {
  for (let n = 2; n <= CAMPAIGN_LENGTH + 5; n++) {
    const g = createGame(n);
    if (g.round.dryTanks) g.taken = 20; // as if already refuelled
    run(g, (s) => ({ ...climb(s), fire: true, firePressed: true }), 60, () => g.phase === 'failed');
    assert.ok(g.enemies.length + g.kills > 0, `round ${n} had no enemies (${g.reason})`);
    assert.ok(Number.isFinite(g.plane.pos.x + g.plane.pos.y + g.plane.pos.z));
  }
});

test('difficulty ramps', () => {
  assert.strictEqual(getRound(1).enemies.length, 0);
  assert.ok(getRound(10).enemies.length > getRound(3).enemies.length);
  assert.ok(getRound(10).fuel < getRound(1).fuel);
});

// A simple bot: point the nose at the target and use the best weapon.
test('combat rounds 2 and 3 are winnable', () => {
  for (const n of [2, 3]) {
    let wins = 0;
    for (let i = 0; i < 5 && !wins; i++) {
      const g = createGame(n);
      run(g, (s) => {
        const p = s.plane, t = s.target;
        if (p.onGround) return takeoff(s);
        if (!t || p.pos.y < 400) return steer(p, 0, 0.25, 0.9);
        const to = t.pos.clone().sub(p.pos), d = to.length();
        const cmd = steer(p, Math.atan2(to.x, -to.z), Math.asin(to.y / d), d > 800 ? 0.9 : 0.55);
        return { ...cmd, fire: d < 1500, firePressed: s.locked };
      }, 240, () => g.phase === 'return' || g.phase === 'failed');
      if (g.phase === 'return') wins++;
    }
    assert.ok(wins, `bot could not clear round ${n}`);
  }
});

test('a destroyed enemy falls as wreckage, then hits the ground', () => {
  const g = createGame(2);
  run(g, climb, 60, () => g.enemies.length > 0);
  const e = g.enemies[0];
  e.hp = 1;
  g.shots.push({ pos: e.pos.clone(), vel: e.dir.clone().multiplyScalar(e.def.speed), life: 1, hostile: false, damage: 50, radius: 14 });
  stepGame(g, climb(g), DT);
  assert.strictEqual(g.enemies.length, 0);
  assert.strictEqual(g.wrecks.length, 1);
  const top = g.wrecks[0].pos.y;
  run(g, climb, 3, () => false);
  assert.ok(g.wrecks[0].pos.y < top, 'wreck should be falling');
  assert.ok(run(g, climb, 90, () => g.wrecks.length === 0), 'wreck never landed');
});

test('enemies hold a lock before firing a missile', () => {
  const g = createGame(4);
  let locked = 0, launched = false;
  run(g, climb, 120, () => {
    if (threats(g).locking) locked += DT;
    launched ||= g.missiles.some((m) => m.hostile);
    g.plane.hp = 100;
    return launched;
  });
  assert.ok(launched && locked >= 2, `launched ${launched}, locking for ${locked.toFixed(1)} s`);
});

test('pull up warning fires in a dive toward the ground only', () => {
  const g = createGame(1), p = g.plane;
  Object.assign(p, { onGround: false, speed: 200, vspeed: -80 });
  p.pos.set(0, 200, 0);
  p.quat.setFromAxisAngle(p.pos.clone().set(1, 0, 0), -0.5);
  assert.ok(threats(g).pullUp);
  p.pos.y = 3000;
  assert.ok(!threats(g).pullUp);
});

test('a fatal hit leaves time to eject; ignoring it loses the jet', () => {
  const hit = (g) => g.shots.push({ pos: g.plane.pos.clone(), vel: g.plane.pos.clone().set(0, 0, 1), life: 1, hostile: true, damage: 500 });
  const airborne = () => { const g = createGame(2); run(g, climb, 25, () => g.plane.pos.y > 300); return g; };
  const a = airborne();
  hit(a);
  stepGame(a, climb(a), DT);
  assert.ok(a.dying && a.phase !== 'failed');
  assert.ok(eject(a));
  run(a, climb, 10, () => a.phase === 'failed');
  assert.ok(a.ejected && a.eject.pos.y > 0);
  const b = airborne();
  hit(b);
  run(b, climb, 8, () => b.phase === 'failed');
  assert.ok(b.phase === 'failed' && !b.ejected);
});

test('the kill cam follows a lethal missile and then lets go', () => {
  const g = createGame(2);
  run(g, climb, 60, () => g.enemies.length > 0);
  const e = g.enemies[0];
  g.missiles.push({ pos: e.pos.clone().addScaledVector(e.dir, -150), dir: e.dir.clone(), stats: { speed: 500, turn: 3, damage: 500, life: 8 }, target: e, hostile: false, life: 8, arm: 0, decoy: null, roll: 0.99 });
  let seen = false;
  run(g, climb, 5, () => { seen ||= !!g.cam; return seen && !g.cam; });
  assert.ok(seen, 'cam never started');
  assert.ok(!g.cam && g.kills === 1);
});
