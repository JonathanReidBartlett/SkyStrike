// Air-to-air missiles with real shapes and markings: AIM-9X for the heat seekers,
// AIM-120 for radar shots. Nose points to -Z. Each body is one vertex-coloured mesh.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const cache = new Map();

function painted(geo, color) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(color), n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  g.clearGroups();
  return g;
}
/** A length of body from z0 (radius r0) back to z1 (radius r1). */
const tube = (z0, r0, z1, r1, color) => painted(
  new THREE.CylinderGeometry(Math.max(r1, 0.001), Math.max(r0, 0.001), z1 - z0, 18, 1, true).rotateX(Math.PI / 2).translate(0, 0, (z0 + z1) / 2), color);
/** Nose profile from the tip at z0 to full radius at z1; power < 0.5 is blunt. */
const nose = (z0, z1, radius, power, color, from = 0, to = 1) => {
  const parts = [], n = 7;
  const r = (t) => radius * Math.sin(t ** power * Math.PI / 2);
  for (let i = 0; i < n; i++) {
    const a = from + (to - from) * i / n, b = from + (to - from) * (i + 1) / n;
    parts.push(tube(z0 + (z1 - z0) * a, r(a), z0 + (z1 - z0) * b, r(b), color));
  }
  return parts;
};
/** Four fins in an X, from a planform of [distance out from the skin, z]. */
function fins(radius, outline, color, thick = 0.014) {
  const shape = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(radius * 0.9 + x, z)));
  const one = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, thick / 2, 0);
  return [1, 3, 5, 7].map((k) => painted(one.clone().rotateZ(k * Math.PI / 4), color));
}
/** Small stencilled marks on the skin. */
const stencil = (radius, z, len, angle, color = 0x1b1e22) => painted(
  new THREE.BoxGeometry(radius * 0.5, 0.004, len).translate(0, radius + 0.001, z).rotateZ(angle), color);
const nozzle = (z, r) => [
  tube(z - 0.02, r, z + 0.08, r * 0.78, 0x2b2d31),
  painted(new THREE.CircleGeometry(r * 0.74, 16).translate(0, 0, z + 0.05), 0x120c08),
];

const KINDS = {
  // 3 m long, slender: glass seeker dome, small forward canards, clipped tail fins
  sidewinder: () => {
    const R = 0.085, grey = 0x565d66, body = 0xc3c8ce;
    return [
      ...nose(-1.5, -1.37, R * 0.92, 0.5, 0x10202c), tube(-1.37, R * 0.92, -1.33, R, 0xb9bec4),
      tube(-1.33, R, -0.82, R, grey), tube(-0.82, R, -0.48, R, body), tube(-0.48, R * 1.02, -0.41, R * 1.02, 0xe0b41e),
      tube(-0.41, R, 0.12, R, body), tube(0.12, R * 1.02, 0.18, R * 1.02, 0x7a4a26), tube(0.18, R, 1.12, R, body),
      tube(1.12, R * 1.02, 1.18, R * 1.02, 0x7a4a26), tube(1.18, R, 1.42, R, body),
      ...nozzle(1.42, R),
      ...fins(R, [[0, -1.2], [0.085, -1.03], [0.085, -0.93], [0, -0.93]], grey),
      ...fins(R, [[0, 0.82], [0.185, 1.2], [0.185, 1.4], [0, 1.42]], grey),
      painted(new THREE.BoxGeometry(0.03, 0.022, 1.7).translate(0, R + 0.008, 0.2), 0xaab0b6),
      stencil(R, -0.15, 0.3, Math.PI / 2), stencil(R, 0.55, 0.22, -Math.PI / 2), stencil(R, -1.0, 0.12, Math.PI / 2, 0xd8d8d8),
    ];
  },
  // 3.6 m long: ogive radome, four mid-body wings and four tail fins
  amraam: (body = 0xbcc2c8, radome = 0xe4e5e0, tip = 0x6c737b) => {
    const R = 0.11;
    return [
      ...nose(-1.82, -1.18, R, 0.75, tip, 0, 0.28), ...nose(-1.82, -1.18, R, 0.75, radome, 0.28, 1),
      tube(-1.18, R * 1.02, -1.15, R * 1.02, 0x8b9299), tube(-1.15, R, -0.72, R, body),
      tube(-0.72, R * 1.02, -0.65, R * 1.02, 0xe0b41e), tube(-0.65, R, 0.5, R, body),
      tube(0.5, R * 1.02, 0.56, R * 1.02, 0x7a4a26), tube(0.56, R, 1.44, R, body),
      tube(1.44, R * 1.02, 1.5, R * 1.02, 0x7a4a26), tube(1.5, R, 1.74, R * 0.96, body),
      ...nozzle(1.74, R * 0.96),
      ...fins(R, [[0, -0.22], [0.2, 0.18], [0.2, 0.36], [0, 0.4]], 0xaab1b8, 0.018),
      ...fins(R, [[0, 1.3], [0.2, 1.54], [0.2, 1.74], [0, 1.7]], 0xaab1b8, 0.018),
      painted(new THREE.BoxGeometry(0.035, 0.025, 1.4).translate(0, -R - 0.008, 0.6), 0x9aa1a8),
      stencil(R, -0.4, 0.34, Math.PI / 2), stencil(R, 0.95, 0.42, Math.PI / 2), stencil(R, 0.95, 0.42, -Math.PI / 2),
      stencil(R, -0.95, 0.18, -Math.PI / 2),
    ];
  },
  // off-white hostile round with a dark seeker and red motor band
  hostile: () => {
    const R = 0.1, body = 0xd9d6c8;
    return [
      ...nose(-1.7, -1.42, R * 0.85, 0.5, 0x231c18), tube(-1.42, R * 0.85, -1.3, R, 0x8a8f86),
      tube(-1.3, R, 0.3, R, body), tube(0.3, R * 1.02, 0.4, R * 1.02, 0xb3261d), tube(0.4, R, 1.55, R, body),
      ...nozzle(1.55, R),
      ...fins(R, [[0, -1.2], [0.11, -1.02], [0.11, -0.9], [0, -0.9]], 0x6d7268),
      ...fins(R, [[0, 0.95], [0.22, 1.38], [0.22, 1.55], [0, 1.55]], 0x8a8f86, 0.018),
    ];
  },
  // short and stubby with long body strakes and big tail fins, for the dogfight missile
  viper: () => {
    const R = 0.11, body = 0xd4d8dc;
    return [
      ...nose(-1.2, -1.05, R * 0.9, 0.5, 0x0e1c2a), tube(-1.05, R * 0.9, -1.0, R, 0x9aa0a6),
      tube(-1.0, R, -0.6, R, body), tube(-0.6, R * 1.02, -0.52, R * 1.02, 0xe0b41e), tube(-0.52, R, 0.45, R, body),
      tube(0.45, R * 1.02, 0.52, R * 1.02, 0x7a4a26), tube(0.52, R, 1.15, R, body), ...nozzle(1.15, R),
      ...fins(R, [[0, -0.5], [0.055, -0.25], [0.055, 0.6], [0, 0.66]], 0x444b54),
      ...fins(R, [[0, 0.75], [0.21, 1.02], [0.21, 1.16], [0, 1.14]], 0x444b54, 0.018),
    ];
  },
  // Mk 82 500 lb bomb, 2.2 m long, with the BSU-33 conical tail: olive body, two yellow
  // bands round the nose (live, thermally protected), grey fins and two suspension lugs
  bomb: () => {
    const R = 0.137, olive = 0x5b633b, grey = 0x8e979f;
    const ogive = (t) => 0.035 + (R - 0.035) * Math.sin(t * Math.PI / 2);
    const nosePiece = [];
    for (let i = 0; i < 8; i++) nosePiece.push(tube(-0.98 + 0.66 * i / 8, ogive(i / 8), -0.98 + 0.66 * (i + 1) / 8, ogive((i + 1) / 8), olive));
    return [
      tube(-1.11, 0.012, -1.06, 0.024, 0xc4c8cc), tube(-1.06, 0.03, -0.98, 0.035, 0x6d737a), ...nosePiece,
      tube(-0.32, R, 0.14, R, olive), tube(-0.42, R * 1.025, -0.36, R * 1.025, 0xf0c21d), tube(-0.3, R * 1.025, -0.24, R * 1.025, 0xf0c21d),
      tube(0.14, R, 0.56, R * 0.8, olive), tube(0.56, R * 0.84, 0.6, R * 0.84, 0x3c424a), tube(0.6, R * 0.8, 1.11, R * 0.4, grey),
      painted(new THREE.CircleGeometry(R * 0.4, 14).translate(0, 0, 1.11), 0x2b2f35),
      ...fins(R * 0.45, [[0, 0.62], [0.16, 0.9], [0.16, 1.13], [0, 1.11]], grey, 0.012),
      ...[-0.2, 0.16].map((z) => painted(new THREE.BoxGeometry(0.035, 0.045, 0.07).translate(0, R + 0.015, z), 0x2b2f35)),
    ];
  },
  // small folding-fin rocket for the swarm pod
  rocket: () => {
    const R = 0.075, body = 0x55604a;
    return [
      ...nose(-1.05, -0.75, R, 0.8, 0x9aa0a6), tube(-0.75, R, -0.45, R, body), tube(-0.45, R * 1.02, -0.38, R * 1.02, 0xe0b41e),
      tube(-0.38, R, 0.9, R, body), ...nozzle(0.9, R),
      ...fins(R, [[0, 0.65], [0.11, 0.85], [0.11, 0.95], [0, 0.9]], 0x2f332c),
    ];
  },
};

export const missileGeometry = (kind) => cache.get(kind) ?? cache.set(kind, mergeGeometries(KINDS[kind]())).get(kind);

let skin = null;
export const missileMaterial = () => (skin ??= new THREE.MeshStandardMaterial({
  vertexColors: true, roughness: 0.34, metalness: 0.4, emissive: 0x0d0f12, side: THREE.DoubleSide,
}));

/** Rocket plume: a white-hot core inside an orange sheath, fading to nothing aft. */
function plume(radius, length, near, far) {
  const g = new THREE.CylinderGeometry(0.01, radius, length, 14, 6, true).rotateX(Math.PI / 2).translate(0, 0, length / 2);
  const a = new THREE.Color(near), b = new THREE.Color(far), p = g.attributes.position, col = [];
  for (let i = 0; i < p.count; i++) {
    const t = p.getZ(i) / length, c = a.clone().lerp(b, Math.min(1, t * 2)).multiplyScalar((1 - t) ** 1.5 * 1.6);
    col.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
  }));
}

export const kindOf = (stats, hostile) => (hostile ? 'hostile' : stats.count ? 'rocket' : stats.name === 'LONGBOW' ? 'amraam' : stats.name === 'VIPER' ? 'viper' : 'sidewinder');
const TAIL = { viper: 1.16, sidewinder: 1.5, amraam: 1.82, hostile: 1.63, rocket: 0.98 };

/** A missile in flight, with its motor burning. */
export function makeFlyingMissile(kind) {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(missileGeometry(kind), missileMaterial()));
  const fire = new THREE.Group();
  fire.position.z = TAIL[kind];
  fire.add(plume(0.13, 1.9, 0xffb24a, 0xff4a08), plume(0.06, 0.9, 0xffffff, 0xffc860));
  g.add(fire);
  g.scale.setScalar(1.5);
  g.userData = { fire, tail: TAIL[kind] * 1.5 };
  return g;
}
