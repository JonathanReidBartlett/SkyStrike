// The ship: hull, angled landing deck, four wires, catapult, jet blast deflector, island, lights and wake.
import * as THREE from 'three';
import { CARRIER, LANDING, CATAPULT, ISLAND, fromLanding, deckY, deckMotion } from './bases.js';
import { makeJet } from './jet.js';

export function makeCarrier() {
  const ship = new THREE.Group();
  ship.position.set(CARRIER.x, 0, CARRIER.z);
  const solid = (color) => new THREE.MeshLambertMaterial({ color, flatShading: true });
  const lit = (color) => new THREE.MeshBasicMaterial({ color, fog: false });
  const add = (geo, mat, x = 0, y = 0, z = 0, ry = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    ship.add(m);
    return m;
  };
  // local coordinates from world ones
  const at = (s, off = 0) => { const p = fromLanding(s, off); return [p.x - CARRIER.x, p.z - CARRIER.z]; };
  const slab = (pts, top, bottom, color) => {
    const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z)));
    const geo = new THREE.ExtrudeGeometry(shape, { depth: top - bottom, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, top, 0);
    return add(geo, solid(color));
  };
  const H = CARRIER.deck, L = CARRIER.halfLen, W = CARRIER.halfWidth;
  slab([[-W, L], [-W, -60], [-24, -L], [24, -L], [W, -110], [W, L]], H, H - 4, 0x3b4046); // flight deck
  slab([[-26, L - 6], [-26, -100], [-6, -L - 14], [6, -L - 14], [26, -100], [26, L - 6]], H - 4, 0, 0x6d757f); // hull
  slab([[-27, L - 6], [-27, -100], [-7, -L - 13], [7, -L - 13], [27, -100], [27, L - 6]], 3, 0, 0x5a2f2a); // boot topping

  // paint: flat strips just above the deck
  const strip = (x, z, w, len, color, ry = 0) => add(new THREE.PlaneGeometry(w, len).rotateX(-Math.PI / 2), lit(color), x, H + 0.12, z, ry);
  for (let s = 5; s < LANDING.length; s += 14) strip(...at(s), 1.1, 8, 0xe8d24a, CARRIER.angle);
  for (const off of [-LANDING.halfWidth, LANDING.halfWidth]) strip(...at(LANDING.length / 2, off), 0.9, LANDING.length, 0xdddddd, CARRIER.angle);
  for (let x = -16; x <= 16; x += 4) strip(...at(4, x), 1.6, 8, 0xeeeeee, CARRIER.angle);
  for (const s of LANDING.wires) {
    const wire = add(new THREE.CylinderGeometry(0.16, 0.16, LANDING.halfWidth * 2, 6).rotateZ(Math.PI / 2), lit(0xd9dde2), ...[at(s)[0], H + 0.35, at(s)[1]]);
    wire.rotation.y = CARRIER.angle;
  }
  const cx = CATAPULT.x - CARRIER.x, cz = CATAPULT.z - CARRIER.z;
  for (const x of [cx, cx - 30]) strip(x, (cz - L) / 2, 0.8, cz + L, 0x9aa3ad);
  const jbd = add(new THREE.BoxGeometry(12, 6, 0.6).translate(0, 3, 0), solid(0x2c3036), cx, H, cz + 16);

  // island
  const ix = (ISLAND.x0 + ISLAND.x1) / 2 - CARRIER.x, iz = (ISLAND.z0 + ISLAND.z1) / 2 - CARRIER.z;
  add(new THREE.BoxGeometry(11, 18, 46), solid(0x8d96a1), ix, H + 9, iz);
  add(new THREE.BoxGeometry(13, 6, 22), solid(0x99a2ad), ix, H + 21, iz - 4);
  add(new THREE.BoxGeometry(13.2, 1.6, 22.2), lit(0x6fd0e8), ix, H + 21.6, iz - 4);
  add(new THREE.CylinderGeometry(0.6, 1.4, 14, 6), solid(0x777f88), ix, H + 31, iz + 6);
  add(new THREE.BoxGeometry(9, 1, 3), solid(0x555b63), ix, H + 36, iz + 6);

  // optical landing system on the port side: green datum bar with the amber ball
  const [mx, mz] = at(LANDING.aim, -LANDING.halfWidth - 6);
  add(new THREE.BoxGeometry(6, 0.7, 0.7), lit(0x3dff74), mx, H + 3, mz, CARRIER.angle);
  const ball = add(new THREE.SphereGeometry(0.9, 8, 6), lit(0xffb020), mx, H + 3, mz);

  // deck edge lights, landing lights and the vertical drop lights on the stern
  const pts = [];
  for (let z = -L + 10; z <= L; z += 16) pts.push([-W, H + 0.6, z], [W, H + 0.6, z]);
  for (let s = 8; s < LANDING.length; s += 16) pts.push([at(s)[0], H + 0.6, at(s)[1]]);
  for (let y = 4; y < H; y += 3) pts.push([0, y, L - 5]);
  ship.add(new THREE.Points(new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(...p))),
    new THREE.PointsMaterial({ color: 0xfff2c0, size: 2.4, sizeAttenuation: true, fog: false })));

  // parked jets
  for (const [x, z, ry] of [[31, 80, 2.2], [31, 100, 2.2], [31, 120, 2.2], [33, -48, 2.6]]) {
    const j = makeJet(0x8d9cad, 1, 'enemy');
    j.position.set(x, H + 3.3, z);
    j.rotation.y = ry;
    j.userData.surfaces.flames.forEach((f) => (f.visible = false));
    for (const leg of j.userData.legs) { leg.leg.visible = true; leg.leg.quaternion.identity(); leg.wheel.quaternion.identity(); }
    ship.add(j);
  }

  const wake = add(new THREE.PlaneGeometry(70, 900).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xdfeef5, transparent: true, opacity: 0.28, depthWrite: false }), 0, 1.2, L + 450);

  let raised = 0;
  /** Ride the swell, and raise the blast deflector while a jet is on the catapult. */
  function update(game, dt) {
    const sea = game.weather.turb + 0.15, m = deckMotion(game.time, sea);
    ship.position.y = m.heave;
    ship.rotation.x = m.pitch;
    wake.position.y = 1.2 - m.heave;
    raised += ((game.plane.cat ? 1 : 0) - raised) * Math.min(1, dt * 3);
    jbd.rotation.x = -Math.PI / 2 + raised * 1.1;
    const p = game.plane.pos, d = Math.hypot(p.x - (CARRIER.x + mx), p.z - mz);
    const err = p.y - 3.3 - (deckY(CARRIER.z, game.time, sea) + d * LANDING.slope);
    ball.position.y = H + 3 + THREE.MathUtils.clamp(err / Math.max(6, d * 0.02), -2.2, 2.2);
    ball.material.color.set(err < -Math.max(6, d * 0.02) ? 0xff3020 : 0xffb020);
  }
  return { ship, update };
}
