// The control stick: a modelled F/A-18 grip on its boot, drawn in 3D on its own little canvas.
// It only redraws when it moves.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const V2 = (x, y) => new THREE.Vector2(x, y);

/** A moulded body through cross sections [y, halfWidth, front, back, z, squareness, tilt]. */
function moulded(sections, groove = () => 0, segments = 44) {
  const pos = [], uv = [], idx = [], ring = segments + 1;
  sections.forEach(([y, w, front, back, z = 0, e = 2.4, tilt = 0], j) => {
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      const x = w * Math.sign(c) * Math.abs(c) ** (2 / e);
      const depth = (s < 0 ? front - groove(y) : back) * Math.sign(s) * Math.abs(s) ** (2 / e);
      pos.push(x, y - depth * tilt, z + depth);
      uv.push((i / segments) * 4, j / 6);
    }
  });
  for (let j = 0; j < sections.length - 1; j++) {
    for (let i = 0; i < segments; i++) {
      const a = j * ring + i, b = a + 1, c = a + ring, d = b + ring;
      idx.push(a, c, b, b, c, d);
    }
  }
  // flat caps, on their own vertices so the edge stays crisp
  for (const [j, up] of [[0, false], [sections.length - 1, true]]) {
    const start = pos.length / 3, mid = [0, 0, 0];
    for (let i = 0; i < segments; i++) {
      const p = pos.slice((j * ring + i) * 3, (j * ring + i) * 3 + 3);
      pos.push(...p);
      uv.push(p[0] / 3, p[2] / 3);
      p.forEach((v, k) => (mid[k] += v / segments));
    }
    pos.push(...mid);
    uv.push(0, 0);
    for (let i = 0; i < segments; i++) {
      const a = start + i, b = start + ((i + 1) % segments), m = start + segments;
      idx.push(...(up ? [a, m, b] : [a, b, m]));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function stipple() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#808080';
  x.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 2600; i++) {
    const v = Math.random() < 0.5 ? 40 : 220;
    x.fillStyle = `rgb(${v},${v},${v})`;
    x.fillRect(Math.random() * 128, Math.random() * 128, 1.6, 1.6);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function createStick(canvas) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  } catch {
    return { set() {}, light() {} };
  }
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setSize(136, 172, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;
  const key = new THREE.DirectionalLight(0xfff0dc, 2.4);
  key.position.set(-5, 9, 6);
  const rim = new THREE.DirectionalLight(0x9cc4ff, 3.2);
  rim.position.set(7, 4, -7);
  scene.add(key, rim);
  const camera = new THREE.PerspectiveCamera(20, 136 / 172, 10, 200);
  const up = 0.42; // looking down on it, as the pilot does
  camera.position.set(0, 8.6 + Math.sin(up) * 79, Math.cos(up) * 79);
  camera.lookAt(0, 8.6, 0);

  const bump = stipple();
  const mat = (color, roughness = 0.5, metalness = 0.1, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  const plastic = mat(0x1b1d21, 0.52, 0.15, { bumpMap: bump, bumpScale: 1.2 });
  const smooth = mat(0x121316, 0.32, 0.2);
  const steel = mat(0xa9aeb6, 0.3, 0.95);
  const gunmetal = mat(0x50545c, 0.38, 0.85);
  const red = mat(0xc0160f, 0.28, 0.1, { emissive: 0x2a0200 });
  const grey = mat(0x8b9098, 0.45, 0.4);
  const rubber = mat(0x0d0e10, 0.82, 0, { bumpMap: bump, bumpScale: 0.6 });

  const add = (parent, geo, material, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };
  const cyl = (r1, r2, h, n = 24) => new THREE.CylinderGeometry(r1, r2, h, n);

  // ---- fixed base: deck plate, gimbal ring and screws ----
  const base = new THREE.Group();
  scene.add(base);
  add(base, cyl(6.3, 6.7, 0.9, 40), mat(0x2b3039, 0.45, 0.7), 0, -1.1);
  add(base, new THREE.TorusGeometry(5.6, 0.32, 10, 48).rotateX(Math.PI / 2), gunmetal, 0, -0.6);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3, x = Math.cos(a) * 6, z = Math.sin(a) * 6;
    add(base, cyl(0.34, 0.34, 0.24, 14), steel, x, -0.55, z);
    add(base, new THREE.BoxGeometry(0.46, 0.06, 0.09), smooth, x, -0.42, z).rotation.y = a * 2.3;
  }

  // ---- rubber boot: folds that bend with the stick ----
  const profile = [V2(5.3, -0.6)];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40, r = 5 - 3.55 * t ** 0.85;
    profile.push(V2(r + Math.sin(t * Math.PI * 9) ** 2 * 0.42 * (1 - t * 0.6), -0.45 + t * 4.3));
  }
  profile.push(V2(1.15, 4));
  const bootGeo = new THREE.LatheGeometry(profile, 40);
  const bootRest = bootGeo.attributes.position.array.slice();
  add(scene, bootGeo, rubber);

  // ---- everything that moves pivots at the base of the boot ----
  const pivot = new THREE.Group(), grip = new THREE.Group();
  grip.rotation.y = -0.62; // turned so the trigger shows in profile
  pivot.add(grip);
  scene.add(pivot);
  add(pivot, cyl(0.95, 1.05, 2.4), steel, 0, 4.2);
  add(pivot, cyl(1.55, 1.55, 0.75, 20), gunmetal, 0, 3.9);
  for (let i = 0; i < 20; i++) { // knurling on the lock collar
    const a = (i / 20) * Math.PI * 2;
    add(pivot, new THREE.BoxGeometry(0.16, 0.7, 0.16), steel, Math.cos(a) * 1.56, 3.9, Math.sin(a) * 1.56);
  }

  // hand grip with finger grooves and a palm swell
  const groove = (y) => (y > 6.2 && y < 12.6 ? Math.sin(((y - 6.2) / 6.4) * Math.PI * 3) ** 2 * 0.42 : 0);
  const handle = [
    [4.9, 1.2, 1.3, 1.3, 0.1, 2], [5.2, 2.5, 2.7, 2.6, 0.2, 3], [5.9, 2.5, 2.7, 2.7, 0.2, 3], [6.2, 1.75, 1.95, 2.1, 0.1],
  ];
  for (let y = 6.6; y <= 12.6; y += 0.4) {
    const t = (y - 6.2) / 6.4;
    handle.push([y, 1.72 + Math.sin(t * Math.PI) * 0.22, 1.95 - t * 0.15, 2.1 + Math.sin(t * Math.PI) * 0.55, 0.1 - t * 0.25]);
  }
  handle.push([13.4, 1.7, 1.75, 1.85, -0.2], [13.9, 1.95, 2.05, 1.9, -0.3]);
  add(grip, moulded(handle, groove), plastic);

  // head, leaning forward, its switch face sloped toward the pilot
  const tilt = 0.55, top = 17.6;
  add(grip, moulded([
    [13.9, 1.95, 2.05, 1.9, -0.3], [14.4, 2.45, 2.55, 2.2, -0.45, 3], [15.3, 2.85, 2.7, 2.45, -0.5, 3.4, 0.12],
    [16.5, 2.95, 2.65, 2.5, -0.5, 3.6, 0.35], [17.3, 2.75, 2.45, 2.35, -0.45, 3.6, tilt], [top, 2.45, 2.15, 2.05, -0.45, 3.6, tilt],
  ]), plastic);

  const face = new THREE.Group();
  face.position.set(0, top, -0.45);
  face.rotation.x = Math.atan(tilt);
  grip.add(face);
  const collar = (x, z, r) => add(face, cyl(r, r * 1.1, 0.3), smooth, x, 0.12, z);
  // weapon release: the red button under the thumb
  collar(-1.25, 0.25, 0.86);
  add(face, cyl(0.6, 0.64, 0.55), red, -1.25, 0.5, 0.25);
  add(face, new THREE.SphereGeometry(0.6, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.45, 1), red, -1.25, 0.77, 0.25);
  // four-way trim hat: castle-shaped cap on a stalk
  collar(0.7, -0.75, 0.8);
  add(face, cyl(0.24, 0.3, 0.75), steel, 0.7, 0.55, -0.75);
  add(face, cyl(0.55, 0.45, 0.4, 16), grey, 0.7, 1.05, -0.75);
  for (const [dx, dz] of [[0.38, 0], [-0.38, 0], [0, 0.38], [0, -0.38]]) add(face, new THREE.BoxGeometry(0.34, 0.22, 0.34), grey, 0.7 + dx, 1.32, -0.75 + dz);
  // sensor switch
  collar(1.35, 0.9, 0.62);
  add(face, cyl(0.2, 0.26, 0.45), steel, 1.35, 0.4, 0.9);
  add(face, cyl(0.42, 0.36, 0.3, 8), smooth, 1.35, 0.72, 0.9);
  add(face, new THREE.SphereGeometry(0.2, 12, 8), grey, 1.35, 0.9, 0.9);
  // countersunk screws
  for (const [x, z] of [[-1.95, -1.55], [1.95, -1.55], [-1.85, 1.5]]) {
    add(face, cyl(0.2, 0.2, 0.08, 10), steel, x, 0.03, z);
    add(face, new THREE.BoxGeometry(0.26, 0.05, 0.06), smooth, x, 0.09, z).rotation.y = x + z;
  }
  // side switches under the thumb and the parting line of the two shell halves
  const sideHat = add(grip, cyl(0.55, 0.65, 0.5, 18), smooth, -2.95, 15.9, 0.15);
  sideHat.rotation.z = Math.PI / 2;
  add(grip, new THREE.SphereGeometry(0.34, 14, 10), grey, -3.25, 15.9, 0.15);
  add(grip, new THREE.BoxGeometry(0.34, 0.5, 1.1), gunmetal, 2.85, 15.2, 0.2);
  for (const y of [8.2, 11.2]) {
    const s = add(grip, cyl(0.24, 0.24, 0.16, 12), steel, 1.9, y, 0.45);
    s.rotation.z = Math.PI / 2;
  }

  // two-stage trigger: a curved blade ahead of the top finger groove
  const blade = new THREE.Shape();
  blade.moveTo(0, 1.5);
  blade.quadraticCurveTo(1.5, 1.3, 1.55, -0.2);
  blade.quadraticCurveTo(1.55, -1.6, 0.85, -1.95);
  blade.quadraticCurveTo(0.95, -0.4, 0, 0.1);
  blade.closePath();
  const trigger = add(grip, new THREE.ExtrudeGeometry(blade, { depth: 0.7, bevelEnabled: true, bevelSize: 0.12, bevelThickness: 0.12, bevelSegments: 2 }), red, 0.35, 12.8, -1.9);
  trigger.rotation.y = Math.PI / 2;
  // paddle switch and pinky lever
  const paddle = add(grip, new THREE.BoxGeometry(0.8, 3.2, 0.3), gunmetal, -0.9, 8.4, -2.05);
  paddle.rotation.x = -0.14;
  const pinky = add(grip, cyl(0.42, 0.42, 0.6, 14), smooth, 0, 6.8, -1.95);
  pinky.rotation.x = Math.PI / 2;

  const at = { x: 0, y: 0 }, goal = { x: 0, y: 0 };
  const axis = new THREE.Quaternion(), bend = new THREE.Quaternion(), still = new THREE.Quaternion(), v = new THREE.Vector3();
  const euler = new THREE.Euler();
  let frame = 0;
  function draw() {
    axis.setFromEuler(euler.set(at.y * 0.27, 0, -at.x * 0.27));
    pivot.quaternion.copy(axis);
    const p = bootGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      v.fromArray(bootRest, i * 3);
      const w = THREE.MathUtils.clamp((v.y + 0.45) / 4.3, 0, 1); // the foot stays put, the collar follows the shaft
      v.applyQuaternion(bend.copy(still).slerp(axis, w));
      p.setXYZ(i, v.x, v.y, v.z);
    }
    p.needsUpdate = true;
    bootGeo.computeVertexNormals();
    renderer.render(scene, camera);
  }
  function settle() {
    frame = 0;
    at.x += (goal.x - at.x) * 0.45;
    at.y += (goal.y - at.y) * 0.45;
    const moving = Math.hypot(goal.x - at.x, goal.y - at.y) > 0.01;
    if (!moving) Object.assign(at, goal);
    draw();
    if (moving) frame = requestAnimationFrame(settle);
  }
  draw();
  return {
    set(x, y) {
      goal.x = x;
      goal.y = y;
      frame ||= requestAnimationFrame(settle);
    },
    /** Dim the grip with the daylight outside. */
    light(level) {
      renderer.toneMappingExposure = 0.6 + 0.5 * level;
      frame ||= requestAnimationFrame(settle);
    },
  };
}
