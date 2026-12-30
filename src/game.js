// Mission rules, enemy AI and weapons. No DOM access, so it runs headless in tests.
import * as THREE from 'three';
import { ENEMIES, WEAPONS, WEATHER, getRound, FLIGHT } from './config.js';
import { arm, defaultLoadout } from './arsenal.js';
import { planeFor, radarReach, LOCK_RANGE } from './planes.js';
import { setTheme, setPads } from './terrain.js';
import { createPlane, stepPlane, forwardOf, mach } from './flight.js';
import { heightAt } from './terrain.js';
import { breakSystems, FAILURES } from './damage.js';
import { makeTarget, lineOfSight, impactPoint, blastDamage, BOMB_GRAVITY } from './ground.js';
import { createWingman, stepWingman, damageWingman, wingUp, radio, CALLSIGN } from './wingman.js';
import { createTanker, stepTanker, droguePos, PROBE } from './tanker.js';
import { rivalDef, greeting, newRival, RIVAL } from './rival.js';

const V = () => new THREE.Vector3();
const rand = (a, b) => a + Math.random() * (b - a);
const LOCK_TIME = 2.4;
const angleBetween = (a, b) => Math.acos(Math.min(1, Math.max(-1, a.dot(b))));

export function createGame(n, loadout = defaultLoadout(), opts = {}) {
  const round = getRound(n);
  setTheme(round.theme);
  setPads((round.ground ?? []).map(([, x, z]) => [x, z]));
  const spec = planeFor(opts.plane, round);
  const kit = arm(loadout, spec);
  const plane = createPlane(round.fuel + kit.extraFuel, round.from, spec);
  plane.tanks = kit.tanks;
  plane.ext = kit.extraFuel;
  plane.perf = 1 - 0.12 * Math.min(1, kit.load / (spec.capacity + 3)); // heavier jets are slower
  if (round.dryTanks) { plane.fuel = round.fuel; plane.ext = 0; }
  const tanker = round.tanker ? createTanker() : null;
  if (round.airstart) { // already airborne, a little way behind the basket
    plane.quat.copy(tanker.quat);
    plane.pos.copy(droguePos(tanker)).addScaledVector(tanker.dir, -230).sub(PROBE.clone().applyQuaternion(plane.quat));
    Object.assign(plane, { onGround: false, cat: null, gear: false, gearPos: 0, speed: tanker.speed + 8 });
  }
  const queue = [...round.enemies];
  if (round.rival) queue.splice(1, 0, 'rival');
  const weapons = [...kit.weapons], ammo = { ...kit.ammo };
  if (round.ground) { weapons.push('bomb'); ammo.bomb = spec.bombs; } // issued for strike missions
  return {
    spec, wing: (opts.wingman ?? round.wingman) ? createWingman() : null, tanker, contact: false, taken: 0, bounceT: 0,
    rival: opts.rival ?? newRival(), rivalResult: null,
    ground: (round.ground ?? []).map((t, i) => makeTarget(t, i + 1)), bombs: [], bombCooldown: 0, repairT: 0,
    round, weather: WEATHER[round.weather], plane, kit, towed: kit.towed, shield: kit.shield, sinceHit: 99,
    weapons, ammo, ammoStart: { ...ammo }, weapon: round.ground ? weapons.length - 1 : kit.selected, flares: kit.flares,
    enemies: [], wrecks: [], dropped: [], queue, shots: [], missiles: [], decoys: [], events: [],
    phase: round.airstart ? 'objective' : 'takeoff', reason: '', time: 0, airTime: 0, maxAlt: 0, score: 0, kills: 0,
    target: null, lockTime: 0, locked: false, laserHeat: 0, overheated: false, laserOn: false,
    gunCooldown: 0, flareCooldown: 0, spawnTimer: 2, nextId: 1,
    atSea: round.from === 'carrier' || round.to === 'carrier', wire: 0, diverted: false, resetT: 0,
    cam: null, lastCam: -99, killcam: true, dying: null, eject: null, ejected: false, mach: 0,
  };
}

export const currentWeapon = (g) => g.weapons[g.weapon];
const emit = (g, type, extra) => g.events.push({ type, ...extra });
const finished = (g) => g.phase === 'won' || g.phase === 'failed';

function fail(g, reason) {
  g.phase = 'failed';
  g.reason = reason;
  emit(g, 'explosion', { pos: g.plane.pos.clone(), big: true });
}

export function cycleWeapon(g) {
  if (!g.weapons.length) return;
  g.weapon = (g.weapon + 1) % g.weapons.length;
  g.lockTime = 0; g.locked = false;
}

export function cycleTarget(g) {
  if (!g.enemies.length) return;
  const i = g.enemies.indexOf(g.target);
  g.target = g.enemies[(i + 1) % g.enemies.length];
  g.lockTime = 0; g.locked = false;
}

function spawn(g) {
  const type = g.queue.shift(), def = type === 'rival' ? rivalDef(g.rival.level) : ENEMIES[type], p = g.plane;
  const ahead = forwardOf(p.quat);
  const base = Math.atan2(ahead.x, ahead.z) + rand(-1.1, 1.1);
  const d = rand(3200, 4800);
  const pos = V().set(p.pos.x + Math.sin(base) * d, 0, p.pos.z + Math.cos(base) * d);
  pos.y = Math.max(heightAt(pos.x, pos.z) + 500, p.pos.y + rand(-200, 400));
  const e = {
    id: g.nextId++, type, def, pos, hp: def.hp, dir: p.pos.clone().sub(pos).normalize(),
    missiles: def.missiles, gunCd: 2, missileCd: rand(5, 9), lockT: 0, evade: 0, jink: V(), dead: false,
  };
  if (type === 'rival') {
    const [voice, text] = greeting(g.rival);
    radio(g, voice, text, RIVAL);
  } else emit(g, 'message', { text: `${def.name} INBOUND` });
  if (g.wing && !g.wing.down && type !== 'rival' && e.id % 3 === 0) { e.foe = 'wing'; e.foeT = 25; } // some go for your wingman
  g.enemies.push(e);
}

function damageEnemy(g, e, amount, by) {
  if (e.dead) return;
  e.hp -= amount;
  if (by === 'wing' && Math.random() < 0.3) { e.foe = 'wing'; e.foeT = 8; }
  if (e.hp <= 0) {
    e.dead = true;
    if (by === 'wing') { // his kills are worth half to you
      g.wing.kills++;
      g.score += Math.round(e.def.score / 2);
      radio(g, 'splash', 'SPLASH ONE');
    } else {
      g.kills++;
      g.score += e.def.score;
    }
    if (e.type === 'rival') { g.rivalResult = 'downed'; radio(g, 'hitme', 'IMPOSSIBLE!', RIVAL); }
    emit(g, 'explosion', { pos: e.pos.clone(), big: e.type === 'boss' });
    g.wrecks.push({
      pos: e.pos.clone(), vel: e.dir.clone().multiplyScalar(e.def.speed * 0.7), def: e.def, age: 0,
      spin: V().set(rand(-2.5, 2.5), rand(-1, 1), rand(-4, 4)),
    });
    emit(g, 'message', { text: `${e.def.name} DOWN` });
  } else if (Math.random() < 0.4) e.evade = 2.5;
}

function damagePlayer(g, amount, by) {
  if (finished(g) || g.dying || g.phase === 'ejected') return;
  amount /= g.spec.tough;
  if (g.kit.armor) amount *= 0.65;
  g.sinceHit = 0;
  const soaked = Math.min(g.shield, amount);
  g.shield -= soaked;
  const before = g.plane.hp;
  g.plane.hp -= amount - soaked;
  emit(g, soaked ? 'shield' : 'hit');
  for (const k of breakSystems(g.plane, before, g.plane.hp)) emit(g, 'message', { text: k === 'engine' && g.spec.engines === 1 ? 'ENGINE DAMAGED' : FAILURES[k] });
  if (g.plane.hp <= 0) {
    // The jet is going down: a few seconds to eject before it blows up.
    g.plane.hp = 0;
    g.dying = { t: 4.5, reason: by };
    emit(g, 'mayday');
    emit(g, 'message', { text: 'EJECT! EJECT!' });
  }
}

export function dropFlares(g) {
  if (g.flares <= 0 || g.flareCooldown > 0 || g.plane.onGround) return;
  g.flares -= 3; g.flareCooldown = 0.7;
  for (let i = 0; i < 3; i++) {
    g.decoys.push({ pos: g.plane.pos.clone(), vel: V().set(rand(-40, 40), rand(-50, -10), rand(-40, 40)), life: 3 });
  }
  for (const m of g.missiles) {
    if (m.hostile && !m.decoy && m.pos.distanceTo(g.plane.pos) > 120 && Math.random() < 0.8) {
      m.decoy = g.decoys[g.decoys.length - 1];
    }
  }
  for (const e of g.enemies) if (e.lockT > 0 && Math.random() < 0.5) e.lockT = 0; // flares can break a lock
  emit(g, 'flare');
}

export function jettisonTanks(g) {
  const p = g.plane;
  if (!p.tanks || p.onGround || finished(g)) return false;
  const fwd = forwardOf(p.quat);
  for (const [x, y, z] of g.spec.tanks.slice(0, p.tanks > 1 ? 3 : 2)) {
    g.dropped.push({
      pos: V().set(x, y, z).applyQuaternion(p.quat).add(p.pos), quat: p.quat.clone(), age: 0,
      vel: fwd.clone().multiplyScalar(p.speed * 0.9).add(V().set(x * 1.5, -8, 0).applyQuaternion(p.quat)),
    });
  }
  p.fuel = Math.max(0, p.fuel - p.ext);
  p.ext = 0;
  p.tanks = 0;
  emit(g, 'jettison');
  emit(g, 'message', { text: 'TANKS JETTISONED' });
  return true;
}

/** Leave the jet (Martin-Baker style: canopy off, rocket seat, parachute). Works even on the ground. */
export function eject(g) {
  if (finished(g) || g.phase === 'ejected') return false;
  const p = g.plane;
  g.phase = 'ejected';
  g.cam = null;
  g.laserOn = false;
  g.eject = {
    pos: p.pos.clone().add(V().set(0, 3, 0)),
    vel: forwardOf(p.quat).multiplyScalar(p.speed * 0.45).add(V().set(0, 55, 0)),
    t: 0,
  };
  emit(g, 'eject');
  emit(g, 'message', { text: 'EJECTING' });
  return true;
}

function stepEjected(g, dt) {
  const e = g.eject, p = g.plane;
  g.time += dt;
  e.t += dt;
  if (e.t < 0.8) e.vel.y += 35 * dt;
  else e.vel.lerp(V().set(0, -9, 0), Math.min(1, 1.6 * dt)); // parachute open
  e.pos.addScaledVector(e.vel, dt);
  const ground = heightAt(e.pos.x, e.pos.z) + 1;
  if (e.pos.y <= ground) { e.pos.y = ground; e.vel.set(0, 0, 0); }
  p.throttle = 0;
  if (p.onGround) {
    p.speed = Math.max(0, p.speed - 6 * dt);
    p.pos.addScaledVector(forwardOf(p.quat), p.speed * dt);
  } else if (!g.jetGone) {
    p.quat.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0.3, 0, 1).normalize(), 0.8 * dt));
    p.pos.addScaledVector(forwardOf(p.quat), p.speed * dt);
    p.pos.y -= 22 * e.t * dt;
    if (p.pos.y <= heightAt(p.pos.x, p.pos.z) + 2) { g.jetGone = true; emit(g, 'explosion', { pos: p.pos.clone(), big: true }); }
  }
  if (e.t > 7) {
    g.phase = 'failed';
    g.ejected = true;
    g.reason = 'Pilot recovered. The jet is lost';
  }
}

export const skipCam = (g) => { if (g.cam) { g.cam = null; g.lastCam = g.time; } };

/** The kill camera rides along with a missile that is about to destroy its target. */
function updateCam(g, dt) {
  const c = g.cam;
  if (!c) return;
  c.t += dt;
  const t = c.m.target;
  if (c.hit === null) {
    if (t && !t.dead) c.at.copy(t.pos);
    if (t?.dead || c.m.life <= 0) c.hit = 0;
  } else c.hit += dt;
  if ((c.hit !== null && c.hit > (t?.dead ? 1.3 : 0.3)) || c.t > 5) skipCam(g);
}

function wantsCam(g, m) {
  const t = m.target;
  if (!g.killcam || g.cam || m.by || m.stats.count || !t || t.dead || g.time - g.lastCam < 8) return false;
  const fooled = t.def.flares && !m.stats.flareproof && m.roll < t.def.flares;
  if (fooled || m.stats.damage < t.hp) return false;
  if (g.missiles.some((x) => x.hostile && !x.decoy && !x.jammed)) return false; // don't look away from danger
  return m.pos.distanceTo(t.pos) < (m.stats.speed + g.plane.speed * 0.5) * 0.7;
}

function launch(g, from, dir, stats, target, hostile) {
  g.missiles.push({ pos: from.clone(), dir: dir.clone().normalize(), stats, target, hostile, life: stats.life, decoy: null, arm: 0.25, roll: Math.random() });
  emit(g, 'missile', { hostile });
}

function updatePlayerWeapons(g, input, dt) {
  const p = g.plane, key = currentWeapon(g), w = WEAPONS[key];
  const fwd = forwardOf(p.quat);
  g.gunCooldown -= dt;
  g.laserOn = false;
  if (g.target?.dead) { g.target = null; g.lockTime = 0; g.locked = false; }
  if (!g.target && g.enemies.length) {
    let best = Infinity;
    for (const e of g.enemies) {
      const to = e.pos.clone().sub(p.pos);
      const s = to.length() * (1 + 2 * angleBetween(to.clone().normalize(), fwd));
      if (s < best) { best = s; g.target = e; }
    }
  }
  g.laserHeat = Math.max(0, g.laserHeat - dt * WEAPONS.laser.coolRate);
  if (g.laserHeat < 0.3) g.overheated = false;
  g.bombCooldown -= dt;
  if (!w || p.onGround) return;
  if (w.kind === 'bomb') {
    g.lockTime = 0; g.locked = false;
    if (input.firePressed && g.ammo.bomb > 0 && g.bombCooldown <= 0) dropBomb(g);
    return;
  }

  const t = g.target;
  const to = t ? t.pos.clone().sub(p.pos) : null;
  const dist = to ? to.length() : Infinity;
  const off = to ? angleBetween(to.clone().normalize(), fwd) : Math.PI;

  if (w.kind === 'missile') {
    if (t && dist < w.range && off < (w.cone * Math.PI) / 180) {
      g.lockTime += p.fail.radar ? dt / 2 : dt;
      if (g.lockTime >= w.lock && !g.locked) { g.locked = true; emit(g, 'lock'); }
    } else { g.lockTime = Math.max(0, g.lockTime - dt * 2); g.locked = false; }
    if (input.firePressed && g.locked && g.ammo[key] > 0) {
      g.ammo[key]--;
      if (key === 'swarm') {
        const targets = [...g.enemies].sort((a, b) => a.pos.distanceTo(p.pos) - b.pos.distanceTo(p.pos));
        for (let i = 0; i < w.count; i++) {
          const dir = fwd.clone().add(V().set(rand(-.25, .25), rand(-.2, .25), rand(-.25, .25)));
          launch(g, p.pos, dir, w, targets[i % targets.length], false);
        }
      } else launch(g, p.pos.clone().addScaledVector(fwd, 12), fwd, w, t, false);
      g.lockTime = 0; g.locked = false;
    }
  } else if (w.kind === 'gun' && input.fire && g.ammo[key] > 0 && g.gunCooldown <= 0) {
    g.gunCooldown = w.rate;
    g.ammo[key]--;
    let dir = fwd.clone();
    // Aim assist: rounds bend toward the lead point when the nose is close.
    if (t && dist < w.range) {
      const lead = t.pos.clone().addScaledVector(t.dir, t.def.speed * (dist / (w.speed + p.speed))).sub(p.pos).normalize();
      if (angleBetween(lead, fwd) < 0.09) dir = lead;
    }
    dir.add(V().set(rand(-.004, .004), rand(-.004, .004), rand(-.004, .004))).normalize();
    g.shots.push({ pos: p.pos.clone().addScaledVector(fwd, 10), vel: dir.multiplyScalar(w.speed + p.speed), life: w.range / w.speed, hostile: false, damage: w.damage, radius: w.hitRadius });
    emit(g, w.sound);
  } else if (w.kind === 'beam' && input.fire && !g.overheated) {
    g.laserOn = true;
    g.laserHeat += dt * (w.heatRate + w.coolRate);
    if (g.laserHeat >= 1) { g.overheated = true; emit(g, 'message', { text: 'LASER OVERHEAT' }); }
    if (t && dist < w.range && off < (w.cone * Math.PI) / 180) damageEnemy(g, t, w.dps * dt);
  }
}

export const releaseVelocity = (p) => forwardOf(p.quat).multiplyScalar(p.speed);

function dropBomb(g) {
  const p = g.plane, w = WEAPONS.bomb;
  g.ammo.bomb--;
  g.bombCooldown = 0.35;
  const pos = p.pos.clone().add(V().set(0, -1.8, 0).applyQuaternion(p.quat)), vel = releaseVelocity(p);
  const hit = impactPoint(pos, vel);
  // If this one is going to finish a target off, the kill cam can follow it down.
  const target = hit && g.ground.find((t) => !t.dead && t.def.required && blastDamage(Math.hypot(t.pos.x - hit.x, t.pos.z - hit.z), t.def.radius, w.splash, w.damage) >= t.hp);
  g.bombs.push({ pos, vel, dir: vel.clone().normalize(), life: 40, fall: hit?.t ?? 40, age: 0, target: target ?? null, station: g.ammo.bomb, stats: {} });
  emit(g, 'bombdrop');
}

function damageGround(g, t, amount) {
  if (t.dead) return;
  t.hp -= amount;
  if (t.hp > 0) return;
  t.dead = true;
  g.score += t.def.score;
  g.kills++;
  emit(g, 'explosion', { pos: V().set(t.pos.x, t.pos.y + 6, t.pos.z), big: true });
  emit(g, 'message', { text: `${t.def.name} DESTROYED` });
}

function updateBombs(g, dt) {
  const w = WEAPONS.bomb, p = g.plane;
  for (const b of g.bombs) {
    b.age += dt;
    b.vel.y -= BOMB_GRAVITY * dt;
    b.pos.addScaledVector(b.vel, dt);
    b.dir.copy(b.vel).normalize();
    if (g.killcam && !g.cam && b.target && !b.target.dead && b.fall - b.age < 1.6 && g.time - g.lastCam > 6) {
      g.cam = { m: b, at: V().copy(b.target.pos), t: 0, hit: null };
    }
    if (b.pos.y > heightAt(b.pos.x, b.pos.z)) continue;
    b.life = 0;
    emit(g, 'explosion', { pos: b.pos.clone(), big: true });
    for (const t of g.ground) {
      const d = blastDamage(Math.hypot(t.pos.x - b.pos.x, t.pos.z - b.pos.z), t.def.radius, w.splash, w.damage);
      if (d > 0) damageGround(g, t, d);
    }
    if (p.pos.distanceTo(b.pos) < 70) damagePlayer(g, 30, 'Caught in your own bomb blast');
  }
  g.bombs = g.bombs.filter((b) => b.life > 0);
}

/** SAM radars need to see you; AAA sprays anything close. */
function updateDefences(g, dt) {
  const p = g.plane;
  const reach = radarReach(g.spec, p.tanks);
  for (const t of g.ground) {
    if (t.dead || !t.def.range) continue;
    t.cooldown -= dt;
    const eye = { x: t.pos.x, y: t.pos.y + 14, z: t.pos.z };
    const dist = Math.hypot(p.pos.x - eye.x, p.pos.y - eye.y, p.pos.z - eye.z);
    // guns are aimed by eye; missile radar struggles with a stealthy jet
    const inReach = !p.onGround && dist < t.def.range * (t.type === 'sam' ? reach : 1) && p.pos.y - heightAt(p.pos.x, p.pos.z) > t.def.floor;
    const sees = inReach && lineOfSight(eye, p.pos);
    if (t.type === 'sam') {
      t.trackT = sees && t.missiles > 0 && t.cooldown <= 0 ? t.trackT + dt : Math.max(0, t.trackT - dt * 2);
      if (t.trackT >= (t.def.track * (g.kit.ecm ? 2 : 1)) / reach) {
        t.trackT = 0;
        t.missiles--;
        t.cooldown = 9;
        const from = V().set(eye.x, eye.y, eye.z);
        const dir = p.pos.clone().sub(from).normalize().add(V().set(0, 0.5, 0)).normalize();
        launch(g, from, dir, { speed: 400, turn: 1.0, damage: 38, life: 17 }, null, true);
        g.missiles.at(-1).site = t;
        emit(g, 'message', { text: 'SAM LAUNCH' });
      }
    } else if (sees && t.cooldown <= 0) {
      t.cooldown = 0.16;
      const flight = dist / 1000;
      const lead = forwardOf(p.quat).multiplyScalar(p.speed * flight * 0.8).add(p.pos).sub(V().set(eye.x, eye.y, eye.z)).normalize();
      lead.add(V().set(rand(-.045, .045), rand(-.045, .045), rand(-.045, .045))).normalize();
      g.shots.push({ pos: V().set(eye.x, eye.y, eye.z), vel: lead.multiplyScalar(1000), life: 2, hostile: true, damage: 1.6 });
    }
  }
}

function updateEnemy(g, e, dt) {
  const p = g.plane, def = e.def;
  const onWing = e.foe === 'wing' && wingUp(g) && (e.foeT -= dt) > 0;
  const prey = onWing ? g.wing.pos : p.pos;
  const to = prey.clone().sub(e.pos);
  const dist = to.length();
  const toN = to.clone().normalize();
  e.evade -= dt; e.gunCd -= dt; e.missileCd -= dt;

  let want = toN.clone();
  if (dist < 1600 && g.missiles.some((m) => !m.hostile && m.target === e && m.pos.distanceTo(e.pos) < 700)) e.evade = Math.max(e.evade, 1);

  if (e.type === 'drone') { // drones fly lazy circles
    want.set(e.dir.z, 0, -e.dir.x).multiplyScalar(0.25).add(e.dir);
    if (dist > 2500) want.copy(toN);
  } else {
    if (dist < 350) e.evade = Math.max(e.evade, 2);
    if (e.evade > 0) {
      if (e.jink.lengthSq() === 0) e.jink.set(rand(-1, 1), rand(-.3, .6), rand(-1, 1)).normalize();
      want = e.jink.clone().addScaledVector(toN, -0.4);
    } else e.jink.set(0, 0, 0);
  }
  if (e.type === 'rival' && !e.fleeing && e.hp < def.hp * 0.35) { e.fleeing = true; radio(g, 'flee', 'NOT TODAY.', RIVAL); }
  if (e.fleeing) want.copy(toN).negate().setY(0.2);
  if (p.onGround) want.set(e.dir.z, 0, -e.dir.x);
  const floor = heightAt(e.pos.x, e.pos.z) + 300;
  if (e.pos.y < floor) want.y = 1;
  if (e.pos.y > 4500) want.y = -0.5;
  want.normalize();
  const ang = angleBetween(e.dir, want);
  if (ang > 1e-3) e.dir.lerp(want, Math.min(1, (def.turn * dt) / ang)).normalize();
  const speed = e.fleeing ? def.speed * 1.15 : dist > 2500 ? def.speed * 1.35 : def.speed;
  e.pos.addScaledVector(e.dir, speed * dt);
  e.pos.y = Math.max(e.pos.y, heightAt(e.pos.x, e.pos.z) + 80);

  if (e.fleeing) {
    e.lockT = 0;
    if (dist > 5500) {
      e.dead = true;
      g.rivalResult = 'escaped';
      radio(g, 'gone', 'UNTIL NEXT TIME, PILOT.', RIVAL);
    }
    return;
  }
  if (p.onGround) { e.lockT = 0; return; }
  const aim = angleBetween(e.dir, toN);
  if (dist < 1400 && aim < 0.18 && e.gunCd <= 0) {
    e.gunCd = e.type === 'ace' || e.type === 'boss' || e.type === 'rival' ? 0.11 : e.type === 'drone' ? 0.35 : 0.2;
    const spread = 0.025;
    const vel = onWing ? g.wing.dir.clone().multiplyScalar(g.wing.speed) : forwardOf(p.quat).multiplyScalar(p.speed);
    const lead = vel.multiplyScalar((dist / 1000) * 0.55).add(to).normalize();
    const dir = lead.add(V().set(rand(-spread, spread), rand(-spread, spread), rand(-spread, spread))).normalize();
    g.shots.push({ pos: e.pos.clone(), vel: dir.multiplyScalar(1000), life: 1.7, hostile: true, damage: def.gunDamage });
  }
  const incoming = g.missiles.filter((m) => m.hostile).length;
  const reach = radarReach(g.spec, p.tanks);
  // An enemy has to hold its lock before it can fire, which gives the player time to break it.
  if (!onWing && e.missiles > 0 && e.missileCd <= 0 && dist > 700 && dist < LOCK_RANGE * reach && aim < 0.5 && incoming < 2) {
    e.lockT += dt;
    if (e.lockT >= (LOCK_TIME * (g.kit.ecm ? 2 : 1)) / reach) {
      e.lockT = 0;
      e.missiles--;
      e.missileCd = rand(7, 11);
      launch(g, e.pos, e.dir, { speed: 390, turn: 0.9, damage: 34, life: 13 }, null, true);
      if (g.kit.ecm && Math.random() < 0.3) {
        g.missiles.at(-1).jammed = true;
        emit(g, 'message', { text: 'MISSILE JAMMED' });
      }
    }
  } else e.lockT = 0;
}

/** What should be alarming the pilot right now. Shared by the HUD and the audio. */
export function threats(g) {
  const p = g.plane;
  const incoming = g.missiles.filter((m) => m.hostile && !m.decoy && !m.jammed);
  let pullUp = false;
  if (!p.onGround && p.vspeed < -18) {
    const f = forwardOf(p.quat), ahead = 4; // seconds of look-ahead
    const x = p.pos.x + f.x * p.speed * ahead, z = p.pos.z + f.z * p.speed * ahead;
    pullUp = p.pos.y + p.vspeed * ahead < heightAt(x, z) + FLIGHT.gearHeight;
  }
  const sam = g.ground.some((t) => !t.dead && t.trackT > 0);
  return { incoming, locking: sam || g.enemies.some((e) => e.lockT > 0), sam, pullUp };
}

// True if the segment a->b passes within r of point c (stops fast rounds tunnelling).
function segmentHits(a, b, c, r) {
  const ab = b.clone().sub(a);
  const t = Math.min(1, Math.max(0, c.clone().sub(a).dot(ab) / (ab.lengthSq() || 1)));
  return a.clone().addScaledVector(ab, t).distanceTo(c) < r;
}

function updateProjectiles(g, dt) {
  const p = g.plane;
  for (const s of g.shots) {
    const prev = s.pos.clone();
    s.pos.addScaledVector(s.vel, dt);
    s.life -= dt;
    if (s.hostile) {
      if (segmentHits(prev, s.pos, p.pos, 9)) { damagePlayer(g, s.damage, 'Shot down by cannon fire'); s.life = 0; }
      else if (wingUp(g) && segmentHits(prev, s.pos, g.wing.pos, 10)) { damageWingman(g, s.damage); s.life = 0; }
    } else {
      for (const t of g.ground) {
        if (!t.dead && segmentHits(prev, s.pos, V().set(t.pos.x, t.pos.y + 6, t.pos.z), t.def.radius)) { damageGround(g, t, s.damage); emit(g, 'spark', { pos: s.pos.clone() }); s.life = 0; break; }
      }
      if (s.life > 0 && s.pos.y < heightAt(s.pos.x, s.pos.z)) { s.life = 0; emit(g, 'spark', { pos: s.pos.clone() }); }
      for (const e of g.enemies) {
        if (!e.dead && segmentHits(prev, s.pos, e.pos, s.radius * e.def.size)) { damageEnemy(g, e, s.damage, s.by); emit(g, 'spark', { pos: e.pos.clone() }); s.life = 0; break; }
      }
    }
  }
  for (const m of g.missiles) {
    m.life -= dt; m.arm -= dt;
    if (!m.hostile && m.target?.dead) m.target = g.enemies.find((e) => !e.dead) ?? null;
    // Towed decoy: swallows a missile just before it arrives.
    if (m.hostile && !m.decoy && !m.jammed && g.towed > 0 && m.pos.distanceTo(p.pos) < 130) {
      g.towed--;
      m.life = 0;
      emit(g, 'explosion', { pos: m.pos.clone() });
      emit(g, 'message', { text: `TOWED DECOY HIT (${g.towed} LEFT)` });
      continue;
    }
    // A missile from a SAM site goes blind if the hills come between it and the radar.
    if (m.site && !m.jammed && (m.site.dead || !lineOfSight({ x: m.site.pos.x, y: m.site.pos.y + 14, z: m.site.pos.z }, p.pos))) {
      m.jammed = true;
      emit(g, 'message', { text: m.site.dead ? 'SAM RADAR DOWN' : 'MASKED: MISSILE LOST' });
    }
    const goal = m.jammed ? null : m.decoy ? m.decoy.pos : m.hostile ? p.pos : m.target?.pos;
    if (goal) {
      const want = goal.clone().sub(m.pos).normalize();
      const ang = angleBetween(m.dir, want);
      // A hard turn at close range can beat a hostile missile.
      if (ang > 1e-3) m.dir.lerp(want, Math.min(1, (m.stats.turn * dt) / ang)).normalize();
      if (m.hostile && ang > 1.6) m.life = Math.min(m.life, 0.5);
    }
    if (!m.hostile && wantsCam(g, m)) g.cam = { m, at: m.target.pos.clone(), t: 0, hit: null };
    const prev = m.pos.clone();
    m.pos.addScaledVector(m.dir, (m.stats.speed + (m.hostile ? 0 : p.speed * 0.5)) * dt);
    if (m.hostile) {
      if (!m.decoy && !m.jammed && segmentHits(prev, m.pos, p.pos, 18)) { damagePlayer(g, m.stats.damage, 'Hit by a missile'); emit(g, 'explosion', { pos: m.pos.clone() }); m.life = 0; }
    } else if (m.arm <= 0) {
      for (const e of g.enemies) {
        if (e.dead || !segmentHits(prev, m.pos, e.pos, 25 * e.def.size)) continue;
        if (e.def.flares && !m.stats.flareproof && m.roll < e.def.flares) { emit(g, 'message', { text: `${e.def.name} USED FLARES` }); m.life = 0; }
        else { damageEnemy(g, e, m.stats.damage, m.by); emit(g, 'explosion', { pos: m.pos.clone() }); m.life = 0; }
        break;
      }
    }
    if (m.pos.y < heightAt(m.pos.x, m.pos.z)) m.life = 0;
  }
  for (const w of g.wrecks) {
    w.age += dt;
    w.vel.y -= 30 * dt;
    w.vel.multiplyScalar(1 - 0.18 * dt);
    w.pos.addScaledVector(w.vel, dt);
    if (w.pos.y <= heightAt(w.pos.x, w.pos.z) + 2) { w.landed = true; emit(g, 'explosion', { pos: w.pos.clone(), big: true }); }
  }
  g.wrecks = g.wrecks.filter((w) => !w.landed);
  for (const t of g.dropped) {
    t.age += dt;
    t.vel.y -= 30 * dt;
    t.vel.multiplyScalar(1 - 0.25 * dt);
    t.pos.addScaledVector(t.vel, dt);
  }
  g.dropped = g.dropped.filter((t) => t.age < 12 && t.pos.y > heightAt(t.pos.x, t.pos.z));
  for (const d of g.decoys) { d.pos.addScaledVector(d.vel, dt); d.life -= dt; }
  g.shots = g.shots.filter((s) => s.life > 0);
  g.missiles = g.missiles.filter((m) => m.life > 0);
  g.decoys = g.decoys.filter((d) => d.life > 0);
  g.enemies = g.enemies.filter((e) => !e.dead);
}

/** Where the deck is for the flight model, when this mission has a carrier. */
export const deckState = (g) => (g.atSea ? { t: g.time, sea: g.weather.turb + 0.15 } : null);

export function toggleHook(g) {
  const p = g.plane;
  if (!g.atSea || p.onGround || finished(g)) return false;
  p.hook = !p.hook;
  emit(g, 'message', { text: p.hook ? 'HOOK DOWN' : 'HOOK UP' });
  return true;
}

export function objectiveText(g) {
  if (g.phase === 'takeoff') return g.plane.cat ? 'CATAPULT: full throttle to launch' : 'TAKE OFF: full throttle, then pull up';
  if (g.phase === 'return') return g.round.to === 'carrier' ? 'RETURN TO THE CARRIER: gear and hook down' : 'RETURN TO BASE AND LAND';
  if (g.round.dryTanks && g.phase === 'objective' && g.taken < 20 && g.airTime <= 150 && !g.enemies.length) return 'REFUEL AT THE TANKER (PROBE: V)';
  if (g.round.goal?.refuel) return `REFUEL: ${Math.floor(g.taken)} / ${g.round.goal.refuel}%`;
  if (g.round.goal) {
    return g.maxAlt < g.round.goal.alt ? `CLIMB TO ${g.round.goal.alt} m` : `STAY AIRBORNE ${Math.max(0, Math.ceil(g.round.goal.time - g.airTime))} s`;
  }
  const air = g.enemies.length + g.queue.length, targets = g.ground.filter((t) => t.def.required && !t.dead).length;
  return g.ground.length ? `TARGETS: ${targets}   HOSTILES: ${air}` : `HOSTILES LEFT: ${air}`;
}

export function stepGame(g, input, dt) {
  if (finished(g)) return;
  if (g.phase === 'ejected') return stepEjected(g, dt);
  const p = g.plane, wx = g.weather;
  g.time += dt;
  g.flareCooldown -= dt;
  if (g.dying) {
    g.dying.t -= dt;
    if (g.dying.t <= 0) return fail(g, g.dying.reason);
    input = { pitch: -0.2, roll: 0.9, throttle: 0, brake: false };
  }
  const res = stepPlane(p, input, dt, { turb: wx.turb, wind: wx.wind, deck: deckState(g) });
  if (res?.crash) return fail(g, g.dying ? g.dying.reason : p.fuel <= 0 ? `Out of fuel. ${res.crash}` : res.crash);
  const m = mach(p);
  if (m >= 1 && g.mach < 1) { emit(g, 'boom'); emit(g, 'message', { text: 'SUPERSONIC' }); }
  g.mach = m;
  if (res === 'takeoff') { p.hook = false; if (g.phase === 'takeoff') g.phase = 'objective'; }
  if (res === 'catapult') emit(g, 'catapult');
  if (res === 'touchdown' || res === 'trap' || res === 'bolter') emit(g, 'touchdown');
  if (res === 'trap') {
    emit(g, 'trap');
    emit(g, 'message', { text: `TRAPPED: ${p.trap.wire} WIRE` });
    if (g.phase === 'return' && g.round.to === 'carrier') g.wire = p.trap.wire;
  }
  if (res === 'bolter') emit(g, 'message', { text: p.hook ? 'BOLTER! BOLTER! FULL POWER' : 'HOOK UP! BOLTER - FULL POWER' });
  if (g.phase === 'return' && (res === 'trap' || res === 'touchdown')) g.diverted = (res === 'trap' ? 'carrier' : 'land') !== g.round.to;

  // Soft edge of the combat area: turn the jet back toward base.
  if (!p.onGround && Math.hypot(p.pos.x, p.pos.z) > 14000) {
    const f = forwardOf(p.quat);
    if (f.x * p.pos.x + f.z * p.pos.z > 0) {
      const side = f.x * -p.pos.z - f.z * -p.pos.x > 0 ? -1 : 1;
      p.quat.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), side * 0.5 * dt));
      g.outOfBounds = true;
    } else g.outOfBounds = false;
  } else g.outOfBounds = false;

  if (!p.onGround) {
    g.airTime += dt;
    g.maxAlt = Math.max(g.maxAlt, p.pos.y);
    if (p.pos.y > 25 && p.gear && p.speed > 160 && !p.fail.gear) { p.gear = false; emit(g, 'message', { text: 'GEAR AUTO-RETRACTED' }); }
  }

  stepTanker(g, input, dt);
  if (g.wing && !g.dying) stepWingman(g, dt, launch);

  if (g.phase === 'objective') {
    if (g.round.goal?.refuel) {
      if (g.taken >= g.round.goal.refuel) { g.phase = 'won'; g.score += 300; return; }
    } else if (g.round.goal) {
      if (g.maxAlt >= g.round.goal.alt && g.airTime >= g.round.goal.time) g.phase = 'return';
    } else {
      // With dry tanks the bandits hold off until you've had a chance to refuel.
      if (!g.round.dryTanks || g.taken >= 20 || g.airTime > 150) g.spawnTimer -= dt;
      if (g.queue.length && g.enemies.length < 3 && g.spawnTimer <= 0 && (p.pos.y > FLIGHT.gearHeight + 250 || g.airTime > 45)) {
        spawn(g);
        g.spawnTimer = g.enemies.length < 2 ? 5 : 12;
      }
      if (!g.queue.length && !g.enemies.length && !g.ground.some((t) => t.def.required && !t.dead)) g.phase = 'return';
    }
    if (g.phase === 'return') {
      g.missiles = g.missiles.filter((m) => !m.hostile);
      emit(g, 'message', { text: 'OBJECTIVE COMPLETE. RTB' });
    }
  }

  g.sinceHit += dt;
  if (g.kit.shield && g.sinceHit > 4) g.shield = Math.min(g.kit.shield, g.shield + 6 * dt);
  if (g.kit.repair && p.hp < 60) p.hp = Math.min(60, p.hp + 1.2 * dt);
  if (!g.dying) updatePlayerWeapons(g, input, dt);
  for (const e of g.enemies) updateEnemy(g, e, dt);
  updateDefences(g, dt);
  updateBombs(g, dt);
  updateProjectiles(g, dt);
  updateCam(g, dt);
  // Damage control patches one failed system every half minute.
  if (g.kit.repair && Object.keys(p.fail).length && (g.repairT += dt) > 30) {
    const fixed = Object.keys(p.fail)[0];
    delete p.fail[fixed];
    g.repairT = 0;
    emit(g, 'message', { text: `REPAIRED: ${FAILURES[fixed]}` });
  }

  if (p.onGround && p.speed < 3 && !p.cat && !g.dying) {
    if (g.phase === 'return') {
      g.phase = 'won';
      g.score += 500 + Math.round(p.hp * 5 + p.fuel * 3);
    } else if (p.fuel <= 0) fail(g, 'Out of fuel');
    else if (p.trap) { // landed early: tow back to the catapult and go again
      g.resetT += dt;
      if (g.resetT > 3) {
        g.resetT = 0;
        const fresh = createPlane(p.fuel, 'carrier');
        Object.assign(p, { pos: fresh.pos, quat: fresh.quat, cat: 'ready', catT: 0, trap: null, speed: 0, gear: true, gearPos: 1, onGround: true, surface: 'carrier' });
        emit(g, 'message', { text: 'BACK ON THE CATAPULT' });
      }
    }
  }
}
