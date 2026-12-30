import { createWorld } from './world.js';
import { createHud } from './hud.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { createGame, stepGame, cycleWeapon, cycleTarget, dropFlares, jettisonTanks, eject, skipCam, toggleHook, deckState, currentWeapon } from './game.js';
import { orderWingman, ORDERS, CALLSIGN } from './wingman.js';
import { toggleProbe } from './tanker.js';
import { newRival, recordRival } from './rival.js';
import { autoland } from './autopilot.js';
import { getRound, WEATHER, ENEMIES, CAMPAIGN_LENGTH, DRILLS } from './config.js';
import { THEMES } from './terrain.js';
import * as shop from './arsenal.js';
import { SHORT } from './cockpit.js';
import { skyFor } from './skies.js';
import { createHero } from './hero.js';
import { itemPicture, hostilePicture, targetPicture, planePicture, chart, patch } from './art.js';
import { PLANES, planeById, planeFor, needsCarrier, figures } from './planes.js';
import { FLIGHT } from './config.js';

const $ = (id) => document.getElementById(id);
const SAVE = 'skystrike-save-v1';
let save = { unlocked: 1, best: {}, invert: false, killcam: true, coins: shop.START_COINS, owned: shop.starterItems(), loadout: shop.defaultLoadout() };
try { save = { ...save, ...JSON.parse(localStorage.getItem(SAVE)) }; } catch {}
save.rival ??= newRival();
// Drop tanks became standard issue: give them to saves made before that.
if (!save.tanksIssued) {
  if (!save.owned.includes('tank')) save.owned.push('tank');
  save.loadout.items.tank ||= 1;
  save.tanksIssued = true;
}
save.loadout = shop.sanitize(save.loadout, save.owned);
// Each jet remembers its own stores, since they lift different weights.
save.planes ??= ['hornet'];
save.plane ??= 'hornet';
save.loadouts ??= {};
save.loadouts.hornet ??= save.loadout;
save.wingman ??= null; // null: as the mission was planned
const hasKeyboard = !matchMedia('(pointer: coarse)').matches;
const persist = () => { try { localStorage.setItem(SAVE, JSON.stringify(save)); } catch {} };

let world;
try { world = createWorld($('scene')); } catch (e) {
  $('menu').innerHTML = '<h1>SKY STRIKE</h1><p>This browser cannot start 3D graphics (WebGL).</p>';
  throw e;
}
const hud = createHud($('hud'));
const hero = createHero(world.renderer);
const audio = createAudio();
const input = createInput(action, save);

const today = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD, local
let shareText = '';
let game = null, view = 0, paused = false, auto = null, selected = save.unlocked, endTimer = 0, ejectArmed = 0;
let trial = null; // a jet on a free test flight in practice

/** The jet that will fly the mission on the briefing screen. */
function chosenPlane(r) {
  if (r.daily) return PLANES[0]; // everyone flies the daily in the same jet
  const want = r.drill && trial ? trial : save.plane;
  return planeFor(want, r);
}
function loadoutFor(spec) {
  const l = save.loadouts[spec.id] ?? structuredClone(save.loadout);
  return (save.loadouts[spec.id] = shop.sanitize(l, save.owned, spec));
}
const wingmanOn = (r) => r.enemies.length > 0 && (save.wingman ?? !!r.wingman);

function resize() {
  world.resize(innerWidth, innerHeight);
  hud.resize(innerWidth, innerHeight);
  hero.resize(innerWidth, innerHeight);
}
addEventListener('resize', resize);
resize();

function show(id) {
  for (const s of ['menu', 'missions', 'briefing', 'store', 'help', 'pausemenu', 'result']) {
    if ($(s).hidden && s === id) $(s).scrollTop = 0;
    $(s).hidden = s !== id;
  }
  $('controls').hidden = id !== null;
}

const titleCase = (s) => s[0] + s.slice(1).toLowerCase();
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const coinsText = () => { for (const e of document.querySelectorAll('[data-coins]')) e.textContent = save.coins; $('coins').textContent = save.coins; };
/** Leave any sortie behind, so the title scene can play and the frame loop stays quiet. */
function stand() {
  game = null;
  audio.silence();
  hud.clear();
  coinsText();
}

function menu() {
  stand();
  const next = Math.min(save.unlocked, Math.max(CAMPAIGN_LENGTH, save.unlocked)), round = getRound(next);
  const go = $('continue');
  go.textContent = `Fly mission ${next}`;
  go.appendChild(el('small', '', round.name));
  go.onclick = () => brief(next);
  const cleared = Object.keys(save.best).filter((k) => +k >= 1 && +k <= CAMPAIGN_LENGTH).length;
  $('openmissions').querySelector('small').textContent = `${cleared} of ${CAMPAIGN_LENGTH} cleared`;
  const day = today();
  $('daily').onclick = () => brief(`daily:${day}`);
  $('dailyinfo').textContent = save.daily?.date === day ? `Your best today: ${save.daily.best}` : 'Not flown today';
  hero.setPlane(save.plane);
  if (dressed) dressMenu();
  show('menu');
}
// Menu pictures are drawn after the title scene is on screen, so the first view isn't held up.
let dressed = false;
function dressMenu() {
  const next = Math.max(1, save.unlocked), tile = (id) => $(id).querySelector('img');
  tile('openmissions').src = patch(getRound(next));
  tile('openstore').src = itemPicture('longbow');
  tile('openhelp').src = itemPicture('tank');
  tile('daily').src = chart(getRound(`daily:${today()}`), 300, 120);
}

function missionTile(n, locked) {
  const r = getRound(n), done = save.best[n] !== undefined;
  const b = el('button', `mission${done ? ' done' : ''}${n === save.unlocked && !done ? ' next' : ''}`);
  b.disabled = locked;
  const pic = el('div', 'pic');
  pic.appendChild(Object.assign(el('img'), { src: chart(r, 240, 150), alt: '' }));
  if (!r.drill) pic.appendChild(el('span', 'num', n));
  if (done) pic.appendChild(Object.assign(el('img', 'patch'), { src: patch(r), alt: 'Cleared' }));
  const txt = el('div', 'txt');
  txt.appendChild(el('b', '', r.drill ? r.label : r.name));
  const foes = r.enemies.length ? count(r.enemies.length, 'hostile') : r.ground ? count(r.ground.length, 'target') : 'No hostiles';
  txt.appendChild(el('small', '', locked ? `Clear mission ${n - 1} to unlock` : `${THEMES[r.theme].label}, ${WEATHER[r.weather].label.toLowerCase()}. ${r.drill ? '' : foes}`));
  b.append(pic, txt);
  b.onclick = () => brief(n);
  return b;
}
function missions() {
  stand();
  const last = Math.max(CAMPAIGN_LENGTH, save.unlocked);
  $('rounds').replaceChildren(...Array.from({ length: last }, (_, i) => missionTile(i + 1, i + 1 > save.unlocked)));
  $('drills').replaceChildren(...Object.keys(DRILLS).map((id) => missionTile(id, false)));
  show('missions');
}

function brief(n) {
  if (n !== selected) trial = null;
  selected = n;
  // Drop the finished mission, or the frame loop would put its result screen back up.
  stand();
  const r = getRound(n);
  $('btitle').textContent = r.drill ? r.name : `${n}. ${r.name}`;
  $('btext').textContent = r.brief
    + (r.rival ? ' JACKAL has been sighted in this area.' : '')
    + (r.tanker && !r.dryTanks && !r.airstart ? ' A tanker is on station: V for the probe.' : '');
  // Everyone flies the daily with the same jet.
  $('arm').hidden = !!r.daily;
  $('bchart').src = chart(r, 560, 440, true);
  const place = (k) => (k === 'carrier' ? 'the carrier' : 'the airfield');
  $('bplan').textContent = r.airstart ? `Start in the air over ${THEMES[r.theme].label.toLowerCase()}.` : `${THEMES[r.theme].label}. Launch from ${place(r.from)} and recover to ${place(r.to)}.`;
  $('binfo').replaceChildren(...[['Weather', WEATHER[r.weather].label], ['Sky', skyFor(r).label], ['Fuel', `${r.fuel}%`], ['Target time', `${shop.parTime(r)} s`]].map(([k, v]) => {
    const d = el('div');
    d.append(el('dt', '', k), el('dd', '', v));
    return d;
  }));
  // who is waiting
  const tally = (list) => list.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map());
  const foe = (src, name, q) => {
    const d = el('div', 'foe');
    d.append(Object.assign(el('img'), { src, alt: '' }), el('span', '', q > 1 ? `${name} x${q}` : name));
    return d;
  };
  const NAMES = { radar: 'Radar', depot: 'Fuel depot', bunker: 'Bunker', sam: 'SAM site', aaa: 'AAA gun' };
  $('bfoes').replaceChildren(
    ...[...tally(r.enemies)].map(([k, q]) => foe(hostilePicture(k, ENEMIES[k]), titleCase(ENEMIES[k].name), q)),
    ...[...tally((r.ground ?? []).map((g) => g[0]))].map(([k, q]) => foe(targetPicture(k), NAMES[k], q)));
  $('wingrow').hidden = !r.enemies.length;
  $('wingon').checked = wingmanOn(r);
  $('wingnote').textContent = `He flies beside you and takes your orders${hasKeyboard ? ' (press F in flight)' : ''}. Off means you fight alone.`;
  drawHangar();
  if (!r.daily) drawLoadout();
  hero.setPlane(chosenPlane(r).id);
  show('briefing');
}

// Stat bars compare a jet against the best in the hangar.
const STATS = [
  ['Top speed', (f) => f.top, (f) => `${f.top} kt`],
  ['200 to 350 kt', (f) => 1 / f.accel, (f) => `${f.accel.toFixed(1)} s`],
  ['Braking to 200 kt', (f) => 1 / f.brake, (f) => `${f.brake.toFixed(1)} s`],
  ['Full circle', (f) => 1 / f.turnTime, (f) => `${f.turnTime.toFixed(1)} s`],
  ['Turn radius', (f) => 1 / f.turnRadius, (f) => `${Math.round(f.turnRadius)} m`],
  ['Toughness', (f) => f.armor, (f) => `${Math.round(f.armor * 100)}%`],
  ['Weapon load', (f) => f.load, (f) => `${f.load}`],
  ['Radar can lock you at', (f) => 1 / f.lockKm, (f) => `${f.lockKm.toFixed(1)} km`],
];
const FIGURES = new Map(PLANES.map((p) => [p.id, figures(p, FLIGHT.pitchRate)]));
const BEST = STATS.map(([, score]) => Math.max(...[...FIGURES.values()].map(score)));

/** A jet's card: what it is, how it compares, and where it can go. */
function planeSheet(spec) {
  const d = el('div', 'sheetjet'), f = FIGURES.get(spec.id), words = el('div', 'txt'), stats = el('ul', 'stats');
  d.appendChild(Object.assign(el('img'), { src: planePicture(spec.id), alt: spec.name }));
  words.append(el('h4', '', spec.name), el('p', 'note', spec.about),
    el('p', 'note', `${spec.carrier ? 'Flies from land and carriers' : 'Flies from airfields only'}. ${spec.engines === 1 ? 'One engine' : 'Two engines'}.`));
  STATS.forEach(([name, score, show_], i) => {
    const li = el('li'), bar = el('span', 'bar_');
    bar.appendChild(el('i')).style.width = `${Math.max(8, (score(f) / BEST[i]) * 100)}%`;
    li.append(el('span', '', name), bar, el('b', '', show_(f)));
    stats.appendChild(li);
  });
  d.append(words, stats);
  return d;
}

function drawHangar() {
  const r = getRound(selected), flying = chosenPlane(r), box = $('jets');
  $('hangar').hidden = !!r.daily;
  if (r.daily) return;
  const scroll = $('briefing').scrollTop, across = box.scrollLeft;
  box.replaceChildren(...PLANES.map((p) => {
    const have = save.planes.includes(p.id), barred = needsCarrier(r) && !p.carrier;
    const b = el('button', `jet${p === flying ? ' on' : ''}`);
    b.disabled = barred;
    b.setAttribute('aria-pressed', p === flying);
    b.appendChild(Object.assign(el('img'), { src: planePicture(p.id), alt: '' }));
    b.append(el('b', '', p.short), el('small', '', barred ? 'No carrier landings' : have ? (p === flying ? 'Flying this one' : 'In your hangar') : r.drill ? 'Free test flight' : `${p.price} coins`));
    b.onclick = () => { viewing = p.id; if (have) { save.plane = p.id; trial = null; persist(); } else if (r.drill) trial = p.id; refit(); };
    return b;
  }));
  // Show the details of the one last tapped, which may be one still for sale.
  const look = viewing && !(needsCarrier(r) && !planeById(viewing).carrier) ? planeById(viewing) : flying;
  const sheet = planeSheet(look);
  if (!save.planes.includes(look.id)) {
    const row = el('div', 'offer'), short = look.price - save.coins;
    press(row, short > 0 ? `${look.price} coins, ${short} short` : `Buy for ${look.price}`, short <= 0, () => {
      if (shop.buyPlane(save, look)) { save.plane = look.id; trial = null; persist(); coinsText(); refit(); }
    }, 'buy');
    row.appendChild(el('span', 'note', look === flying ? 'You are test flying it in practice.' : `You will fly the ${flying.short} until you buy it.`));
    sheet.querySelector('.txt').appendChild(row);
  }
  $('jetinfo').replaceChildren(sheet);
  $('briefing').scrollTop = scroll;
  box.scrollLeft = across;
}
let viewing = null;
function refit() { drawHangar(); drawLoadout(); hero.setPlane(chosenPlane(getRound(selected)).id); }

const SLOTS = [['gun', 'Gun', 'Guns'], ['weapon', 'Missiles and energy weapons', 'Missiles and energy weapons'], ['defense', 'Defense', 'Defense'], ['support', 'Support', 'Support'], ['upgrade', 'Upgrades', 'Upgrades']];
const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls ?? '', textContent: text ?? '' });
function kit(it, detail, on) {
  const c = el('div', on ? 'kit on' : 'kit'), pic = el('div', 'pic'), txt = el('div', 'txt'), act = el('div', 'act');
  pic.appendChild(Object.assign(el('img'), { src: itemPicture(it.id), alt: '' }));
  txt.append(el('b', '', it.name), el('small', '', detail));
  c.append(pic, txt, act);
  return { c, act };
}
function press(parent, label, enabled, run, cls, name) {
  const b = el('button', cls, label);
  b.disabled = !enabled;
  b.onclick = run;
  if (name) b.setAttribute('aria-label', name);
  parent.appendChild(b);
}

function drawLoadout() {
  const spec = chosenPlane(getRound(selected));
  const box = $('loadout'), l = loadoutFor(spec), max = shop.capacity(save.owned, spec), used = shop.loadWeight(l, spec);
  const scroll = $('briefing').scrollTop;
  box.replaceChildren();
  $('weightfill').style.width = `calc(${(used / max) * 100}% - 2px)`;
  $('weightfill').style.setProperty('--notch', `${($('weight').clientWidth || 300) / max}px`);
  $('weighttext').textContent = `Weight ${used} of ${max}`;
  const change = (id, q) => () => { shop.setQuantity(l, save.owned, id, q, spec); persist(); drawLoadout(); };
  const fits = (id, q) => shop.setQuantity(structuredClone(l), save.owned, id, q, spec);
  for (const [slot, label] of SLOTS) {
    const owned = shop.ITEMS.filter((i) => i.slot === slot && slot !== 'upgrade' && save.owned.includes(i.id));
    if (!owned.length) continue;
    if (slot === 'gun' && spec.gun) {
      box.appendChild(el('h3', '', 'Gun'));
      box.appendChild(kit({ id: 'hammer', name: 'GAU-8 30 mm' }, `Built in: ${spec.gun.ammo} rounds. Weight 3.`, true).c);
      continue;
    }
    box.appendChild(el('h3', '', slot === 'gun' ? 'Gun (pick one)' : label));
    for (const it of owned) {
      const q = slot === 'gun' ? +(l.gun === it.id) : l.items[it.id] ?? 0;
      const { c, act } = kit(it, it.info, q > 0);
      act.appendChild(el('span', '', `Weight ${it.weight}`));
      const step = el('div', 'step');
      if (slot === 'gun') press(step, q ? 'Fitted' : 'Fit', !q && fits(it.id), change(it.id, 1));
      else {
        press(step, '\u2212', q > 0, change(it.id, q - 1), '', `Remove ${it.name}`);
        step.appendChild(el('output', '', q));
        press(step, '+', fits(it.id, q + 1), change(it.id, q + 1), '', `Add ${it.name}`);
      }
      act.appendChild(step);
      box.appendChild(c);
    }
  }
  $('briefing').scrollTop = scroll;
}

let storeReturn = 'menu';
function openStore(from) {
  storeReturn = from;
  drawStore();
  show('store');
}
function drawStore() {
  const box = $('shop'), scroll = $('store').scrollTop;
  box.replaceChildren();
  $('storecoins').textContent = save.coins;
  box.appendChild(el('h3', '', 'Jets'));
  for (const p of PLANES) {
    const card = planeSheet(p), row = el('div', 'offer'), short = p.price - save.coins;
    if (save.planes.includes(p.id)) row.appendChild(el('span', 'owned', 'In your hangar'));
    else press(row, short > 0 ? `${p.price} coins, ${short} short` : `Buy for ${p.price}`, short <= 0, () => {
      if (shop.buyPlane(save, p)) { save.plane = p.id; persist(); drawStore(); }
    }, 'buy');
    card.querySelector('.txt').appendChild(row);
    box.appendChild(card);
  }
  for (const [slot, , label] of SLOTS) {
    box.appendChild(el('h3', '', label));
    for (const it of shop.ITEMS.filter((i) => i.slot === slot)) {
      const have = save.owned.includes(it.id);
      const { c, act } = kit(it, it.info, false);
      act.appendChild(el('span', '', it.weight ? `Weight ${it.weight}` : ''));
      if (have) act.appendChild(el('span', 'owned', 'Owned'));
      else {
        const short = it.price - save.coins;
        press(act, short > 0 ? `${it.price} coins, ${short} short` : `Buy for ${it.price}`, short <= 0, () => {
          if (shop.buy(save, it.id)) { persist(); drawStore(); }
        }, 'buy');
      }
      box.appendChild(c);
    }
  }
  $('store').scrollTop = scroll;
}
function closeStore() {
  if (storeReturn === 'briefing') brief(selected);
  else if (storeReturn === 'result') show('result');
  else menu();
}

function start() {
  audio.start();
  const daily = String(selected).startsWith('daily:');
  const r = getRound(selected), spec = chosenPlane(r);
  game = createGame(selected, daily ? shop.defaultLoadout() : loadoutFor(spec), { rival: { ...save.rival }, plane: spec.id, wingman: wingmanOn(r) });
  game.killcam = save.killcam;
  ejectArmed = 0;
  paused = false; auto = null; endTimer = 0;
  input.reset();
  input.stickLight(game.weather.light);
  hud.reset();
  show(null);
  $('autobtn').hidden = true;
  $('throttle').classList.toggle('noab', !!game.spec.noAfterburner);
  hud.say(game.wing ? `${game.round.name.toUpperCase()}: ${CALLSIGN} IS WITH YOU` : game.round.name.toUpperCase());
  // Best-effort full screen and landscape on phones.
  if (matchMedia('(pointer: coarse)').matches) {
    document.documentElement.requestFullscreen?.().then(() => screen.orientation?.lock?.('landscape')).catch(() => {});
  }
}

function action(a) {
  if (!game || game.phase === 'won' || game.phase === 'failed') return;
  if (a === 'pause') { paused = !paused; show(paused ? 'pausemenu' : null); if (paused) audio.silence(); return; }
  if (paused) return;
  if (a === 'eject') {
    // Two presses, so a stray key can't throw the jet away. One is enough when it's going down.
    if (game.dying || performance.now() - ejectArmed < 1800) eject(game);
    else { ejectArmed = performance.now(); hud.say(hasKeyboard ? 'PRESS E AGAIN TO EJECT' : 'TAP AGAIN TO EJECT'); }
    return;
  }
  if (game.phase === 'ejected') return;
  if (a === 'view') view = (view + 1) % 3;
  if (a === 'weapon') cycleWeapon(game);
  if (a === 'target') cycleTarget(game);
  if (a === 'flare') dropFlares(game);
  if (a === 'tanks') jettisonTanks(game);
  if (a === 'hook') toggleHook(game);
  if (a === 'probe') toggleProbe(game);
  if (a === 'wingman' && orderWingman(game)) hud.say(ORDERS[game.wing.order]);
  if (a === 'gear' && !game.plane.onGround) {
    const p = game.plane;
    if (p.fail.gear && p.gear) hud.say('GEAR IS LOCKED DOWN');
    else { p.gear = !p.gear; if (p.fail.gear) hud.say('EMERGENCY GEAR EXTENSION'); }
  }
  if (a === 'auto' && game.phase === 'return') {
    auto = auto ? null : {};
    if (!auto) hud.say('MANUAL CONTROL');
  }
}

function finish() {
  const won = game.phase === 'won';
  recordRival(save.rival, game.rivalResult);
  persist();
  const day = game.round.daily;
  shareText = '';
  const pay = $('pay');
  pay.innerHTML = '';
  if (won) {
    const firstClear = save.best[game.round.n] === undefined;
    const r = shop.rewards(game, firstClear);
    save.coins += r.total;
    if (!game.round.drill) save.unlocked = Math.max(save.unlocked, game.round.n + 1);
    save.best[game.round.n] = Math.max(save.best[game.round.n] || 0, game.score);
    persist();
    for (const [label, coins] of [...r.lines, ['Coins earned', r.total]]) {
      const row = pay.insertRow();
      row.insertCell().textContent = label;
      row.insertCell().textContent = coins;
    }
    pay.rows[pay.rows.length - 1].className = 'total';
  }
  audio.silence();
  const saved = game.ejected ? shop.salvage(game) : 0;
  if (saved) { save.coins += saved; persist(); }
  $('result').classList.toggle('lost', !won);
  $('rpatch').hidden = !won;
  if (won) $('rpatch').src = patch(game.round);
  $('rtitle').textContent = won ? 'Mission complete' : game.ejected ? 'Ejected' : 'Mission failed';
  $('rtext').textContent = won ? `Score ${game.score}. ${count(game.kills, 'kill')}.`
    : `${game.reason}. ${saved ? `You still earned ${saved} coins for your kills.` : 'No coins for a lost jet.'}`;
  $('next').hidden = !won || !!game.round.drill;
  if (won && day) {
    const score = shop.dailyScore(game), t = Math.round(game.airTime);
    const best = Math.max(score, save.daily?.date === day ? save.daily.best : 0);
    save.daily = { date: day, best };
    persist();
    $('rtext').textContent = `Daily score ${score}. Best today ${best}.`;
    shareText = `Sky Strike daily ${day}: ${score} points. ${game.kills} kills, ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')} in the air, hull ${Math.round(game.plane.hp)}%${game.wing ? '' : ', flown solo'}.`;
  }
  if (game.rivalResult) $('rtext').textContent += game.rivalResult === 'escaped' ? ' JACKAL escaped. He will be back, with more.' : ' You shot down JACKAL.';
  $('share').hidden = !shareText;
  $('sharetext').hidden = true;
  if (won && game.diverted) $('rtext').textContent += ` Diverted ${game.round.to === 'carrier' ? 'ashore' : 'to the carrier'}.`;
  if (won) $('rtext').textContent += ` You now have ${save.coins} coins.`;
  show('result');
}

$('share').onclick = () => {
  // Some embedded views block the clipboard, so always show the text to copy by hand too.
  $('sharetext').textContent = shareText;
  $('sharetext').hidden = false;
  navigator.clipboard?.writeText(shareText).then(() => { $('share').textContent = 'Copied'; }).catch(() => {});
};
$('fly').onclick = start;
$('wingon').onchange = (e) => { save.wingman = e.target.checked; persist(); };
$('back').onclick = () => (String(selected).startsWith('daily:') ? menu() : missions());
$('openmissions').onclick = missions;
$('openhelp').onclick = () => { stand(); $('invert').checked = save.invert; $('killcam').checked = save.killcam; show('help'); };
for (const b of document.querySelectorAll('[data-home]')) b.onclick = menu;
$('resume').onclick = () => action('pause');
$('restart').onclick = start;
$('quit').onclick = menu;
$('retry').onclick = start;
$('home').onclick = menu;
$('openstore').onclick = () => openStore('menu');
$('bstore').onclick = () => openStore('briefing');
$('rstore').onclick = () => openStore('result');
$('closestore').onclick = closeStore;
$('next').onclick = () => brief(selected + 1);
$('sound').onclick = () => { audio.start(); $('sound').textContent = audio.toggle() ? 'Sound off' : 'Sound on'; };
$('invert').onchange = (e) => { save.invert = e.target.checked; persist(); };
$('killcam').onchange = (e) => { save.killcam = e.target.checked; persist(); };
document.addEventListener('visibilitychange', () => { if (document.hidden && game && !paused) action('pause'); });

/** Keep the lamps and little readouts on the cockpit keys current. */
function panelLamps() {
  const p = game.plane, set = (id, cls, on) => $(id).classList.toggle(cls, !!on);
  set('gearbtn', 'down', p.gear);
  set('gearbtn', 'transit', p.gearPos > 0 && p.gearPos < 1);
  set('probebtn', 'on', p.probe);
  set('hookbtn', 'on', p.hook);
  set('autobtn', 'on', auto);
  const label = (id, value) => { if ($(id).dataset.sub !== value) $(id).dataset.sub = value; };
  const key = currentWeapon(game);
  label('flarebtn', String(game.flares));
  label('wpnbtn', SHORT[key] ?? '--');
  label('tgtbtn', game.target ? `${(game.target.pos.distanceTo(p.pos) / 1000).toFixed(1)}km` : '---');
}

let last = performance.now(), heroOwed = 0, seen = false;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  // the title scene runs at half rate to spare the battery
  if (!game && (heroOwed += dt) >= 0.03) {
    hero.render(Math.min(0.1, heroOwed));
    heroOwed = 0;
    if (!seen) { seen = true; setTimeout(() => fontsReady.then(() => { dressed = true; dressMenu(); }), 60); }
  }
  if (!game || paused) return;
  let cmd = input.read(dt);
  if (auto) {
    // Any deliberate stick movement hands control back.
    if (Math.abs(cmd.pitch) > 0.4 || Math.abs(cmd.roll) > 0.4) { auto = null; hud.say('MANUAL CONTROL'); }
    else {
      cmd = { ...cmd, ...autoland(game.plane, auto, game.round.to, deckState(game)) };
      input.setThrottle(cmd.throttle);
    }
  }
  const wasEnded = game.phase === 'won' || game.phase === 'failed';
  if (game.cam && cmd.firePressed && game.cam.t > 0.2) skipCam(game);
  const step = game.cam ? dt * 0.35 : dt; // the kill cam runs in slow motion
  stepGame(game, cmd, step);
  for (const e of game.events) {
    audio.event(e);
    if (e.type === 'message') hud.say(e.text);
    if (e.type === 'radio') hud.radio(e.text, e.who === 'JACKAL');
    if (e.type === 'hit') { hud.hit(); navigator.vibrate?.(80); }
    if (e.type === 'explosion') world.explode(e.pos, e.big);
    if (e.type === 'spark') world.spark(e.pos);
  }
  game.events.length = 0;
  // Auto-land is a training aid for the first three rounds.
  $('autobtn').hidden = !(game.phase === 'return' && (game.round.drill || game.round.n <= 3));
  $('wingbtn').hidden = !(game.wing?.joined && !game.wing.down);
  $('probebtn').hidden = !(game.tanker && !game.plane.onGround);
  $('hookbtn').hidden = !(game.atSea && !game.plane.onGround && (game.phase === 'return' || game.plane.hook));
  world.update(game, view, step);
  $('controls').classList.toggle('cine', !!game.cam); // clear the screen for the kill cam
  $('ejectbtn').hidden = !(game.dying || (game.plane.hp < 45 || game.plane.fuel < 8) && game.phase !== 'ejected');
  $('tankbtn').hidden = !game.plane.tanks;
  panelLamps();
  hud.draw(game, world.camera, view, dt, { auto, keys: hasKeyboard });
  audio.update(game, dt);
  if (game.phase === 'won' || game.phase === 'failed') {
    if (!wasEnded) endTimer = 2;
    endTimer -= dt;
    if (endTimer <= 0 && !game.paid) { game.paid = true; finish(); }
  }
}
requestAnimationFrame(frame);
// Patches and charts are lettered in the embedded fonts, so they wait for those.
const fontsReady = Promise.all(["20px 'Saira Stencil One'", "700 16px 'Barlow Semi Condensed'"].map((f) => document.fonts.load(f))).catch(() => {});
menu();
// Hook for automated tests.
window.__sky = { get game() { return game; }, brief, start };
