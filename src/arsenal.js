// The store, the weight-limited loadout and the coin rewards. No DOM access.
import { WEAPONS } from './config.js';

export const CAPACITY = 14;
export const START_COINS = 500;

/** price 0 = owned from the start. max = how many can be carried at once. */
export const ITEMS = [
  { id: 'vulcan', slot: 'gun', name: 'Vulcan 20 mm', price: 0, weight: 3, weapon: 'cannon', ammo: 600, info: '600 rounds, fast fire' },
  { id: 'hammer', slot: 'gun', name: 'Hammer 30 mm', price: 700, weight: 4.5, weapon: 'hammer', ammo: 260, info: '260 heavy rounds, about 1.5x the punch' },
  { id: 'railgun', slot: 'gun', name: 'Railgun', price: 2200, weight: 6, weapon: 'rail', ammo: 24, info: '24 near-instant slugs, huge damage' },

  { id: 'heat', slot: 'weapon', name: 'Heatseeker pair', price: 0, weight: 2, weapon: 'heat', ammo: 2, max: 3, info: '4 km, 1 s lock. Enemy flares can fool them' },
  { id: 'viper', slot: 'weapon', name: 'Viper dogfight pair', price: 900, weight: 2.5, weapon: 'viper', ammo: 2, max: 2, info: 'Short range, very agile, ignores flares' },
  { id: 'longbow', slot: 'weapon', name: 'Longbow radar pair', price: 800, weight: 4, weapon: 'radar', ammo: 2, max: 2, info: '9 km, heavy warhead, slow lock' },
  { id: 'swarm', slot: 'weapon', name: 'Swarm pod', price: 1400, weight: 4, weapon: 'swarm', ammo: 2, max: 2, info: '2 salvos of 6 mini missiles, several targets' },
  { id: 'laser', slot: 'weapon', name: 'Lance laser', price: 1800, weight: 5, weapon: 'laser', ammo: Infinity, info: 'Unlimited beam, overheats' },

  { id: 'flares', slot: 'defense', name: 'Flares (30)', price: 0, weight: 1, max: 3, info: 'Fool incoming missiles; can break a lock' },
  { id: 'armor', slot: 'defense', name: 'Armor plating', price: 600, weight: 4, info: '35% less damage' },
  { id: 'ecm', slot: 'defense', name: 'ECM jammer', price: 800, weight: 2.5, info: 'Enemy lock takes twice as long; 30% of missiles go blind' },
  { id: 'towed', slot: 'defense', name: 'Towed decoy', price: 900, weight: 2, info: 'Automatically takes 2 missiles for you' },
  { id: 'repair', slot: 'defense', name: 'Damage control', price: 700, weight: 2, info: 'Slowly repairs hull up to 60%' },
  { id: 'shield', slot: 'defense', name: 'Plasma shield', price: 2500, weight: 5, info: '60-point shield that recharges' },

  { id: 'tank', slot: 'support', name: 'Drop tanks', price: 0, weight: 2.5, max: 2, info: '1: two wing tanks (+46 fuel). 2: adds a centreline tank (+69). Drag until you jettison them with R' },
  { id: 'pylons', slot: 'upgrade', name: 'Reinforced pylons', price: 1500, weight: 0, info: 'Permanent: carry 3 more weight' },
];
export const item = (id) => ITEMS.find((i) => i.id === id);
export const defaultLoadout = () => ({ gun: 'vulcan', items: { heat: 2, flares: 1, tank: 1 } });
export const starterItems = () => ITEMS.filter((i) => i.price === 0).map((i) => i.id);

// `spec` is the jet (planes.js): it sets the weight limit and may have a gun built in.
export const capacity = (owned, spec) => (spec?.capacity ?? CAPACITY) + (owned.includes('pylons') ? 3 : 0);
export const loadWeight = (l, spec) => (spec?.gun ? 3 : item(l.gun).weight) + Object.entries(l.items).reduce((s, [id, q]) => s + item(id).weight * q, 0);

/** Drop anything unowned, unknown or over the limit, so a bad save can't break a sortie. */
export function sanitize(loadout, owned, spec) {
  const gun = owned.includes(loadout?.gun) && item(loadout.gun)?.slot === 'gun' ? loadout.gun : 'vulcan';
  const out = { gun, items: {} };
  for (const [id, q] of Object.entries(loadout?.items ?? {})) {
    const it = item(id);
    if (!it || it.slot === 'gun' || it.slot === 'upgrade' || !owned.includes(id)) continue;
    let n = Math.min(Math.max(0, Math.floor(q)), it.max ?? 1);
    while (n > 0 && loadWeight(out, spec) + it.weight * n > capacity(owned, spec)) n--;
    if (n) out.items[id] = n;
  }
  return out;
}

/** Change the quantity of one item; returns false if the weight or quantity limit forbids it. */
export function setQuantity(loadout, owned, id, q, spec) {
  const it = item(id);
  if (it.slot === 'gun') {
    if (!owned.includes(id) || loadWeight({ ...loadout, gun: id }, spec) > capacity(owned, spec)) return false;
    loadout.gun = id;
    return true;
  }
  if (!owned.includes(id) || q < 0 || q > (it.max ?? 1)) return false;
  const next = { ...loadout.items, [id]: q };
  if (!q) delete next[id];
  if (loadWeight({ ...loadout, items: next }, spec) > capacity(owned, spec)) return false;
  loadout.items = next;
  return true;
}

export function buy(save, id) {
  const it = item(id);
  if (!it || save.owned.includes(id) || save.coins < it.price) return false;
  save.coins -= it.price;
  save.owned.push(id);
  return true;
}

export function buyPlane(save, spec) {
  if (save.planes.includes(spec.id) || save.coins < spec.price) return false;
  save.coins -= spec.price;
  save.planes.push(spec.id);
  return true;
}

/** Turn a loadout into what the jet actually carries. */
export function arm(loadout, spec) {
  const weapons = [], ammo = {};
  const add = (key, n) => { weapons.push(key); ammo[key] = n; };
  const gun = spec?.gun ? { weapon: 'hammer', ammo: spec.gun.ammo } : item(loadout.gun);
  add(gun.weapon, gun.ammo);
  for (const it of ITEMS) {
    const q = loadout.items[it.id];
    if (q && it.slot === 'weapon') add(it.weapon, it.ammo * q);
  }
  const has = (id) => !!loadout.items[id];
  return {
    weapons, ammo,
    selected: weapons.length > 1 ? 1 : 0,
    flares: 30 * (loadout.items.flares ?? 0),
    tanks: loadout.items.tank ?? 0,
    // Two 480 gal wing tanks are about 46% of a Super Hornet's internal fuel.
    extraFuel: [0, 46, 69][loadout.items.tank ?? 0],
    armor: has('armor'), ecm: has('ecm'), repair: has('repair'), shield: has('shield') ? 60 : 0,
    towed: has('towed') ? 2 : 0,
    load: loadWeight(loadout, spec),
  };
}

/** Ejecting loses the jet, but half of the kill bounty still comes home. */
export const salvage = (g) => Math.round(g.score / 20);

export const parTime = (round) => (round.goal ? 150 : 90 + 45 * round.enemies.length + 30 * (round.ground?.length ?? 0));

/** The daily challenge score: fighting, then speed and catching a wire. */
export function dailyScore(g) {
  const speed = Math.max(0, parTime(g.round) - Math.round(g.airTime)) * 10;
  return g.score + speed + (g.wire && !g.diverted ? g.wire === 3 ? 500 : 300 : 0);
}

/** Coins for a won sortie, as [label, coins] lines. Replays pay half. */
export function rewards(g, firstClear) {
  const lines = [['Mission complete', 100 + 30 * (g.round.drill ? 1 : Math.min(g.round.n, 15))]];
  if (g.wire && !g.diverted) lines.push([`Caught the ${g.wire} wire`, [60, 100, 150, 100][g.wire - 1]]);
  if (g.kills) lines.push([`Kills (${g.kills})`, Math.round(g.score / 10)]);
  if (g.wing?.joined && !g.wing.down) lines.push(['Wingman came home', 60]);
  if (g.rivalResult === 'downed') lines.push(['Bounty on JACKAL', 400]);
  const par = parTime(g.round), t = Math.round(g.airTime);
  lines.push([`Flight time ${t} s (target ${par} s)`, Math.max(0, Math.round((par - t) * 1.5))]);
  lines.push([`Fuel saved ${Math.round(Math.min(100, g.plane.fuel))}%`, Math.round(Math.min(100, g.plane.fuel) * 1.2)]);
  if (g.round.enemies.length || g.ground.length) {
    const limited = g.weapons.filter((k) => k !== 'bomb' && Number.isFinite(WEAPONS[k].ammo ?? Infinity));
    const left = limited.reduce((s, k) => s + g.ammo[k] / g.ammoStart[k], 0) / (limited.length || 1);
    lines.push([`Ammo saved ${Math.round(left * 100)}%`, Math.round(left * 120)]);
  }
  lines.push([`Hull ${Math.round(g.plane.hp)}%`, Math.round(g.plane.hp * 0.8)]);
  if (!firstClear) lines.push(['Replay: half pay', -Math.round(lines.reduce((s, l) => s + l[1], 0) / 2)]);
  return { lines, total: lines.reduce((s, l) => s + l[1], 0) };
}
