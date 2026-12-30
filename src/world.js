// Three.js scene: terrain, runway, jets, effects and weather.
import * as THREE from 'three';
import { RUNWAY } from './config.js';
import { heightAt, getTheme } from './terrain.js';
import { createLandscape } from './landscape.js';
import { forwardOf } from './flight.js';
import { makeJet, makeTank, animateJet, bombStations, jetColor } from './jet.js';
import { createFx } from './fx.js';
import { mach } from './flight.js';
import { makeCarrier } from './carrier.js';
import { makeGroundTarget } from './targets.js';
import { fromLanding, LANDING, CARRIER } from './bases.js';
import { makeTankerModel } from './tankerModel.js';
import { wingUp } from './wingman.js';
import { createSky } from './sky.js';
import { skyFor } from './skies.js';
import { createParticles, DOT } from './particles.js';
import { createCombatFx } from './combatfx.js';
import { makeFlyingMissile, kindOf, missileGeometry, missileMaterial } from './missile.js';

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
  const landscape = createLandscape(scene);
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

  const heavens = createSky(scene);

  const rainGeo = new THREE.BufferGeometry();
  const drops = new Float32Array(900 * 6);
  rainGeo.setAttribute('position', new THREE.BufferAttribute(drops, 3));
  const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0xaac4de, transparent: true, opacity: 0.45 }));
  rain.frustumCulled = false;
  scene.add(rain);
  const seeds = Array.from({ length: 900 }, () => new THREE.Vector3(Math.random() * 120 - 60, Math.random() * 80 - 40, Math.random() * 120 - 60));

  // One model per jet type, built the first time it flies: yours, and the wingman's in a darker coat.
  const squadron = new Map();
  const jetsFor = (type) => {
    let pair = squadron.get(type);
    if (!pair) {
      const color = jetColor(type);
      pair = [makeJet(color, 1, 'player', type), makeJet(new THREE.Color(color).multiplyScalar(0.84).getHex(), 1, 'player', type)];
      for (const j of pair) { j.visible = false; scene.add(j); }
      squadron.set(type, pair);
    }
    return pair;
  };
  let [player, wingJet] = jetsFor('hornet');

  // Pools keyed by the game objects they represent
  const targetMeshes = new Map(), bombMeshes = new Map(), tankMeshes = new Map(), wreckMeshes = new Map(), enemyMeshes = new Map(), missileMeshes = new Map(), decoyMeshes = new Map();
  const tracerGeo = new THREE.BoxGeometry(0.5, 0.5, 16);
  const tracers = Array.from({ length: 160 }, () => { const m = new THREE.Mesh(tracerGeo, glow(0xffe066)); m.visible = false; scene.add(m); return m; });
  const flareGeo = new THREE.SphereGeometry(0.5, 6, 4);
  const particles = createParticles(scene);
  const combat = createCombatFx(scene, particles);
  // A plain drifting puff: steam, vapour and the player's own smoke.
  const puffAt = (p, color, size, life, vel, grow) => particles.emit(p, {
    color, size: size * 2.4, end: size * 2.4 + grow * 2 * life, ease: 1, life, vel, near: 45,
  });
  const release = new THREE.Vector3(0, -1.8, 0); // where the game lets a bomb go, under the fuselage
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
  const tankerModel = makeTankerModel();
  const probe = new THREE.Group();
  const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 3.4, 8).rotateX(Math.PI / 2), mat(0x565f6b));
  const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.45, 8).rotateX(Math.PI / 2), mat(0x20252c));
  boom.position.set(1.15, 0.65, -5.8);
  tip.position.set(1.3, 0.7, -7.5);
  boom.rotation.y = -0.09;
  probe.add(boom, tip);
  tankerModel.visible = false;
  scene.add(tankerModel, probe); // the probe is separate so you see it from the cockpit too

  const fx = createFx(scene);
  let weather = null, flash = 0, game0 = null;
  const skyColor = new THREE.Color(), white3 = new THREE.Color(0xffffff);
  function setWeather(w) {
    weather = w;
    skyColor.set(w.sky);
    scene.background = skyColor.clone();
    scene.fog = new THREE.Fog(w.sky, w.fog * 0.15, w.fog);
    hemi.intensity = 1.4 * w.light + 0.15;
    rain.visible = w.rain;
  }

  const fwd = new THREE.Vector3(), tmp = new THREE.Vector3(), offset = new THREE.Vector3();
  const rnd = (a, b) => a + Math.random() * (b - a);
  const killed = { cam: null, wreck: null };

  function update(game, view, dt) {
    if (game.weather !== weather) setWeather(game.weather);
    landscape.update(getTheme(), game, weather);
    if (game !== game0) { game0 = game; fx.reset(); particles.clear(); combat.clear(); }
    const p = game.plane;
    if (player.userData.type !== p.spec.id) {
      player.visible = wingJet.visible = false;
      [player, wingJet] = jetsFor(p.spec.id);
    }
    player.position.copy(p.pos);
    player.quaternion.copy(p.quat);
    player.visible = (view !== 0 || !!game.cam || !!game.eject) && !game.jetGone && (game.phase !== 'failed' || game.ejected);
    animateJet(player, {
      pitch: p.stick.pitch, roll: p.stick.roll, brake: p.stick.brake, throttle: p.throttle, gear: p.gearPos, speed: p.speed, tanks: p.tanks, hook: p.hook, bombs: game.weapons.includes('bomb') ? game.ammo.bomb : undefined,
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
      animateJet(wingJet, { speed: w.speed, throttle: w.target ? 1 : 0.7, roll: 0, pitch: 0, gear: 0, tanks: 0, flaps: 0 }, dt);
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
      const health = e.hp / e.def.hp;
      if (health < 1) combat.scar(m, Math.ceil((1 - health) * 6));
      if (health < 0.85) {
        m.updateMatrixWorld();
        const at = m.localToWorld(offset.set(0.8, 0.3, 4.5));
        const bad = health < 0.55, worse = health < 0.3;
        combat.trail(e, at, worse ? 1.8 : bad ? 2.2 : 3, (q) => {
          combat.soot(q, undefined, bad ? 2.2 : 1.2, worse ? 15 : bad ? 11 : 6, worse ? 3.2 : 2, worse ? 0x171514 : bad ? 0x3a3634 : 0x9a9a9c, bad ? 0.75 : 0.45);
          if (worse || (bad && Math.random() < 0.4)) combat.flame(q, undefined, worse ? 5 : 3, 0.22);
        });
        // fire licking out of the holes, whatever the speed
        if (worse || (bad && Math.random() < 0.3)) combat.flame(at, offset.set(0, 2, 0), rnd(2.5, 5) * e.def.size, rnd(0.12, 0.3));
        if (worse && Math.random() < dt * 5) combat.sparks(at, 4, 30);
      }
    });
    sync(wreckMeshes, game.wrecks, (w) => {
      const m = makeJet(new THREE.Color(w.def.color).multiplyScalar(0.6).getHex(), w.def.size * 1.4);
      animateJet(m, { gear: 0, throttle: 0, roll: 0, pitch: 0, flaps: 0, tanks: 0 }, 1);
      m.userData.wing.visible = false; // one wing is blown off
      for (const f of m.userData.surfaces.flames) f.visible = false;
      for (const g of m.userData.surfaces.glows) g.visible = false;
      combat.scar(m, 7);
      return m;
    }, (w, m) => {
      m.position.copy(w.pos);
      // nose follows the fall while it rolls, yaws and shudders out of control
      m.lookAt(tmp.copy(w.pos).sub(w.vel));
      m.rotateY(w.spin.y * 0.35 * w.age);
      m.rotateZ(w.spin.z * 0.75 * w.age);
      m.rotateX(Math.sin(w.age * 3.1 + w.spin.x) * 0.22 * Math.min(1, w.age));
      m.updateMatrixWorld();
      if (!m.userData.broken) {
        m.userData.broken = true;
        const piece = new THREE.Group(), half = m.userData.wing.clone();
        half.visible = true;
        half.position.set(-3.8, 0, -1.2);
        piece.add(half);
        piece.quaternion.copy(m.quaternion);
        piece.scale.copy(m.scale);
        // the torn wing flutters down more slowly than the rest
        combat.throwPiece(piece, m.localToWorld(new THREE.Vector3(3.8, 0, 1.2)),
          w.vel.clone().multiplyScalar(0.55).add(new THREE.Vector3().randomDirection().multiplyScalar(22)),
          { life: 9, drag: 1.2, spin: new THREE.Vector3(1.6, 2.4, 3.8), burn: 2.5 });
      }
      const k = w.def.size;
      combat.trail(w, m.localToWorld(offset.set(0.4, 0.2, 3.5)), 3.2 * k, (q) => {
        combat.soot(q, new THREE.Vector3().randomDirection().multiplyScalar(3), 5 * k, rnd(17, 25) * k, rnd(3, 4.6), 0x171514, 0.82);
        combat.flame(q, new THREE.Vector3().randomDirection().multiplyScalar(5), rnd(4, 8) * k, rnd(0.16, 0.4));
      });
      for (const [x, z] of [[0.4, 3.5], [1.8, 0.8]]) { // the airframe is alight
        combat.flame(m.localToWorld(offset.set(x, 0.2, z)), new THREE.Vector3(0, 7, 0), rnd(4, 8) * k, rnd(0.18, 0.5));
      }
      if (Math.random() < dt * 4) combat.sparks(m.position, 8, 35);
      if (Math.random() < dt * 1.4) combat.shards(m.position, 2, 20, 0.6, w.vel);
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
      if (t.dead && Math.random() < 0.12) {
        puffAt(tmp.set(t.pos.x, t.pos.y + 4, t.pos.z), 0x1d1d1d, 7, 4, new THREE.Vector3(3, 14, 0), 5);
        combat.flame(tmp.set(t.pos.x + rnd(-5, 5), t.pos.y + 3, t.pos.z + rnd(-5, 5)), new THREE.Vector3(0, 9, 0), rnd(5, 9), rnd(0.4, 0.8));
      }
    });
    sync(bombMeshes, game.bombs, (b) => {
      const m = new THREE.Mesh(missileGeometry('bomb'), missileMaterial());
      m.scale.setScalar(1.4);
      // It is seen leaving the rack it hung on, then settles onto the path the game computes.
      m.userData.from = new THREE.Vector3(...bombStations(player.userData.type)[b.station]).sub(release).applyQuaternion(player.quaternion);
      return m;
    }, (b, m) => {
      m.position.copy(b.pos).addScaledVector(m.userData.from, Math.max(0, 1 - b.age));
      m.lookAt(tmp.copy(m.position).sub(b.dir)); // nose first
      m.rotateZ(b.age * 2); // canted fins give it a slow spin
    });
    // A damaged jet trails smoke
    if ((p.fail.engine || p.hp < 45) && !p.onGround && !game.eject && Math.random() < 0.5) {
      puffAt(tmp.set(1.1, -0.2, 9).applyQuaternion(p.quat).add(p.pos), p.fail.engine ? 0x222222 : 0x777777, 1.4, 1.2, new THREE.Vector3(), 4);
    }
    if (p.fail.leak && !p.onGround && !game.eject && Math.random() < 0.6) {
      puffAt(tmp.set(-2, -0.4, 4).applyQuaternion(p.quat).add(p.pos), 0xcfe6ff, 0.6, 0.7, new THREE.Vector3(), 2);
    }
    sync(missileMeshes, game.missiles, (mi) => makeFlyingMissile(kindOf(mi.stats, mi.hostile)), (mi, m) => {
      m.position.copy(mi.pos);
      m.lookAt(tmp.copy(mi.pos).sub(mi.dir));
      const fire = m.userData.fire, burn = 0.85 + Math.random() * 0.35;
      fire.scale.set(burn, burn, burn * (0.9 + Math.random() * 0.3));
      const tail = tmp.copy(mi.pos).addScaledVector(mi.dir, -m.userData.tail);
      // motor glare, then grey smoke that hangs in the air behind
      particles.emit(tail, { tile: DOT, size: 2.2 * burn, life: 0.03, color: mi.hostile ? 0xff7a3a : 0xffc070, glow: 1.3, add: 1, fade: 0, near: 2 });
      const small = !!mi.stats.count;
      combat.trail(mi, tail, small ? 8 : 4, (q) => particles.emit(q, {
        vel: offset.randomDirection().multiplyScalar(1.6), drag: 0.8, size: 0.7, end: small ? 4.5 : rnd(6, 9), life: small ? 1.3 : rnd(2.2, 3.2),
        color: mi.hostile ? 0xcbb3a4 : 0xd7dade, alpha: 0.72, fade: 1.2, near: 13,
      }));
    });
    sync(decoyMeshes, game.decoys, () => new THREE.Mesh(flareGeo, glow(0xfff6d0)), (d, m) => {
      m.position.copy(d.pos);
      particles.emit(d.pos, { tile: DOT, size: rnd(5, 9), life: 0.04, color: 0xffd9a0, glow: 3, add: 1, fade: 0, near: 2 });
      combat.trail(d, d.pos, 2.5, (q) => particles.emit(q, { size: 1, end: 6, life: 2, color: 0xe4e6ea, alpha: 0.55, vel: offset.randomDirection().multiplyScalar(2) }));
      if (Math.random() < dt * 12) combat.sparks(d.pos, 2, 18);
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

    combat.update(dt);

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
        const d = c.m.dir, side = offset.set(d.z, 0, -d.x).normalize();
        // close alongside, easing out, with the target ahead in frame
        camera.position.copy(c.m.pos).addScaledVector(d, -2.8).addScaledVector(side, 5.2 + c.t * 1.2);
        camera.position.y += 1.3 + c.t * 0.5;
        camera.lookAt(tmp.copy(c.m.pos).addScaledVector(d, 1.6).add(offset.set(0, -0.9, 0)));
      } else {
        if (killed.cam !== c) Object.assign(killed, { cam: c, wreck: game.wrecks.find((w) => w.age < 0.5 && w.pos.distanceTo(c.at) < 250) });
        const focus = tmp.copy(killed.wreck?.pos ?? c.at);
        const a = 0.8 + c.hit * 0.55;
        camera.position.copy(c.at).lerp(focus, 0.7).add(offset.set(Math.sin(a) * 44, 13, Math.cos(a) * 44));
        camera.lookAt(focus.lerp(c.at, Math.max(0, 0.55 - c.hit * 0.7)));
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
    // sky, sun or moon and clouds; inside a cloud everything closes in
    const air = heavens.update(skyFor(game.round), weather, camera, p.pos, game.time, flash, dt);
    sun.position.copy(heavens.light.dir);
    sun.color.copy(heavens.light.color);
    sun.intensity = 2.2 * weather.light * heavens.light.strength;
    rain.visible = weather.rain && !air.above; // no rain on top of the clouds
    scene.fog.color.copy(air.horizon).lerp(air.murk, air.inCloud).lerp(white3, flash * 3);
    scene.fog.near = THREE.MathUtils.lerp(weather.fog * 0.15, 5, air.inCloud);
    scene.fog.far = THREE.MathUtils.lerp(weather.fog + air.above * 14000, 420, air.inCloud);
    particles.update(dt, camera, THREE.MathUtils.clamp(0.12 + weather.light * 0.9, 0.25, 1.02), scene.fog);
    renderer.render(scene, camera);
  }

  function resize(w, h) {
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  return { renderer, camera, update, explode: combat.explode, resize, spark: combat.hit };
}
