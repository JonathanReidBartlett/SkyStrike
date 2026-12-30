// Every jet in the hangar: it has to get airborne, get home, and differ in the ways promised.
import test from 'node:test';
import assert from 'node:assert';
import { createGame, stepGame, deckState } from '../src/game.js';
import { autoland, steer } from '../src/autopilot.js';
import { PLANES, planeById, planeFor, figures, radarReach } from '../src/planes.js';
import { capacity, loadWeight, sanitize, defaultLoadout, buyPlane, starterItems } from '../src/arsenal.js';

const DT = 1 / 60;
function run(g, control, seconds, until = () => false) {
  for (let t = 0; t < seconds; t += DT) {
    stepGame(g, control(g), DT);
    g.events.length = 0;
    if (until(g)) return true;
  }
  return false;
}
const takeoff = (g) => {
  const p = g.plane;
  if (p.cat) return { pitch: 0, roll: 0, throttle: 1 };
  if (p.onGround) return { pitch: p.speed > p.spec.rotate ? 0.5 : 0, roll: 0, throttle: 1 };
  if (p.pos.y > 80) p.gear = false;
  return steer(p, 0, 0.18, 0.9);
};
const home = (base, state = {}) => (g) => autoland(g.plane, state, base, deckState(g));

/** Take off, turn for home with nothing left to shoot, and land. */
function sortie(n, plane) {
  const g = createGame(n, defaultLoadout(), { plane, wingman: false });
  assert.strictEqual(g.spec.id, plane);
  assert.ok(run(g, takeoff, 60, () => !g.plane.onGround && g.plane.pos.y > 200), `${plane} never got airborne: ${g.reason}`);
  g.enemies.length = 0;
  g.toSpawn = [];
  g.phase = 'return';
  run(g, home(g.round.to), 600, () => g.phase === 'won' || g.phase === 'failed');
  return g;
}

test('every jet can take off and auto-land on a runway', () => {
  for (const spec of PLANES) {
    const g = sortie(1, spec.id);
    assert.strictEqual(g.phase, 'won', `${spec.id}: ${g.reason || g.phase}`);
  }
});

test('the Navy jets can launch from and trap on the carrier', () => {
  for (const spec of PLANES.filter((p) => p.carrier)) {
    const g = sortie('cq', spec.id);
    assert.strictEqual(g.phase, 'won', `${spec.id}: ${g.reason || g.phase}`);
    assert.ok(g.wire >= 1 && g.wire <= 4, `${spec.id} wire ${g.wire}`);
  }
});

test('land-based jets are swapped out for carrier missions', () => {
  assert.strictEqual(planeFor('f22', { from: 'carrier', to: 'carrier' }).id, 'hornet');
  assert.strictEqual(planeFor('f14', { from: 'carrier', to: 'carrier' }).id, 'f14');
  assert.strictEqual(createGame('cq', defaultLoadout(), { plane: 'a10' }).spec.id, 'hornet');
});

test('the wingman can be switched off and on', () => {
  assert.strictEqual(createGame(4, defaultLoadout(), { wingman: false }).wing, null);
  assert.ok(createGame(4, defaultLoadout(), { wingman: true }).wing);
});

test('the jets differ the way the hangar says they do', () => {
  const f = Object.fromEntries(PLANES.map((p) => [p.id, figures(p)]));
  const most = (key, pick = Math.max) => PLANES.find((p) => f[p.id][key] === pick(...PLANES.map((q) => f[q.id][key]))).id;
  assert.strictEqual(most('top'), 'f14');
  assert.strictEqual(most('top', Math.min), 'a10');
  assert.strictEqual(most('armor'), 'a10');
  assert.strictEqual(most('load'), 'a10');
  assert.strictEqual(most('lockKm', Math.min), 'f22');
  assert.ok(radarReach(planeById('f22'), 2) > radarReach(planeById('f22'), 0), 'tanks should show up on radar');
});

test('each jet carries no more than it can lift', () => {
  const owned = ['vulcan', 'heat', 'radar', 'flares', 'chaff', 'tank', 'armor'];
  const heavy = { gun: 'vulcan', items: { heat: 6, radar: 4, flares: 2, chaff: 2, tank: 3 } };
  for (const spec of PLANES) {
    const l = sanitize(structuredClone(heavy), owned, spec);
    assert.ok(loadWeight(l, spec) <= capacity(owned, spec), `${spec.id}: ${loadWeight(l, spec)}`);
  }
});

test('a jet costs coins once', () => {
  const save = { coins: 900, owned: starterItems(), planes: ['hornet'] };
  assert.ok(!buyPlane(save, planeById('f22')));
  assert.ok(buyPlane(save, planeById('f16')));
  assert.ok(!buyPlane(save, planeById('f16')));
  assert.strictEqual(save.coins, 100);
});
