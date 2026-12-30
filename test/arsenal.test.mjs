// The store, loadout limits, rewards, and that every purchasable item does something in flight.
import test from 'node:test';
import assert from 'node:assert';
import * as shop from '../src/arsenal.js';
import { createGame, stepGame, dropFlares, jettisonTanks } from '../src/game.js';
import { WEAPONS } from '../src/config.js';

const DT = 1 / 60;
const idle = { pitch: 0, roll: 0, throttle: 0.8 };
const everything = shop.ITEMS.map((i) => i.id);
const loadout = (items = {}, gun = 'vulcan') => ({ gun, items });

/** A round-3 game already in the air with one passive target dead ahead. */
function airborne(l, range = 800) {
  const g = createGame(3, l), p = g.plane;
  Object.assign(p, { cat: null, onGround: false, speed: 220, gear: false, gearPos: 0 });
  p.pos.set(0, 1500, 0);
  g.phase = 'objective';
  g.queue = [];
  const dir = p.pos.clone().set(0, 0, -1);
  g.enemies.push({ id: 1, type: 'fighter', def: { name: 'T', hp: 5000, speed: 220, turn: 0, gun: false, size: 1, score: 1 },
    pos: p.pos.clone().add({ x: 0, y: 0, z: -range }), dir, hp: 5000, missiles: 0, gunCd: 99, missileCd: 99, lockT: 0, evade: 0, jink: p.pos.clone().set(0, 0, 0) });
  return g;
}
function fly(g, seconds, cmd = () => ({})) {
  for (let t = 0; t < seconds; t += DT) { stepGame(g, { ...idle, ...cmd(g) }, DT); g.events.length = 0; }
}
const missile = (g, dist) => {
  const m = { pos: g.plane.pos.clone().add({ x: 0, y: 0, z: dist }), dir: g.plane.pos.clone().set(0, 0, -1), stats: { speed: 390, turn: 0.9, damage: 34, life: 13 }, hostile: true, life: 13, arm: 0, decoy: null };
  g.missiles.push(m);
  return m;
};

test('every weapon in the store can be fired and does damage', () => {
  for (const it of shop.ITEMS.filter((i) => i.weapon)) {
    const isGun = it.slot === 'gun';
    const g = airborne(isGun ? loadout({}, it.id) : loadout({ [it.id]: 1 }), it.weapon === 'radar' ? 1500 : 800);
    g.weapon = g.weapons.indexOf(it.weapon);
    assert.ok(g.weapon >= 0, `${it.id} not carried`);
    fly(g, 6, (s) => ({ fire: s.plane.pos.y > 0, firePressed: s.locked }));
    assert.ok(g.enemies[0].hp < 5000, `${it.id} did no damage`);
    if (WEAPONS[it.weapon].kind !== 'beam') assert.ok(g.ammo[it.weapon] < g.ammoStart[it.weapon], `${it.id} used no ammo`);
  }
});

test('armor, shield, repair, tank and flares take effect', () => {
  const hurt = (items) => { const g = airborne(loadout(items)); missile(g, 200); fly(g, 1.5); return g; };
  const bare = hurt({}).plane.hp;
  assert.strictEqual(bare, 66);
  assert.ok(hurt({ armor: 1 }).plane.hp > bare);
  assert.strictEqual(hurt({ shield: 1 }).plane.hp, 100);
  const r = airborne(loadout({ repair: 1 }));
  r.plane.hp = 30; fly(r, 5);
  assert.ok(r.plane.hp > 35);
  assert.strictEqual(createGame(1, loadout({ tank: 2 })).plane.fuel, createGame(1, loadout()).plane.fuel + 69);
  assert.strictEqual(createGame(1, loadout({ flares: 2 })).flares, 60);
  const f = airborne(loadout()); dropFlares(f);
  assert.strictEqual(f.flares, 0, 'no flares carried, none to drop');
});

test('towed decoy absorbs two missiles', () => {
  const g = airborne(loadout({ towed: 1 }));
  for (let i = 0; i < 2; i++) { missile(g, 250); fly(g, 1.5); }
  assert.strictEqual(g.plane.hp, 100);
  assert.strictEqual(g.towed, 0);
  missile(g, 250); fly(g, 1.5);
  assert.ok(g.plane.hp < 100);
});

test('ECM doubles the time an enemy needs to lock', () => {
  const lockTime = (items) => {
    const g = airborne(loadout(items), 2000), e = g.enemies[0];
    Object.assign(e, { missiles: 1, missileCd: 0, def: { ...e.def, gun: true, speed: 220 }, dir: e.pos.clone().set(0, 0, 1) });
    let t = 0;
    while (!g.missiles.length && t < 10) { e.pos.copy(g.plane.pos).z -= 2000; fly(g, DT); t += DT; }
    return t;
  };
  assert.ok(lockTime({ ecm: 1 }) > lockTime({}) * 1.8);
});

test('weight limit is enforced and pylons raise it', () => {
  const l = shop.defaultLoadout();
  for (const id of everything) shop.setQuantity(l, everything.filter((i) => i !== 'pylons'), id, shop.item(id).max ?? 1);
  assert.ok(shop.loadWeight(l) <= shop.CAPACITY);
  assert.strictEqual(shop.capacity(everything), shop.CAPACITY + 3);
  const bad = shop.sanitize({ gun: 'railgun', items: { shield: 5, nonsense: 1 } }, shop.starterItems());
  assert.deepStrictEqual(bad, { gun: 'vulcan', items: {} });
});

test('buying needs coins and only charges once', () => {
  const save = { coins: 800, owned: shop.starterItems() };
  assert.ok(!shop.buy(save, 'railgun'));
  assert.ok(shop.buy(save, 'longbow'));
  assert.ok(!shop.buy(save, 'longbow'));
  assert.strictEqual(save.coins, 0);
});

test('rewards favour speed, fuel and ammo savings; replays pay half', () => {
  const make = (airTime, fuel) => { const g = createGame(3); g.airTime = airTime; g.plane.fuel = fuel; return shop.rewards(g, true).total; };
  assert.ok(make(60, 80) > make(200, 80));
  assert.ok(make(60, 80) > make(60, 20));
  const g = createGame(3);
  assert.ok(shop.rewards(g, false).total <= Math.ceil(shop.rewards(g, true).total / 2));
});

test('drop tanks add fuel, cost speed, drain first and can be jettisoned once airborne', () => {
  const top = (items) => { const g = airborne(loadout(items)); g.enemies = []; fly(g, 60, () => ({ throttle: 0.9 })); return g; };
  const clean = top({}), heavy = top({ tank: 1 });
  assert.ok(heavy.plane.speed < clean.plane.speed * 0.95, 'tanks should slow the jet');
  assert.ok(heavy.plane.ext < 46 && heavy.plane.fuel - heavy.plane.ext > 99.9, 'external fuel is used first');
  const internal = heavy.plane.fuel - heavy.plane.ext;
  assert.ok(jettisonTanks(heavy));
  assert.ok(Math.abs(heavy.plane.fuel - internal) < 1e-9);
  assert.strictEqual(heavy.dropped.length, 2);
  assert.ok(!jettisonTanks(heavy));
  fly(heavy, 50, () => ({ throttle: 0.9 }));
  assert.ok(heavy.plane.speed > clean.plane.speed * 0.97, 'speed should recover');
  assert.ok(!jettisonTanks(createGame(1)), 'not on the ground');
});

test('full afterburner on internal fuel lasts around four minutes', () => {
  const g = airborne(loadout());
  g.enemies = [];
  fly(g, 30, () => ({ throttle: 1 }));
  const seconds = 100 / ((100 - g.plane.fuel) / 30);
  assert.ok(seconds > 200 && seconds < 300, `${seconds}`);
});
