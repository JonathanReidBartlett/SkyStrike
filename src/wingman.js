// DUKE, your AI wingman. Orders cycle: form up, attack my target, cover me.
import * as THREE from 'three';
import { forwardOf } from './flight.js';
import { heightAt } from './terrain.js';

export const CALLSIGN = 'DUKE';
export const ORDERS = { form: 'FORM UP', attack: 'ATTACK MY TARGET', cover: 'COVER ME' };
const VOICE = { form: ['rejoin', 'TWO, REJOINING'], attack: ['engaging', 'TWO, ENGAGING'], cover: ['covering', 'TWO, COVERING YOU'] };
// He is a helper, not an ace: short bursts and two missiles. The fight is still yours to win.
const GUN = { speed: 1100, damage: 1.5, range: 1000 };
const MISSILE = { speed: 500, turn: 1.9, damage: 110, life: 11 };
const V = () => new THREE.Vector3();

export const createWingman = () => ({
  pos: V(), dir: new THREE.Vector3(0, 0, -1), speed: 0, hp: 160, order: 'form', joined: false, down: false,
  gunCd: 0, missileCd: 15, missiles: 2, kills: 0, target: null, bank: 0,
});

export const radio = (g, voice, text, who = CALLSIGN) => g.events.push({ type: 'radio', voice, text: `${who}: ${text}`, who });
export const wingUp = (g) => !!g.wing && g.wing.joined && !g.wing.down;

export function orderWingman(g) {
  const w = g.wing;
  if (!wingUp(g)) return false;
  const keys = Object.keys(ORDERS);
  w.order = keys[(keys.indexOf(w.order) + 1) % keys.length];
  radio(g, ...VOICE[w.order]);
  return true;
}

/** The bandit who is most dangerous to the leader right now. */
function threat(g) {
  const p = g.plane;
  let best = null, score = Infinity;
  for (const e of g.enemies) {
    const to = p.pos.clone().sub(e.pos), d = to.length();
    const onMe = e.lockT > 0 || (d < 1800 && e.dir.dot(to.normalize()) > 0.9);
    const s = d - (onMe ? 5000 : 0);
    if ((onMe || d < 3000) && s < score) { best = e; score = s; }
  }
  return best;
}

function turnToward(w, want, rate, dt) {
  const ang = w.dir.angleTo(want);
  if (ang > 1e-3) w.dir.lerp(want, Math.min(1, (rate * dt) / ang)).normalize();
}

export function stepWingman(g, dt, launch) {
  const w = g.wing, p = g.plane;
  if (!w || w.down) return;
  if (!w.joined) {
    if (p.onGround || g.airTime < 5) return;
    const f = forwardOf(p.quat);
    w.pos.copy(p.pos).addScaledVector(f, -450).add(V().set(60, 70, 0));
    w.dir.copy(f); w.speed = p.speed; w.joined = true;
    radio(g, 'rejoin', "TWO'S ABOARD");
    return;
  }
  w.gunCd -= dt; w.missileCd -= dt;

  let t = null;
  if (w.order === 'attack') {
    t = g.target && !g.target.dead ? g.target : null;
    t ??= g.enemies.reduce((a, e) => (!a || e.pos.distanceTo(w.pos) < a.pos.distanceTo(w.pos) ? e : a), null);
  } else if (w.order === 'cover') {
    t = threat(g);
    if (t && w.target !== t) { t.foe = 'wing'; t.foeT = 8; } // drag him off the leader
  }
  w.target = t;

  if (t) {
    const to = t.pos.clone().sub(w.pos), d = to.length();
    const want = to.clone().normalize();
    if (d < 260) want.add(V().set(-w.dir.z, 0.8, w.dir.x)).normalize(); // don't ram him
    turnToward(w, want, 0.85, dt);
    const speed = d > 1500 ? 330 : Math.max(150, t.def.speed + 15);
    w.speed += (speed - w.speed) * Math.min(1, dt);
    w.pos.addScaledVector(w.dir, w.speed * dt);
  } else {
    // Combat spread: abreast and a touch ahead, where you can see him.
    const f = forwardOf(p.quat);
    const yaw = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), V().set(f.x, 0, f.z).normalize());
    const slot = V().set(34, 3, -20).applyQuaternion(yaw).add(p.pos);
    if (p.onGround) slot.y = p.pos.y + 250;
    const d = w.pos.distanceTo(slot);
    if (d > 160) {
      turnToward(w, slot.clone().sub(w.pos).normalize(), 1.4, dt);
      w.speed += (Math.min(350, Math.max(130, p.speed + d * 0.3)) - w.speed) * Math.min(1, dt * 1.5);
      w.pos.addScaledVector(w.dir, w.speed * dt);
    } else {
      w.speed = Math.max(90, p.speed);
      w.pos.addScaledVector(f, p.speed * dt).lerp(slot, Math.min(1, dt * 2));
      w.dir.lerp(f, Math.min(1, dt * 4)).normalize();
    }
  }
  w.pos.y = Math.max(w.pos.y, heightAt(w.pos.x, w.pos.z) + 90);
  if (p.onGround) return;

  // Shoot: at his target, or anything that wanders in front of him.
  const aimAt = t ?? g.enemies.find((e) => e.pos.distanceTo(w.pos) < 900 && w.dir.angleTo(e.pos.clone().sub(w.pos)) < 0.15);
  if (!aimAt) return;
  const to = aimAt.pos.clone().sub(w.pos), d = to.length(), aim = w.dir.angleTo(to);
  if (d < GUN.range && aim < 0.14 && w.gunCd <= 0) {
    w.gunCd = 0.22;
    const lead = aimAt.pos.clone().addScaledVector(aimAt.dir, aimAt.def.speed * (d / GUN.speed)).sub(w.pos).normalize();
    lead.add(V().set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.025)).normalize();
    g.shots.push({ pos: w.pos.clone().addScaledVector(w.dir, 10), vel: lead.multiplyScalar(GUN.speed), life: 1.4, hostile: false, by: 'wing', damage: GUN.damage, radius: 13 });
  }
  if (w.order !== 'form' && w.missiles > 0 && w.missileCd <= 0 && d > 600 && d < 3500 && aim < 0.35) {
    w.missiles--;
    w.missileCd = 30;
    launch(g, w.pos.clone().addScaledVector(w.dir, 12), w.dir, MISSILE, aimAt, false);
    g.missiles.at(-1).by = 'wing';
    radio(g, 'fox', 'FOX TWO');
  }
}

export function damageWingman(g, amount) {
  const w = g.wing;
  if (!wingUp(g)) return;
  w.hp -= amount;
  if (w.hp > 0) return;
  w.down = true;
  g.wrecks.push({ pos: w.pos.clone(), vel: w.dir.clone().multiplyScalar(w.speed * 0.7), def: { size: 0.72 }, age: 0, spin: V().set(2, 0.5, 3) });
  g.events.push({ type: 'explosion', pos: w.pos.clone(), big: false });
  radio(g, 'bail', "TWO'S HIT, EJECTING!");
}
