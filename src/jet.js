// Procedural twin-engine fighter with moving control surfaces and retracting gear.
// Local axes: nose is -Z, right wing is +X, up is +Y.
import * as THREE from 'three';

const geoCache = new Map(), matCache = new Map();
const cached = (map, key, make) => map.get(key) ?? map.set(key, make()).get(key);
const metal = (color, extra = {}) => cached(matCache, color + JSON.stringify(extra), () =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.48, metalness: 0.3, side: THREE.DoubleSide, ...extra }));

/** Smooth skin through cross sections [z, halfWidth, halfHeight, y, squareness]. */
function loft(key, sections, segments = 20) {
  return cached(geoCache, key, () => {
    const pos = [], idx = [];
    for (const [z, w, h, y = 0, e = 2] of sections) {
      for (let i = 0; i < segments; i++) {
        const a = (i / segments) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        pos.push(w * Math.sign(c) * Math.abs(c) ** (2 / e), y + h * Math.sign(s) * Math.abs(s) ** (2 / e), z);
      }
    }
    for (let j = 0; j < sections.length - 1; j++) {
      for (let i = 0; i < segments; i++) {
        const a = j * segments + i, b = j * segments + ((i + 1) % segments), c = a + segments, d = b + segments;
        idx.push(a, b, c, b, d, c);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  });
}

// Flat panel from a planform of [x, z] points.
const plate = (pts, t = 0.14) => cached(geoCache, `p${pts}${t}`, () => {
  const s = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z)));
  return new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, t / 2, 0);
});
// Upright panel from a side profile of [z, y] points.
const fin = (pts, t = 0.12) => cached(geoCache, `f${pts}${t}`, () => {
  const s = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  return new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(t / 2, 0, 0);
});

function mesh(parent, geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

/** A panel that swings about the line from a to b (points in parent space). */
function hinged(parent, geo, mat, a, b) {
  const pivot = new THREE.Group();
  pivot.position.fromArray(a);
  const panel = mesh(pivot, geo, mat, -a[0], -a[1], -a[2]);
  const axis = new THREE.Vector3().fromArray(b).sub(pivot.position).normalize();
  if (axis.x < -0.001 || (Math.abs(axis.x) <= 0.001 && axis.y < 0)) axis.negate();
  pivot.userData = { axis, panel };
  parent.add(pivot);
  return pivot;
}
const swing = (pivot, angle) => pivot.quaternion.setFromAxisAngle(pivot.userData.axis, angle);

export function makeJet(color, scale = 1) {
  const jet = new THREE.Group();
  const skin = metal(color);
  const trim = metal(new THREE.Color(color).multiplyScalar(0.78).getHex());
  const dark = metal(0x14171b), steel = metal(0x6a6560, { metalness: 0.75, roughness: 0.38 });
  const white = metal(0xd9dde2), tyre = metal(0x0c0c0c, { roughness: 0.9, metalness: 0 });
  const glass = metal(0x3a6d8c, { metalness: 0.7, roughness: 0.1, transparent: true, opacity: 0.72 });

  // Fuselage, canopy and pilot
  mesh(jet, loft('body', [
    [-10.4, 0.02, 0.02, -0.05], [-9.4, 0.22, 0.2, -0.04], [-7.8, 0.48, 0.45], [-6, 0.7, 0.66, 0.05],
    [-4, 0.88, 0.75, 0.08, 2.4], [-2, 1.3, 0.72, 0.05, 2.8], [1, 1.35, 0.66, 0.05, 3], [4, 1.15, 0.5, 0.08, 3],
    [6, 0.55, 0.3, 0.1], [6.9, 0.12, 0.12, 0.1],
  ]), skin);
  mesh(jet, loft('canopy', [[-6.4, 0.03, 0.03, 0.55], [-5.4, 0.45, 0.45, 0.66], [-4.2, 0.55, 0.62, 0.7], [-3, 0.45, 0.5, 0.68], [-1.6, 0.05, 0.08, 0.66]]), glass);
  mesh(jet, cached(geoCache, 'helmet', () => new THREE.SphereGeometry(0.24, 10, 8)), white, 0, 0.95, -4.1);
  mesh(jet, cached(geoCache, 'pitot', () => new THREE.CylinderGeometry(0.03, 0.03, 1.3, 6).rotateX(Math.PI / 2)), steel, 0, -0.05, -10.9);

  const surfaces = { flaps: [], ailerons: [], stabs: [], rudders: [], doors: [], flames: [], glows: [] };
  for (const s of [-1, 1]) {
    const m = (pts) => pts.map(([x, z]) => [s * x, z]);
    // Engine: intake duct, mouth, metal nozzle, hot core and afterburner flame
    mesh(jet, loft(`duct${s}`, [
      [-2.7, 0.55, 0.55, 0, 6], [-1, 0.66, 0.66, 0, 5], [2, 0.74, 0.7, 0, 3], [5, 0.72, 0.7], [6.8, 0.62, 0.62],
    ]), skin, s * 1.02, -0.28, 0);
    mesh(jet, cached(geoCache, 'mouth', () => new THREE.PlaneGeometry(0.95, 0.95)), dark, s * 1.02, -0.28, -2.72);
    mesh(jet, cached(geoCache, 'lip', () => new THREE.TorusGeometry(0.66, 0.07, 6, 4).rotateZ(Math.PI / 4).scale(1.05, 1.05, 1)), trim, s * 1.02, -0.28, -2.7);
    mesh(jet, cached(geoCache, 'nozzle', () => new THREE.CylinderGeometry(0.46, 0.64, 1.3, 16, 1, true).rotateX(Math.PI / 2)), steel, s * 1.02, -0.28, 7.4);
    mesh(jet, cached(geoCache, 'ring', () => new THREE.TorusGeometry(0.47, 0.05, 6, 20)), dark, s * 1.02, -0.28, 8.05);
    const glow = mesh(jet, cached(geoCache, 'core', () => new THREE.CircleGeometry(0.44, 16)),
      new THREE.MeshBasicMaterial({ color: 0x331006, side: THREE.DoubleSide }), s * 1.02, -0.28, 7.75);
    surfaces.glows.push(glow);
    const flame = new THREE.Group();
    flame.position.set(s * 1.02, -0.28, 8);
    for (const [r, len, c, o] of [[0.4, 4.6, 0xff6a1a, 0.55], [0.23, 2.8, 0xfff0c0, 0.9]]) {
      mesh(flame, cached(geoCache, `flame${r}`, () => new THREE.ConeGeometry(r, len, 12, 1, true).rotateX(Math.PI / 2).translate(0, 0, len / 2)),
        new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    }
    jet.add(flame);
    surfaces.flames.push(flame);

    // Wing with leading edge extension, flap and aileron
    const wing = new THREE.Group();
    jet.add(wing);
    if (s === 1) jet.userData.wing = wing;
    mesh(wing, plate(m([[1.4, -1.6], [6.7, 2.3], [6.7, 2.75], [1.4, 3.05]]), 0.2), skin);
    mesh(wing, plate(m([[0.6, -5.4], [1.9, -1.1], [0.9, -1.1]]), 0.12), trim);
    surfaces.flaps.push(hinged(wing, plate(m([[1.7, 3.08], [3.95, 2.92], [3.95, 4.05], [1.7, 4.35]]), 0.12), trim,
      [s * 1.7, 0, 3.08], [s * 3.95, 0, 2.92]));
    const ail = hinged(wing, plate(m([[4.05, 2.92], [6.7, 2.76], [6.7, 3.55], [4.05, 4.0]]), 0.12), trim,
      [s * 4.05, 0, 2.92], [s * 6.7, 0, 2.76]);
    ail.userData.side = s;
    surfaces.ailerons.push(ail);
    // Wingtip and underwing missiles
    for (const [x, y, z] of [[6.85, 0, 2.6], [3.6, -0.55, 1.4]]) {
      mesh(wing, cached(geoCache, 'aam', () => new THREE.CylinderGeometry(0.13, 0.13, 3.2, 8).rotateX(Math.PI / 2)), white, s * x, y, z);
      mesh(wing, cached(geoCache, 'seeker', () => new THREE.ConeGeometry(0.13, 0.45, 8).rotateX(-Math.PI / 2)), dark, s * x, y, z - 1.8);
      mesh(wing, plate([[-0.38, 1.2], [0, 0.8], [0.38, 1.2], [0.38, 1.5], [-0.38, 1.5]], 0.04), white, s * x, y, z);
    }
    mesh(wing, cached(geoCache, 'pylon', () => new THREE.BoxGeometry(0.1, 0.45, 1.4)), trim, s * 3.6, -0.28, 1.5);
    mesh(wing, cached(geoCache, 'nav', () => new THREE.SphereGeometry(0.11, 6, 4)),
      new THREE.MeshBasicMaterial({ color: s < 0 ? 0xff2a2a : 0x2aff5a }), s * 6.75, 0.14, 3.4);

    // All-moving tailplane
    surfaces.stabs.push(hinged(jet, plate(m([[1.55, 5.3], [4.3, 7.7], [4.3, 8.6], [1.55, 8.1]]), 0.12), skin,
      [s * 1.55, -0.2, 6.9], [s * 4.3, -0.2, 6.9]));
    surfaces.stabs.at(-1).userData.panel.position.y += -0.2;

    // Canted tail fin with rudder
    const tail = new THREE.Group();
    tail.position.set(s * 1.25, 0.25, 0);
    tail.rotation.z = -s * 0.34;
    jet.add(tail);
    mesh(tail, fin([[2.6, 0], [5.6, 3.1], [6.2, 3.1], [5.55, 0]]), skin);
    surfaces.rudders.push(hinged(tail, fin([[5.6, 0.2], [6.24, 3.1], [7.0, 3.1], [6.75, 0.2]], 0.09), trim,
      [0, 0.2, 5.6], [0, 3.1, 6.24]));
  }

  surfaces.brake = hinged(jet, plate([[-0.55, 0.6], [0.55, 0.6], [0.45, 2.8], [-0.45, 2.8]], 0.08), trim, [-0.55, 0.74, 0.6], [0.55, 0.74, 0.6]);

  // Landing gear: legs fold forward, doors open while the wheels are out
  const legs = [];
  const strut = cached(geoCache, 'strut', () => new THREE.CylinderGeometry(0.11, 0.11, 1.45, 8).translate(0, -0.72, 0));
  const wheel = cached(geoCache, 'wheel', () => new THREE.CylinderGeometry(0.45, 0.45, 0.3, 14).rotateZ(Math.PI / 2));
  const hub = cached(geoCache, 'hub', () => new THREE.CylinderGeometry(0.18, 0.18, 0.34, 10).rotateZ(Math.PI / 2));
  for (const [x, z] of [[0, -5.2], [-1.35, 2], [1.35, 2]]) {
    const leg = new THREE.Group();
    leg.position.set(x, -0.7, z);
    mesh(leg, strut, white);
    mesh(leg, wheel, tyre, 0, -1.45, 0);
    mesh(leg, hub, white, 0, -1.45, 0);
    jet.add(leg);
    legs.push(leg);
    const side = x < 0 ? -1 : 1, dx = x + side * 0.45, dy = x ? -0.93 : -0.66;
    const door = hinged(jet, plate([[x - 0.45, z - 1.3], [x + 0.45, z - 1.3], [x + 0.45, z + 0.3], [x - 0.45, z + 0.3]], 0.05), trim,
      [dx, dy, z - 1.3], [dx, dy, z + 0.3]);
    door.userData.panel.position.y += dy;
    door.userData.open = -side * 1.45;
    surfaces.doors.push(door);
  }

  Object.assign(jet.userData, { surfaces, legs, pose: { pitch: 0, roll: 0, flaps: 0, brake: 0 } });
  jet.scale.setScalar(scale);
  animateJet(jet, { gear: 0, throttle: 0.7 }, 1);
  return jet;
}

/** state: {pitch, roll (-1..1), flaps (0..1), brake, gear (0 up..1 down), throttle} */
export function animateJet(jet, state, dt) {
  const { surfaces: s, legs, pose } = jet.userData;
  const k = Math.min(1, dt * 7);
  for (const key of ['pitch', 'roll', 'flaps', 'brake']) pose[key] += ((state[key] ? +state[key] : 0) - pose[key]) * k;
  // Positive angle drops the trailing edge.
  for (const f of s.flaps) swing(f, pose.flaps * 0.75);
  for (const a of s.ailerons) swing(a, pose.roll * a.userData.side * -0.5);
  for (const t of s.stabs) swing(t, -pose.pitch * 0.38);
  for (const r of s.rudders) swing(r, pose.roll * 0.4);
  swing(s.brake, -pose.brake * 0.85);

  const gear = state.gear ?? 0;
  for (const leg of legs) {
    leg.rotation.x = (1 - gear) * 1.62;
    leg.visible = gear > 0.04;
  }
  // Doors open first, then the legs travel.
  for (const d of s.doors) swing(d, d.userData.open * Math.min(1, gear * 4));

  const power = state.throttle ?? 0, ab = power > 0.92;
  const flicker = 0.9 + Math.random() * 0.2;
  for (const f of s.flames) {
    f.visible = power > 0.3;
    f.scale.set(ab ? 1.1 : 0.75, ab ? 1.1 : 0.75, (ab ? 1.15 : power * 0.3) * flicker);
  }
  for (const g of s.glows) g.material.color.setRGB(0.08 + power * 0.95, 0.03 + power * power * 0.45, 0.02 + (ab ? 0.2 : 0));
}
