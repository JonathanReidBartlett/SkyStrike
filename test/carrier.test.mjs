// Catapult launches, arrested landings, bolters and the ways a deck can kill you.
import test from 'node:test';
import assert from 'node:assert';
import { createGame, stepGame, toggleHook, deckState } from '../src/game.js';
import { autoland, steer } from '../src/autopilot.js';
import { LANDING, CARRIER, fromLanding } from '../src/bases.js';
import { defaultLoadout } from '../src/arsenal.js';

const DT = 1 / 60;
function run(g, control, seconds, until = () => false) {
  for (let t = 0; t < seconds; t += DT) {
    stepGame(g, control(g), DT);
    g.events.length = 0;
    if (until(g)) return true;
  }
  return false;
}
const full = () => ({ pitch: 0, roll: 0, throttle: 1 });
const climb = (g) => (g.plane.cat ? full() : steer(g.plane, 0, 0.18, 0.9));
const recover = (g, state = {}) => () => autoland(g.plane, state, 'carrier', deckState(g));

/** Put the jet on final, `back` metres short of the aim point. */
function onFinal(n, back = 700, { hook = true, speed = 106, height = 0 } = {}) {
  const g = createGame(n), p = g.plane, at = fromLanding(LANDING.aim - back);
  Object.assign(p, { cat: null, onGround: false, speed, gear: true, gearPos: 1, hook });
  p.pos.set(at.x, CARRIER.deck + 3.3 + back * LANDING.slope + height, at.z);
  p.quat.setFromAxisAngle(p.pos.clone().set(0, 1, 0), CARRIER.angle);
  g.phase = 'return';
  return g;
}

test('the catapult waits for power, then throws the jet clear of the bow', () => {
  const g = createGame('cq');
  run(g, () => ({ pitch: 0, roll: 0, throttle: 0.5 }), 4);
  assert.strictEqual(g.plane.cat, 'ready');
  assert.ok(run(g, full, 6, () => !g.plane.onGround), 'never launched');
  assert.ok(g.plane.speed >= 105);
  run(g, climb, 5);
  assert.ok(g.plane.pos.y > 40 && g.phase === 'objective', g.reason);
});

test('carrier quals can be flown from catapult to wire, by day and by night', () => {
  for (const n of ['cq', 'nq']) {
    const g = createGame(n);
    assert.ok(run(g, climb, 120, () => g.phase === 'return'), g.reason);
    run(g, recover(g), 400, () => g.phase === 'won' || g.phase === 'failed');
    assert.strictEqual(g.phase, 'won', `${n}: ${g.reason || g.phase}`);
    assert.ok(g.wire >= 1 && g.wire <= 4, `wire ${g.wire}`);
    assert.ok(!g.diverted);
  }
});

test('hook up means a bolter, and full power gets you airborne again', () => {
  const g = onFinal('cq', 500, { hook: false });
  const fly = recover(g, { stage: 'final' }); // the autopilot lowers the hook, so keep raising it
  assert.ok(run(g, () => { const c = fly(); g.plane.hook = false; return c; }, 20, () => g.plane.onGround || g.phase === 'failed') && g.plane.onGround, g.reason);
  assert.ok(!g.plane.trap);
  assert.ok(run(g, full, 10, () => !g.plane.onGround), 'did not leave the deck');
  run(g, climb, 4);
  assert.ok(g.phase !== 'failed' && g.plane.pos.y > 30, g.reason);
});

test('hook toggles only in the air, and only on carrier missions', () => {
  assert.ok(!toggleHook(createGame(1)));
  assert.ok(!toggleHook(createGame('cq')));
  const g = onFinal('cq', 900, { hook: false });
  assert.ok(toggleHook(g) && g.plane.hook);
});

test('too low behind the ship is a ramp strike; missing the ship is the sea', () => {
  const low = onFinal('cq', 500, { height: -40 });
  run(low, () => ({ pitch: 0, roll: 0, throttle: 0.7 }), 10, () => low.phase === 'failed');
  assert.ok(/Ramp|sea/.test(low.reason), low.reason);
});

test('default weight and tanks still launch', () => {
  const g = createGame(3, defaultLoadout());
  assert.ok(run(g, full, 6, () => !g.plane.onGround));
});
