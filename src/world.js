// Three.js scene: terrain, runway, jets, effects and weather.
import * as THREE from 'three';
import { RUNWAY } from './config.js';
import { heightAt } from './terrain.js';
import { forwardOf } from './flight.js';

const mat = (color, extra = {}) => new THREE.MeshLambertMaterial({ color, flatShading: true, ...extra });
const glow = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, fog: false });

export function makeJet(color, scale = 1) {
  const g = new THREE.Group();
  const body = mat(color), dark = mat(0x222831);
  const add = (geo, m, x, y, z) => { const mesh = new THREE.Mesh(geo, m); mesh.position.set(x, y, z); g.add(mesh); return mesh; };
  const flat = (pts, m, y) => {
    const s = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z)));
    const geo = new THREE.ExtrudeGeometry(s, { depth: 0.18, bevelEnabled: false });
    geo.rotateX(Math.PI / 2);
    return add(geo, m, 0, y, 0);
  };
  add(new THREE.CylinderGeometry(0.85, 0.7, 10, 8).rotateX(Math.PI / 2), body, 0, 0, 0);
  add(new THREE.ConeGeometry(0.85, 4, 8).rotateX(-Math.PI / 2), body, 0, 0, -7);
  add(new THREE.SphereGeometry(0.7, 8, 6).scale(0.85, 0.8, 2), dark, 0, 0.65, -3.2);
  flat([[0, -3], [6.5, 2.4], [6.5, 3.4], [0, 3], [-6.5, 3.4], [-6.5, 2.4]], body, 0);
  flat([[0, 3], [3.2, 5.6], [3.2, 6.3], [0, 5.6], [-3.2, 6.3], [-3.2, 5.6]], body, 0.1);
  for (const side of [-1, 1]) {
    const fin = add(new THREE.BoxGeometry(0.15, 2.4, 1.6), body, side * 1.1, 1.4, 4.2);
    fin.rotation.z = -side * 0.3;
  }
  const burner = add(new THREE.ConeGeometry(0.55, 3.5, 8).rotateX(Math.PI / 2), glow(0xffa53a, 0.85), 0, 0, 6.6);
  g.userData.burner = burner;
  g.scale.setScalar(scale);
  return g;
}

export function createWorld(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(72, 1, 1, 60000);
  const sun = new THREE.DirectionalLight(0xffffff, 2);
  sun.position.set(0.4, 1, 0.3);
  const hemi = new THREE.HemisphereLight(0xcfe4ff, 0x40503a, 1);
  scene.add(sun, hemi);

  // Terrain
  const size = 36000, seg = 220;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg).rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, colors = [];
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), h = heightAt(x, z);
    pos.setY(i, h - 0.5);
    const patch = Math.abs(Math.sin(Math.floor(x / 420) * 12.9898 + Math.floor(z / 420) * 78.233) * 43758.5453) % 1;
    c.set(h > 520 ? 0xdfe6ea : h > 300 ? 0x7d705d : h > 60 ? 0x4f6b3a : [0x5d8143, 0x6f8f47, 0x8a8a4c][Math.floor(patch * 3)]);
    c.offsetHSL(0, 0, (patch - 0.5) * 0.05);
    colors.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  scene.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true })));

  // Runway, markings, lights and base buildings
  const slab = (w, d, color, x, y, z, m) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), m ?? mat(color));
    mesh.position.set(x, y, z);
    scene.add(mesh);
    return mesh;
  };
  slab(RUNWAY.halfWidth * 2, RUNWAY.halfLen * 2, 0x3b3e44, 0, 0.3, 0);
  const white = glow(0xe8e8e8);
  for (let z = -RUNWAY.halfLen + 120; z < RUNWAY.halfLen - 100; z += 90) slab(1.6, 40, 0, 0, 0.55, z, white);
  for (const end of [-1, 1]) for (let x = -32; x <= 32; x += 8) slab(3.5, 45, 0, x, 0.55, end * (RUNWAY.halfLen - 45), white);
  const lamp = new THREE.SphereGeometry(1.1, 6, 4), amber = glow(0xffd36b);
  for (let z = -RUNWAY.halfLen; z <= RUNWAY.halfLen; z += 100) {
    for (const s of [-1, 1]) {
      const l = new THREE.Mesh(lamp, amber);
      l.position.set(s * (RUNWAY.halfWidth + 3), 1, z);
      scene.add(l);
    }
  }
  const box = (w, h, d, color, x, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
    m.position.set(x, h / 2, z);
    scene.add(m);
  };
  for (let i = 0; i < 4; i++) box(45, 16, 55, 0x8d97a3, -150, 1250 - i * 90);
  box(10, 45, 10, 0xb8b2a5, 130, 900);
  box(20, 8, 20, 0x2f4858, 130, 900);
  const treeGeo = new THREE.ConeGeometry(9, 26, 6).translate(0, 13, 0);
  const trees = new THREE.InstancedMesh(treeGeo, mat(0x2f5130), 1400);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < 1400; i++) {
    const side = Math.random() < 0.5 ? -1 : 1;
    const x = side * (250 + Math.random() * 3500), z = (Math.random() - 0.5) * 14000;
    trees.setMatrixAt(i, m4.makeTranslation(x, heightAt(x, z), z));
  }
  scene.add(trees);

  // Landing gates on the southern approach
  const gates = new THREE.Group();
  const ring = new THREE.TorusGeometry(38, 1.6, 6, 28);
  for (let d = 500; d <= 4000; d += 500) {
    const r = new THREE.Mesh(ring, glow(0x46ffa0, 0.6));
    r.position.set(0, Math.max(12, (d + 350) * 0.09), RUNWAY.halfLen + d);
    gates.add(r);
  }
  scene.add(gates);

  // Clouds: puffs that wrap around the player
  const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false });
  const puff = new THREE.IcosahedronGeometry(1, 1);
  const clouds = [];
  for (let i = 0; i < 120; i++) {
    const cl = new THREE.Group();
    for (let j = 0; j < 5; j++) {
      const m = new THREE.Mesh(puff, cloudMat);
      m.position.set((j - 2) * 90, Math.random() * 40, Math.random() * 120 - 60);
      m.scale.set(110 + Math.random() * 80, 45 + Math.random() * 30, 100);
      cl.add(m);
    }
    cl.position.set((Math.random() - 0.5) * 24000, 1100 + Math.random() * 1500, (Math.random() - 0.5) * 24000);
    clouds.push(cl);
    scene.add(cl);
  }

  const rainGeo = new THREE.BufferGeometry();
  const drops = new Float32Array(900 * 6);
  rainGeo.setAttribute('position', new THREE.BufferAttribute(drops, 3));
  const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0xaac4de, transparent: true, opacity: 0.45 }));
  rain.frustumCulled = false;
  scene.add(rain);
  const seeds = Array.from({ length: 900 }, () => new THREE.Vector3(Math.random() * 120 - 60, Math.random() * 80 - 40, Math.random() * 120 - 60));

  const player = makeJet(0x8796a8);
  const gear = new THREE.Group();
  for (const [x, z] of [[0, -4], [-1.8, 1.5], [1.8, 1.5]]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 1.8), mat(0x999999));
    leg.position.set(x, -1.3, z);
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.35, 10).rotateZ(Math.PI / 2), mat(0x111111));
    wheel.position.set(x, -2.15, z);
    gear.add(leg, wheel);
  }
  player.add(gear);
  scene.add(player);

  // Pools keyed by the game objects they represent
  const enemyMeshes = new Map(), missileMeshes = new Map(), decoyMeshes = new Map();
  const tracerGeo = new THREE.BoxGeometry(0.5, 0.5, 16);
  const tracers = Array.from({ length: 160 }, () => { const m = new THREE.Mesh(tracerGeo, glow(0xffe066)); m.visible = false; scene.add(m); return m; });
  const missileGeo = new THREE.CylinderGeometry(0.45, 0.45, 5, 6).rotateX(Math.PI / 2);
  const flareGeo = new THREE.SphereGeometry(2, 6, 4);
  const smokeGeo = new THREE.IcosahedronGeometry(1, 0);
  const particles = [];
  const puffAt = (p, color, size, life, vel, grow) => {
    if (particles.length > 500) return;
    const m = new THREE.Mesh(smokeGeo, new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false }));
    m.position.copy(p);
    m.scale.setScalar(size);
    scene.add(m);
    particles.push({ m, life, max: life, vel, grow });
  };
  const laser = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 1, 6).rotateX(Math.PI / 2), glow(0x4dfcff, 0.85));
  scene.add(laser);

  function sync(pool, list, make, place) {
    const alive = new Set(list);
    for (const [obj, mesh] of pool) if (!alive.has(obj)) { scene.remove(mesh); pool.delete(obj); }
    for (const obj of list) {
      let mesh = pool.get(obj);
      if (!mesh) { mesh = make(obj); pool.set(obj, mesh); scene.add(mesh); }
      place(obj, mesh);
    }
  }

  let weather = null, flash = 0;
  const skyColor = new THREE.Color();
  function setWeather(w) {
    weather = w;
    skyColor.set(w.sky);
    scene.background = skyColor.clone();
    scene.fog = new THREE.Fog(w.sky, w.fog * 0.15, w.fog);
    sun.intensity = 2.2 * w.light;
    hemi.intensity = 1.4 * w.light + 0.15;
    cloudMat.color.set(w.light < 0.65 ? 0x8b93a3 : 0xffffff);
    clouds.forEach((cl, i) => (cl.visible = i < w.clouds));
    rain.visible = w.rain;
  }

  const fwd = new THREE.Vector3(), tmp = new THREE.Vector3(), offset = new THREE.Vector3();

  function update(game, view, dt) {
    if (game.weather !== weather) setWeather(game.weather);
    const p = game.plane;
    player.position.copy(p.pos);
    player.quaternion.copy(p.quat);
    player.visible = view !== 0 && game.phase !== 'failed';
    gear.visible = p.gear;
    player.userData.burner.visible = p.throttle > 0.92;
    gates.visible = game.phase === 'return' && !p.onGround;
    forwardOf(p.quat, fwd);

    sync(enemyMeshes, game.enemies, (e) => makeJet(e.def.color, e.def.size * 1.4), (e, m) => {
      m.position.copy(e.pos);
      m.lookAt(tmp.copy(e.pos).sub(e.dir));
      if (e.hp < e.def.hp * 0.5 && Math.random() < 0.3) puffAt(e.pos, 0x333333, 4, 1.2, new THREE.Vector3(), 6);
    });
    sync(missileMeshes, game.missiles, (mi) => new THREE.Mesh(missileGeo, glow(mi.hostile ? 0xff5533 : 0xf4f4f4)), (mi, m) => {
      m.position.copy(mi.pos);
      m.lookAt(tmp.copy(mi.pos).add(mi.dir));
      puffAt(mi.pos, mi.hostile ? 0xffb38a : 0xdddddd, 1.8, 0.8, new THREE.Vector3(), 4);
    });
    sync(decoyMeshes, game.decoys, () => new THREE.Mesh(flareGeo, glow(0xfff1a8)), (d, m) => {
      m.position.copy(d.pos);
      if (Math.random() < 0.5) puffAt(d.pos, 0xffffff, 1.5, 0.7, new THREE.Vector3(), 3);
    });
    tracers.forEach((t, i) => {
      const s = game.shots[i];
      t.visible = !!s;
      if (!s) return;
      t.position.copy(s.pos);
      t.lookAt(tmp.copy(s.pos).add(s.vel));
      t.material.color.set(s.hostile ? 0xff6040 : 0xffe066);
    });

    laser.visible = game.laserOn;
    if (game.laserOn) {
      const t = game.target;
      const onTarget = t && t.pos.clone().sub(p.pos).normalize().angleTo(fwd) < 0.07 && t.pos.distanceTo(p.pos) < 2200;
      const end = onTarget ? t.pos.clone() : p.pos.clone().addScaledVector(fwd, 2200);
      const start = p.pos.clone().addScaledVector(fwd, 8).add(offset.set(0, -1.6, 0).applyQuaternion(p.quat));
      laser.position.lerpVectors(start, end, 0.5);
      laser.scale.set(1, 1, start.distanceTo(end));
      laser.lookAt(end);
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const q = particles[i];
      q.life -= dt;
      if (q.life <= 0) { scene.remove(q.m); q.m.material.dispose(); particles.splice(i, 1); continue; }
      q.m.position.addScaledVector(q.vel, dt);
      q.m.scale.addScalar(q.grow * dt);
      q.m.material.opacity = q.life / q.max;
    }

    // Camera: 0 cockpit, 1 chase, 2 side
    camera.up.set(0, 1, 0);
    if (view === 0) {
      camera.position.copy(p.pos).add(offset.set(0, 1.5, -3).applyQuaternion(p.quat));
      camera.quaternion.copy(p.quat);
    } else {
      if (view === 1) {
        camera.position.copy(p.pos).add(offset.set(0, 6, 26).applyQuaternion(p.quat));
        camera.up.set(0, 1, 0).applyQuaternion(p.quat).lerp(tmp.set(0, 1, 0), 0.5).normalize();
      } else camera.position.copy(p.pos).add(offset.set(28, 5, 4).applyQuaternion(p.quat));
      camera.position.y = Math.max(camera.position.y, heightAt(camera.position.x, camera.position.z) + 2);
      camera.lookAt(tmp.copy(p.pos).addScaledVector(fwd, view === 1 ? 40 : 2));
    }
    if (weather.turb > 0.3 && !p.onGround) {
      camera.position.x += (Math.random() - 0.5) * weather.turb * 0.25;
      camera.position.y += (Math.random() - 0.5) * weather.turb * 0.25;
    }

    for (const cl of clouds) {
      for (const axis of ['x', 'z']) {
        if (cl.position[axis] - p.pos[axis] > 12000) cl.position[axis] -= 24000;
        if (p.pos[axis] - cl.position[axis] > 12000) cl.position[axis] += 24000;
      }
      cl.position.x += weather.wind * dt;
    }
    if (weather.rain) {
      const t = game.time;
      seeds.forEach((s, i) => {
        const y = ((((s.y - t * 45) % 80) + 80) % 80) - 40;
        const bx = camera.position.x + s.x, by = camera.position.y + y, bz = camera.position.z + s.z;
        const len = 1 + p.speed * 0.015;
        drops.set([bx, by, bz, bx + fwd.x * len, by + fwd.y * len + 1.4, bz + fwd.z * len], i * 6);
      });
      rainGeo.attributes.position.needsUpdate = true;
    }
    if (weather.turb > 0.6 && Math.random() < dt * 0.12) flash = 0.18;
    flash = Math.max(0, flash - dt);
    scene.background.copy(skyColor).lerp(new THREE.Color(0xffffff), flash * 3);
    renderer.render(scene, camera);
  }

  function explode(at, big) {
    const n = big ? 40 : 18;
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(20 + Math.random() * (big ? 90 : 45));
      puffAt(at, [0xff6a00, 0xffc233, 0x444444][i % 3], big ? 9 : 4, 0.8 + Math.random(), v, big ? 16 : 8);
    }
  }

  function resize(w, h) {
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  return { camera, update, explode, resize, spark: (at) => puffAt(at, 0xffd27a, 3, 0.25, new THREE.Vector3(), 12) };
}
