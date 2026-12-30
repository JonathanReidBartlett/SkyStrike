// Procedural fighters with moving control surfaces and retracting gear.
// Local axes: nose is -Z, right wing is +X, up is +Y.
import * as THREE from 'three';
import { FLIGHT } from './config.js';
import { missileGeometry, missileMaterial } from './missile.js';
import { planeById } from './planes.js';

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
const tailArt = (code, top, field) => (c) => {
  if (field) { c.fillStyle = field; c.fillRect(0, 0, 256, 256); }
  c.fillStyle = top; c.fillRect(0, 4, 256, 28);
  c.fillStyle = '#e8c65a'; c.fillRect(0, 36, 256, 10);
  c.save(); c.translate(64, 50); c.scale(0.5, 0.5); insignia('#1c2430', '#e8c65a')(c); c.restore();
  c.font = '900 66px Arial, sans-serif';
  c.textAlign = 'center';
  c.fillStyle = field ? '#e8c65a' : '#141a24';
  c.fillText(code, 128, 240);
};
/** Teeth and an eye: the Warthog's traditional nose art. `dir` points the mouth forward on either side. */
const shark = (dir) => (c, w, h) => {
  c.translate(dir < 0 ? w : 0, 0); c.scale(dir < 0 ? -1 : 1, 1);
  c.fillStyle = '#a5231b';
  c.beginPath(); c.moveTo(8, 62); c.quadraticCurveTo(200, 46, 500, 74); c.quadraticCurveTo(300, 190, 8, 92); c.fill();
  c.fillStyle = '#f4f1e8';
  for (let x = 34; x < 440; x += 38) {
    c.beginPath(); c.moveTo(x, 64); c.lineTo(x + 30, 66); c.lineTo(x + 15, 66 + 34); c.fill();
    c.beginPath(); c.moveTo(x + 4, 80 + x * 0.09); c.lineTo(x + 34, 82 + x * 0.09); c.lineTo(x + 20, 52 + x * 0.09); c.fill();
  }
  c.beginPath(); c.arc(390, 34, 22, 0, 7); c.fill();
  c.fillStyle = '#141a24'; c.beginPath(); c.arc(384, 34, 10, 0, 7); c.fill();
};
const warning = (c) => {
  c.fillStyle = '#d9342b';
  c.beginPath(); c.moveTo(20, 20); c.lineTo(20, 236); c.lineTo(236, 128); c.fill();
  c.fillStyle = '#fff'; c.font = '900 40px Arial'; c.fillText('DANGER', 28, 142);
};

/** A 480 gallon style external tank, nose towards -Z. */
export function makeTank() {
  const tank = new THREE.Group();
  mesh(tank, loft('tank', [[-2.9, 0.02, 0.02], [-2.3, 0.28, 0.28], [-1.3, 0.44, 0.44], [1.4, 0.44, 0.44], [2.4, 0.24, 0.24], [2.9, 0.03, 0.03]], 14), metal(0xb4bcc6));
  mesh(tank, plate([[-0.75, 2.1], [0, 1.5], [0.75, 2.1], [0.75, 2.4], [-0.75, 2.4]], 0.05), metal(0x7c8693));
  mesh(tank, cached(geoCache, 'band', () => new THREE.TorusGeometry(0.44, 0.025, 4, 16)), metal(0xd8b23c), 0, 0, -1.3);
  return tank;
}

// ---- The six airframes. Metres, nose towards -Z, sizes taken from the real jets. ----
const Q = Math.PI / 2;
const MODELS = {
  hornet: {
    color: 0x8d9cad, glass: 0x3a6d8c,
    body: [[-10.4, 0.02, 0.02, -0.05], [-9.4, 0.22, 0.2, -0.04], [-7.8, 0.48, 0.45], [-6, 0.7, 0.66, 0.05],
      [-4, 0.88, 0.75, 0.08, 2.4], [-2, 1.3, 0.72, 0.05, 2.8], [1, 1.35, 0.66, 0.05, 3], [4, 1.15, 0.5, 0.08, 3],
      [6, 0.55, 0.3, 0.1], [6.9, 0.12, 0.12, 0.1]],
    canopy: [[-6.4, 0.03, 0.03, 0.55], [-5.4, 0.45, 0.45, 0.66], [-4.2, 0.55, 0.62, 0.7], [-3, 0.45, 0.5, 0.68], [-1.6, 0.05, 0.08, 0.66]],
    helmets: [[0.95, -4.1]], pitot: -10.9,
    ducts: { x: 1.02, y: -0.28, mouth: [0.95, 0.95], lip: true, sections: [[-2.7, 0.55, 0.55, 0, 6], [-1, 0.66, 0.66, 0, 5], [2, 0.74, 0.7, 0, 3], [5, 0.72, 0.7], [6.8, 0.62, 0.62]] },
    nozzles: { at: [[-1.02, -0.28], [1.02, -0.28]], z: 6.75, r: 0.62 },
    wing: {
      y: 0, main: [[1.4, -1.6], [6.7, 2.3], [6.7, 2.75], [1.4, 3.05]], strake: [[0.6, -5.4], [1.9, -1.1], [0.9, -1.1]],
      flap: [[1.7, 3.08], [3.95, 2.92], [3.95, 4.05], [1.7, 4.35]], aileron: [[4.05, 2.92], [6.7, 2.76], [6.7, 3.55], [4.05, 4.0]], nav: [6.75, 0.14, 3.4],
    },
    stab: { pts: [[1.55, 5.3], [4.3, 7.7], [4.3, 8.6], [1.55, 8.1]], z: 6.9, y: -0.2 },
    tail: { x: 1.25, y: 0.25, cant: 0.34, fin: [[2.6, 0], [5.6, 3.1], [6.2, 3.1], [5.55, 0]], rudder: [[5.6, 0.2], [6.24, 3.1], [7.0, 3.1], [6.75, 0.2]], art: [1.65, 5.1, 1.35] },
    brake: { pts: [[-0.55, 0.6], [0.55, 0.6], [0.45, 2.8], [-0.45, 2.8]], y: 0.74 },
    missiles: [['sidewinder', 6.85, 0, 2.6, 1.15], ['amraam', 5.1, -0.56, 1.9]],
    bombs: { x: [2.35, 4.35], y: -0.7, z: 1.65 },
    hook: [-0.75, 4.6],
    gear: {
      nose: { pivot: [0, -0.55, -5.2], down: -5.4, stowed: [0, -0.15, -7.4], r: 0.45, twin: true },
      main: { pivot: [1.62, -0.55, 1.2], down: [2.35, 2], stowed: [1.15, -0.62, 3.3], r: 0.68, w: 0.42, flat: true },
      doors: [[1.65, 0.55, -1.0, 2.4, 4.1, false], [0.42, 0.02, -0.66, -7.6, -5.9, false], [0.42, 0.02, -0.68, -5.8, -4.8, true]],
    },
    marks: { name: [1.775, -0.22, 1.9], nose: [0.775, 0.07, -5.4], warn: [1.7, -0.28, -1.5], rescue: [1.14, 0.28, -2.9], wing: [4.3, 0.125, 1.5], glare: -7.3 },
  },
  f16: {
    color: 0x84909e, glass: 0x8a7236,
    body: [[-8.2, 0.02, 0.02], [-7.2, 0.24, 0.22], [-5.8, 0.48, 0.45, 0.02], [-4.2, 0.66, 0.62, 0.05], [-2.6, 0.85, 0.72, 0.05, 2.4], [-0.6, 1.25, 0.7, 0, 2.8],
      [1.6, 1.25, 0.66, 0, 2.8], [3.6, 0.95, 0.66, 0.05, 2.4], [5.2, 0.68, 0.66, 0.05], [6.0, 0.62, 0.6, 0.05]],
    canopy: [[-5.9, 0.03, 0.03, 0.45], [-5.0, 0.42, 0.46, 0.62], [-3.9, 0.5, 0.7, 0.68], [-2.8, 0.44, 0.58, 0.66], [-1.6, 0.06, 0.1, 0.62]],
    helmets: [[0.98, -3.9]], pitot: -8.8,
    // one big intake under the chin, one engine
    chin: { sections: [[-3.6, 0.66, 0.42, -0.9, 4], [-2, 0.72, 0.52, -0.85, 3], [0.5, 0.76, 0.46, -0.66, 3], [3, 0.4, 0.2, -0.4]], mouth: [1.15, 0.68, -0.9, -3.58] },
    nozzles: { at: [[0, 0.05]], z: 6.0, r: 0.64 },
    wing: {
      y: 0, main: [[1.0, -1.0], [4.75, 2.0], [4.75, 2.85], [1.0, 3.1]], strake: [[0.55, -4.6], [1.35, -0.9], [0.7, -0.9]],
      flap: [[1.2, 3.1], [2.6, 3.0], [2.6, 3.7], [1.2, 3.85]], aileron: [[2.65, 3.0], [4.5, 2.88], [4.5, 3.3], [2.65, 3.7]], nav: [4.7, 0.12, 2.1],
    },
    stab: { pts: [[0.85, 4.3], [2.85, 6.0], [2.85, 6.75], [0.85, 6.6]], z: 5.4, y: -0.05 },
    tail: { x: 0, y: 0.55, cant: 0, fin: [[1.4, 0], [4.9, 3.35], [5.75, 3.35], [5.3, 0]], rudder: [[5.3, 0.35], [5.76, 3.3], [6.35, 3.3], [6.2, 0.35]], art: [1.7, 4.7, 1.35] },
    ventral: { x: 0.5, y: -0.55, cant: 0.35, pts: [[3.4, 0], [4.3, -0.7], [5.0, -0.7], [5.0, 0]] },
    brake: { pts: [[-0.4, 3.2], [0.4, 3.2], [0.35, 4.6], [-0.35, 4.6]], y: 0.72 },
    missiles: [['sidewinder', 4.88, 0, 2.5, 1.1], ['amraam', 4.0, -0.46, 2.2]],
    bombs: { x: [1.75, 3.55], y: -0.75, z: 2.1 },
    gear: {
      nose: { pivot: [0, -1.25, -2.2], down: -2.4, stowed: [0, -1.0, -0.6], r: 0.36, twin: false },
      main: { pivot: [0.8, -0.65, 1.5], down: [1.3, 2.0], stowed: [0.75, -0.55, 0.1], r: 0.52, w: 0.32, flat: true },
      doors: [[0.95, 0.2, -0.82, 0.3, 2.1, false], [0.34, 0.02, -1.38, -2.4, -0.9, true]],
    },
    marks: { name: [1.29, -0.05, 1.0], nose: [0.68, 0.05, -5.0], warn: [0.77, -0.85, -2.6], rescue: [0.94, 0.22, -2.6], wing: [3.0, 0.13, 1.7], glare: -6.6 },
  },
  a10: {
    color: 0x66705f, glass: 0x4a6a72,
    body: [[-8.0, 0.1, 0.1, -0.05], [-7.5, 0.42, 0.42, -0.05, 2.4], [-6, 0.62, 0.68, 0, 2.6], [-4, 0.72, 0.82, 0.05, 2.8], [-2, 0.74, 0.8, 0, 2.8],
      [1, 0.72, 0.74, 0, 2.6], [4, 0.5, 0.55, 0.1], [6.5, 0.3, 0.34, 0.2], [7.9, 0.12, 0.14, 0.25]],
    canopy: [[-6.3, 0.03, 0.03, 0.6], [-5.6, 0.4, 0.42, 0.82], [-4.6, 0.46, 0.58, 0.9], [-3.6, 0.38, 0.46, 0.86], [-2.7, 0.04, 0.06, 0.76]],
    helmets: [[1.14, -4.6]], pitot: null,
    wing: {
      y: -0.5, thick: 0.24, main: [[0.6, -1.5], [3.0, -1.45], [8.55, -0.95], [8.75, -0.7], [8.75, 0.55], [3.0, 1.5], [0.6, 1.55]],
      flap: [[0.95, 1.52], [5.2, 1.13], [5.2, 1.75], [0.95, 2.15]], aileron: [[5.35, 1.1], [8.7, 0.56], [8.7, 1.15], [5.35, 1.75]], split: true, nav: [8.7, 0.05, -0.3],
    },
    stab: { pts: [[0.2, 6.2], [2.9, 6.4], [2.9, 7.6], [0.2, 7.8]], z: 6.9, y: 0.3 },
    tail: { x: 2.95, y: 0.3, cant: 0, fin: [[6.0, -0.6], [6.35, 2.0], [7.15, 2.0], [7.4, -0.6]], rudder: [[7.4, -0.5], [7.16, 1.95], [7.75, 1.95], [8.05, -0.5]], art: [0.8, 6.8, 1.0] },
    missiles: [['sidewinder', 6.45, -0.98, 0.1, 1], ['sidewinder', 7.05, -0.98, 0.1, 1], ['amraam', 6.0, -1.05, 0.1]],
    bombs: { x: [1.5, 4.95], y: -1.22, z: 0.35 },
    gear: {
      nose: { pivot: [0.3, -0.7, -4.4], down: -4.6, stowed: [0.3, -0.45, -6.2], r: 0.4, twin: false },
      main: { pivot: [2.65, -0.95, 0.9], down: [2.65, 0.6], stowed: [2.65, -0.98, -1.0], r: 0.6, w: 0.36, flat: false },
      doors: [[0.52, 0.12, -0.8, -5.9, -4.4, false]],
    },
    marks: { name: [0.75, -0.05, 0.6], nose: [0.66, 0.42, -3.0], wing: [6.6, -0.37, 0.0], glare: -6.8 },
  },
  f14: {
    color: 0xaab2ba, glass: 0x4a7288,
    body: [[-10.8, 0.02, 0.02, -0.05], [-9.6, 0.28, 0.26, -0.03], [-8, 0.52, 0.5], [-6, 0.7, 0.72, 0.08], [-3.5, 0.82, 0.82, 0.1, 2.4], [-1.5, 1.5, 0.66, 0, 3],
      [1, 2.2, 0.46, 0, 3.5], [3.5, 2.05, 0.38, 0, 3.5], [5.5, 1.2, 0.24, 0.05, 3], [7.0, 0.25, 0.12, 0.05]],
    canopy: [[-7.2, 0.03, 0.03, 0.56], [-6.2, 0.42, 0.45, 0.72], [-5.0, 0.5, 0.62, 0.82], [-3.6, 0.48, 0.56, 0.82], [-2.2, 0.36, 0.42, 0.76], [-0.9, 0.04, 0.06, 0.66]],
    helmets: [[1.14, -5.2], [1.12, -3.5]], pitot: -11.4,
    ducts: { x: 1.95, y: -0.45, mouth: [1.0, 1.3], sections: [[-2.9, 0.55, 0.7, 0, 7], [-1, 0.66, 0.72, 0, 5], [2, 0.76, 0.74, 0, 3], [5, 0.72, 0.7], [6.4, 0.62, 0.62]] },
    nozzles: { at: [[-1.95, -0.45], [1.95, -0.45]], z: 6.35, r: 0.63 },
    // the fixed glove, then the wing that swings from 20 to 68 degrees
    glove: [[0.6, -4.4], [3.55, 0.1], [3.55, 2.5], [1.4, 2.9]],
    wing: {
      y: 0.06, swing: [2.9, 1.1], main: [[2.3, -0.3], [9.75, 2.35], [9.75, 3.25], [2.3, 2.6]],
      flap: [[3.3, 2.66], [7.4, 3.02], [7.4, 3.65], [3.3, 3.45]], aileron: [[7.5, 3.03], [9.75, 3.23], [9.75, 3.7], [7.5, 3.6]], nav: [9.75, 0.2, 2.8],
    },
    stab: { pts: [[2.4, 4.7], [5.0, 7.4], [5.0, 8.3], [2.4, 8.0]], z: 6.5, y: -0.35 },
    tail: { x: 1.95, y: 0.2, cant: 0.09, fin: [[2.9, 0], [5.7, 2.95], [6.7, 2.95], [6.3, 0]], rudder: [[6.3, 0.25], [6.72, 2.9], [7.45, 2.9], [7.3, 0.25]], art: [1.6, 5.45, 1.45] },
    ventral: { x: 2.35, y: -1.05, cant: 0.28, pts: [[3.8, 0], [4.8, -0.6], [5.6, -0.6], [5.6, 0]] },
    brake: { pts: [[-0.6, 3.4], [0.6, 3.4], [0.5, 5.0], [-0.5, 5.0]], y: 0.44 },
    missiles: [['sidewinder', 2.95, -0.72, 0.3, 1.1], ['amraam', 3.4, -0.62, 0.7]],
    bombs: { x: [0.4, 1.0], y: -0.66, z: 2.3 },
    hook: [-0.42, 4.7],
    gear: {
      nose: { pivot: [0, -0.6, -5.6], down: -5.8, stowed: [0, -0.2, -7.8], r: 0.45, twin: true },
      main: { pivot: [2.3, -0.8, 1.2], down: [2.65, 1.7], stowed: [2.2, -0.8, -0.8], r: 0.62, w: 0.36, flat: true },
      doors: [[2.45, 1.45, -1.18, -0.9, 1.6, false], [0.4, 0.02, -0.7, -7.9, -6.2, false]],
    },
    marks: { name: [2.74, -0.45, 2.2], nose: [0.72, 0.07, -5.9], warn: [2.52, -0.45, -2.2], rescue: [0.9, 0.3, -3.6], wing: [6.2, 0.19, 2.3], glare: -7.9 },
  },
  f35c: {
    color: 0x5c6470, glass: 0x93793a,
    body: [[-8.4, 0.02, 0.02, -0.05, 1.4], [-7.2, 0.45, 0.34, -0.02, 1.5], [-5.6, 0.85, 0.55, 0, 1.6], [-3.6, 1.2, 0.72, 0, 1.8], [-1.5, 1.65, 0.8, 0, 2.4],
      [1.0, 1.72, 0.76, 0, 3], [3.2, 1.36, 0.66, 0, 2.8], [5.0, 0.76, 0.63], [6.0, 0.66, 0.62]],
    canopy: [[-6.4, 0.03, 0.03, 0.45], [-5.4, 0.42, 0.43, 0.62], [-4.3, 0.52, 0.6, 0.68], [-3.2, 0.42, 0.47, 0.66], [-2.1, 0.05, 0.08, 0.64]],
    helmets: [[0.96, -4.3]], pitot: null,
    ducts: { x: 1.3, y: -0.2, mouth: [0.62, 0.92], sections: [[-3.2, 0.34, 0.5, 0, 5], [-1.5, 0.46, 0.56, 0, 4], [0.8, 0.3, 0.36]] },
    nozzles: { at: [[0, 0]], z: 6.0, r: 0.66 },
    wing: {
      y: 0.05, main: [[1.5, -1.4], [6.55, 2.0], [6.55, 2.9], [1.5, 3.4]],
      flap: [[1.7, 3.4], [3.9, 3.18], [3.9, 4.3], [1.7, 4.65]], aileron: [[4.0, 3.17], [6.5, 2.92], [6.5, 3.6], [4.0, 4.25]], nav: [6.5, 0.18, 2.5],
    },
    stab: { pts: [[1.4, 4.6], [4.1, 6.5], [4.1, 7.5], [2.3, 8.0], [1.4, 7.2]], z: 6.0, y: -0.1 },
    tail: { x: 1.3, y: 0.4, cant: 0.42, fin: [[2.4, 0], [4.9, 2.6], [5.9, 2.6], [5.2, 0]], rudder: [[5.2, 0.2], [5.9, 2.55], [6.55, 2.55], [6.2, 0.2]], art: [1.3, 4.6, 1.1] },
    missiles: [], // carried inside
    bombs: { x: [0.45, 1.05], y: -0.45, z: 0.8 },
    hook: [-0.66, 3.7],
    gear: {
      nose: { pivot: [0, -0.6, -4.6], down: -4.8, stowed: [0, -0.3, -6.4], r: 0.45, twin: true },
      main: { pivot: [1.55, -0.65, 1.3], down: [2.1, 1.8], stowed: [1.05, -0.45, 0.2], r: 0.62, w: 0.38, flat: true },
      doors: [[1.5, 0.45, -0.78, 0.2, 2.0, false], [0.4, 0.02, -0.66, -6.6, -5.0, false]],
    },
    marks: { name: [1.76, -0.02, 1.6], nose: [0.95, 0.02, -5.2], wing: [4.0, 0.14, 1.9], glare: -6.9 },
  },
  f22: {
    color: 0x747e8b, glass: 0x9a7a30,
    body: [[-10.4, 0.02, 0.02, -0.05, 1.2], [-9, 0.5, 0.32, -0.02, 1.3], [-7, 0.95, 0.55, 0, 1.4], [-4.6, 1.35, 0.72, 0, 1.6], [-2, 1.9, 0.76, 0, 2.2],
      [1, 2.1, 0.66, 0, 3], [3.5, 1.8, 0.55, 0, 3], [5.6, 1.45, 0.42, 0, 3], [6.6, 1.3, 0.34, 0, 3]],
    canopy: [[-7.4, 0.03, 0.03, 0.45], [-6.2, 0.45, 0.47, 0.66], [-5.0, 0.55, 0.64, 0.72], [-3.8, 0.44, 0.48, 0.68], [-2.4, 0.05, 0.08, 0.66]],
    helmets: [[1.0, -5.0]], pitot: null,
    ducts: { x: 1.65, y: -0.12, mouth: [0.76, 1.05], sections: [[-3.8, 0.42, 0.55, 0, 6], [-2, 0.56, 0.62, 0, 5], [0.5, 0.4, 0.42, 0, 3]] },
    nozzles: { at: [[-0.72, -0.04], [0.72, -0.04]], z: 6.5, r: 0.56, flat: true },
    wing: {
      y: 0, main: [[1.8, -2.2], [6.8, 1.9], [6.8, 2.7], [1.8, 4.2]],
      flap: [[2.0, 4.15], [4.2, 3.5], [4.2, 4.45], [2.0, 5.15]], aileron: [[4.3, 3.46], [6.65, 2.76], [6.65, 3.35], [4.3, 4.35]], nav: [6.75, 0.14, 2.3],
    },
    stab: { pts: [[1.6, 5.2], [4.4, 7.0], [4.4, 8.0], [3.0, 8.7], [1.6, 7.9]], z: 6.7, y: 0 },
    tail: { x: 1.7, y: 0.35, cant: 0.48, fin: [[2.2, 0], [4.6, 3.05], [6.0, 3.05], [6.2, 0]], rudder: [[6.2, 0.2], [6.0, 3.0], [6.7, 3.0], [7.1, 0.2]], art: [1.4, 4.6, 1.35] },
    missiles: [],
    bombs: { x: [0.5, 1.15], y: -0.45, z: 0.8 },
    gear: {
      nose: { pivot: [0, -0.62, -5.0], down: -5.2, stowed: [0, -0.3, -6.9], r: 0.46, twin: false },
      main: { pivot: [1.75, -0.6, 1.5], down: [2.2, 2.0], stowed: [1.7, -0.5, 0.2], r: 0.62, w: 0.38, flat: true },
      doors: [[1.95, 0.85, -0.7, 0.2, 2.1, false], [0.4, 0.02, -0.58, -7.1, -5.4, false]],
    },
    marks: { name: [2.12, -0.02, 2.2], nose: [1.05, 0.02, -6.2], wing: [4.4, 0.09, 1.9], glare: -8.4 },
  },
};
const CODES = { hornet: 'SS 01', f16: 'SS 16', a10: 'SS 10', f14: 'SS 14', f35c: 'SS 35', f22: 'SS 22' };
export const jetColor = (type) => (MODELS[type] ?? MODELS.hornet).color;

/** Where Mk 82s hang, in the order they are kept: the last entry is dropped first. */
export function bombStations(type = 'hornet') {
  const { x, y, z } = (MODELS[type] ?? MODELS.hornet).bombs;
  return [x[0] - 0.2, x[0] + 0.2, x[1] - 0.2, x[1] + 0.2].flatMap((d) => [[-d, y, z], [d, y, z]]);
}

export function makeJet(color, scale = 1, livery = 'enemy', type = 'hornet') {
  const M = MODELS[type] ?? MODELS.hornet, spec = planeById(type);
  const jet = new THREE.Group();
  const own = livery === 'player';
  const skin = own ? paint(color) : metal(color);
  const trim = metal(new THREE.Color(color).multiplyScalar(0.78).getHex());
  const dark = metal(0x14171b), steel = metal(0x6a6560, { metalness: 0.75, roughness: 0.38 });
  const white = metal(0xd9dde2), tyre = metal(0x0c0c0c, { roughness: 0.9, metalness: 0 });
  const glass = metal(M.glass, { metalness: 0.7, roughness: 0.1, transparent: true, opacity: 0.72 });
  const surfaces = { flaps: [], ailerons: [], stabs: [], rudders: [], doors: [], flames: [], glows: [], petals: [], vanes: [], sweep: [], stowed: [], brake: null };
  const box = (parent, w, h, d, mat, x, y, z) => mesh(parent, cached(geoCache, `b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d)), mat, x, y, z);

  // Fuselage, canopy and pilot
  mesh(jet, loft(`${type}body`, M.body), skin);
  mesh(jet, loft(`${type}canopy`, M.canopy), glass);
  for (const [y, z] of M.helmets) mesh(jet, cached(geoCache, 'helmet', () => new THREE.SphereGeometry(0.24, 10, 8)), white, 0, y, z);
  if (M.pitot) mesh(jet, cached(geoCache, 'pitot', () => new THREE.CylinderGeometry(0.03, 0.03, 1.3, 6).rotateX(Math.PI / 2)), steel, 0, -0.05, M.pitot);

  // Intakes
  if (M.ducts) {
    const { x, y, mouth: [w, h], lip, sections } = M.ducts;
    for (const s of [-1, 1]) {
      mesh(jet, loft(`${type}duct${s}`, sections), skin, s * x, y, 0);
      mesh(jet, cached(geoCache, `mouth${w}x${h}`, () => new THREE.PlaneGeometry(w, h)), dark, s * x, y, sections[0][0] - 0.02);
      if (lip) mesh(jet, cached(geoCache, 'lip', () => new THREE.TorusGeometry(0.66, 0.07, 6, 4).rotateZ(Math.PI / 4).scale(1.05, 1.05, 1)), trim, s * x, y, sections[0][0]);
    }
  }
  if (M.chin) {
    const [w, h, y, z] = M.chin.mouth;
    mesh(jet, loft(`${type}chin`, M.chin.sections), skin);
    mesh(jet, cached(geoCache, `oval${w}x${h}`, () => new THREE.CircleGeometry(0.5, 24).scale(w, h, 1)), dark, 0, y, z - 0.04);
  }

  // Exhausts: round petal nozzles, or the Raptor's flat vectoring paddles
  const N = M.nozzles;
  if (N) {
    const k = N.r / 0.62;
    const petalGeo = cached(geoCache, 'petal', () => {
      const g = new THREE.BoxGeometry(0.27, 0.05, 1.35, 1, 1, 1).translate(0, 0, 0.675);
      const at = g.attributes.position;
      for (let i = 0; i < at.count; i++) if (at.getZ(i) > 0.6) at.setX(i, at.getX(i) * 0.7);
      return g;
    });
    for (const [x, y] of N.at) {
      if (N.flat) {
        for (const up of [-1, 1]) {
          const vane = new THREE.Group();
          vane.position.set(x, y + up * 0.3, N.z);
          box(vane, 1.15, 0.09, 1.15, up > 0 ? trim : dark, 0, 0, 0.55);
          jet.add(vane);
          surfaces.vanes.push(vane);
        }
      } else {
        for (let i = 0; i < 14; i++) {
          const spoke = new THREE.Group();
          spoke.position.set(x, y, N.z);
          spoke.rotation.z = (i / 14) * Math.PI * 2;
          spoke.scale.set(k, k, 1);
          surfaces.petals.push(mesh(spoke, petalGeo, i % 2 ? steel : dark, 0, 0.62, 0));
          jet.add(spoke);
        }
      }
      const glow = mesh(jet, cached(geoCache, 'core', () => new THREE.CircleGeometry(0.44, 16)),
        new THREE.MeshBasicMaterial({ color: 0x331006, side: THREE.DoubleSide }), x, y, N.z + (N.flat ? 0.6 : 1));
      glow.userData.size = N.flat ? [1.15 * k, 0.55 * k] : [k, k];
      surfaces.glows.push(glow);
      const flame = new THREE.Group();
      flame.position.set(x, y, N.z + 1.25);
      for (const [r, len, c, o] of [[0.4, 4.6, 0xff6a1a, 0.55], [0.23, 2.8, 0xfff0c0, 0.9]]) {
        mesh(flame, cached(geoCache, `flame${r}`, () => new THREE.ConeGeometry(r, len, 12, 1, true).rotateX(Math.PI / 2).translate(0, 0, len / 2)),
          new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      }
      flame.userData.size = N.flat ? [1.3 * k, 0.65 * k] : [k, k];
      jet.add(flame);
      surfaces.flames.push(flame);
    }
  }

  if (type === 'a10') { // podded fan engines high on the back, the big cannon, and the wheel pods
    const nacelle = [[1.1, 0.62, 0.62], [1.7, 0.76, 0.76], [3.4, 0.7, 0.7], [4.7, 0.46, 0.46]];
    for (const s of [-1, 1]) {
      mesh(jet, loft('a10nacelle', nacelle), skin, s * 1.5, 1.05, 0);
      mesh(jet, cached(geoCache, 'fanface', () => new THREE.CircleGeometry(0.6, 24)), dark, s * 1.5, 1.05, 1.08);
      mesh(jet, cached(geoCache, 'spinner', () => new THREE.ConeGeometry(0.2, 0.4, 14).rotateX(-Math.PI / 2)), white, s * 1.5, 1.05, 0.95);
      mesh(jet, cached(geoCache, 'fanlip', () => new THREE.TorusGeometry(0.63, 0.07, 8, 24)), trim, s * 1.5, 1.05, 1.1);
      mesh(jet, cached(geoCache, 'exhaust', () => new THREE.CircleGeometry(0.42, 18)), dark, s * 1.5, 1.05, 4.72);
      box(jet, 0.9, 0.16, 2.2, trim, s * 0.75, 0.75, 2.8);
      mesh(jet, loft('a10pod', [[-1.7, 0.02, 0.02], [-1.0, 0.34, 0.34], [0.9, 0.34, 0.32], [2.2, 0.04, 0.04, 0.2]]), skin, s * 2.65, -0.9, 0);
      // stowed, the main wheels still stick out of the pods, as on the real thing
      const peek = mesh(jet, cached(geoCache, 'peek', () => new THREE.CylinderGeometry(0.46, 0.46, 0.3, 18).rotateZ(Math.PI / 2)), tyre, s * 2.65, -1.05, -0.9);
      surfaces.stowed.push(peek);
    }
    for (const [x, y] of [[0, 0.11], [0.095, 0.055], [0.095, -0.055], [0, -0.11], [-0.095, -0.055], [-0.095, 0.055], [0, 0]]) {
      mesh(jet, cached(geoCache, 'barrel', () => new THREE.CylinderGeometry(0.04, 0.04, 1.2, 6).rotateX(Math.PI / 2)), dark, x, -0.3 + y, -8.2);
    }
  }
  if (type === 'f35c' || type === 'f22') { // the chine that runs from the nose into the wing roots
    for (const s of [-1, 1]) {
      const edge = type === 'f22' ? [[0, -10.3], [1.0, -7], [1.9, -2.4], [1.2, -2.4], [0.5, -7]] : [[0, -8.3], [0.9, -5.6], [1.75, -1.3], [1.1, -1.3], [0.45, -5.6]];
      mesh(jet, plate(edge.map(([x, z]) => [s * x, z]), 0.09), trim);
    }
  }

  // Wings
  const W = M.wing, wings = {}; // -1 left, 1 right: markings ride on these, so they sweep with a swing wing
  for (const s of [-1, 1]) {
    const m = (pts) => pts.map(([x, z]) => [s * x, z]);
    const wing = new THREE.Group();
    wing.position.y = W.y;
    let holder = jet;
    if (W.swing) { // everything on the outer wing turns about one pin
      const pin = new THREE.Group(), [px, pz] = W.swing;
      pin.position.set(s * px, 0, pz);
      wing.position.set(-s * px, W.y, -pz);
      jet.add(pin);
      surfaces.sweep.push({ pin, side: s });
      holder = pin;
    }
    holder.add(wing);
    wings[s] = wing;
    if (s === 1) jet.userData.wing = wing;
    mesh(wing, plate(m(W.main), W.thick ?? 0.2), skin);
    if (W.strake) mesh(wing, plate(m(W.strake), 0.12), trim);
    if (M.glove) mesh(jet, plate(m(M.glove), 0.26), skin, 0, 0.14, 0);
    const [fa, fb] = W.flap, [aa, ab] = W.aileron;
    surfaces.flaps.push(hinged(wing, plate(m(W.flap), 0.12), trim, [s * fa[0], 0, fa[1]], [s * fb[0], 0, fb[1]]));
    // the A-10's ailerons split open top and bottom to make its airbrake
    for (const split of W.split ? [-1, 1] : [0]) {
      const ail = hinged(wing, plate(m(W.aileron), 0.09), trim, [s * aa[0], 0, aa[1]], [s * ab[0], 0, ab[1]]);
      ail.position.y += split * 0.05;
      ail.userData.side = s;
      ail.userData.split = split;
      surfaces.ailerons.push(ail);
    }
    const [nx, ny, nz] = W.nav;
    mesh(wing, cached(geoCache, 'nav', () => new THREE.SphereGeometry(0.11, 6, 4)),
      new THREE.MeshBasicMaterial({ color: s < 0 ? 0xff2a2a : 0x2aff5a }), s * nx, ny, nz);

    // Missiles on rails and pylons
    for (const [kind, x, y, z, size] of M.missiles) {
      const rail = mesh(jet, missileGeometry(kind), missileMaterial(), s * x, y, z);
      if (size) rail.scale.setScalar(size);
      else box(jet, 0.1, Math.max(0.15, Math.abs(W.y - y) - 0.12), 1.4, trim, s * x, (y + W.y) / 2 + 0.03, z + 0.1);
      if (type === 'a10' && size) box(jet, 0.1, 0.4, 0.9, trim, s * x, y + 0.26, z);
    }

    // All-moving tailplane
    const T = M.stab, xs = T.pts.map((pt) => pt[0]), x0 = Math.min(...xs), x1 = Math.max(...xs);
    surfaces.stabs.push(hinged(jet, plate(m(T.pts), 0.12), skin, [s * x0, T.y, T.z], [s * x1, T.y, T.z]));
    surfaces.stabs.at(-1).userData.panel.position.y += T.y;
  }

  // Fins with rudders: twin, or the single fin of an F-16
  const F = M.tail;
  for (const s of F.x ? [-1, 1] : [1]) {
    const tail = new THREE.Group();
    tail.position.set(s * F.x, F.y, 0);
    tail.rotation.z = -s * F.cant;
    jet.add(tail);
    mesh(tail, fin(F.fin), skin);
    const [ay, az, size] = F.art;
    if (own) {
      // Tomcats wear the black tails
      const art = type === 'f14' ? tailArt(CODES[type], '#d63b2f', '#141820') : tailArt(CODES[type], '#d63b2f');
      for (const face of F.x ? [s] : [-1, 1]) decal(tail, type === 'f14' ? 'tail14' : `tail${type}`, art, size, size, face * 0.075, ay, az, 0, face * Q);
    }
    const [ra, rb] = F.rudder;
    const rudder = hinged(tail, fin(F.rudder, 0.09), trim, [0, ra[1], ra[0]], [0, rb[1], rb[0]]);
    rudder.userData.toe = F.x ? s : 0;
    surfaces.rudders.push(rudder);
  }
  if (M.ventral) {
    const V = M.ventral;
    for (const s of [-1, 1]) {
      const keel = new THREE.Group();
      keel.position.set(s * V.x, V.y, 0);
      keel.rotation.z = s * V.cant;
      jet.add(keel);
      mesh(keel, fin(V.pts, 0.08), trim);
    }
  }

  // Markings
  const K = M.marks, [wx, wy, wz] = K.wing, up = wy - W.y;
  if (own) {
    for (const s of [-1, 1]) {
      decal(jet, 'name', words('SKY STRIKE', '#161d29', 74), type === 'a10' || type === 'f16' ? 2.4 : 3.2, type === 'a10' || type === 'f16' ? 0.4 : 0.52, s * K.name[0], K.name[1], K.name[2], 0, s * Q, 768, 128);
      decal(jet, 'nose', words('101', '#141a24', 100), 0.95, 0.48, s * K.nose[0], K.nose[1], K.nose[2], 0, s * Q, 256, 128);
      if (K.warn) decal(jet, `warn${s}`, warning, 0.6, 0.6, s * K.warn[0], K.warn[1], K.warn[2], 0, s * Q);
      if (K.rescue) decal(jet, 'rescue', words('\u25C0 RESCUE', '#f0c23c', 54), 1.2, 0.26, s * K.rescue[0], K.rescue[1], K.rescue[2], 0, s * (Q - 0.1), 384, 80);
      if (type === 'hornet') decal(jet, 'strip', (c) => { c.fillStyle = '#d8f26a'; c.fillRect(0, 90, 256, 76); }, 1.3, 0.2, s * 0.62, -0.05, -6.8, 0, s * (Q - 0.13));
      if (type === 'a10') decal(jet, `shark${s}`, shark(s), 2.3, 0.86, s * 0.66, -0.2, -6.55, 0, s * (Q - 0.07), 512, 192);
    }
    decal(wings[-1], 'insigniaL', insignia('#1b2330', '#1b2330'), 1.7, 1.7, -wx, up, wz, -Q);
    if (type !== 'f16' && type !== 'f22') decal(wings[1], 'code', words('SKY STRIKE', '#111722', 80), 2.6, 0.52, wx - 0.7, up, wz + 0.4, -Q, 0, 640, 128);
    decal(wings[1], 'insigniaR', insignia('#1b2330', '#e8c65a'), 0.9, 0.9, type === 'f16' ? wx : wx - 1.2, up, wz - 0.65, -Q);
    decal(jet, 'glare', (c) => { c.fillStyle = '#20252d'; c.beginPath(); c.moveTo(128, 0); c.lineTo(200, 256); c.lineTo(56, 256); c.fill(); }, 0.8, 2.2, 0, type === 'f16' ? 0.56 : type === 'a10' ? 0.82 : 0.7, K.glare, -Q + 0.14);
  } else {
    for (const s of [-1, 1]) decal(wings[s], 'enemy', insignia('#e03a2e', '#e03a2e'), 1.9, 1.9, s * wx, up, wz, -Q);
  }

  if (M.brake) {
    const { pts, y } = M.brake, [a, b] = pts;
    surfaces.brake = hinged(jet, plate(pts, 0.08), trim, [a[0], y, a[1]], [b[0], y, b[1]]);
  }

  // Tailhook, stowed flat under the tail until lowered. Only the Navy jets carry one.
  const hook = new THREE.Group();
  if (M.hook) {
    hook.position.set(0, M.hook[0], M.hook[1]);
    mesh(hook, cached(geoCache, 'hookbar', () => new THREE.CylinderGeometry(0.07, 0.07, 3.0, 8).rotateX(Math.PI / 2).translate(0, 0, 1.5)), metal(0x3a4048));
    box(hook, 0.22, 0.34, 0.3, metal(0xd8b23c), 0, -0.1, 3.0);
    if (own) jet.add(hook);
  }

  // External tanks, shown only when fitted, each on a pylon
  const tanks = spec.tanks.map(([x, y, z]) => {
    const t = new THREE.Group();
    t.add(makeTank());
    const gap = x ? Math.max(0.1, (type === 'f14' ? -0.95 : W.y) - (y + 0.4)) : 0.3;
    box(t, 0.14, gap, 1.5, trim, 0, 0.4 + gap / 2, 0.1);
    t.position.set(x, y, z);
    t.visible = false;
    jet.add(t);
    return t;
  });

  // Landing gear: every leg swings from its own pin into the well, some turning the wheel flat
  const legs = [];
  const rim = metal(0xf2f4f7, { metalness: 0.1 }), chrome = metal(0xcfd6de, { metalness: 0.6, roughness: 0.25 });
  const UP = new THREE.Vector3(0, 1, 0);
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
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
  const G = M.gear;
  const nose = addLeg(V3(...G.nose.pivot), V3(G.nose.pivot[0], -(FLIGHT.gearHeight - G.nose.r), G.nose.down), V3(...G.nose.stowed),
    G.nose.r, G.nose.twin ? 0.24 : 0.3, G.nose.twin ? [-0.23, 0.23] : [0], false);
  mesh(nose, new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshBasicMaterial({ color: 0xfff6c8 }), 0, -0.9, -0.32);
  for (const side of [-1, 1]) {
    const { pivot, down, stowed, r, w, flat } = G.main;
    addLeg(V3(side * pivot[0], pivot[1], pivot[2]), V3(side * down[0], -(FLIGHT.gearHeight - r), down[1]), V3(side * stowed[0], stowed[1], stowed[2]), r, w, [0], flat);
  }
  // Doors: hinged along one edge, hanging down when open.
  for (const side of [-1, 1]) {
    for (const [hingeX, innerX, y, z0, z1, stays] of G.doors) {
      const h = side * hingeX, i = side * innerX;
      const d = hinged(jet, plate([[h, z0], [i, z0], [i, z1], [h, z1]], 0.05), trim, [h, y, z0], [h, y, z1]);
      d.userData.panel.position.y += y;
      d.userData.open = side * 1.5;
      d.userData.stays = stays;
      surfaces.doors.push(d);
    }
  }

  // Strike missions: pylons with twin racks. Stealth jets carry their bombs inside, out of sight.
  const racks = new THREE.Group();
  jet.add(racks);
  const B = M.bombs;
  if (!spec.internal) {
    for (const x of [-B.x[1], -B.x[0], B.x[0], B.x[1]]) {
      box(racks, 0.1, Math.max(0.1, (type === 'f14' ? -0.35 : W.y) - (B.y + 0.3)), 1.2, metal(0x6f7a88), x, ((type === 'f14' ? -0.35 : W.y) + B.y + 0.3) / 2, B.z + 0.1);
      box(racks, 0.5, 0.13, 0.85, metal(0x59626e), x, B.y + 0.23, B.z + 0.05);
    }
  }
  const bombs = bombStations(type).map(([x, y, z]) => {
    const b = mesh(jet, missileGeometry('bomb'), missileMaterial(), x, y, z);
    b.scale.setScalar(1.25);
    return b;
  });

  Object.assign(jet.userData, { type, internal: !!spec.internal, noAfterburner: !!spec.noAfterburner, racks, bombs, surfaces, legs, tanks, hook, pose: { pitch: 0, roll: 0, flaps: 0, brake: 0 } });
  jet.scale.setScalar(scale);
  animateJet(jet, { gear: 0, throttle: 0.7 }, 1);
  return jet;
}
/** state: {pitch, roll (-1..1), flaps (0..1), brake, gear (0 up..1 down), throttle, speed (m/s), tanks (0..2), bombs (count, only on strike missions)} */
export function animateJet(jet, state, dt) {
  const { surfaces: s, legs, pose, internal, noAfterburner } = jet.userData;
  const k = Math.min(1, dt * 7);
  for (const key of ['pitch', 'roll', 'flaps', 'brake']) pose[key] += ((state[key] ? +state[key] : 0) - pose[key]) * k;
  // Positive angle drops the trailing edge.
  for (const f of s.flaps) swing(f, pose.flaps * 0.75);
  for (const a of s.ailerons) swing(a, pose.roll * a.userData.side * -0.5 - pose.brake * a.userData.split * 0.8);
  for (const t of s.stabs) swing(t, -pose.pitch * 0.38);
  // jets with no airbrake panel toe their rudders out instead
  for (const r of s.rudders) swing(r, pose.roll * 0.4 + (s.brake ? 0 : pose.brake * r.userData.toe * 0.55));
  if (s.brake) swing(s.brake, -pose.brake * 0.85);
  for (const v of s.vanes) v.rotation.x = pose.pitch * 0.32;
  // Swing wings: spread for take-off and landing, swept right back when fast
  if (s.sweep.length) {
    const want = THREE.MathUtils.smoothstep(state.speed ?? 0, 140, 300);
    pose.sweep = (pose.sweep ?? want) + (want - (pose.sweep ?? want)) * Math.min(1, dt * 1.5);
    for (const { pin, side } of s.sweep) pin.rotation.y = -side * pose.sweep * 0.84;
  }

  const gear = state.gear ?? 0;
  // Sequence: doors open, legs travel, then the large doors close again.
  const travel = THREE.MathUtils.smoothstep(gear, 0.15, 0.85);
  for (const { leg, wheel, swingUp, turn } of legs) {
    leg.quaternion.identity().slerp(swingUp, 1 - travel);
    wheel.quaternion.identity().slerp(turn, 1 - travel);
    leg.visible = gear > 0.1;
  }
  for (const w of s.stowed) w.visible = gear <= 0.1;
  for (const d of s.doors) {
    const open = d.userData.stays ? Math.min(1, gear / 0.15) : Math.min(1, gear / 0.15, (1 - gear) / 0.15);
    swing(d, d.userData.open * Math.max(0, open));
  }

  pose.hook = (pose.hook ?? 0) + ((state.hook ? 1 : 0) - (pose.hook ?? 0)) * Math.min(1, dt * 3);
  jet.userData.hook.rotation.x = pose.hook * 0.62;

  jet.userData.racks.visible = state.bombs !== undefined;
  jet.userData.bombs.forEach((b, i) => (b.visible = !internal && i < (state.bombs ?? 0)));

  const fitted = state.tanks ?? 0;
  jet.userData.tanks.forEach((t, i) => (t.visible = fitted > (i === 2 ? 1 : 0)));

  const power = state.throttle ?? 0, ab = power > 0.92 && !noAfterburner;
  const flicker = 0.9 + Math.random() * 0.2;
  for (const f of s.flames) {
    f.visible = power > 0.3;
    const [fx, fy] = f.userData.size;
    f.scale.set(fx * (ab ? 1.1 : 0.75), fy * (ab ? 1.1 : 0.75), (ab ? 1.15 : power * 0.3) * flicker);
  }
  // Petals: relaxed at idle, squeeze shut at military power, flare wide in afterburner.
  const target = ab ? -0.12 : 0.04 + Math.min(1, power / 0.92) * 0.17;
  pose.nozzle = (pose.nozzle ?? target) + (target - (pose.nozzle ?? target)) * Math.min(1, dt * 4);
  for (const petal of s.petals) petal.rotation.x = pose.nozzle;
  const mouth = (0.62 - 1.35 * Math.sin(pose.nozzle)) / 0.62;
  for (const g of s.glows) g.scale.set(g.userData.size[0] * (s.petals.length ? mouth : 1), g.userData.size[1] * (s.petals.length ? mouth : 1), 1);
  for (const g of s.glows) g.material.color.setRGB(0.08 + power * 0.95, 0.03 + power * power * 0.45, 0.02 + (ab ? 0.2 : 0));
}
