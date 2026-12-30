// The ground and everything standing on it: terrain mesh, forests, rocks, villages and the airbase.
import * as THREE from 'three';
import { heightAt, THEMES, padKey } from './terrain.js';
import { groundMaterial } from './ground-shader.js';

const SIZE = 36000, SEGMENTS = 280;
const up = new THREE.Vector3(0, 1, 0);

// A small repeatable random stream, so a landscape looks the same every time you fly it.
const stream = (seed) => () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;

const flat = (color, extra = {}) => new THREE.MeshLambertMaterial({ color, flatShading: true, ...extra });

// Wall and roof colours per landscape.
const HOUSES = {
  valley: { walls: [0xe9e2d0, 0xc9b69a, 0xa8573e], roofs: [0x8c3b2c, 0x4a4f57, 0x6b4a38], villages: 16 },
  autumn: { walls: [0xe4dccb, 0x9b5a3c, 0xcfc3a8], roofs: [0x4a4f57, 0x7a3327, 0x54473c], villages: 14 },
  desert: { walls: [0xd8b98a, 0xc29a6a, 0xe6cfa6], roofs: [0xb08a5e, 0x9a7650, 0xcaa679], villages: 9 },
  mesa: { walls: [0xc98b62, 0xd9b48c, 0xa86a4a], roofs: [0x8a5038, 0x9a6a4a, 0x7a4230], villages: 6 },
  arctic: { walls: [0xa83a30, 0x3f6a8a, 0xd9c36a], roofs: [0xf2f5f8, 0xdfe7ee, 0x55606c], villages: 7 },
  city: { walls: [0xd9d4c8, 0xb06a52, 0x9aa4ad], roofs: [0x6b3a30, 0x454b55, 0x8a8f94], villages: 18 },
  volcanic: { walls: [0x6a6460, 0x55504c], roofs: [0x8a4a2a, 0x3a3634], villages: 2 },
  ocean: { walls: [0xe9e2d0], roofs: [0x8c3b2c], villages: 3 },
  islands: { walls: [0xf4efe2, 0xe8c98a, 0x9fc4c9], roofs: [0xb0462e, 0x3f7a6a, 0xc98a3a], villages: 10 },
  fjord: { walls: [0xa83a30, 0xd9c36a, 0xe9e6de], roofs: [0x3f4650, 0x6b3a30], villages: 8 },
};

export function createLandscape(scene) {
  let land = null, built = '', ground = null, lamps = null;

  function build(name, theme, targets) {
    if (land) {
      scene.remove(land);
      land.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    }
    land = new THREE.Group();
    ground = groundMaterial(name);
    const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEGMENTS, SEGMENTS).rotateX(-Math.PI / 2);
    const pos = geo.attributes.position, colors = [], col = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i), h = heightAt(x, z);
      pos.setY(i, h - 0.5);
      const patch = Math.abs(Math.sin(Math.floor(x / 420) * 12.9898 + Math.floor(z / 420) * 78.233) * 43758.5453) % 1;
      const band = theme.bands.find(([min]) => h > min);
      col.set(band ? band[1] : theme.ground[Math.floor(patch * 3)]);
      // the airbase sits on its own patch of land in the sea
      if (theme.water && Math.abs(x) < 700 && Math.abs(z) < 2600) col.set(Math.abs(x) < 450 && Math.abs(z) < 2300 ? 0x55813f : 0xd9c98f);
      col.offsetHSL(0, 0, (patch - 0.5) * (theme.water && h <= 0 ? 0.008 : 0.03));
      colors.push(col.r, col.g, col.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    land.add(new THREE.Mesh(geo, ground.material));

    const clear = (x, z, r) => targets.every((t) => Math.hypot(t.pos.x - x, t.pos.z - z) > r);
    const dry = (x, z, h) => !theme.water || h > 2.5 || (Math.abs(x) < 450 && Math.abs(z) < 2300);
    const lights = [];
    const towns = villages(name, theme, land, lights, clear, dry);
    scatter(theme, land, clear, dry, towns);
    airbase(land, lights);
    lamps = new THREE.Points(new THREE.BufferGeometry().setFromPoints(lights),
      new THREE.PointsMaterial({ color: 0xffd98a, size: 5, fog: true }));
    land.add(lamps);
    scene.add(land);
  }

  function instances(group, geometry, spots, palette, extra = {}) {
    const mesh = new THREE.InstancedMesh(geometry, flat(0xffffff, extra), Math.max(1, spots.length));
    mesh.count = spots.length;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), at = new THREE.Vector3(), tint = new THREE.Color();
    spots.forEach((o, i) => {
      mesh.setMatrixAt(i, m4.compose(at.set(o.x, o.y, o.z), q.setFromAxisAngle(up, o.turn ?? 0), s.set(o.sx, o.sy, o.sz)));
      mesh.setColorAt(i, tint.set(palette[(o.c ?? i) % palette.length]));
    });
    group.add(mesh);
  }

  function villages(name, theme, group, lights, clear, dry) {
    const look = HOUSES[name] ?? HOUSES.valley, rnd = stream(theme.seed * 77 + 5);
    const walls = [], roofs = [], towers = [], towns = [];
    for (let tries = 0; towns.length < look.villages && tries < 900; tries++) {
      // Most sit within sight of the flight path.
      const side = rnd() < 0.5 ? -1 : 1;
      const x = side * (650 + rnd() ** 1.4 * 4200), z = -8500 + rnd() * 14000, h = heightAt(x, z);
      if (h > 140 || !dry(x, z, h) || !clear(x, z, 600)) continue;
      if (Math.abs(heightAt(x + 120, z) - h) > 14 || Math.abs(heightAt(x, z + 120) - h) > 14) continue;
      if (towns.some((t) => Math.hypot(t.x - x, t.z - z) < 800)) continue;
      towns.push({ x, z });
      const turn = rnd() * Math.PI, ux = Math.cos(turn), uz = -Math.sin(turn), count = 14 + Math.floor(rnd() * 26);
      for (let i = 0; i < count; i++) {
        // houses line two crossing streets
        const main = i % 3 !== 0, along = (rnd() - 0.5) * (main ? 330 : 200), across = (rnd() < 0.5 ? -1 : 1) * (16 + rnd() * 34);
        const a = main ? along : across, b = main ? across : along;
        const hx = x + ux * a - uz * b, hz = z + uz * a + ux * b, hy = heightAt(hx, hz);
        if (!dry(hx, hz, hy)) continue;
        const sx = 11 + rnd() * 9, sy = 6 + rnd() * 5, sz = 8 + rnd() * 5, c = Math.floor(rnd() * 3);
        const rot = main ? turn : turn + Math.PI / 2;
        walls.push({ x: hx, y: hy - 1, z: hz, sx, sy: sy + 1, sz, turn: rot, c });
        roofs.push({ x: hx, y: hy + sy, z: hz, sx, sy: 3 + rnd() * 3, sz, turn: rot, c: c + i });
        if (i % 3 === 0) lights.push(new THREE.Vector3(hx, hy + 4, hz + sz));
      }
      towers.push({ x: x + 18, y: h - 1, z: z + 18, sx: 5, sy: 26 + rnd() * 18, sz: 5, turn });
    }
    // gabled roof: a ridge running along x
    const roof = new THREE.BufferGeometry();
    const A = [-0.55, 0, -0.55], B = [0.55, 0, -0.55], C = [0.55, 0, 0.55], D = [-0.55, 0, 0.55], E = [-0.55, 1, 0], F = [0.55, 1, 0];
    roof.setAttribute('position', new THREE.Float32BufferAttribute([D, C, F, D, F, E, B, A, E, B, E, F, A, D, E, C, B, F].flat(), 3));
    roof.computeVertexNormals();
    instances(group, new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), walls, look.walls);
    instances(group, roof, roofs, look.roofs);
    instances(group, new THREE.CylinderGeometry(0.7, 1, 1, 6).translate(0, 0.5, 0), towers, [0xbfc4c9]);
    return towns;
  }

  function scatter(theme, group, clear, dry, towns) {
    const rnd = stream(theme.seed * 31 + 9);
    const forest = theme.props === 'pines' || theme.props === 'snowpines' || theme.props === 'autumn' || theme.props === 'palms';
    const want = theme.props === 'city' ? 1500 : forest ? 5200 : 2600;
    const spots = [];
    let grove = { x: 0, z: 0, r: 0 };
    for (let tries = 0; spots.length < want && tries < want * 6; tries++) {
      // Trees and rocks gather in clumps, with a few loners between them.
      if (tries % 70 === 0) {
        const side = rnd() < 0.5 ? -1 : 1;
        grove = { x: side * (320 + rnd() ** 1.5 * 4800), z: (rnd() - 0.5) * 16000, r: 70 + rnd() * 320 };
      }
      const lone = rnd() < 0.15, a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * grove.r;
      const x = lone ? (rnd() < 0.5 ? -1 : 1) * (260 + rnd() * 4500) : grove.x + Math.cos(a) * d;
      const z = lone ? (rnd() - 0.5) * 15000 : grove.z + Math.sin(a) * d;
      if (Math.abs(x) < 260 && Math.abs(z) < 2400) continue; // keep the runway clear
      const y = heightAt(x, z);
      if (y > 520 || !dry(x, z, y) || !clear(x, z, 90) || towns.some((t) => Math.hypot(t.x - x, t.z - z) < 190)) continue;
      spots.push({ x, y, z, turn: rnd() * Math.PI, a: rnd(), b: rnd(), c: Math.floor(rnd() * 12) });
    }
    const size = (f) => spots.map((o) => ({ ...o, ...f(o) }));
    const cone = () => new THREE.ConeGeometry(1, 1, 6).translate(0, 0.5, 0);
    const trunk = () => new THREE.CylinderGeometry(1, 1, 1, 5).translate(0, 0.5, 0);
    const blob = () => new THREE.IcosahedronGeometry(1, 0);
    const trees = (crown, palette, shape) => {
      instances(group, trunk(), size((o) => ({ sx: 0.9, sy: 5 + o.a * 4, sz: 0.9, c: 0 })), [0x5a4330]);
      instances(group, crown, size(shape), palette);
    };
    if (theme.props === 'pines') {
      trees(cone(), [0x2f5130, 0x3a5f34, 0x264526, 0x4a6d38], (o) => ({ y: o.y + 4, sx: 6 + o.b * 5, sy: 14 + o.a * 18, sz: 6 + o.b * 5 }));
    }
    if (theme.props === 'snowpines') {
      trees(cone(), [0x2d4a45, 0x35544e, 0x3f5c58], (o) => ({ y: o.y + 3, sx: 6 + o.b * 4, sy: 13 + o.a * 16, sz: 6 + o.b * 4 }));
      instances(group, cone(), size((o) => ({ y: o.y + 3 + (13 + o.a * 16) * 0.55, sx: (6 + o.b * 4) * 0.5, sy: (13 + o.a * 16) * 0.47, sz: (6 + o.b * 4) * 0.5 })), [0xeef3f7]);
    }
    if (theme.props === 'autumn') {
      trees(blob(), [0xc4561f, 0xd99a1e, 0x9c2f1d, 0x6b7a2a, 0xb8741c], (o) => ({ y: o.y + 9 + o.a * 4, sx: 5 + o.b * 6, sy: 6 + o.a * 5, sz: 5 + o.b * 6 }));
    }
    if (theme.props === 'palms') {
      instances(group, trunk(), size((o) => ({ sx: 0.9, sy: 12 + o.a * 10, sz: 0.9, c: 0 })), [0x8a6a45]);
      const frond = new THREE.ConeGeometry(1, 1, 7, 1, true);
      instances(group, frond, size((o) => ({ y: o.y + 12 + o.a * 10, sx: 9 + o.b * 3, sy: 4, sz: 9 + o.b * 3 })), [0x2f8a3e, 0x3c9c46, 0x2a7a36], { side: THREE.DoubleSide });
    }
    if (theme.props === 'cacti') {
      const tall = spots.filter((_, i) => i % 3 === 0), scrub = spots.filter((_, i) => i % 3);
      instances(group, trunk(), tall.map((o) => ({ ...o, sx: 1.2 + o.b, sy: 7 + o.a * 11, sz: 1.2 + o.b })), [0x4c7a3d, 0x5d8a45]);
      instances(group, trunk(), tall.map((o) => ({ ...o, x: o.x + 3, y: o.y + 4 + o.a * 3, sx: 0.8, sy: 4 + o.b * 3, sz: 0.8 })), [0x4c7a3d]);
      instances(group, blob(), scrub.map((o) => ({ ...o, sx: 2 + o.a * 4, sy: 1.5 + o.b * 2, sz: 2 + o.a * 4 })), [0x8a8a48, 0x6f7a3a, 0x9a8a55]);
    }
    if (theme.props === 'rocks') {
      instances(group, new THREE.DodecahedronGeometry(1), size((o) => {
        const big = o.a > 0.94 ? 3.5 : 1;
        return { sx: (4 + o.b * 12) * big, sy: (3 + o.a * 8) * big, sz: (4 + o.b * 10) * big };
      }), [0x6b4a3a, 0x4a3a34, 0x8a5a40]);
    }
    if (theme.props === 'city') {
      const towers = size((o) => ({ sx: 24 + o.a * 45, sy: 18 + o.b * 45 + (o.c === 0 ? 150 : 0), sz: 24 + o.b * 45, turn: 0 }));
      instances(group, new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), towers, [0x8b96a8, 0xb8aa98, 0x5f7690, 0xd4d7dc, 0x7a6a66]);
      instances(group, new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
        towers.map((o) => ({ ...o, y: o.y + o.sy, sx: o.sx * 0.45, sy: 5, sz: o.sz * 0.45 })), [0x4a5058]);
    }
  }

  // Taxiway, parking apron and arched hangars beside the runway.
  function airbase(group, lights) {
    const slab = (w, d, color, x, z, y = 0.32) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color }));
      m.position.set(x, y, z);
      group.add(m);
    };
    slab(16, 2700, 0x585d66, -88, 0);
    for (const z of [-1300, -450, 450, 1300]) slab(56, 16, 0x585d66, -60, z, 0.34);
    slab(84, 520, 0x6a6e76, -138, 920, 0.3);
    slab(1, 2660, 0xd9b640, -88, 0, 0.42); // taxi line
    for (let i = 0; i < 7; i++) slab(46, 0.8, 0xd9b640, -130, 700 + i * 70, 0.42);
    const arch = new THREE.CylinderGeometry(24, 24, 44, 14, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2);
    instances(group, arch, [700, 790, 1480, 1570].map((z) => ({ x: -210, y: 0, z, sx: 1, sy: 0.7, sz: 1, turn: Math.PI / 2 })), [0x8d97a3, 0x9aa3ad]);
    instances(group, new THREE.CylinderGeometry(1, 1, 1, 14).translate(0, 0.5, 0),
      [0, 1, 2].map((i) => ({ x: 175, y: 0, z: 620 + i * 44, sx: 16, sy: 14, sz: 16 })), [0xd9dde0]);
    for (let z = -1350; z <= 1350; z += 90) lights.push(new THREE.Vector3(-97, 0.8, z), new THREE.Vector3(-79, 0.8, z));
  }

  return {
    update(theme, game, weather) {
      const name = Object.keys(THEMES).find((k) => THEMES[k] === theme) ?? 'valley';
      const key = name + padKey();
      if (key !== built) { built = key; build(name, theme, game.ground); }
      ground.uniforms.uTime.value = game.time;
      ground.uniforms.uLight.value = weather.light;
      ground.uniforms.uSky.value.set(weather.sky);
      lamps.visible = weather.light < 0.75;
    },
  };
}
