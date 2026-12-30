import test from 'node:test';
import assert from 'node:assert';
import { createGame, stepGame } from '../src/game.js';
import { steer, autoland } from '../src/autopilot.js';
import { orderWingman, wingUp } from '../src/wingman.js';
import { toggleProbe, droguePos, probePos } from '../src/tanker.js';
import { newRival, recordRival, rivalDef } from '../src/rival.js';
import { getRound, CAMPAIGN_LENGTH } from '../src/config.js';

const DT = 1 / 60;
const run = (g, control, seconds, until = () => false, seen = []) => {
  for (let t = 0; t < seconds; t += DT) {
    stepGame(g, control(g), DT);
    seen.push(...g.events.filter((e) => e.type === 'radio').map((e) => e.text));
    g.events.length = 0;
    if (until(g)) return true;
  }
  return false;
};
const idle = { pitch: 0, roll: 0, throttle: 0.3 };
const airborne = (g, y = 1200) => {
  Object.assign(g.plane, { onGround: false, cat: null, gear: false, gearPos: 0, speed: 180 });
  g.plane.pos.set(0, y, 0);
  g.phase = 'objective';
  g.airTime = 10;
};
const cruise = (g) => steer(g.plane, 0, 0, 0.5);

test('wingman joins, takes orders and shoots bandits down', () => {
  const g = createGame(4);
  airborne(g);
  g.spawnTimer = 0;
  run(g, cruise, 1);
  assert.ok(wingUp(g));
  orderWingman(g);
  assert.strictEqual(g.wing.order, 'attack');
  const radio = [];
  // Soften the bandits: this checks that he fights, not how hard he hits.
  run(g, (s) => { s.plane.hp = 100; s.wing.hp = 160; for (const e of s.enemies) e.hp = Math.min(e.hp, 20); return cruise(s); }, 200, () => g.wing.kills > 0 && g.wing.missiles < 2, radio);
  assert.ok(g.wing.kills > 0, `no kill; missiles left ${g.wing.missiles}`);
  assert.ok(radio.some((t) => t.includes('FOX TWO')) && radio.some((t) => t.includes('SPLASH')));
});

test('form up keeps him on your wing', () => {
  const g = createGame(4);
  airborne(g);
  g.queue = [];
  g.round.goal = { alt: 1e9, time: 1e9 }; // keep the mission open
  run(g, cruise, 30);
  assert.ok(g.wing.pos.distanceTo(g.plane.pos) < 90, `${g.wing.pos.distanceTo(g.plane.pos)}`);
});

test('tanker practice: fly into the basket and take on fuel', () => {
  const g = createGame('tank');
  toggleProbe(g);
  // A simple pilot: point at the basket and hold a little overtake.
  const fly = (s) => {
    const gap = droguePos(s.tanker).sub(probePos(s.plane));
    const throttle = Math.max(0, Math.min(0.9, 0.27 + (s.tanker.speed + 6 - s.plane.speed) * 0.05));
    return steer(s.plane, Math.atan2(gap.x, -gap.z), Math.asin(gap.y / gap.length()), throttle);
  };
  assert.ok(run(g, fly, 90, () => g.contact), `no contact, gap ${droguePos(g.tanker).distanceTo(probePos(g.plane))}`);
  const before = g.plane.fuel;
  assert.ok(run(g, () => idle, 30, () => g.phase === 'won'), `took ${g.taken}`);
  assert.ok(g.plane.fuel > before + 20);
});

test('a hard stick input breaks contact', () => {
  const g = createGame('tank');
  toggleProbe(g);
  g.contact = true;
  run(g, () => ({ pitch: 1, roll: 0, throttle: 0.3 }), 0.1);
  assert.strictEqual(g.contact, false);
});

test('long haul starts with dry tanks and a tanker', () => {
  const n = [...Array(CAMPAIGN_LENGTH).keys()].map((i) => i + 1).find((i) => getRound(i).dryTanks);
  const g = createGame(n);
  assert.ok(g.tanker);
  assert.strictEqual(g.plane.ext, 0);
  assert.strictEqual(g.plane.fuel, g.round.fuel);
});

test('the rival runs when hurt, escapes, and returns stronger', () => {
  const g = createGame(7, undefined, { rival: newRival() });
  airborne(g);
  g.queue = ['rival'];
  g.spawnTimer = 0;
  run(g, cruise, 1);
  const r = g.enemies.find((e) => e.type === 'rival');
  r.hp = r.def.hp * 0.3;
  assert.ok(run(g, (s) => { s.plane.hp = 100; if (s.wing) s.wing.down = true; return cruise(s); }, 90, () => g.rivalResult), 'never got away');
  assert.strictEqual(g.rivalResult, 'escaped');
  const history = recordRival(newRival(), g.rivalResult);
  assert.strictEqual(history.level, 1);
  assert.ok(rivalDef(1).hp > rivalDef(0).hp && rivalDef(1).missiles > rivalDef(0).missiles);
});

test('the daily challenge is the same all day and differs between days', () => {
  assert.deepStrictEqual(getRound('daily:2026-12-29'), getRound('daily:2026-12-29'));
  const days = new Set();
  for (let d = 1; d <= 20; d++) {
    const r = getRound(`daily:2027-01-${String(d).padStart(2, '0')}`);
    days.add(`${r.theme}/${r.enemies}/${r.weather}`);
    const g = createGame(r.n);
    run(g, (s) => (s.plane.cat ? { pitch: 0, roll: 0, throttle: 1 } : s.plane.onGround ? { pitch: s.plane.speed > 95 ? 0.6 : 0, roll: 0, throttle: 1 } : steer(s.plane, 0, 0.2, 0.9)), 30);
    assert.ok(!g.reason, `${r.name}: ${g.reason}`);
  }
  assert.ok(days.size > 12);
});
