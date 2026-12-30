// Procedural twin-engine fighter with moving control surfaces and retracting gear.
// Local axes: nose is -Z, right wing is +X, up is +Y.
import * as THREE from 'three';
import { FLIGHT } from './config.js';
import { missileGeometry, missileMaterial } from './missile.js';

const geoCache = new Map(), matCache = new Map();
const cached = (map, key, make) => map.get(key) ?? map.set(key, make()).get(key);
const metal = (color, extra = {}) => cached(matCache, color + JSON.stringify(extra), () =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.48, metalness: 0.3, side: THREE.DoubleSide, ...extra }));

/** Smooth skin through cross sections [z, halfWidth, halfHeight, y, squareness]. */
function loft(key, sections, segments = 20) {
  return cached(geoCache, key, () => {
    const pos = [], idx = [], uv = [];
    const z0 = sections[0][0], span = sections.at(-1)[0] - z0, ring = segments + 1;
    for (const [z, w, h, y = 0, e = 2] of sections) {
      for (let i = 0; i <= segments; i++) {
        uv.push(i / segments, (z - z0) / span);
        const a = (i / segments) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        pos.push(w * Math.sign(c) * Math.abs(c) ** (2 / e), y + h * Math.sign(s) * Math.abs(s) ** (2 / e), z);
      }
    }
    for (let j = 0; j < sections.length - 1; j++) {
      for (let i = 0; i < segments; i++) {
        const a = j * ring + i, b = a + 1, c = a + ring, d = b + ring;
        idx.push(a, b, c, b, d, c);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    // Match the normals across the seam so it doesn't show as a crease.
    const n = g.attributes.normal;
    for (let j = 0; j < sections.length; j++) n.setXYZ(j * ring + segments, n.getX(j * ring), n.getY(j * ring), n.getZ(j * ring));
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

// ---- Paint and markings, drawn on canvases so there are no image files ----
const texCache = new Map();
function canvasTexture(key, w, h, draw) {
  return cached(texCache, key, () => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  });
}
const css = (n) => `#${n.toString(16).padStart(6, '0')}`;

/** Two-tone camouflage with panel lines, wrapped around a lofted part. */
const paint = (color) => cached(matCache, `paint${color}`, () => {
  const map = canvasTexture(`skin${color}`, 512, 1024, (c, w, h) => {
    c.fillStyle = css(color);
    c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(30,40,55,.28)'; // darker upper surface patches
    for (const [x, y, rx, ry] of [[128, 260, 100, 120], [100, 640, 130, 90], [180, 880, 90, 110]]) {
      c.beginPath(); c.ellipse(x, y, rx, ry, 0.5, 0, 7); c.fill();
    }
    c.strokeStyle = 'rgba(15,20,28,.55)';
    c.lineWidth = 2;
    for (let y = 70; y < h; y += 83) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
    for (let x = 32; x < w; x += 64) { c.beginPath(); c.moveTo(x, 70); c.lineTo(x, h - 60); c.stroke(); }
    c.fillStyle = 'rgba(15,20,28,.5)';
    for (let y = 78; y < h; y += 83) for (let x = 8; x < w; x += 16) c.fillRect(x, y, 2, 2);
    for (let i = 0; i < 26; i++) c.strokeRect((i * 97) % 470, (i * 211) % 960, 26, 18); // access hatches
  });
  return new THREE.MeshStandardMaterial({ map, roughness: 0.5, metalness: 0.28, side: THREE.DoubleSide });
});

function decal(parent, key, draw, w, h, x, y, z, rx = 0, ry = 0, px = 256, py = 256) {
  const mat = cached(matCache, `decal${key}`, () => new THREE.MeshStandardMaterial({
    map: canvasTexture(key, px, py, draw), transparent: true, depthWrite: false, roughness: 0.6,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
  }));
  const m = mesh(parent, cached(geoCache, `d${w}x${h}`, () => new THREE.PlaneGeometry(w, h)), mat, x, y, z);
  m.rotation.set(rx, ry, 0);
  return m;
}
const words = (text, fill, size) => (c, w, h) => {
  c.font = `900 ${size}px Arial, sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = fill;
  c.fillText(text, w / 2, h / 2, w * 0.96);
};
const insignia = (ring, core) => (c) => {
  c.lineWidth = 22;
  c.strokeStyle = ring;
  c.beginPath(); c.arc(128, 128, 108, 0, 7); c.stroke();
  c.fillStyle = core;
  c.beginPath(); // lightning bolt
  for (const [i, [x, y]] of [[150, 36], [76, 142], [124, 142], [100, 222], [186, 104], [134, 104]].entries()) c[i ? 'lineTo' : 'moveTo'](x, y);
  c.fill();
};
function drawTail(c) {
  c.fillStyle = '#d63b2f'; c.fillRect(0, 4, 256, 28);
  c.fillStyle = '#e8c65a'; c.fillRect(0, 36, 256, 10);
  c.save(); c.translate(64, 50); c.scale(0.5, 0.5); insignia('#1c2430', '#e8c65a')(c); c.restore();
  c.font = '900 66px Arial, sans-serif';
  c.textAlign = 'center';
  c.fillStyle = '#141a24';
  c.fillText('SS 01', 128, 240);
}
const warning = (c) => {
  c.fillStyle = '#d9342b';
  c.beginPath(); c.moveTo(20, 20); c.lineTo(20, 236); c.lineTo(236, 128); c.fill();
  c.fillStyle = '#fff'; c.font = '900 40px Arial'; c.fillText('DANGER', 28, 142);
};

/** Where Mk 82s hang, in the order they are kept: the last entry is dropped first. */
export const BOMB_STATIONS = [2.15, 2.55, 4.15, 4.55].flatMap((x) => [[-x, -0.7, 1.65], [x, -0.7, 1.65]]);

/** A 480 gallon style external tank, nose towards -Z. */
export function makeTank() {
  const tank = new THREE.Group();
  mesh(tank, loft('tank', [[-2.9, 0.02, 0.02], [-2.3, 0.28, 0.28], [-1.3, 0.44, 0.44], [1.4, 0.44, 0.44], [2.4, 0.24, 0.24], [2.9, 0.03, 0.03]], 14), metal(0xb4bcc6));
  mesh(tank, plate([[-0.75, 2.1], [0, 1.5], [0.75, 2.1], [0.75, 2.4], [-0.75, 2.4]], 0.05), metal(0x7c8693));
  mesh(tank, cached(geoCache, 'band', () => new THREE.TorusGeometry(0.44, 0.025, 4, 16)), metal(0xd8b23c), 0, 0, -1.3);
  return tank;
}

export function makeJet(color, scale = 1, livery = 'enemy') {
  const jet = new THREE.Group();
  const own = livery === 'player';
  const skin = own ? paint(color) : metal(color);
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

  const surfaces = { flaps: [], ailerons: [], stabs: [], rudders: [], doors: [], flames: [], glows: [], petals: [] };
  for (const s of [-1, 1]) {
    const m = (pts) => pts.map(([x, z]) => [s * x, z]);
    // Engine: intake duct, mouth, metal nozzle, hot core and afterburner flame
    mesh(jet, loft(`duct${s}`, [
      [-2.7, 0.55, 0.55, 0, 6], [-1, 0.66, 0.66, 0, 5], [2, 0.74, 0.7, 0, 3], [5, 0.72, 0.7], [6.8, 0.62, 0.62],
    ]), skin, s * 1.02, -0.28, 0);
    mesh(jet, cached(geoCache, 'mouth', () => new THREE.PlaneGeometry(0.95, 0.95)), dark, s * 1.02, -0.28, -2.72);
    mesh(jet, cached(geoCache, 'lip', () => new THREE.TorusGeometry(0.66, 0.07, 6, 4).rotateZ(Math.PI / 4).scale(1.05, 1.05, 1)), trim, s * 1.02, -0.28, -2.7);
    const petalGeo = cached(geoCache, 'petal', () => {
      const g = new THREE.BoxGeometry(0.27, 0.05, 1.35, 1, 1, 1).translate(0, 0, 0.675);
      const at = g.attributes.position;
      for (let i = 0; i < at.count; i++) if (at.getZ(i) > 0.6) at.setX(i, at.getX(i) * 0.7);
      return g;
    });
    for (let i = 0; i < 14; i++) {
      const spoke = new THREE.Group();
      spoke.position.set(s * 1.02, -0.28, 6.75);
      spoke.rotation.z = (i / 14) * Math.PI * 2;
      surfaces.petals.push(mesh(spoke, petalGeo, i % 2 ? steel : dark, 0, 0.62, 0));
      jet.add(spoke);
    }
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
    // Sidewinder on the wingtip rail, AMRAAM under the wing
    mesh(wing, missileGeometry('sidewinder'), missileMaterial(), s * 6.85, 0, 2.6).scale.setScalar(1.15);
    mesh(wing, missileGeometry('amraam'), missileMaterial(), s * 5.1, -0.56, 1.9);
    mesh(wing, cached(geoCache, 'pylon', () => new THREE.BoxGeometry(0.1, 0.45, 1.4)), trim, s * 5.1, -0.22, 2);
    mesh(wing, cached(geoCache, 'tankpylon', () => new THREE.BoxGeometry(0.14, 0.5, 1.8)), trim, s * 3.5, -0.26, 1.3);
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
    if (own) decal(tail, 'tail', drawTail, 1.35, 1.35, s * 0.075, 1.65, 5.1, 0, s * Math.PI / 2);
    surfaces.rudders.push(hinged(tail, fin([[5.6, 0.2], [6.24, 3.1], [7.0, 3.1], [6.75, 0.2]], 0.09), trim,
      [0, 0.2, 5.6], [0, 3.1, 6.24]));
  }

  // Markings
  const Q = Math.PI / 2;
  if (own) {
    for (const s of [-1, 1]) {
      decal(jet, 'name', words('SKY STRIKE', '#161d29', 74), 3.4, 0.55, s * 1.775, -0.22, 1.9, 0, s * Q, 768, 128);
      decal(jet, 'nose', words('101', '#141a24', 100), 0.95, 0.48, s * 0.775, 0.07, -5.4, 0, s * Q, 256, 128);
      decal(jet, `warn${s}`, warning, 0.6, 0.6, s * 1.7, -0.28, -1.5, 0, s * Q);
      decal(jet, 'rescue', words('\u25C0 RESCUE', '#f0c23c', 54), 1.2, 0.26, s * 1.14, 0.28, -2.9, 0, s * (Q - 0.1), 384, 80);
      decal(jet, 'strip', (c) => { c.fillStyle = '#d8f26a'; c.fillRect(0, 90, 256, 76); }, 1.3, 0.2, s * 0.62, -0.05, -6.8, 0, s * (Q - 0.13));
    }
    decal(jet, 'insigniaL', insignia('#1b2330', '#1b2330'), 1.9, 1.9, -4.3, 0.125, 1.5, -Q);
    decal(jet, 'code', words('SKY STRIKE', '#111722', 80), 3.0, 0.6, 3.5, 0.125, 1.95, -Q, 0, 640, 128);
    decal(jet, 'insigniaR', insignia('#1b2330', '#e8c65a'), 0.9, 0.9, 2.9, 0.125, 0.8, -Q);
    decal(jet, 'glare', (c) => { c.fillStyle = '#20252d'; c.beginPath(); c.moveTo(128, 0); c.lineTo(200, 256); c.lineTo(56, 256); c.fill(); }, 0.8, 2.4, 0, 0.7, -7.3, -Q + 0.14);
  } else {
    for (const s of [-1, 1]) decal(jet, 'enemy', insignia('#e03a2e', '#e03a2e'), 1.9, 1.9, s * 4.3, 0.125, 1.5, -Q);
  }

  surfaces.brake = hinged(jet, plate([[-0.55, 0.6], [0.55, 0.6], [0.45, 2.8], [-0.45, 2.8]], 0.08), trim, [-0.55, 0.74, 0.6], [0.55, 0.74, 0.6]);

  // Tailhook, stowed flat under the tail until lowered
  const hook = new THREE.Group();
  hook.position.set(0, -0.75, 4.6);
  mesh(hook, new THREE.CylinderGeometry(0.07, 0.07, 3.4, 8).rotateX(Math.PI / 2).translate(0, 0, 1.7), metal(0x3a4048));
  mesh(hook, new THREE.BoxGeometry(0.22, 0.34, 0.3), metal(0xd8b23c), 0, -0.1, 3.4);
  if (own) jet.add(hook);

  // External tanks, shown only when fitted
  const tanks = [[-3.5, -0.8], [3.5, -0.8], [0, -1.12]].map(([x, y]) => {
    const t = makeTank();
    t.position.set(x, y, 1.2);
    t.visible = false;
    jet.add(t);
    return t;
  });

  // Landing gear, F/A-18 style: the nose leg swings forward, the main legs swing
  // aft and inward while each wheel turns flat to fit beside the intake duct.
  const legs = [];
  const rim = metal(0xf2f4f7, { metalness: 0.1 }), chrome = metal(0xcfd6de, { metalness: 0.6, roughness: 0.25 });
  const DOWN = new THREE.Vector3(0, -1, 0), UP = new THREE.Vector3(0, 1, 0);
  const rod = (parent, from, to, r, mat) => {
    const d = to.clone().sub(from);
    const m = mesh(parent, new THREE.CylinderGeometry(r, r, d.length(), 8), mat);
    m.position.copy(from).addScaledVector(d, 0.5);
    m.quaternion.setFromUnitVectors(UP, d.normalize());
    return m;
  };
  const addLeg = (pivot, down, stowed, radius, width, offsets, flat) => {
    const leg = new THREE.Group(), wheel = new THREE.Group();
    leg.position.copy(pivot);
    const end = down.clone().sub(pivot);
    rod(leg, new THREE.Vector3(), end.clone().multiplyScalar(0.6), 0.16, white);
    rod(leg, end.clone().multiplyScalar(0.5), end, 0.1, chrome);
    rod(leg, new THREE.Vector3(0, 0, 0.8), end.clone().multiplyScalar(0.6), 0.06, chrome);
    wheel.position.copy(end);
    for (const off of offsets) {
      mesh(wheel, new THREE.CylinderGeometry(radius, radius, width, 18).rotateZ(Math.PI / 2), tyre, off, 0, 0);
      mesh(wheel, new THREE.CylinderGeometry(radius * 0.5, radius * 0.5, width + 0.04, 14).rotateZ(Math.PI / 2), rim, off, 0, 0);
    }
    leg.add(wheel);
    jet.add(leg);
    const swingUp = new THREE.Quaternion().setFromUnitVectors(end.clone().normalize(), stowed.clone().sub(pivot).normalize());
    // Wheel twist that leaves the axle vertical once the leg is stowed.
    const turn = flat ? swingUp.clone().invert().multiply(new THREE.Quaternion().setFromUnitVectors(V3(Math.sign(pivot.x), 0, 0), UP)) : new THREE.Quaternion(); // mirrored left/right
    legs.push({ leg, wheel, swingUp, turn });
    return leg;
  };
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const nose = addLeg(V3(0, -0.55, -5.2), V3(0, -(FLIGHT.gearHeight - 0.45), -5.4), V3(0, -0.15, -7.4), 0.45, 0.24, [-0.23, 0.23], false);
  mesh(nose, new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshBasicMaterial({ color: 0xfff6c8 }), 0, -1.1, -0.32);
  for (const side of [-1, 1]) {
    addLeg(V3(side * 1.62, -0.55, 1.2), V3(side * 2.35, -(FLIGHT.gearHeight - 0.68), 2), V3(side * 1.15, -0.62, 3.3), 0.68, 0.42, [0], true);
  }
  // Doors: hinged along one edge, hanging down when open.
  const door = (side, hingeX, innerX, y, z0, z1, stays) => {
    const d = hinged(jet, plate([[hingeX, z0], [innerX, z0], [innerX, z1], [hingeX, z1]], 0.05), trim, [hingeX, y, z0], [hingeX, y, z1]);
    d.userData.panel.position.y += y;
    d.userData.open = side * 1.5;
    d.userData.stays = stays;
    surfaces.doors.push(d);
  };
  for (const side of [-1, 1]) {
    door(side, side * 1.65, side * 0.55, -1.0, 2.4, 4.1, false); // main wheel well
    door(side, side * 0.42, side * 0.02, -0.66, -7.6, -5.9, false); // forward nose doors
    door(side, side * 0.42, side * 0.02, -0.68, -5.8, -4.8, true); // aft nose doors stay open
  }

  // Strike missions: two pylons a side, each with a twin rack. Hidden until bombs are issued.
  const racks = new THREE.Group();
  jet.add(racks);
  for (const x of [-4.35, -2.35, 2.35, 4.35]) {
    mesh(racks, cached(geoCache, 'bombpylon', () => new THREE.BoxGeometry(0.1, 0.34, 1.2)), metal(0x6f7a88), x, -0.26, 1.75);
    mesh(racks, cached(geoCache, 'bombrack', () => new THREE.BoxGeometry(0.5, 0.13, 0.85)), metal(0x59626e), x, -0.47, 1.7);
  }
  const bombs = BOMB_STATIONS.map(([x, y, z]) => {
    const b = mesh(jet, missileGeometry('bomb'), missileMaterial(), x, y, z);
    b.scale.setScalar(1.25);
    return b;
  });

  Object.assign(jet.userData, { racks, bombs, surfaces, legs, tanks, hook, pose: { pitch: 0, roll: 0, flaps: 0, brake: 0 } });
  jet.scale.setScalar(scale);
  animateJet(jet, { gear: 0, throttle: 0.7 }, 1);
  return jet;
}

/** state: {pitch, roll (-1..1), flaps (0..1), brake, gear (0 up..1 down), throttle, tanks (0..2), bombs (count, only on strike missions)} */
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
  // Sequence: doors open, legs travel, then the large doors close again.
  const travel = THREE.MathUtils.smoothstep(gear, 0.15, 0.85);
  for (const { leg, wheel, swingUp, turn } of legs) {
    leg.quaternion.identity().slerp(swingUp, 1 - travel);
    wheel.quaternion.identity().slerp(turn, 1 - travel);
    leg.visible = gear > 0.1;
  }
  for (const d of s.doors) {
    const open = d.userData.stays ? Math.min(1, gear / 0.15) : Math.min(1, gear / 0.15, (1 - gear) / 0.15);
    swing(d, d.userData.open * Math.max(0, open));
  }

  pose.hook = (pose.hook ?? 0) + ((state.hook ? 1 : 0) - (pose.hook ?? 0)) * Math.min(1, dt * 3);
  jet.userData.hook.rotation.x = pose.hook * 0.62;

  jet.userData.racks.visible = state.bombs !== undefined;
  jet.userData.bombs.forEach((b, i) => (b.visible = i < (state.bombs ?? 0)));

  const fitted = state.tanks ?? 0;
  jet.userData.tanks.forEach((t, i) => (t.visible = fitted > (i === 2 ? 1 : 0)));

  const power = state.throttle ?? 0, ab = power > 0.92;
  const flicker = 0.9 + Math.random() * 0.2;
  for (const f of s.flames) {
    f.visible = power > 0.3;
    f.scale.set(ab ? 1.1 : 0.75, ab ? 1.1 : 0.75, (ab ? 1.15 : power * 0.3) * flicker);
  }
  // Petals: relaxed at idle, squeeze shut at military power, flare wide in afterburner.
  const target = ab ? -0.12 : 0.04 + Math.min(1, power / 0.92) * 0.17;
  pose.nozzle = (pose.nozzle ?? target) + (target - (pose.nozzle ?? target)) * Math.min(1, dt * 4);
  for (const petal of s.petals) petal.rotation.x = pose.nozzle;
  const mouth = (0.62 - 1.35 * Math.sin(pose.nozzle)) / 0.62;
  for (const g of s.glows) g.scale.setScalar(mouth);
  for (const g of s.glows) g.material.color.setRGB(0.08 + power * 0.95, 0.03 + power * power * 0.45, 0.02 + (ab ? 0.2 : 0));
}
