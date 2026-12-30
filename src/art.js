// Menu artwork, all made on the device: store and hostile pictures rendered from 3D models,
// mission charts drawn from the real terrain, and squadron patches.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeJet, makeTank, animateJet, jetColor } from './jet.js';
import { makeGroundTarget } from './targets.js';
import { missileGeometry, missileMaterial } from './missile.js';
import { THEMES, setTheme, heightAt } from './terrain.js';
import { RUNWAY } from './config.js';
import { CARRIER } from './bases.js';

// ---------------------------------------------------------------- 3D pictures

const mat = (color, roughness = 0.45, metalness = 0.55, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, side: THREE.DoubleSide, ...extra });
const M = {
  gun: mat(0x565d68, 0.34, 0.85), dark: mat(0x23272e, 0.5, 0.6), steel: mat(0xb8bfc8, 0.26, 0.9), body: mat(0x8d98a4, 0.42, 0.5),
  olive: mat(0x56603f, 0.6, 0.2), brass: mat(0xd2a24a, 0.3, 0.85), copper: mat(0xc56b3d, 0.3, 0.8), red: mat(0xc02d22, 0.38, 0.25),
  yellow: mat(0xf2b31f, 0.4, 0.2), white: mat(0xe4e8ec, 0.45, 0.2),
};
const glowing = (color, opacity = 1) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });

const group = () => new THREE.Group();
function add(parent, geo, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}
const tube = (r1, r2, len, n = 24, open = false) => new THREE.CylinderGeometry(r1, r2, len, n, 1, open).rotateX(Math.PI / 2);
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const ball = (r) => new THREE.SphereGeometry(r, 20, 14);
function slab(points, thick) { // a plate from a side profile of [z, y]
  const s = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  return new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2 }).rotateY(-Math.PI / 2).translate(thick / 2, 0, 0);
}
const missile = (parent, kind, x = 0, y = 0, z = 0, scale = 1) => {
  const m = add(parent, missileGeometry(kind), missileMaterial(), x, y, z);
  m.scale.setScalar(scale);
  return m;
};

function cannon(barrels, radius, length, drum) {
  const g = group();
  for (let i = 0; i < barrels; i++) {
    const a = (i / barrels) * Math.PI * 2, x = Math.cos(a) * radius, y = Math.sin(a) * radius;
    add(g, tube(radius * 0.25, radius * 0.25, length), M.gun, x, y, -length / 2);
    add(g, tube(radius * 0.33, radius * 0.33, 0.16), M.steel, x, y, -length);
    add(g, tube(radius * 0.13, radius * 0.13, 0.03), M.dark, x, y, -length - 0.09);
  }
  add(g, tube(radius * 0.3, radius * 0.3, length), M.dark, 0, 0, -length / 2);
  for (const k of [0.32, 0.66, 0.94]) add(g, new THREE.TorusGeometry(radius, radius * 0.2, 10, 30), M.steel, 0, 0, -length * k);
  add(g, tube(radius * 1.45, radius * 1.45, 0.5), M.body, 0, 0, 0.2);
  add(g, tube(drum, drum, 0.95), M.dark, 0, -radius * 0.2, 0.9);
  for (const z of [0.5, 1.3]) add(g, new THREE.TorusGeometry(drum, 0.05, 8, 30), M.steel, 0, -radius * 0.2, z);
  for (let i = 0; i < 9; i++) { // linked rounds feeding in
    const t = i / 8, p = new THREE.Vector3(drum + 0.18 + Math.sin(t * 2.6) * 0.45, -0.05 - t * 0.95, 0.95 - t * 0.5);
    const shell = group();
    add(shell, tube(0.07, 0.07, 0.42), M.brass);
    add(shell, tube(0.005, 0.07, 0.18), M.copper, 0, 0, -0.29);
    shell.position.copy(p);
    g.add(shell);
  }
  return g;
}

function railgun() {
  const g = group();
  for (const y of [0.24, -0.24]) {
    add(g, box(0.22, 0.14, 4.2), M.steel, 0, y, -1.4);
    add(g, box(0.05, 0.03, 4.1), glowing(0x55d8ff), 0, y - Math.sign(y) * 0.09, -1.4);
  }
  for (let i = 0; i < 6; i++) add(g, new THREE.TorusGeometry(0.42, 0.09, 10, 28), M.copper, 0, 0, -3 + i * 0.6);
  add(g, box(0.95, 1.05, 1.5), M.dark, 0, 0, 1.3);
  for (let i = 0; i < 4; i++) add(g, tube(0.17, 0.17, 1.2), M.body, i < 2 ? -0.62 : 0.62, i % 2 ? 0.24 : -0.24, 1.3);
  for (let i = 0; i < 5; i++) add(g, box(1, 0.05, 0.08), glowing(0x2f9dff, 0.8), 0, 0.54, 0.75 + i * 0.27);
  add(g, ball(0.17), glowing(0x8fe6ff), 0, 0, -3.55);
  return g;
}

function swarmPod() {
  const g = group();
  add(g, tube(0.62, 0.62, 2.4, 30, true), M.olive);
  add(g, tube(0.62, 0.34, 0.7, 30), M.olive, 0, 0, 1.55);
  add(g, new THREE.CircleGeometry(0.6, 30), M.dark, 0, 0, -1.14);
  add(g, new THREE.TorusGeometry(0.61, 0.045, 8, 36), M.steel, 0, 0, -1.2);
  add(g, tube(0.635, 0.635, 0.14, 30, true), M.yellow, 0, 0, -0.75);
  for (let i = 0; i < 7; i++) {
    const a = (i / 6) * Math.PI * 2, r = i === 6 ? 0 : 0.39;
    add(g, new THREE.TorusGeometry(0.14, 0.025, 6, 18), M.steel, Math.cos(a) * r, Math.sin(a) * r, -1.17);
    if (i % 2 === 0) add(g, new THREE.ConeGeometry(0.11, 0.3, 14).rotateX(-Math.PI / 2), M.white, Math.cos(a) * r, Math.sin(a) * r, -1.28);
  }
  add(g, box(0.18, 0.3, 1.2), M.body, 0, 0.72, 0.2);
  missile(g, 'rocket', 0.55, -0.35, -2.7);
  missile(g, 'rocket', -0.25, 0.55, -3.3);
  return g;
}

function laserPod() {
  const g = group();
  add(g, tube(0.45, 0.45, 2.6), M.body);
  add(g, tube(0.45, 0.2, 0.7), M.body, 0, 0, 1.65);
  add(g, ball(0.46), M.dark, 0, 0, -1.3);
  add(g, new THREE.TorusGeometry(0.22, 0.06, 10, 26), M.steel, 0, 0, -1.73);
  add(g, new THREE.CircleGeometry(0.2, 26), glowing(0x6ffaff), 0, 0, -1.74);
  add(g, tube(0.035, 0.035, 2.4), glowing(0x4dfcff, 0.95), 0, 0, -3);
  add(g, tube(0.11, 0.11, 2.4), glowing(0x1aa6c0, 0.35), 0, 0, -3);
  for (const z of [-0.55, 0.3, 0.9]) add(g, tube(0.47, 0.47, 0.09, 30, true), M.steel, 0, 0, z);
  for (let i = 0; i < 8; i++) add(g, box(0.02, 0.2, 0.55), M.dark, Math.cos(i / 8 * 6.28) * 0.48, Math.sin(i / 8 * 6.28) * 0.48, 0.6).rotation.z = i / 8 * 6.28 - Math.PI / 2;
  add(g, box(0.16, 0.26, 1.4), M.dark, 0, 0.55, 0.1);
  return g;
}

function flares() {
  const g = group();
  add(g, box(1.5, 0.55, 2.2), M.olive);
  add(g, box(1.62, 0.12, 2.3), M.body, 0, -0.3, 0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 5; j++) {
    const x = -0.45 + i * 0.45, z = -0.8 + j * 0.4;
    add(g, box(0.34, 0.06, 0.3), M.dark, x, 0.29, z);
    add(g, box(0.2, 0.06, 0.18), (i + j) % 4 ? M.brass : M.red, x, 0.33, z);
  }
  for (const [x, y, z, r] of [[1.3, 1.3, -1.2, 0.2], [2.1, 1.9, -0.2, 0.15], [-0.6, 2, -1.7, 0.17]]) {
    add(g, ball(r * 0.6), glowing(0xffffff), x, y, z);
    add(g, ball(r * 1.4), glowing(0xffa23a, 0.45), x, y, z);
    add(g, ball(r * 2.6), glowing(0xff5a10, 0.16), x, y, z);
    for (let k = 1; k < 7; k++) add(g, ball(r * (0.55 - k * 0.06)), glowing(0xffc070, 0.55 - k * 0.07), x * (1 - k * 0.09), y - k * 0.17, z * (1 - k * 0.07));
  }
  return g;
}

function armor() {
  const g = group();
  [[0, 0, 0, M.dark], [0.32, 0.18, -0.1, M.gun], [0.64, 0.36, -0.2, M.body]].forEach(([x, y, z, material], i) => {
    const plate = add(g, slab([[-1.3, -0.8], [0.9, -0.9], [1.35, -0.2], [1.1, 0.85], [-0.9, 0.95], [-1.4, 0.2]], 0.14), material, x, y, z);
    plate.scale.setScalar(1 - i * 0.05);
  });
  for (const [z, y] of [[-1.05, -0.45], [0.7, -0.5], [0.95, 0.05], [0.8, 0.65], [-0.7, 0.75], [-1.1, 0.25], [-0.1, -0.58], [0, 0.73]]) {
    add(g, ball(0.085), M.steel, 0.76, y * 0.9 + 0.36, z * 0.9 - 0.2);
  }
  add(g, box(0.04, 0.2, 1.3), M.yellow, 0.78, 0.45, -0.2);
  return g;
}

function ecmPod() {
  const g = group();
  add(g, box(0.62, 0.7, 2.8), M.body);
  add(g, tube(0.04, 0.42, 0.9, 4).rotateZ(Math.PI / 4), M.white, 0, 0, -1.83).scale.set(1.04, 1.18, 1);
  add(g, tube(0.42, 0.04, 0.6, 4).rotateZ(Math.PI / 4), M.dark, 0, 0, 1.68).scale.set(1.04, 1.18, 1);
  for (const z of [-0.8, 0.1, 0.9]) add(g, box(0.66, 0.46, 0.5), M.dark, 0, -0.05, z);
  add(g, box(0.05, 0.6, 0.7), M.gun, 0, -0.62, 0.7);
  add(g, box(0.2, 0.22, 1.6), M.dark, 0, 0.46, 0);
  for (let i = 1; i <= 3; i++) {
    add(g, new THREE.TorusGeometry(0.35 + i * 0.36, 0.028, 6, 30, 1.5).rotateZ(-0.75), glowing(0x58d6ff, 0.9 - i * 0.2), 0.3, 0, -0.8).rotation.y = 0.5;
  }
  return g;
}

function towedDecoy() {
  const g = group();
  add(g, tube(0.27, 0.27, 1.5), M.white, 0, 0, -0.4);
  add(g, ball(0.27), M.dark, 0, 0, -1.15);
  add(g, tube(0.27, 0.1, 0.5), M.white, 0, 0, 0.6);
  add(g, tube(0.285, 0.285, 0.14), M.red, 0, 0, -0.75);
  for (const r of [0, 1, 2, 3]) add(g, box(0.035, 0.5, 0.35), M.red, 0, 0, 0.55).rotation.z = r * Math.PI / 2 + Math.PI / 4;
  const path = new THREE.CatmullRomCurve3([[0, 0, 0.85], [0.1, -0.1, 1.6], [0.5, 0.25, 2.4], [0.2, 0.75, 3.2], [0.7, 0.9, 4]].map((p) => new THREE.Vector3(...p)));
  add(g, new THREE.TubeGeometry(path, 60, 0.03, 8), M.steel);
  add(g, ball(0.5), glowing(0x49c8ff, 0.14), 0, 0, -0.4).scale.set(1, 1, 2);
  return g;
}

function toolkit() {
  const g = group();
  add(g, box(2.4, 1, 1.1), M.red);
  add(g, box(2.45, 0.1, 1.15), M.dark, 0, 0.2, 0);
  add(g, new THREE.TorusGeometry(0.5, 0.08, 10, 24, Math.PI), M.steel, 0, 0.5, 0);
  for (const x of [-0.7, 0.7]) add(g, box(0.22, 0.28, 0.08), M.steel, x, 0.2, 0.58);
  add(g, box(0.56, 0.16, 0.05), M.white, 0, -0.15, 0.57);
  add(g, box(0.16, 0.56, 0.05), M.white, 0, -0.15, 0.57);
  const wrench = group();
  add(wrench, box(0.22, 1.9, 0.12), M.steel);
  for (const [y, turn] of [[1.12, 0.62], [-1.12, Math.PI + 0.62]]) add(wrench, new THREE.TorusGeometry(0.27, 0.12, 8, 22, Math.PI * 1.55), M.steel, 0, y, 0).rotation.z = Math.PI / 2 + turn - 0.4;
  wrench.position.set(1.05, 0.35, 0.8);
  wrench.rotation.z = -0.75;
  g.add(wrench);
  return g;
}

function parkedJet(color = 0x8d9cad, livery = 'player', scale = 1, type = 'hornet') {
  const j = makeJet(color, scale, livery, type);
  animateJet(j, { gear: 0, throttle: 0, roll: 0, pitch: 0, flaps: 0, tanks: 0, brake: 0, hook: 0 }, 1);
  for (const g of j.userData.surfaces.glows) g.visible = false;
  return j;
}

function shield() {
  const g = group();
  g.add(parkedJet());
  const hex = new THREE.IcosahedronGeometry(1, 3);
  add(g, hex, glowing(0x3fbcff, 0.14)).scale.set(9, 5, 12.5);
  add(g, new THREE.EdgesGeometry(hex), glowing(0x7fe0ff, 0.6)).visible = false;
  const lines = new THREE.LineSegments(new THREE.EdgesGeometry(hex, 1), new THREE.LineBasicMaterial({ color: 0x7fe0ff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending }));
  lines.scale.set(9, 5, 12.5);
  g.add(lines);
  return g;
}

function pylons() {
  const g = group();
  add(g, slab([[-1.9, 0.1], [-1.2, -0.55], [1.3, -0.55], [1.7, 0.1], [1.9, 0.75], [-1.5, 0.75]], 0.34), M.body);
  add(g, box(1.5, 0.12, 4.4), M.dark, 0, 0.86, 0);
  add(g, box(0.42, 0.14, 2.7), M.dark, 0, -0.66, 0);
  for (const z of [-0.8, 0.8]) add(g, new THREE.TorusGeometry(0.14, 0.05, 8, 18, Math.PI * 1.4), M.steel, 0, -0.8, z).rotation.y = Math.PI / 2;
  for (const z of [-1.2, -0.4, 0.4, 1.2]) for (const x of [-0.19, 0.19]) add(g, ball(0.055), M.steel, x, 0.2, z);
  add(g, box(0.36, 0.1, 0.9), M.yellow, 0, -0.1, 0);
  missile(g, 'amraam', 0, -1.02, 0, 1.05);
  return g;
}

const pair = (kind, gap) => () => {
  const g = group();
  missile(g, kind, -gap, gap * 0.7, 0.25);
  missile(g, kind, gap, -gap * 0.7, -0.25);
  return g;
};

// [model, direction the camera looks from]
const SIDE = [1, 0.34, -0.55];
const ITEMS = {
  vulcan: [() => cannon(6, 0.3, 3, 0.62), SIDE],
  hammer: [() => cannon(7, 0.44, 3.4, 0.86), SIDE],
  railgun: [railgun, SIDE],
  heat: [pair('sidewinder', 0.22), [1, 0.3, -0.45]],
  viper: [pair('viper', 0.26), [1, 0.3, -0.5]],
  longbow: [pair('amraam', 0.3), [1, 0.3, -0.45]],
  swarm: [swarmPod, [0.8, 0.35, -0.8]],
  laser: [laserPod, [1, 0.3, -0.45]],
  flares: [flares, [0.8, 0.55, 0.75]],
  armor: [armor, [1, 0.35, 0.45]],
  ecm: [ecmPod, [1, 0.28, -0.6]],
  towed: [towedDecoy, [1, 0.3, -0.35]],
  repair: [toolkit, [0.45, 0.45, 1]],
  shield: [shield, [0.8, 0.45, -0.75]],
  tank: [() => { const g = group(), a = makeTank(), b = makeTank(); a.position.set(-0.55, 0.3, 0.4); b.position.set(0.55, -0.3, -0.4); g.add(a, b); return g; }, [1, 0.32, -0.55]],
  pylons: [pylons, [1, 0.12, -0.55]],
};

let studio = null;
function getStudio() {
  if (studio) return studio;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.75;
  const key = new THREE.DirectionalLight(0xffe4c4, 2.2);
  key.position.set(4, 7, 3);
  const rim = new THREE.DirectionalLight(0x8fc0ff, 2.6);
  rim.position.set(-6, 2, -5);
  scene.add(key, rim, new THREE.HemisphereLight(0xcfe0ff, 0x30343c, 0.7));
  return (studio = { renderer, scene, camera: new THREE.PerspectiveCamera(20, 1, 0.1, 500) });
}

/** Render a model so that it just fills the frame. */
function photograph(object, from, w, h) {
  const { renderer, scene, camera } = getStudio();
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  scene.add(object);
  object.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(object), centre = bounds.getCenter(new THREE.Vector3());
  const z = new THREE.Vector3(...from).normalize(), x = new THREE.Vector3(0, 1, 0).cross(z).normalize(), y = z.clone().cross(x);
  const tv = Math.tan((camera.fov * Math.PI) / 360) * 0.94, th = tv * camera.aspect;
  // fit the real vertices, which is much tighter than the bounding box
  let mid = centre, dist = 0;
  const points = [], v = new THREE.Vector3();
  object.traverse((o) => {
    const p = o.visible && o.geometry?.attributes.position;
    if (p) for (let i = 0; i < p.count; i += 3) points.push(v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).clone());
  });
  const span = (axis) => points.reduce((s, p) => { const d = p.dot(axis); return [Math.min(s[0], d), Math.max(s[1], d)]; }, [Infinity, -Infinity]);
  const [x0, x1] = span(x), [y0, y1] = span(y), [z0, z1] = span(z);
  mid = x.clone().multiplyScalar((x0 + x1) / 2).addScaledVector(y, (y0 + y1) / 2).addScaledVector(z, (z0 + z1) / 2);
  for (const p of points) {
    const q = v.copy(p).sub(mid), depth = q.dot(z);
    dist = Math.max(dist, depth + Math.abs(q.dot(x)) / th, depth + Math.abs(q.dot(y)) / tv);
  }
  camera.position.copy(mid).addScaledVector(z, dist);
  camera.lookAt(mid);
  camera.updateProjectionMatrix();
  renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL('image/png');
  scene.remove(object);
  return url;
}

const cache = new Map();
const once = (key, make) => cache.get(key) ?? cache.set(key, make()).get(key);
// A picture that can't be drawn just leaves its space empty; the menus still work.
const safely = (make) => { try { return make(); } catch { return ''; } };

export const itemPicture = (id) => once(`item:${id}`, () => safely(() => photograph(ITEMS[id][0](), ITEMS[id][1], 420, 240)));
export const hostilePicture = (type, def) => once(`foe:${type}`, () => safely(() => photograph(parkedJet(def.color, 'enemy'), [0.9, 0.75, -0.75], 300, 170)));
export const planePicture = (type) => once(`plane:${type}`, () => safely(() => photograph(parkedJet(jetColor(type), 'player', 1, type), [0.9, 0.7, -0.8], 420, 240)));
export const targetPicture = (type) => once(`ground:${type}`, () => safely(() => {
  const g = makeGroundTarget(type);
  g.userData.wreck.visible = false;
  return photograph(g, [0.8, 0.6, 1], 300, 170);
}));

// ---------------------------------------------------------------- mission charts

const PALETTES = {
  valley: ['#51663f', '#6d7648', '#8b815a', '#a49b84'], autumn: ['#6d5b34', '#8a6432', '#9a7444', '#a99a80'],
  desert: ['#b59a68', '#a98a5c', '#96774f', '#c9b695'], mesa: ['#a77a50', '#93603f', '#7d4c36', '#c4a380'],
  arctic: ['#aebcc6', '#c5d0d8', '#dde4ea', '#f2f5f8'], volcanic: ['#3f3a37', '#4d423c', '#5c4a40', '#7a6a62'],
  city: ['#5b6157', '#6b6d63', '#7c7a70', '#9a968c'], ocean: ['#5d6b49', '#76784f', '#8f8a68', '#aaa58c'],
  islands: ['#5a7244', '#78804d', '#948a62', '#b0a88c'], fjord: ['#4c6045', '#65705a', '#8a8d82', '#dfe4e6'],
};
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

// The area shown: the field at the bottom left, the target area to the north.
const VIEW = { x0: -4800, x1: 9200, z0: -10800, z1: 2600 };

function terrain(theme, w, h) {
  return once(`land:${theme}:${w}x${h}`, () => {
    setTheme(theme);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d'), img = ctx.createImageData(w, h);
    const sx = (VIEW.x1 - VIEW.x0) / w, sz = (VIEW.z1 - VIEW.z0) / h;
    const heights = new Float32Array((w + 1) * (h + 1));
    let top = 1;
    for (let j = 0; j <= h; j++) for (let i = 0; i <= w; i++) {
      const y = heightAt(VIEW.x0 + i * sx, VIEW.z0 + j * sz);
      heights[j * (w + 1) + i] = y;
      top = Math.max(top, y);
    }
    const water = THEMES[theme].water, pal = (PALETTES[theme] ?? PALETTES.valley).map(rgb);
    const step = Math.max(80, top / 7);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const k = j * (w + 1) + i, y = heights[k], east = heights[k + 1], south = heights[k + w + 1];
      let col;
      if (water && y < 1) col = [28 + (i % 40 < 1 || j % 40 < 1 ? 12 : 0), 62, 88];
      else {
        const t = Math.min(0.999, Math.max(0, y / Math.max(400, top))) * 3, a = Math.floor(t), f = t - a;
        const light = 1 + Math.max(-0.38, Math.min(0.38, ((y - east) + (y - south)) / (sx * 0.9)));
        const contour = Math.floor(y / step) !== Math.floor(east / step) || Math.floor(y / step) !== Math.floor(south / step);
        col = pal[a].map((v, n) => (v + (pal[a + 1][n] - v) * f) * light * (contour ? 0.76 : 1));
        if (water && (east < 1 || south < 1)) col = [205, 196, 160]; // shoreline
      }
      img.data.set([col[0], col[1], col[2], 255], (j * w + i) * 4);
    }
    ctx.putImageData(img, 0, 0);
    return c;
  });
}

/** A kneeboard chart of the mission. `detail` adds the route, targets and labels. */
export function chart(round, w, h, detail = false) {
  return once(`chart:${round.n}:${w}x${h}:${detail}`, () => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    const scale = Math.max(w / (VIEW.x1 - VIEW.x0), h / (VIEW.z1 - VIEW.z0));
    const px = (x) => (x - (VIEW.x0 + VIEW.x1) / 2) * scale + w / 2, pz = (z) => (z - (VIEW.z0 + VIEW.z1) / 2) * scale + h / 2;
    const res = detail ? 40 : 80; // metres per sample
    const land = terrain(round.theme, Math.round((VIEW.x1 - VIEW.x0) / res), Math.round((VIEW.z1 - VIEW.z0) / res));
    ctx.drawImage(land, px(VIEW.x0), pz(VIEW.z0), (VIEW.x1 - VIEW.x0) * scale, (VIEW.z1 - VIEW.z0) * scale);
    const u = w / 420;
    // grid
    ctx.strokeStyle = 'rgba(12,20,30,.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = -4000; x <= 9000; x += 2000) { ctx.moveTo(px(x), 0); ctx.lineTo(px(x), h); }
    for (let z = -10000; z <= 2000; z += 2000) { ctx.moveTo(0, pz(z)); ctx.lineTo(w, pz(z)); }
    ctx.stroke();

    const at = (kind) => (kind === 'carrier' ? [px(CARRIER.x), pz(CARRIER.z)] : [px(0), pz(0)]);
    // runway and carrier
    ctx.fillStyle = '#10151c';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = Math.max(1, 1.2 * u);
    const runway = () => {
      const rw = Math.max(5 * u, RUNWAY.halfWidth * 2 * scale), rl = RUNWAY.halfLen * 2 * scale;
      ctx.fillRect(px(0) - rw / 2, pz(0) - rl / 2, rw, rl);
      ctx.strokeRect(px(0) - rw / 2, pz(0) - rl / 2, rw, rl);
    };
    if (!round.airstart && (round.from === 'land' || round.to === 'land')) runway();
    if (round.from === 'carrier' || round.to === 'carrier') {
      ctx.save();
      ctx.translate(...at('carrier'));
      ctx.scale(u * (detail ? 1.3 : 2), u * (detail ? 1.3 : 2));
      ctx.beginPath();
      for (const [x, y] of [[0, -13], [5, -7], [5, 11], [-5, 11], [-7, -4], [-3, -9]]) ctx.lineTo(x, y);
      ctx.closePath();
      ctx.lineWidth = 1.2;
      ctx.fillStyle = '#4a535f';
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    const ground = round.ground ?? [];
    const target = ground.length
      ? [px(ground.reduce((s, g) => s + g[1], 0) / ground.length), pz(ground.reduce((s, g) => s + g[2], 0) / ground.length)]
      : [px(1600), pz(-7000)];
    if (detail) {
      const from = at(round.from), to = at(round.to);
      const route = () => {
        ctx.beginPath();
        ctx.moveTo(...from);
        ctx.quadraticCurveTo(from[0] - 30 * u, (from[1] + target[1]) / 2, target[0], target[1]);
        ctx.quadraticCurveTo(to[0] + 90 * u, (to[1] + target[1]) / 2, ...to);
        ctx.stroke();
      };
      // a dark casing keeps the white dashes readable over snow and sand
      ctx.strokeStyle = 'rgba(14,24,38,.75)';
      ctx.lineWidth = 5 * u;
      route();
      ctx.setLineDash([7 * u, 5 * u]);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.2 * u;
      route();
      ctx.setLineDash([]);
    }
    // where the trouble is
    if (round.enemies.length || ground.length) {
      ctx.beginPath();
      ctx.arc(...target, (ground.length ? 30 : 34) * u * (detail ? 1 : 1.5), 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(211,54,43,.28)';
      ctx.strokeStyle = '#ff5a4d';
      ctx.lineWidth = 2 * u;
      ctx.fill();
      ctx.stroke();
    }
    const mark = (x, y, r, square) => {
      ctx.beginPath();
      if (square) ctx.rect(x - r, y - r, r * 2, r * 2);
      else for (const [dx, dy] of [[0, -1.3], [1, 0], [0, 1.3], [-1, 0]]) ctx.lineTo(x + dx * r, y + dy * r);
      ctx.closePath();
      ctx.fillStyle = '#e0362a';
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.2 * u;
      ctx.fill();
      ctx.stroke();
    };
    for (const [, x, z] of ground) mark(px(x), pz(z), 4 * u * (detail ? 1 : 1.6), true);
    if (detail) {
      round.enemies.slice(0, 8).forEach((_, i) => mark(target[0] + (((i + 1) % 3) - 1) * 14 * u, target[1] - (ground.length ? 24 : 6) * u + Math.floor(i / 3) * 13 * u, 4.5 * u));
      // scale bar and north arrow
      ctx.fillStyle = 'rgba(10,18,28,.72)';
      ctx.fillRect(8 * u, h - 26 * u, 2000 * scale + 54 * u, 19 * u);
      ctx.fillStyle = '#fff';
      ctx.fillRect(14 * u, h - 18 * u, 2000 * scale, 3 * u);
      ctx.font = `700 ${12 * u}px 'Barlow Semi Condensed', sans-serif`;
      ctx.textBaseline = 'middle';
      ctx.fillText('2 km', 2000 * scale + 24 * u, h - 16 * u);
      ctx.beginPath();
      ctx.moveTo(w - 18 * u, 10 * u);
      ctx.lineTo(w - 11 * u, 30 * u);
      ctx.lineTo(w - 18 * u, 25 * u);
      ctx.lineTo(w - 25 * u, 30 * u);
      ctx.closePath();
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.fillText('N', w - 18 * u, 40 * u);
    }
    return c.toDataURL('image/jpeg', 0.86);
  });
}

// ---------------------------------------------------------------- squadron patches

const PATCH_FIELD = {
  valley: ['#2f5b3c', '#f2b31f'], autumn: ['#7a3f1d', '#f2c65a'], desert: ['#8a6a34', '#f7e3b0'], mesa: ['#8e3b26', '#f2b31f'],
  arctic: ['#3a6f8f', '#eef6fb'], volcanic: ['#3a1d1a', '#ff7a32'], city: ['#3c434f', '#d9dee6'], ocean: ['#123a63', '#f2b31f'],
  islands: ['#11585a', '#f2d36b'], fjord: ['#24445c', '#bfe0f0'],
};

// Top view of a twin-tail strike fighter, nose up, in a 100 x 100 box.
const PLANFORM = [[50, 4], [54, 18], [55, 34], [59, 42], [84, 58], [84, 65], [60, 64], [59, 72], [73, 84], [73, 89], [56, 86], [55, 92], [51, 92], [50, 87]];

export function patch(round, size = 240) {
  return once(`patch:${round.n}:${size}`, () => {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const x = c.getContext('2d'), r = size / 2, [field, accent] = PATCH_FIELD[round.theme] ?? PATCH_FIELD.valley;
    x.translate(r, r);
    const disc = (radius, fill) => { x.beginPath(); x.arc(0, 0, radius, 0, Math.PI * 2); x.fillStyle = fill; x.fill(); };
    disc(r * 0.99, accent);
    disc(r * 0.94, '#111a26');
    disc(r * 0.7, accent);
    disc(r * 0.665, field);
    // rays behind the jet
    x.save();
    x.beginPath();
    x.arc(0, 0, r * 0.665, 0, Math.PI * 2);
    x.clip();
    x.fillStyle = 'rgba(255,255,255,.1)';
    for (let i = 0; i < 12; i++) {
      x.beginPath();
      x.moveTo(0, r * 0.3);
      x.arc(0, r * 0.3, r * 1.4, (i / 12) * Math.PI * 2, ((i + 0.5) / 12) * Math.PI * 2);
      x.fill();
    }
    x.restore();
    const s = (r * 1.12) / 100;
    x.beginPath();
    for (const [a, b] of PLANFORM) x.lineTo((a - 50) * s, (b - 50) * s - r * 0.06);
    for (const [a, b] of [...PLANFORM].reverse()) x.lineTo((50 - a) * s, (b - 50) * s - r * 0.06);
    x.closePath();
    x.fillStyle = '#eef2f4';
    x.strokeStyle = '#111a26';
    x.lineWidth = r * 0.03;
    x.fill();
    x.stroke();
    // lettering around the rim
    const around = (text, mid, flip, px) => {
      x.font = `400 ${px}px 'Saira Stencil One', sans-serif`;
      x.fillStyle = '#eef2f4';
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      const R = r * 0.82, widths = [...text].map((ch) => x.measureText(ch).width + px * 0.08);
      const total = widths.reduce((a, b) => a + b, 0) / R;
      let a = mid - (flip ? -total : total) / 2;
      [...text].forEach((ch, i) => {
        const step = widths[i] / R, angle = a + (flip ? -step : step) / 2;
        x.save();
        x.translate(Math.cos(angle) * R, Math.sin(angle) * R);
        x.rotate(angle + (flip ? -Math.PI / 2 : Math.PI / 2));
        x.fillText(ch, 0, 0);
        x.restore();
        a += flip ? -step : step;
      });
    };
    const name = round.daily ? 'DAILY' : round.name.toUpperCase();
    around(name, -Math.PI / 2, false, r * Math.min(0.17, 2.2 / Math.max(10, name.length)));
    around('SKY STRIKE', Math.PI / 2, true, r * 0.15);
    for (const side of [-1, 1]) {
      x.fillStyle = accent;
      x.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 - Math.PI / 2, d = r * (i % 2 ? 0.028 : 0.068);
        x.lineTo(side * r * 0.82 + Math.cos(a) * d, Math.sin(a) * d);
      }
      x.fill();
    }
    return c.toDataURL('image/png');
  });
}
