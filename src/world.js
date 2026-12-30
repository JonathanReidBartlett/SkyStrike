// Three.js scene: terrain, runway, jets, effects and weather.
import * as THREE from 'three';
import { RUNWAY } from './config.js';
import { heightAt, getTheme, padKey } from './terrain.js';
import { forwardOf } from './flight.js';
import { makeJet, makeTank, animateJet } from './jet.js';
import { createFx } from './fx.js';
import { mach } from './flight.js';
import { makeCarrier } from './carrier.js';
import { makeGroundTarget } from './targets.js';
import { fromLanding, LANDING, CARRIER } from './bases.js';
import { makeTankerModel } from './tankerModel.js';
import { wingUp } from './wingman.js';

const mat = (color, extra = {}) => new THREE.MeshLambertMaterial({ color, flatShading: true, ...extra });
const glow = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, fog: false });

export function createWorld(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(72, 1, 1, 60000);
  const sun = new THREE.DirectionalLight(0xffffff, 2);
  sun.position.set(0.4, 1, 0.3);
  const hemi = new THREE.HemisphereLight(0xcfe4ff, 0x40503a, 1);
  scene.add(sun, hemi);

  // Runway, markings, lights and base buildings
  const slab = (w, d, color, x, y, z, m) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), m ?? mat(color));
    mesh.position.set(x, y, z);
    scene.add(mesh);
    return mesh;
  };
  slab(RUNWAY.halfWidth * 2, RUNWAY.halfLen * 2, 0x4d525b, 0, 0.3, 0);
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
  // Terrain and scenery are rebuilt whenever the round's theme changes.
  let land = null, landTheme = null;
  function buildLandscape(theme) {
    const key = theme.label + padKey();
    if (key === landTheme) return;
    landTheme = key;
    if (land) {
      scene.remove(land);
      land.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    }
    land = new THREE.Group();
    const size = 36000, seg = 220;
    const geo = new THREE.PlaneGeometry(size, size, seg, seg).rotateX(-Math.PI / 2);
    const pos = geo.attributes.position, colors = [], col = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i), h = heightAt(x, z);
      pos.setY(i, h - 0.5);
      const patch = Math.abs(Math.sin(Math.floor(x / 420) * 12.9898 + Math.floor(z / 420) * 78.233) * 43758.5453) % 1;
      const band = theme.bands.find(([min]) => h > min);
      col.set(band ? band[1] : theme.ground[Math.floor(patch * 3)]);
      // the airbase sits on its own patch of land in the sea
      if (theme.water && Math.abs(x) < 700 && Math.abs(z) < 2600) col.set(Math.abs(x) < 450 && Math.abs(z) < 2300 ? 0x55813f : 0xd9c98f);
      col.offsetHSL(0, 0, (patch - 0.5) * (theme.water && h <= 0 ? 0.015 : 0.06));
      colors.push(col.r, col.g, col.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    land.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true })));
    scatter(theme, land);
    scene.add(land);
  }

  function scatter(theme, group) {
    const spots = [];
    for (let tries = 0; spots.length < 1600 && tries < 9000; tries++) {
      const side = Math.random() < 0.5 ? -1 : 1;
      const x = side * (260 + Math.random() ** 1.5 * 4500), z = (Math.random() - 0.5) * 15000;
      const h = heightAt(x, z);
      if (theme.water && h < 2 && !(Math.abs(x) < 450 && Math.abs(z) < 2300)) continue;
      if (h > 480) continue;
      if (game0?.ground.some((t) => Math.hypot(t.pos.x - x, t.pos.z - z) < 90)) continue;
      spots.push([x, h, z]);
    }
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), tint = new THREE.Color();
    const place = (geometry, palette, size, extra = {}) => {
      const inst = new THREE.InstancedMesh(geometry, mat(0xffffff, extra), spots.length);
      spots.forEach(([x, y, z], i) => {
        const [sx, sy, sz] = size(i);
        inst.setMatrixAt(i, m4.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz)));
        inst.setColorAt(i, tint.set(palette[i % palette.length]));
      });
      group.add(inst);
    };
    const r = (i, a, b) => a + ((Math.sin(i * 91.7) * 9973) % 1 + 1) % 1 * (b - a);
    const cone = () => new THREE.ConeGeometry(1, 1, 6).translate(0, 0.5, 0);
    const trunk = () => new THREE.CylinderGeometry(1, 1, 1, 5).translate(0, 0.5, 0);
    if (theme.props === 'pines') place(cone(), [0x2f5130, 0x3a5f34, 0x264526], (i) => [9, r(i, 18, 34), 9]);
    if (theme.props === 'snowpines') place(cone(), [0x2d4a45, 0xdfe9ee, 0x3f5c58], (i) => [9, r(i, 16, 32), 9]);
    if (theme.props === 'autumn') place(new THREE.IcosahedronGeometry(1, 0).translate(0, 0.8, 0), [0xc4561f, 0xd99a1e, 0x9c2f1d, 0x6b7a2a], (i) => [r(i, 8, 16), r(i, 10, 18), r(i, 8, 16)]);
    if (theme.props === 'cacti') place(trunk(), [0x4c7a3d, 0x5d8a45], (i) => [r(i, 1.5, 3), r(i, 8, 24), r(i, 1.5, 3)]);
    if (theme.props === 'rocks') place(new THREE.DodecahedronGeometry(1), [0x6b4a3a, 0x3b3230, 0x8a5a40], (i) => [r(i, 6, 34), r(i, 4, 24), r(i, 6, 34)]);
    if (theme.props === 'palms') {
      place(trunk(), [0x8a6a45], (i) => [1.2, r(i, 14, 24), 1.2]);
      place(new THREE.OctahedronGeometry(1), [0x2f8a3e, 0x3c9c46], (i) => [11, 2.5, 11]);
      // lift the fronds to the top of each trunk
      const fronds = group.children.at(-1);
      spots.forEach(([x, y, z], i) => fronds.setMatrixAt(i, m4.compose(new THREE.Vector3(x, y + r(i, 14, 24), z), q, new THREE.Vector3(11, 2.5, 11))));
    }
    if (theme.props === 'city') {
      place(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), [0x8b96a8, 0xb8aa98, 0x5f7690, 0xd4d7dc, 0x7a6a66],
        (i) => [r(i, 30, 75), r(i, 20, 60) + (i % 13 === 0 ? 160 : 0), r(i, 30, 75)]);
      const lights = new THREE.BufferGeometry().setFromPoints(spots.flatMap(([x, y, z], i) =>
        [0, 1, 2].map((k) => new THREE.Vector3(x + r(i + k, -60, 60), y + r(i * 3 + k, 3, 40), z + r(i * 7 + k, -60, 60)))));
      group.add(new THREE.Points(lights, new THREE.PointsMaterial({ color: 0xffd98a, size: 7 })));
    }
  }

  // Landing gates on the southern approach
  const gates = new THREE.Group();
  const ring = new THREE.TorusGeometry(38, 1.6, 6, 28);
  for (let d = 500; d <= 4000; d += 500) {
    const r = new THREE.Mesh(ring, glow(0x46ffa0, 0.6));
    r.position.set(0, Math.max(12, (d + 350) * 0.09), RUNWAY.halfLen + d);
    gates.add(r);
  }
  scene.add(gates);
  // Carrier approach: gates down the glideslope of the angled deck
  const seaGates = new THREE.Group();
  for (let d = 400; d <= 3600; d += 400) {
    const r = new THREE.Mesh(ring, glow(0x46ffa0, 0.5)), at = fromLanding(LANDING.aim - d);
    r.position.set(at.x, CARRIER.deck + 3.3 + d * LANDING.slope, at.z);
    r.rotation.y = CARRIER.angle;
    r.scale.setScalar(Math.min(1, 0.45 + d / 4000));
    seaGates.add(r);
  }
  scene.add(seaGates);
  let carrier = null;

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

  const player = makeJet(0x8d9cad, 1, 'player');
  scene.add(player);

  // Pools keyed by the game objects they represent
  const targetMeshes = new Map(), bombMeshes = new Map(), tankMeshes = new Map(), wreckMeshes = new Map(), enemyMeshes = new Map(), missileMeshes = new Map(), decoyMeshes = new Map();
  const tracerGeo = new THREE.BoxGeometry(0.5, 0.5, 16);
  const tracers = Array.from({ length: 160 }, () => { const m = new THREE.Mesh(tracerGeo, glow(0xffe066)); m.visible = false; scene.add(m); return m; });
  const missileGeo = new THREE.CylinderGeometry(0.28, 0.28, 4.6, 8).rotateX(Math.PI / 2);
  const noseGeo = new THREE.ConeGeometry(0.28, 0.9, 8).rotateX(Math.PI / 2).translate(0, 0, 2.75);
  const finGeo = new THREE.BoxGeometry(1.5, 0.06, 0.6);
  const flameGeo = new THREE.ConeGeometry(0.24, 2.2, 8).rotateX(-Math.PI / 2).translate(0, 0, -3.4);
  // +Z points along the direction of flight, which is what lookAt() aims.
  const makeMissile = (hostile) => {
    const g = new THREE.Group(), skin = glow(hostile ? 0xff5533 : 0xd9dee6), dark = glow(0x39414d);
    g.add(new THREE.Mesh(missileGeo, skin), new THREE.Mesh(noseGeo, dark), new THREE.Mesh(flameGeo, glow(0xffb040)));
    for (const z of [-1.9, 0.9]) for (const r of [Math.PI / 4, -Math.PI / 4]) {
      const f = new THREE.Mesh(finGeo, dark);
      f.position.z = z;
      f.rotation.z = r;
      g.add(f);
    }
    return g;
  };
  const flareGeo = new THREE.SphereGeometry(2, 6, 4);
  // Soft round sprite for smoke, fire and sparks
  const blob = document.createElement('canvas');
  blob.width = blob.height = 64;
  const bc = blob.getContext('2d'), grad = bc.createRadialGradient(32, 32, 2, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.55, 'rgba(255,255,255,.6)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  bc.fillStyle = grad;
  bc.fillRect(0, 0, 64, 64);
  const soft = new THREE.CanvasTexture(blob);
  const particles = [];
  const puffAt = (p, color, size, life, vel, grow) => {
    if (particles.length > 800) return;
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: soft, color, transparent: true, depthWrite: false }));
    m.position.copy(p);
    m.scale.setScalar(size * 2.4);
    scene.add(m);
    particles.push({ m, life, max: life, vel, grow });
  };
  const bombGeo = new THREE.CylinderGeometry(0.35, 0.2, 2.6, 8).rotateX(Math.PI / 2);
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

  // Wingman, tanker and the player's refuelling probe
  const wingJet = makeJet(0x77889c, 1, 'player');
  const tankerModel = makeTankerModel();
  const probe = new THREE.Group();
  const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 3.4, 8).rotateX(Math.PI / 2), mat(0x565f6b));
  const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.45, 8).rotateX(Math.PI / 2), mat(0x20252c));
  boom.position.set(1.15, 0.65, -5.8);
  tip.position.set(1.3, 0.7, -7.5);
  boom.rotation.y = -0.09;
  probe.add(boom, tip);
  wingJet.visible = tankerModel.visible = false;
  scene.add(wingJet, tankerModel, probe); // the probe is separate so you see it from the cockpit too

  const fx = createFx(scene);
  let weather = null, flash = 0, game0 = null;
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
    buildLandscape(getTheme());
    if (game !== game0) { game0 = game; fx.reset(); }
    const p = game.plane;
    player.position.copy(p.pos);
    player.quaternion.copy(p.quat);
    player.visible = (view !== 0 || !!game.cam || !!game.eject) && !game.jetGone && (game.phase !== 'failed' || game.ejected);
    animateJet(player, {
      pitch: p.stick.pitch, roll: p.stick.roll, brake: p.stick.brake, throttle: p.throttle, gear: p.gearPos, tanks: p.tanks, hook: p.hook,
      flaps: p.gearPos > 0.5 && p.speed < 160 ? 1 : p.speed < 95 ? 0.6 : 0,
    }, dt);
    const homing = game.phase === 'return' && !p.onGround;
    gates.visible = homing && game.round.to === 'land';
    seaGates.visible = homing && game.round.to === 'carrier';
    if (game.atSea && !carrier) { carrier = makeCarrier(); scene.add(carrier.ship); }
    if (carrier) {
      carrier.ship.visible = game.atSea;
      if (game.atSea) carrier.update(game, dt);
    }
    if (p.cat === 'stroke' || (p.cat && Math.random() < 0.15)) { // catapult steam
      puffAt(tmp.copy(p.pos).add(offset.set((Math.random() - 0.5) * 3, -2.6, 4)), 0xf2f6fa, 2.5, 1.4, new THREE.Vector3(0, 3, 0), 4);
    }
    forwardOf(p.quat, fwd);
    probe.visible = !!p.probe && !game.eject && !game.cam;
    probe.position.copy(p.pos);
    probe.quaternion.copy(p.quat);
    wingJet.visible = wingUp(game);
    if (wingJet.visible) {
      const w = game.wing;
      wingJet.position.copy(w.pos);
      wingJet.lookAt(tmp.copy(w.pos).sub(w.dir));
      animateJet(wingJet, { throttle: w.target ? 1 : 0.7, roll: 0, pitch: 0, gear: 0, tanks: 0, flaps: 0 }, dt);
      if (w.hp < 80 && Math.random() < 0.4) puffAt(w.pos, 0x444444, 2, 1, new THREE.Vector3(), 4);
    }
    tankerModel.visible = !!game.tanker;
    if (game.tanker) {
      tankerModel.position.copy(game.tanker.pos);
      tankerModel.quaternion.copy(game.tanker.quat);
      for (const pr of tankerModel.userData.props) pr.rotation.z += dt * 40;
    }
    fx.update(game, view, dt);
    if (game.dying && Math.random() < 0.8) {
      puffAt(p.pos, 0x222222, 3, 1.6, new THREE.Vector3(), 6);
      puffAt(p.pos, 0xff7a18, 2.5, 0.3, new THREE.Vector3(), 4);
    }

    sync(enemyMeshes, game.enemies, (e) => makeJet(e.def.color, e.def.size * 1.4), (e, m) => {
      m.position.copy(e.pos);
      m.lookAt(tmp.copy(e.pos).sub(e.dir));
      animateJet(m, { throttle: 0.95, roll: e.evade > 0 ? Math.sin(game.time * 3 + e.id) : 0, pitch: e.dir.y }, dt);
      if (e.hp < e.def.hp * 0.5 && Math.random() < 0.3) puffAt(e.pos, 0x333333, 4, 1.2, new THREE.Vector3(), 6);
    });
    sync(wreckMeshes, game.wrecks, (w) => {
      const m = makeJet(0x2a2623, w.def.size * 1.4);
      m.userData.wing.visible = false; // one wing is blown off
      for (const f of m.userData.surfaces.flames) f.visible = false;
      return m;
    }, (w, m) => {
      m.position.copy(w.pos);
      m.rotation.set(w.spin.x * w.age, w.spin.y * w.age, w.spin.z * w.age);
      if (Math.random() < 0.8) puffAt(w.pos, 0x262626, 5 * w.def.size, 2.6, new THREE.Vector3(0, 6, 0), 7);
      if (Math.random() < 0.6) puffAt(w.pos, 0xff7a18, 3.5 * w.def.size, 0.35, new THREE.Vector3(), 4);
    });
    sync(tankMeshes, game.dropped, () => makeTank(), (t, m) => {
      m.position.copy(t.pos);
      m.quaternion.copy(t.quat);
      m.rotateX(-t.age * 2.5); // tumble away
    });
    sync(targetMeshes, game.ground, (t) => makeGroundTarget(t.type), (t, m) => {
      m.position.set(t.pos.x, t.pos.y, t.pos.z);
      m.userData.alive.visible = !t.dead;
      m.userData.wreck.visible = t.dead;
      if (m.userData.spin && !t.dead) m.userData.spin.rotation.y += dt * 1.5;
      if (t.dead && Math.random() < 0.12) puffAt(tmp.set(t.pos.x, t.pos.y + 4, t.pos.z), 0x1d1d1d, 7, 4, new THREE.Vector3(3, 14, 0), 5);
    });
    sync(bombMeshes, game.bombs, () => new THREE.Mesh(bombGeo, glow(0x3d4a35)), (b, m) => {
      m.position.copy(b.pos);
      m.lookAt(tmp.copy(b.pos).add(b.dir));
    });
    // A damaged jet trails smoke
    if ((p.fail.engine || p.hp < 45) && !p.onGround && !game.eject && Math.random() < 0.5) {
      puffAt(tmp.set(1.1, -0.2, 9).applyQuaternion(p.quat).add(p.pos), p.fail.engine ? 0x222222 : 0x777777, 1.4, 1.2, new THREE.Vector3(), 4);
    }
    if (p.fail.leak && !p.onGround && !game.eject && Math.random() < 0.6) {
      puffAt(tmp.set(-2, -0.4, 4).applyQuaternion(p.quat).add(p.pos), 0xcfe6ff, 0.6, 0.7, new THREE.Vector3(), 2);
    }
    sync(missileMeshes, game.missiles, (mi) => makeMissile(mi.hostile), (mi, m) => {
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
      q.m.scale.addScalar(q.grow * 2 * dt);
      q.m.material.opacity = (q.life / q.max) * Math.min(1, q.m.position.distanceTo(camera.position) / 90);
    }

    // Camera: 0 cockpit, 1 chase, 2 side
    camera.up.set(0, 1, 0);
    // Speed widens the view a little.
    const fov = 72 + THREE.MathUtils.clamp((p.speed - 210) / 120, 0, 1) * 10;
    if (Math.abs(camera.fov - fov) > 0.1) { camera.fov = fov; camera.updateProjectionMatrix(); }
    if (game.eject) {
      camera.position.copy(game.eject.pos).add(offset.set(16, 5, 20));
      camera.lookAt(tmp.copy(game.eject.pos).add(offset.set(0, game.eject.t > 1 ? 3 : 0, 0)));
    } else if (game.cam) {
      const c = game.cam;
      if (c.hit === null) {
        camera.position.copy(c.m.pos).addScaledVector(c.m.dir, -17).add(offset.set(c.m.dir.z * 5, 3, -c.m.dir.x * 5));
        camera.lookAt(tmp.copy(c.m.pos).lerp(c.at, 0.65));
      } else {
        const a = 0.8 + c.hit * 0.7;
        camera.position.copy(c.at).add(offset.set(Math.sin(a) * 75, 22, Math.cos(a) * 75));
        camera.lookAt(c.at);
      }
    } else if (view === 0) {
      camera.position.copy(p.pos).add(offset.set(0, 1.5, -3).applyQuaternion(p.quat));
      camera.quaternion.copy(p.quat);
    } else {
      const onDeck = p.surface === 'carrier' && p.onGround;
      if (onDeck) { // stand clear of the island and look over the blast deflector
        camera.position.copy(p.pos).add(offset.set(view === 1 ? -11 : -27, view === 1 ? 11 : 6, view === 1 ? 25 : 6).applyQuaternion(p.quat));
      } else if (view === 1) {
        // With the wheels out the camera drops level with the jet so the gear is in plain view.
        camera.position.copy(p.pos).add(offset.set(7 * p.gearPos, 6 - 5.4 * p.gearPos, 26 - 3 * p.gearPos).applyQuaternion(p.quat));
        camera.up.set(0, 1, 0).applyQuaternion(p.quat).lerp(tmp.set(0, 1, 0), 0.5).normalize();
      } else camera.position.copy(p.pos).add(offset.set(28, 5, 4).applyQuaternion(p.quat));
      camera.position.y = Math.max(camera.position.y, heightAt(camera.position.x, camera.position.z) + 2);
      camera.lookAt(tmp.copy(p.pos).addScaledVector(fwd, view !== 1 ? 2 : p.surface === 'carrier' && p.onGround ? 14 : 40));
    }
    if (weather.turb > 0.3 && !p.onGround) {
      camera.position.x += (Math.random() - 0.5) * weather.turb * 0.25;
      camera.position.y += (Math.random() - 0.5) * weather.turb * 0.25;
    }

    const m = mach(p);
    const shake = p.onGround ? 0 : m > 0.92 && m < 1.08 ? 0.22 : p.throttle > 0.92 ? 0.05 : 0;
    if (shake && !game.cam && !game.eject) {
      camera.position.x += (Math.random() - 0.5) * shake;
      camera.position.y += (Math.random() - 0.5) * shake;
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
