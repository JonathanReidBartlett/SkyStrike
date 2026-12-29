// Headless checks: the flight model can take off and land, and rounds progress.
import test from 'node:test';
import assert from 'node:assert';
import { createGame, stepGame } from '../src/game.js';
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
const takeoff = (g) => ({ pitch: g.plane.speed > 85 ? 0.6 : 0, roll: 0, throttle: 1 });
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
