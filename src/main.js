import { createWorld } from './world.js';
import { createHud } from './hud.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { createGame, stepGame, cycleWeapon, cycleTarget, dropFlares, jettisonTanks, eject, skipCam, toggleHook, deckState, currentWeapon } from './game.js';
import { orderWingman, ORDERS, CALLSIGN } from './wingman.js';
import { toggleProbe } from './tanker.js';
import { newRival, recordRival } from './rival.js';
import { autoland } from './autopilot.js';
import { getRound, WEATHER, CAMPAIGN_LENGTH, DRILLS } from './config.js';
import { THEMES } from './terrain.js';
import * as shop from './arsenal.js';
import { SHORT } from './cockpit.js';
import { skyFor } from './skies.js';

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
const hasKeyboard = !matchMedia('(pointer: coarse)').matches;
const persist = () => { try { localStorage.setItem(SAVE, JSON.stringify(save)); } catch {} };

let world;
try { world = createWorld($('scene')); } catch (e) {
  $('menu').innerHTML = '<h1>SKY STRIKE</h1><p>This browser cannot start 3D graphics (WebGL).</p>';
  throw e;
}
const hud = createHud($('hud'));
const audio = createAudio();
const input = createInput(action, save);

const today = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD, local
let shareText = '';
let game = null, view = 0, paused = false, auto = null, selected = save.unlocked, endTimer = 0, ejectArmed = 0;

function resize() {
  world.resize(innerWidth, innerHeight);
  hud.resize(innerWidth, innerHeight);
}
addEventListener('resize', resize);
resize();

function show(id) {
  for (const s of ['menu', 'briefing', 'store', 'pausemenu', 'result']) $(s).hidden = s !== id;
  $('controls').hidden = id !== null;
}

function menu() {
  game = null;
  audio.silence();
  hud.clear();
  const list = $('rounds');
  list.innerHTML = '';
  const last = Math.max(CAMPAIGN_LENGTH, save.unlocked);
  for (let n = 1; n <= last; n++) {
    const b = document.createElement('button');
    b.textContent = n;
    b.disabled = n > save.unlocked;
    b.title = getRound(n).name;
    if (save.best[n]) b.classList.add('done');
    b.onclick = () => brief(n);
    list.appendChild(b);
  }
  const drills = $('drills');
  drills.innerHTML = '';
  for (const [id, r] of Object.entries(DRILLS)) {
    const b = el('button', save.best[id] !== undefined ? 'done' : '', r.label);
    b.onclick = () => brief(id);
    drills.appendChild(b);
  }
  const day = today();
  $('daily').onclick = () => brief(`daily:${day}`);
  $('dailyinfo').textContent = save.daily?.date === day ? `${day}: your best ${save.daily.best}` : `${day}: not flown yet`;
  $('invert').checked = save.invert;
  $('killcam').checked = save.killcam;
  $('coins').textContent = `${save.coins} coins`;
  show('menu');
}

function brief(n) {
  selected = n;
  // Drop the finished mission, or the frame loop would put its result screen back up.
  game = null;
  audio.silence();
  hud.clear();
  const r = getRound(n);
  $('btitle').textContent = r.drill ? r.name : `Round ${n}: ${r.name}`;
  $('btext').textContent = r.brief
    + (r.wingman ? ` ${CALLSIGN} flies on your wing: F changes his orders.` : '')
    + (r.rival ? ' JACKAL has been sighted in this area.' : '')
    + (r.tanker && !r.dryTanks && !r.airstart ? ' A tanker is on station: V for the probe.' : '');
  // Everyone flies the daily with the same jet.
  $('arm').hidden = !!r.daily;
  const place = (k) => (k === 'carrier' ? 'carrier' : 'airfield');
  $('binfo').textContent = `Launch: ${place(r.from)}  |  Recover: ${place(r.to)}  |  ${THEMES[r.theme].label}  |  ${WEATHER[r.weather].label}  |  Sky: ${skyFor(r).label}  |  Fuel ${r.fuel}%  |  Hostiles ${r.enemies.length}${r.ground ? `  |  Ground targets ${r.ground.length}` : ''}  |  Target time ${shop.parTime(r)} s`;
  if (!r.daily) drawLoadout();
  show('briefing');
}

const SLOTS = [['gun', 'Gun (pick one)'], ['weapon', 'Missiles and energy weapons'], ['defense', 'Defense'], ['support', 'Support'], ['upgrade', 'Upgrades']];
const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls ?? '', textContent: text ?? '' });
function card(title, info, on) {
  const c = el('div', on ? 'card on' : 'card'), d = el('div', '', title);
  d.appendChild(el('span', '', info));
  c.appendChild(d);
  return c;
}
function press(parent, label, enabled, run) {
  const b = el('button', '', label);
  b.disabled = !enabled;
  b.onclick = run;
  parent.appendChild(b);
}

function drawLoadout() {
  const box = $('loadout'), l = save.loadout, max = shop.capacity(save.owned), used = shop.loadWeight(l);
  box.innerHTML = '';
  $('weightfill').style.width = `${(used / max) * 100}%`;
  $('weighttext').textContent = `Weight ${used} / ${max}`;
  const change = (id, q) => () => { shop.setQuantity(l, save.owned, id, q); persist(); drawLoadout(); };
  const fits = (id, q) => shop.setQuantity(structuredClone(l), save.owned, id, q);
  for (const [slot, label] of SLOTS) {
    const owned = shop.ITEMS.filter((i) => i.slot === slot && slot !== 'upgrade' && save.owned.includes(i.id));
    if (!owned.length) continue;
    box.appendChild(el('h4', '', label));
    for (const it of owned) {
      const q = slot === 'gun' ? +(l.gun === it.id) : l.items[it.id] ?? 0;
      const c = card(`${it.name}${q > 1 ? `  x${q}` : ''}`, `Weight ${it.weight}. ${it.info}`, q > 0);
      if (slot === 'gun') press(c, q ? 'Fitted' : 'Fit', !q && fits(it.id), change(it.id, 1));
      else {
        press(c, '-', q > 0, change(it.id, q - 1));
        press(c, '+', fits(it.id, q + 1), change(it.id, q + 1));
      }
      box.appendChild(c);
    }
  }
}

let storeReturn = 'menu';
function openStore(from) {
  storeReturn = from;
  drawStore();
  show('store');
}
function drawStore() {
  const box = $('shop');
  box.innerHTML = '';
  $('storecoins').textContent = `${save.coins} coins`;
  for (const [slot, label] of SLOTS) {
    box.appendChild(el('h4', '', label.replace(' (pick one)', 's')));
    for (const it of shop.ITEMS.filter((i) => i.slot === slot)) {
      const have = save.owned.includes(it.id);
      const c = card(it.name, `${it.weight ? `Weight ${it.weight}. ` : ''}${it.info}`, have);
      press(c, have ? 'Owned' : `${it.price}`, !have && save.coins >= it.price, () => {
        if (shop.buy(save, it.id)) { persist(); drawStore(); }
      });
      box.appendChild(c);
    }
  }
}
function closeStore() {
  if (storeReturn === 'briefing') brief(selected);
  else if (storeReturn === 'result') show('result');
  else menu();
}

function start() {
  audio.start();
  const daily = String(selected).startsWith('daily:');
  game = createGame(selected, daily ? shop.defaultLoadout() : save.loadout, { rival: { ...save.rival } });
  game.killcam = save.killcam;
  ejectArmed = 0;
  paused = false; auto = null; endTimer = 0;
  input.reset();
  input.stickLight(game.weather.light);
  hud.reset();
  show(null);
  $('autobtn').hidden = true;
  hud.say(game.round.name.toUpperCase());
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
    for (const [label, coins] of [...r.lines, ['TOTAL COINS', r.total], ['Balance', save.coins]]) {
      const row = pay.insertRow();
      row.insertCell().textContent = label;
      row.insertCell().textContent = coins;
    }
  }
  audio.silence();
  const saved = game.ejected ? shop.salvage(game) : 0;
  if (saved) { save.coins += saved; persist(); }
  $('rtitle').textContent = won ? 'MISSION COMPLETE' : game.ejected ? 'EJECTED' : 'MISSION FAILED';
  $('rtext').textContent = won ? `Score ${game.score}  |  Kills ${game.kills}`
    : `${game.reason}. ${saved ? `You still earned ${saved} coins for your kills.` : 'No coins for a lost jet.'}`;
  $('next').hidden = !won || !!game.round.drill;
  if (won && day) {
    const score = shop.dailyScore(game), t = Math.round(game.airTime);
    const best = Math.max(score, save.daily?.date === day ? save.daily.best : 0);
    save.daily = { date: day, best };
    persist();
    $('rtext').textContent = `Daily score ${score}  |  Best today ${best}`;
    shareText = `Sky Strike daily ${day}: ${score} points. ${game.kills} kills, ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')} in the air, hull ${Math.round(game.plane.hp)}%.`;
  }
  if (game.rivalResult) $('rtext').textContent += game.rivalResult === 'escaped' ? '  |  JACKAL escaped. He will be back, with more' : '  |  You shot down JACKAL';
  $('share').hidden = !shareText;
  $('sharetext').hidden = true;
  if (won && game.diverted) $('rtext').textContent += `  |  Diverted ${game.round.to === 'carrier' ? 'ashore' : 'to the carrier'}`;
  show('result');
}

$('share').onclick = () => {
  // Some embedded views block the clipboard, so always show the text to copy by hand too.
  $('sharetext').textContent = shareText;
  $('sharetext').hidden = false;
  navigator.clipboard?.writeText(shareText).then(() => { $('share').textContent = 'Copied'; }).catch(() => {});
};
$('fly').onclick = start;
$('back').onclick = menu;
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
$('sound').onclick = () => { audio.start(); $('sound').textContent = audio.toggle() ? 'Sound: off' : 'Sound: on'; };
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

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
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
menu();
// Hook for automated tests.
window.__sky = { get game() { return game; }, brief, start };
