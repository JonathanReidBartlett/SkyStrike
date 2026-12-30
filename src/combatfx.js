// What combat looks like: hits, burning jets, fireballs, falling debris and wreck sites.
import * as THREE from 'three';
import { heightAt, getTheme } from './terrain.js';
import { DOT, RING } from './particles.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const dir = () => V().randomDirection();

/** Scorched, torn skin: a ragged black patch with a few hot edges and bare metal. */
function scarTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const blotch = (cx, cy, r, fill, points = 16) => {
    x.fillStyle = fill;
    x.beginPath();
    for (let i = 0; i < points; i++) {
      const a = (i / points) * Math.PI * 2, d = r * rnd(0.5, 1.15);
      x[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * d, cy + Math.sin(a) * d);
    }
    x.fill();
  };
  // soot smeared aft by the airflow (towards the bottom of the canvas), then the torn hole
  for (let i = 0; i < 90; i++) {
    const back = Math.random() ** 1.5, spread = 10 + back * 22;
    x.globalAlpha = 0.3 * (1 - back * 0.75);
    x.fillStyle = '#0b0807';
    x.beginPath();
    x.ellipse(64 + rnd(-spread, spread) * 0.7, 46 + back * 66 + rnd(-6, 6), rnd(3, 9), rnd(8, 18), 0, 0, 6.29);
    x.fill();
  }
  x.globalAlpha = 1;
  blotch(64, 46, 19, '#2a211b', 11);
  blotch(64, 46, 14, '#030202', 9); // the hole
  for (let i = 0; i < 26; i++) blotch(64 + rnd(-34, 34), 56 + rnd(-32, 50), rnd(0.8, 2.8), 'rgba(6,4,3,.9)', 5);
  for (let i = 0; i < 7; i++) { // petals of bent, bare metal and a few embers
    const a = rnd(0, 6.28), px = 64 + Math.cos(a) * rnd(12, 18), py = 46 + Math.sin(a) * rnd(12, 18);
    x.fillStyle = i < 4 ? 'rgba(165,162,152,.85)' : 'rgba(255,128,36,.9)';
    x.beginPath();
    x.moveTo(px, py);
    x.lineTo(px + Math.cos(a) * rnd(5, 10), py + Math.sin(a) * rnd(5, 10));
    x.lineTo(px + rnd(-4, 4), py + rnd(-4, 4));
    x.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Places on the airframe that can be holed: [x, y above, y below, z, size]
const SPOTS = [
  [3.1, 0.13, -0.13, 1.7, 2.2], [0.3, 0.8, -0.66, 2.0, 2.0], [-2.6, 0.13, -0.13, 1.1, 1.8], [-0.4, 0.68, -0.52, 4.4, 1.9],
  [4.9, 0.13, -0.13, 2.7, 1.5], [0.2, 0.86, -0.7, -0.8, 1.6], [-4.3, 0.13, -0.13, 2.4, 1.7],
];

export function createCombatFx(scene, particles) {
  const P = particles.emit;
  const emitters = [], debris = [], marks = [], trails = new WeakMap();

  const scarMat = new THREE.MeshBasicMaterial({ map: scarTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4 });
  const scarGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  /** Burn and hole the airframe until it shows the given number of wounds. */
  function scar(jet, wanted) {
    jet.userData.scars ??= 0;
    while (jet.userData.scars < Math.min(wanted, SPOTS.length)) {
      const [x, up, down, z, size] = SPOTS[jet.userData.scars++];
      for (const y of [up, down]) {
        const m = new THREE.Mesh(scarGeo, scarMat);
        m.position.set(x, y, z);
        m.rotation.y = rnd(-0.25, 0.25); // smears point aft
        m.scale.set(size * rnd(0.9, 1.2), 1, size * rnd(1.2, 1.7));
        jet.add(m);
      }
    }
  }

  // ---- building blocks ----
  const flash = (at, size, life = 0.14) => P(at, { tile: DOT, size, end: size * 1.6, life, color: 0xfff2d0, glow: 3.5, add: 1, near: 4 });
  function sparks(at, n, speed, carry) {
    for (let i = 0; i < n; i++) {
      const v = dir().multiplyScalar(rnd(0.25, 1) * speed);
      if (carry) v.add(carry);
      P(at, { tile: DOT, size: rnd(0.25, 0.7), stretch: rnd(5, 11), life: rnd(0.25, 1), vel: v, drag: 1.6, gravity: -28, color: 0xffe2a0, color2: 0xff4a08, glow: 4, glow2: 1.5, add: 1, near: 3, spin: 0 });
    }
  }
  /** A lick of flame that cools into soot. */
  const flame = (at, vel, size, life, delay = 0) => P(at, {
    vel, size: size * 0.45, end: size, life, delay, drag: 2.2, gravity: 4,
    color: 0xffa232, color2: 0x2a1c14, glow: 2.3, glow2: 1, cool: 1.8, add: 1, add2: 0, alpha: 0.95, fade: 0.8, near: 6,
  });
  const soot = (at, vel, size, end, life, color = 0x1c1a19, alpha = 0.8, delay = 0, near = 16) => P(at, {
    vel, size, end, life, delay, drag: 1.4, gravity: 2.5, color, alpha, fade: 1.3, fadeIn: 0.08, near,
  });

  // ---- debris: torn panels that tumble, some still burning ----
  const shardGeo = [0, 1, 2, 3, 4].map(() => {
    const s = new THREE.Shape(Array.from({ length: 5 }, (_, i) => new THREE.Vector2(Math.cos(i * 1.26) * rnd(0.25, 1), Math.sin(i * 1.26) * rnd(0.25, 1))));
    return new THREE.ExtrudeGeometry(s, { depth: 0.09, bevelEnabled: false });
  });
  const shardMat = [0x3b3f45, 0x17181a, 0x6d737a].map((color) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.6, side: THREE.DoubleSide }));
  function throwPiece(mesh, at, vel, opts = {}) {
    if (debris.length > 90) return;
    mesh.position.copy(at);
    scene.add(mesh);
    debris.push({ mesh, vel, age: 0, life: opts.life ?? rnd(2.5, 5), spin: opts.spin ?? dir().multiplyScalar(rnd(3, 11)), drag: opts.drag ?? 0.5, burn: opts.burn ?? 0, last: at.clone() });
  }
  function shards(at, n, speed, size, carry, burning = 0) {
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(shardGeo[i % shardGeo.length], shardMat[i % shardMat.length]);
      m.scale.setScalar(rnd(0.4, 1.1) * size);
      const v = dir().multiplyScalar(rnd(0.3, 1) * speed);
      if (carry) v.add(carry);
      throwPiece(m, at, v, { burn: i < burning ? rnd(0.7, 1.6) : 0 });
    }
  }

  /** Cannon or laser strike on an airframe or the ground. */
  function hit(at) {
    if (at.y - heightAt(at.x, at.z) < 4) { // kicked-up dirt or spray
      const sea = getTheme().water && heightAt(at.x, at.z) < 1;
      for (let i = 0; i < 3; i++) soot(at, V(rnd(-4, 4), rnd(8, 18), rnd(-4, 4)), 1.5, 7, rnd(0.6, 1.1), sea ? 0xdfeaf2 : 0x8a785c, 0.8);
      sparks(at, sea ? 0 : 3, 25);
      return;
    }
    const p = at.clone().add(dir().multiplyScalar(rnd(0.5, 3.5)));
    flash(p, rnd(4, 7), 0.09);
    sparks(p, 12, 55);
    for (let i = 0; i < 2; i++) soot(p, dir().multiplyScalar(6), 1.5, rnd(6, 9), rnd(0.7, 1.3), 0x4a4744, 0.7);
    flame(p, dir().multiplyScalar(8), 4, 0.3);
    shards(p, 2, 30, 0.45);
  }

  function airburst(at, big) {
    const s = big ? 1.8 : 1;
    flash(at, 26 * s, 0.11);
    P(at, { tile: RING, size: 6, end: 80 * s, ease: 3, life: 0.28, color: 0xffd9b0, alpha: 0.12, add: 1, spin: 0 });
    for (let i = 0; i < 16 * s; i++) {
      const d = dir();
      flame(at.clone().addScaledVector(d, rnd(0, 4) * s), d.multiplyScalar(rnd(10, 46) * s), rnd(12, 23) * s, rnd(0.6, 1.5), i > 10 ? rnd(0.04, 0.22) : 0);
    }
    for (let i = 0; i < 16 * s; i++) {
      const d = dir();
      soot(at.clone().addScaledVector(d, rnd(1, 7) * s), d.multiplyScalar(rnd(6, 26) * s), rnd(7, 12) * s, rnd(22, 36) * s, rnd(2.4, 4.8), i % 3 ? 0x1d1b1a : 0x46423d, 0.82, rnd(0.08, 0.4));
    }
    sparks(at, 36 * s, 120 * s);
    shards(at, Math.round(12 * s), 55 * s, 0.9 * s, null, 4);
  }

  const scorchMat = new THREE.MeshBasicMaterial({ map: scarMat.map, color: 0x554a3c, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6 });
  function scorch(x, z, size) {
    const geo = new THREE.PlaneGeometry(size, size, 10, 10).rotateX(-Math.PI / 2);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, heightAt(x + p.getX(i), z + p.getZ(i)) + 0.7); // drape over the terrain
    const m = new THREE.Mesh(geo, scorchMat);
    m.position.set(x, 0, z);
    scene.add(m);
    marks.push(m);
    if (marks.length > 12) { const old = marks.shift(); scene.remove(old); old.geometry.dispose(); }
  }

  function groundburst(at, big) {
    const ground = heightAt(at.x, at.z), base = V(at.x, ground + 2, at.z);
    const sea = getTheme().water && ground < 1;
    const s = big ? 1.5 : 1;
    if (sea) {
      flash(base, 25 * s);
      for (let i = 0; i < 46 * s; i++) {
        const a = rnd(0, 6.28), out = rnd(0, 18) * s;
        P(base, { vel: V(Math.cos(a) * out, rnd(15, 75) * s, Math.sin(a) * out), gravity: -42, drag: 0.5, size: rnd(3, 6), end: rnd(12, 22), life: rnd(1.1, 2.6), color: 0xe9f3fa, alpha: 0.85, fade: 1.2 });
      }
      for (let i = 0; i < 30; i++) {
        const a = (i / 30) * 6.28;
        soot(base, V(Math.cos(a) * 30 * s, 2, Math.sin(a) * 30 * s), 5, 18, rnd(2, 3.5), 0xdce8f0, 0.6);
      }
      for (let i = 0; i < 6; i++) flame(base, V(rnd(-10, 10), rnd(5, 20), rnd(-10, 10)), 11 * s, rnd(0.5, 0.9));
      return;
    }
    flash(base, 38 * s);
    for (let i = 0; i < 16 * s; i++) flame(base, V(rnd(-22, 22), rnd(4, 40), rnd(-22, 22)).multiplyScalar(s), rnd(13, 24) * s, rnd(0.6, 1.5));
    for (let i = 0; i < 26; i++) { // thrown earth
      P(base, { vel: V(rnd(-28, 28), rnd(18, 70), rnd(-28, 28)).multiplyScalar(s), gravity: -45, drag: 0.4, size: rnd(2, 5), end: rnd(7, 13), life: rnd(1, 2.4), color: 0x5c4a34, alpha: 0.95, fade: 0.9 });
    }
    for (let i = 0; i < 24; i++) { // dust ring racing outwards
      const a = (i / 24) * 6.28 + rnd(-0.1, 0.1);
      soot(base, V(Math.cos(a) * rnd(35, 55) * s, 2, Math.sin(a) * rnd(35, 55) * s), 6, rnd(18, 28) * s, rnd(1.6, 3), 0x9a8a6e, 0.6);
    }
    sparks(base, 30, 90 * s, V(0, 30, 0));
    shards(V(base.x, base.y + 3, base.z), 10, 40, 1.1, V(0, 28, 0), 3);
    scorch(at.x, at.z, 34 * s);
    if (emitters.length < 7) {
      emitters.push({ at: base, t: 0, smoke: 0, fire: 0, life: big ? 32 : 14, size: s });
    }
  }

  return {
    hit,
    scar,
    explode(at, big) {
      if (at.y - heightAt(at.x, at.z) < 9) groundburst(at, big);
      else airburst(at, big);
    },
    sparks,
    flame,
    soot,
    flash,
    throwPiece,
    shards,
    /** Puffs spaced evenly along the path something has flown, however fast it moves. */
    trail(key, at, spacing, puff) {
      let last = trails.get(key);
      if (!last) { trails.set(key, at.clone()); return; }
      const gap = last.distanceTo(at);
      if (gap > 250) { last.copy(at); return; }
      const n = Math.floor(gap / spacing);
      if (!n) return;
      const step = at.clone().sub(last).multiplyScalar(spacing / gap);
      for (let i = 0; i < n; i++) puff(last.add(step).clone());
    },
    update(dt) {
      for (let i = emitters.length - 1; i >= 0; i--) {
        const e = emitters[i];
        e.t += dt;
        if (e.t > e.life) { emitters.splice(i, 1); continue; }
        const strength = Math.min(1, (e.life - e.t) / 6);
        if ((e.smoke -= dt) <= 0) {
          e.smoke = 0.14;
          soot(V(e.at.x + rnd(-4, 4), e.at.y + 3, e.at.z + rnd(-4, 4)), V(rnd(3, 7), rnd(15, 24), rnd(-2, 2)), 7 * e.size, rnd(34, 48) * e.size, rnd(5, 8), 0x1a1817, 0.75 * strength);
        }
        if ((e.fire -= dt) <= 0) {
          e.fire = 0.05;
          flame(V(e.at.x + rnd(-6, 6) * e.size, e.at.y - 0.5, e.at.z + rnd(-6, 6) * e.size), V(rnd(-1, 1), rnd(6, 14), rnd(-1, 1)), rnd(5, 10) * e.size * strength, rnd(0.35, 0.8));
        }
      }
      for (let i = debris.length - 1; i >= 0; i--) {
        const d = debris[i];
        d.age += dt;
        d.vel.y -= 26 * dt;
        d.vel.multiplyScalar(Math.max(0, 1 - d.drag * dt));
        d.mesh.position.addScaledVector(d.vel, dt);
        d.mesh.rotation.x += d.spin.x * dt;
        d.mesh.rotation.y += d.spin.y * dt;
        d.mesh.rotation.z += d.spin.z * dt;
        if (d.burn && d.age < d.burn) {
          this.trail(d, d.mesh.position, 2.2, (p) => {
            soot(p, dir().multiplyScalar(1.5), 0.9, 4.5, 1.1, 0x2b2826, 0.65);
            flame(p, undefined, 2.4, 0.18);
          });
        }
        if (d.age > d.life || d.mesh.position.y < heightAt(d.mesh.position.x, d.mesh.position.z)) {
          scene.remove(d.mesh);
          debris.splice(i, 1);
        }
      }
    },
    clear() {
      emitters.length = 0;
      for (const d of debris) scene.remove(d.mesh);
      debris.length = 0;
      for (const m of marks) { scene.remove(m); m.geometry.dispose(); }
      marks.length = 0;
    },
  };
}
