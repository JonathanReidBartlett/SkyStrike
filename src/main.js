import { createWorld } from './world.js';
import { createHud } from './hud.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { createGame, stepGame, cycleWeapon, cycleTarget, dropFlares } from './game.js';
import { autoland } from './autopilot.js';
import { getRound, WEAPONS, WEATHER, CAMPAIGN_LENGTH } from './config.js';

const $ = (id) => document.getElementById(id);
const SAVE = 'skystrike-save-v1';
let save = { unlocked: 1, best: {}, invert: false };
try { save = { ...save, ...JSON.parse(localStorage.getItem(SAVE)) }; } catch {}
const persist = () => { try { localStorage.setItem(SAVE, JSON.stringify(save)); } catch {} };

let world;
try { world = createWorld($('scene')); } catch (e) {
  $('menu').innerHTML = '<h1>SKY STRIKE</h1><p>This browser cannot start 3D graphics (WebGL).</p>';
  throw e;
}
const hud = createHud($('hud'));
const audio = createAudio();
const input = createInput(action, save);

let game = null, view = 0, paused = false, auto = null, selected = save.unlocked, endTimer = 0;

function resize() {
  world.resize(innerWidth, innerHeight);
  hud.resize(innerWidth, innerHeight);
}
addEventListener('resize', resize);
resize();

function show(id) {
  for (const s of ['menu', 'briefing', 'pausemenu', 'result']) $(s).hidden = s !== id;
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
  $('invert').checked = save.invert;
  show('menu');
}

function brief(n) {
  selected = n;
  // Drop the finished mission, or the frame loop would put its result screen back up.
  game = null;
  audio.silence();
  hud.clear();
  const r = getRound(n);
  const arms = Object.values(WEAPONS).filter((w) => w.unlock <= n).map((w) => w.name);
  $('btitle').textContent = `Round ${n}: ${r.name}`;
  $('btext').textContent = r.brief;
  $('binfo').textContent = `Weather: ${WEATHER[r.weather].label}  |  Fuel: ${r.fuel}%  |  Hostiles: ${r.enemies.length}  |  Armament: ${arms.join(', ') || 'none'}`;
  show('briefing');
}

function start() {
  audio.start();
  game = createGame(selected);
  paused = false; auto = null; endTimer = 0;
  input.reset();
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
  if (a === 'view') view = (view + 1) % 3;
  if (a === 'weapon') cycleWeapon(game);
  if (a === 'target') cycleTarget(game);
  if (a === 'flare') dropFlares(game);
  if (a === 'gear' && !game.plane.onGround) game.plane.gear = !game.plane.gear;
  if (a === 'auto' && game.phase === 'return') {
    auto = auto ? null : {};
    if (!auto) hud.say('MANUAL CONTROL');
  }
}

function finish() {
  const won = game.phase === 'won';
  if (won) {
    save.unlocked = Math.max(save.unlocked, game.round.n + 1);
    save.best[game.round.n] = Math.max(save.best[game.round.n] || 0, game.score);
    persist();
  }
  audio.silence();
  $('rtitle').textContent = won ? 'MISSION COMPLETE' : 'MISSION FAILED';
  $('rtext').textContent = won ? `Score ${game.score}  |  Kills ${game.kills}  |  Hull ${Math.round(game.plane.hp)}%  |  Fuel ${Math.round(game.plane.fuel)}%` : game.reason;
  $('next').hidden = !won;
  show('result');
}

$('fly').onclick = start;
$('back').onclick = menu;
$('resume').onclick = () => action('pause');
$('restart').onclick = start;
$('quit').onclick = menu;
$('retry').onclick = start;
$('home').onclick = menu;
$('next').onclick = () => brief(selected + 1);
$('sound').onclick = () => { audio.start(); $('sound').textContent = audio.toggle() ? 'Sound: off' : 'Sound: on'; };
$('invert').onchange = (e) => { save.invert = e.target.checked; persist(); };
document.addEventListener('visibilitychange', () => { if (document.hidden && game && !paused) action('pause'); });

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
      cmd = { ...cmd, ...autoland(game.plane, auto) };
      input.setThrottle(cmd.throttle);
    }
  }
  const wasEnded = game.phase === 'won' || game.phase === 'failed';
  stepGame(game, cmd, dt);
  for (const e of game.events) {
    audio.event(e);
    if (e.type === 'message') hud.say(e.text);
    if (e.type === 'hit') { hud.hit(); navigator.vibrate?.(80); }
    if (e.type === 'explosion') world.explode(e.pos, e.big);
    if (e.type === 'spark') world.spark(e.pos);
  }
  game.events.length = 0;
  // Auto-land is a training aid for the first three rounds.
  $('autobtn').hidden = !(game.phase === 'return' && game.round.n <= 3);
  world.update(game, view, dt);
  hud.draw(game, world.camera, view, dt, { auto });
  audio.update(game, dt);
  if (game.phase === 'won' || game.phase === 'failed') {
    if (!wasEnded) endTimer = 2;
    endTimer -= dt;
    if (endTimer <= 0 && $('result').hidden) finish();
  }
}
requestAnimationFrame(frame);
menu();
// Hook for automated tests.
window.__sky = { get game() { return game; }, brief, start };
