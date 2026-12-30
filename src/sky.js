// The sky itself: a dome with sun, moon and stars; billboard clouds of several kinds that stay
// level as you bank; and flat decks for cirrus and overcast. Flying into cloud whites you out.
import * as THREE from 'three';
import { WEATHER } from './config.js';

const HALF = 14000; // the cloud field wraps around the jet
const rad = THREE.MathUtils.degToRad;
const clamp = THREE.MathUtils.clamp;
/** Compass bearing and height (degrees) to a direction; north is -Z. */
const direction = (bearing, height) => new THREE.Vector3(Math.sin(rad(bearing)) * Math.cos(rad(height)), Math.sin(rad(height)), -Math.cos(rad(bearing)) * Math.cos(rad(height)));
const srgb = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);

/** Sunlit and shadowed cloud colours for each kind of weather. */
const TONES = {
  clear: [[1, 0.99, 0.96], [0.56, 0.64, 0.77]], breezy: [[0.99, 0.99, 0.98], [0.55, 0.63, 0.76]], fog: [[0.88, 0.89, 0.91], [0.6, 0.64, 0.69]],
  dusk: [[1, 0.7, 0.46], [0.4, 0.29, 0.43]], night: [[0.2, 0.24, 0.34], [0.05, 0.065, 0.11]], rain: [[0.62, 0.65, 0.7], [0.27, 0.3, 0.35]],
  storm: [[0.6, 0.62, 0.68], [0.13, 0.14, 0.2]],
};

const NOISE = `
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y); }
float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { v += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return v; }
`;

/* ---------- cloud puff pictures, painted once ---------- */

function makeAtlas() {
  const T = 256, canvas = document.createElement('canvas');
  canvas.width = T * 4; canvas.height = T * 2;
  const c = canvas.getContext('2d');
  let seed = 5;
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const grid = Float32Array.from({ length: 64 * 64 }, () => rnd());
  const noise = (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    const at = (a, b) => grid[((b & 63) << 6) | (a & 63)];
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * sx, bot = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * sx;
    return top + (bot - top) * sy;
  };
  const fbm = (x, y) => noise(x, y) * 0.55 + noise(x * 2.1 + 9, y * 2.1 + 3) * 0.3 + noise(x * 4.3 + 4, y * 4.3 + 8) * 0.15;
  const step = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  // tiles 0-3: heaped cumulus with a flat base; 4-5: soft sheets; 6: small tuft; 7: wisps
  for (let tile = 0; tile < 8; tile++) {
    const heap = tile < 4, soft = tile === 4 || tile === 5, blobs = [];
    const n = heap ? 24 : soft ? 14 : tile === 6 ? 10 : 9;
    for (let i = 0; i < n; i++) {
      if (heap) {
        const x = 0.2 + rnd() * 0.6, crown = 1 - Math.abs(x - 0.5) * 2;
        blobs.push([x, 0.66 - rnd() * 0.4 * crown, 0.09 + rnd() * 0.11 * (0.5 + crown)]);
      } else if (soft) blobs.push([0.18 + rnd() * 0.64, 0.42 + rnd() * 0.18, 0.12 + rnd() * 0.14]);
      else if (tile === 6) blobs.push([0.3 + rnd() * 0.4, 0.35 + rnd() * 0.3, 0.1 + rnd() * 0.12]);
      else blobs.push([0.14 + i * 0.09, 0.45 + rnd() * 0.12, 0.07 + rnd() * 0.07]);
    }
    const img = c.createImageData(T, T);
    for (let py = 0; py < T; py++) {
      for (let px = 0; px < T; px++) {
        const u = px / T, v = py / T, rough = heap ? 0.11 : soft ? 0.2 : 0.26;
        const wx = u + (fbm(u * 9 + tile * 7, v * 9) - 0.5) * rough, wy = v + (fbm(u * 9, v * 9 + tile * 5) - 0.5) * rough;
        let dense = 0, lum = 0, weight = 0;
        for (const [bx, by, br] of blobs) {
          const d = Math.hypot(wx - bx, (wy - by) * (soft ? 1.9 : tile === 7 ? 2.6 : 1)) / br;
          if (d >= 1) continue;
          const a = 1 - d, w = a * a * (1.4 - by); // higher lumps sit in front
          dense = Math.max(dense, a);
          lum += w * (0.45 + 0.55 * clamp(0.55 - ((wy - by) / br) * 0.75, 0, 1));
          weight += w;
        }
        let alpha = step(0.01, soft ? 0.6 : 0.34, dense + (fbm(u * 22 + tile, v * 22) - 0.5) * (heap ? 0.3 : 0.55));
        if (heap) alpha *= step(0.8, 0.68, wy);
        alpha *= step(0, 0.08, u) * step(1, 0.92, u) * step(0, 0.08, v) * step(1, 0.92, v);
        const shade = (weight ? lum / weight : 0.6) * (1 - 0.22 * step(0.48, 0.76, v)) * (0.9 + fbm(u * 30, v * 30) * 0.2);
        const i = (py * T + px) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = clamp(shade, 0, 1) * 255;
        img.data[i + 3] = alpha * (soft ? 0.8 : tile === 7 ? 0.7 : 1) * 255;
      }
    }
    c.putImageData(img, (tile % 4) * T, Math.floor(tile / 4) * T);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;
  return tex;
}

/* ---------- the shapes of the different clouds ---------- */

/** Each builder returns the puffs of one cloud; x/y/z are metres from the foot of the cloud. */
const KINDS = {
  cumulus(r) {
    const width = 380 + r() * 620, height = width * (0.3 + r() * 0.25), puffs = [];
    for (let i = 0, n = 6 + Math.floor(r() * 7); i < n; i++) {
      const x = (r() - 0.5) * width, crown = 1 - Math.abs(x / width) * 1.6, s = width * (0.3 + r() * 0.26) * (0.6 + crown * 0.5);
      const rise = r() * height * Math.max(0, crown);
      puffs.push({ x, y: rise + s * 0.3, z: (r() - 0.5) * width * 0.6, w: s * 1.15, h: s, tile: Math.floor(r() * 4), up: clamp(rise / height + 0.25, 0, 1), a: 0.97 });
    }
    return { base: 1100 + r() * 250, size: width, puffs };
  },
  towering(r) {
    const width = 650 + r() * 500, height = 1500 + r() * 1300, puffs = [];
    for (let i = 0; i < 26; i++) {
      const up = i / 25, s = width * (0.62 - up * 0.26 + r() * 0.2);
      const spread = width * (0.75 - up * 0.5);
      puffs.push({ x: (r() - 0.5) * spread, y: up * height + s * 0.3, z: (r() - 0.5) * spread, w: s * 1.1, h: s, tile: Math.floor(r() * 4), up: 0.15 + up * 0.85, a: 0.98 });
    }
    return { base: 1150 + r() * 200, size: width, puffs };
  },
  storm(r) {
    const width = 1700 + r() * 1100, height = 3600 + r() * 1200, puffs = [];
    for (let i = 0; i < 34; i++) { // the boiling tower
      const up = i / 33, s = width * (0.52 - Math.sin(up * Math.PI) * 0.1 + r() * 0.16);
      const spread = width * (0.85 - up * 0.4);
      puffs.push({ x: (r() - 0.5) * spread, y: up * height * 0.86 + s * 0.28, z: (r() - 0.5) * spread, w: s * 1.1, h: s, tile: Math.floor(r() * 4), up: up * up, a: 0.99 });
    }
    for (let i = 0; i < 14; i++) { // the anvil, sheared off downwind
      const far = r();
      puffs.push({ x: (far - 0.3) * width * 2.2, y: height * (0.9 + r() * 0.07), z: (r() - 0.5) * width * 1.3, w: width * (0.9 - far * 0.2), h: width * 0.34, tile: 4 + (i % 2), up: 0.9, a: 0.92 });
    }
    return { base: 900 + r() * 150, size: width, puffs };
  },
  stratocu(r) {
    const width = 700 + r() * 800, puffs = [];
    for (let i = 0; i < 7; i++) {
      const s = width * (0.34 + r() * 0.2);
      puffs.push({ x: (r() - 0.5) * width, y: r() * 70 + s * 0.14, z: (r() - 0.5) * width * 0.8, w: s * 1.3, h: s * 0.52, tile: i % 3 ? Math.floor(r() * 4) : 4, up: 0.2 + r() * 0.5, a: 0.94 });
    }
    return { base: 1350 + r() * 120, size: width, puffs };
  },
  scud(r) { // low ragged shreds under a rain deck or in mist
    const width = 350 + r() * 500, puffs = [];
    for (let i = 0; i < 4; i++) {
      const s = width * (0.4 + r() * 0.3);
      puffs.push({ x: (r() - 0.5) * width, y: r() * 90, z: (r() - 0.5) * width * 0.6, w: s * 1.5, h: s * 0.55, tile: r() < 0.5 ? 5 : 7, up: r() * 0.4, a: 0.6 });
    }
    return { base: 520 + r() * 450, size: width, puffs };
  },
  altocu(r) { // a ripple of small cloudlets in rows, high up
    const puffs = [];
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < 7; col++) {
        if (r() < 0.18) continue;
        const s = 210 + r() * 170;
        puffs.push({ x: col * 330 - 1000 + (r() - 0.5) * 120 + row * 90, y: r() * 60, z: row * 430 - 860 + (r() - 0.5) * 130, w: s * 1.25, h: s * 0.6, tile: 6, up: 0.6 + r() * 0.3, a: 0.85 });
      }
    }
    return { base: 3600, size: 2200, puffs };
  },
};

const CLOUD_VERT = `
attribute vec3 iPos, iOff, iData;
attribute vec2 iSize;
attribute float iTone;
varying vec2 vUv;
varying vec3 vOff, vData, vView;
varying float vTone, vDist, vLocal;
#include <common>
#include <logdepthbuf_pars_vertex>
void main() {
  vec3 to = cameraPosition - iPos;
  vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), to) + vec3(1e-4, 0.0, 0.0));
  vec3 up = normalize(cross(to, right));
  vec3 world = iPos + right * position.x * iSize.x + up * position.y * iSize.y;
  float tile = iData.x;
  vUv = vec2((mod(tile, 4.0) + uv.x) / 4.0, (1.0 - floor(tile / 4.0) + uv.y) / 2.0);
  vOff = iOff; vData = iData; vTone = iTone; vLocal = uv.y;
  vDist = length(to);
  vView = normalize(world - cameraPosition);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  #include <logdepthbuf_vertex>
}`;

const CLOUD_FRAG = `
uniform sampler2D map;
uniform vec3 uLit, uShade, uHorizon, uSunDir, uSunColor;
uniform float uFar, uFlash, uGlint;
varying vec2 vUv;
varying vec3 vOff, vData, vView;
varying float vTone, vDist, vLocal;
#include <common>
#include <logdepthbuf_pars_fragment>
void main() {
  vec4 t = texture2D(map, vUv);
  float a = t.a * vData.z * smoothstep(15.0, 320.0, vDist);
  if (a < 0.008) discard;
  float light = clamp((t.r - 0.45) * 1.25 + vData.y * 0.55 + dot(vOff, uSunDir) * 0.28 + vLocal * 0.18, 0.0, 1.0);
  vec3 col = mix(uShade, uLit, light);
  col *= mix(vTone, 1.0, clamp(vData.y * 1.4, 0.0, 1.0));      // heavy clouds are dark underneath
  float toward = max(dot(vView, uSunDir), 0.0);
  col += uSunColor * uGlint * pow(toward, 14.0) * (1.0 - t.a * 0.75) * 0.7; // bright edges against the sun
  col += uFlash * 1.5;
  float haze = smoothstep(uFar * 0.25, uFar, vDist);
  col = mix(col, uHorizon, haze);
  gl_FragColor = vec4(col, a * (1.0 - haze * 0.75));
  #include <logdepthbuf_fragment>
  #include <colorspace_fragment>
}`;

const DOME_VERT = `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
}`;

const DOME_FRAG = `
uniform vec3 uHorizon, uZenith, uSunDir, uSunColor, uMoonDir, uHazeColor;
uniform float uSun, uMoon, uPhase, uStars, uTime, uHaze, uFlash;
varying vec3 vDir;
${NOISE}
void main() {
  vec3 d = normalize(vDir);
  vec3 col = mix(uHorizon, uZenith, pow(clamp(d.y, 0.0, 1.0), 0.5));
  // sun: warm halo, then the disc
  float s = max(dot(d, uSunDir), 0.0);
  float low = 1.0 - clamp(uSunDir.y * 3.0, 0.0, 1.0);
  col += uSunColor * uSun * (pow(s, 6.0) * (0.12 + low * 0.3) + pow(s, 90.0) * 0.35 + pow(s, 900.0) * 0.7);
  float disc = smoothstep(cos(0.030), cos(0.026), dot(d, uSunDir));
  col = mix(col, mix(vec3(1.0, 0.98, 0.9), vec3(1.0, 0.6, 0.25), low), disc * uSun);
  // stars
  if (uStars > 0.0 && d.y > 0.0) {
    vec3 cell = floor(d * 190.0);
    float h = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    if (h > 0.9935) {
      float point = smoothstep(0.55, 0.1, length(fract(d * 190.0) - 0.5));
      float twinkle = 0.75 + 0.25 * sin(uTime * 3.0 + h * 900.0);
      col += vec3(0.85, 0.9, 1.0) * point * twinkle * (h - 0.993) * 150.0 * uStars * smoothstep(0.0, 0.12, d.y);
    }
  }
  // moon: a lit sphere with darker seas, showing its phase
  if (uMoon > 0.0) {
    float m = max(dot(d, uMoonDir), 0.0);
    col += vec3(0.22, 0.27, 0.4) * uMoon * (pow(m, 60.0) * 0.35 + pow(m, 700.0) * 0.4) * (0.35 + 0.65 * (cos(uPhase) * 0.5 + 0.5));
    vec3 right = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0)));
    vec3 up = cross(right, uMoonDir);
    vec2 p = vec2(dot(d, right), dot(d, up)) / 0.046;
    float r2 = dot(p, p);
    if (r2 < 1.0 && dot(d, uMoonDir) > 0.0) {
      vec3 n = vec3(p, sqrt(1.0 - r2));
      float lit = smoothstep(-0.04, 0.22, dot(n, vec3(sin(uPhase), 0.0, cos(uPhase))));
      float seas = smoothstep(0.42, 0.66, fbm(p * 2.2 + 3.0));
      float crater = fbm(p * 7.0 + 11.0);
      vec3 face = mix(vec3(0.93, 0.93, 0.88), vec3(0.5, 0.52, 0.56), seas) * (0.82 + crater * 0.36) * (0.75 + 0.25 * n.z);
      vec3 moon = face * lit + col * (1.0 - lit) + vec3(0.012, 0.016, 0.028);
      col = mix(col, moon, smoothstep(1.0, 0.88, r2) * uMoon);
    }
  }
  col = mix(col, uHazeColor, uHaze);
  col += uFlash * 1.5 + (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

const SHEET_VERT = `
varying vec3 vWorld;
#include <common>
#include <logdepthbuf_pars_vertex>
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
  #include <logdepthbuf_vertex>
}`;

const SHEET_FRAG = `
uniform vec3 uLit, uShade, uHorizon;
uniform float uCover, uDark, uCirrus, uFlash, uFar;
uniform vec2 uDrift;
varying vec3 vWorld;
#include <common>
#include <logdepthbuf_pars_fragment>
${NOISE}
void main() {
  vec2 p = vWorld.xz + uDrift;
  float dist = distance(vWorld, cameraPosition), a;
  vec3 col;
  if (uCirrus > 0.5) { // long ice streaks drawn out by the high wind
    vec2 q = vec2(p.x * 0.8 + p.y * 0.6, p.y * 0.8 - p.x * 0.6);
    q.y += (fbm(q / 5200.0) - 0.5) * 3400.0;
    float streak = fbm(vec2(q.x / 7000.0, q.y / 620.0));
    float patchy = fbm(q / 9000.0 + 4.0);
    a = smoothstep(0.72 - uCover * 0.3, 0.86, streak) * smoothstep(0.62 - uCover * 0.35, 0.72, patchy) * 0.85;
    a *= 0.6 + 0.4 * fbm(vec2(q.x / 900.0, q.y / 160.0));
    col = mix(uLit, vec3(1.0), 0.15 * step(0.3, uLit.r));
  } else {
    float body = fbm(p / 2100.0), fine = fbm(p / 520.0 + 7.0);
    float edge = 0.78 - uCover * 0.55;
    a = uCover >= 0.99 ? 0.985 : smoothstep(edge - 0.09, edge + 0.11, body + (fine - 0.5) * 0.22) * 0.97;
    bool above = cameraPosition.y > vWorld.y;
    float light = above ? 0.55 + fine * 0.65 : clamp(0.7 - body * 0.8 + fine * 0.55, 0.0, 1.0);
    col = mix(uShade, uLit, clamp(light, 0.0, 1.0)) * (above ? 1.0 : 1.0 - uDark * 0.45);
  }
  a *= smoothstep(8.0, 160.0, abs(cameraPosition.y - vWorld.y));
  col += uFlash * 1.2;
  float haze = smoothstep(uFar * 0.2, uFar, dist);
  col = mix(col, uHorizon, haze);
  a *= 1.0 - smoothstep(uFar * 0.8, uFar * 1.3, dist);
  if (a < 0.006) discard;
  gl_FragColor = vec4(col, a);
  #include <logdepthbuf_fragment>
  #include <colorspace_fragment>
}`;

export function createSky(scene) {
  const v3 = () => ({ value: new THREE.Vector3() }), col = () => ({ value: new THREE.Color() }), num = (n = 0) => ({ value: n });
  const shared = { uHorizon: col(), uLit: col(), uShade: col(), uSunDir: v3(), uSunColor: col(), uFlash: num() };
  // on top of an overcast it's a clear day again
  const air = { horizon: new THREE.Color(), zenith: new THREE.Color(), lit: new THREE.Color(), shade: new THREE.Color() };
  const fair = { horizon: new THREE.Color(WEATHER.clear.sky), zenith: new THREE.Color(WEATHER.clear.zenith), lit: srgb(...TONES.clear[0]), shade: srgb(...TONES.clear[1]) };

  const domeU = { uHorizon: shared.uHorizon, uZenith: col(), uSunDir: v3(), uSunColor: shared.uSunColor, uMoonDir: v3(), uHazeColor: col(),
    uSun: num(), uMoon: num(), uPhase: num(), uStars: num(), uTime: num(), uHaze: num(), uFlash: shared.uFlash };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 24), new THREE.ShaderMaterial({ uniforms: domeU, vertexShader: DOME_VERT, fragmentShader: DOME_FRAG, side: THREE.BackSide, depthTest: false, depthWrite: false }));
  dome.frustumCulled = false;
  dome.renderOrder = -100;
  scene.add(dome);

  const sheet = (cirrus) => {
    const u = { uHorizon: shared.uHorizon, uLit: shared.uLit, uShade: shared.uShade, uFlash: shared.uFlash, uCover: num(), uDark: num(), uCirrus: num(cirrus), uFar: num(30000), uDrift: { value: new THREE.Vector2() } };
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(90000, 90000, 1, 1).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({ uniforms: u, vertexShader: SHEET_VERT, fragmentShader: SHEET_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    mesh.frustumCulled = false;
    scene.add(mesh);
    return { mesh, u };
  };
  const cirrus = sheet(1), overcast = sheet(0);

  const atlas = makeAtlas();
  const cloudMat = new THREE.ShaderMaterial({
    uniforms: { map: { value: atlas }, uHorizon: shared.uHorizon, uLit: shared.uLit, uShade: shared.uShade, uSunDir: shared.uSunDir, uSunColor: shared.uSunColor, uFlash: shared.uFlash, uFar: num(20000), uGlint: num(1) },
    vertexShader: CLOUD_VERT, fragmentShader: CLOUD_FRAG, transparent: true, depthWrite: false,
  });

  let clouds = [], puffs = [], mesh = null, geo = null, recipe = null, weather = null, sortT = 0, inCloud = 0, deckHaze = 0;
  const light = { dir: new THREE.Vector3(0.4, 1, 0.3), color: new THREE.Color(), strength: 1 };

  function build(sky, w) {
    recipe = sky; weather = w;
    let seed = [...sky.label].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 3);
    const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    const [lit, shade] = TONES[w.key] ?? TONES.clear;
    air.lit.copy(srgb(...lit));
    air.shade.copy(srgb(...shade));
    air.horizon.set(w.sky);
    air.zenith.set(w.zenith);

    const night = !!sky.moon;
    const sunDir = night ? direction(sky.moon[0], sky.moon[1]) : direction(...sky.sun);
    shared.uSunDir.value.copy(sunDir);
    domeU.uSunDir.value.copy(night ? new THREE.Vector3(0, -1, 0) : sunDir);
    const low = !night && sky.sun[1] < 10;
    shared.uSunColor.value.copy(night ? srgb(0.16, 0.2, 0.3) : low ? srgb(1, 0.55, 0.22) : srgb(1, 0.93, 0.78));
    if (night) {
      domeU.uMoonDir.value.copy(sunDir);
      domeU.uPhase.value = rad(sky.moon[2]);
    }
    light.dir.copy(sunDir);
    light.dir.y = Math.max(light.dir.y, 0.28); // keep the ground readable under a low sun
    light.color.copy(night ? srgb(0.68, 0.76, 1) : low ? srgb(1, 0.68, 0.45) : srgb(1, 0.97, 0.92));

    cirrus.mesh.visible = sky.cirrus > 0;
    cirrus.u.uCover.value = sky.cirrus;
    overcast.mesh.visible = !!sky.overcast;
    if (sky.overcast) { overcast.u.uCover.value = sky.overcast.cover; overcast.u.uDark.value = sky.overcast.dark; }

    // scatter the clouds over the field, each kind on its own jittered grid
    clouds = []; puffs = [];
    for (const kind of Object.keys(KINDS)) {
      const count = kind === 'altocu' ? Math.round(sky.altocu * 34) : sky[kind];
      const cells = Math.ceil(Math.sqrt(count)) || 1, cell = (HALF * 2) / cells;
      const order = Array.from({ length: cells * cells }, (_, i) => [rnd(), i]).sort((a, b) => a[0] - b[0]);
      for (let i = 0; i < count; i++) {
        const at = order[i][1], made = KINDS[kind](rnd);
        const cloud = { kind, x: -HALF + ((at % cells) + 0.15 + rnd() * 0.7) * cell, z: -HALF + (Math.floor(at / cells) + 0.15 + rnd() * 0.7) * cell, y: made.base, size: made.size, puffs: made.puffs };
        const top = Math.max(...made.puffs.map((p) => p.y)) || 1;
        for (const p of made.puffs) {
          const off = new THREE.Vector3(p.x, p.y - top * 0.45, p.z).normalize();
          puffs.push({ cloud, p, off, tone: kind === 'storm' ? 0.42 : kind === 'towering' ? 0.72 : w.rain ? 0.75 : 1, d: 0 });
        }
        clouds.push(cloud);
      }
    }
    if (mesh) { scene.remove(mesh); geo.dispose(); mesh = null; }
    if (!puffs.length) return;
    const plane = new THREE.PlaneGeometry(1, 1);
    geo = new THREE.InstancedBufferGeometry();
    geo.index = plane.index;
    geo.setAttribute('position', plane.attributes.position);
    geo.setAttribute('uv', plane.attributes.uv);
    for (const [name, size] of [['iPos', 3], ['iSize', 2], ['iOff', 3], ['iData', 3], ['iTone', 1]]) {
      geo.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(puffs.length * size), size).setUsage(THREE.DynamicDrawUsage));
    }
    geo.instanceCount = puffs.length;
    mesh = new THREE.Mesh(geo, cloudMat);
    mesh.frustumCulled = false;
    scene.add(mesh);
    sortT = 0;
  }

  /** Write every puff's place; now and then re-order them far to near so they blend properly. */
  function place(eye, dt) {
    sortT -= dt;
    const resort = sortT <= 0;
    if (resort) sortT = 0.35;
    let thick = 0;
    for (const q of puffs) {
      const x = q.cloud.x + q.p.x, y = q.cloud.y + q.p.y, z = q.cloud.z + q.p.z;
      const d = Math.hypot(x - eye.x, (y - eye.y) * 1.25, z - eye.z);
      if (resort) q.d = d;
      const reach = Math.min(q.p.w, q.p.h) * 0.42;
      if (d < reach) thick = Math.max(thick, Math.min(1, (1 - d / reach) * 2.2) * q.p.a);
    }
    if (resort) puffs.sort((a, b) => b.d - a.d);
    const at = geo.attributes;
    for (let i = 0; i < puffs.length; i++) {
      const q = puffs[i], { p, cloud } = q;
      at.iPos.array.set([cloud.x + p.x, cloud.y + p.y, cloud.z + p.z], i * 3);
      if (resort) {
        at.iSize.array.set([p.w, p.h], i * 2);
        at.iOff.array.set([q.off.x, q.off.y, q.off.z], i * 3);
        at.iData.array.set([p.tile, p.up, p.a], i * 3);
        at.iTone.array[i] = q.tone;
      }
    }
    at.iPos.needsUpdate = true;
    if (resort) for (const n of ['iSize', 'iOff', 'iData', 'iTone']) at[n].needsUpdate = true;
    return thick;
  }

  return {
    light,
    /**
     * Call after the camera is placed. Returns how deep in cloud the camera is (0..1) and the
     * colour of that murk.
     */
    update(sky, w, camera, focus, time, flash, dt) {
      if (sky !== recipe || w !== weather) build(sky, w);
      const eye = camera.position;
      dome.position.copy(eye);
      // drift with the wind and wrap around the jet so there is always sky ahead
      for (const c of clouds) {
        c.x += w.wind * dt;
        for (const axis of ['x', 'z']) {
          if (c[axis] - focus[axis] > HALF) c[axis] -= HALF * 2;
          if (focus[axis] - c[axis] > HALF) c[axis] += HALF * 2;
        }
      }
      let thick = mesh ? place(eye, dt) : 0;
      // thunderheads tower out of the murk and are seen from much farther off
      cloudMat.uniforms.uFar.value = sky.storm || sky.towering ? Math.max(19000, w.fog * 1.25) : clamp(w.fog * 1.25, 8000, 24000);

      const drift = -w.wind * time * 3;
      for (const [s, alt] of [[cirrus, 7200], [overcast, sky.overcast?.alt ?? 0]]) {
        s.mesh.position.set(eye.x, alt, eye.z);
        s.u.uDrift.value.set(drift, 0);
        s.u.uFar.value = clamp(w.fog * 1.8, 14000, 34000);
      }
      const deck = sky.overcast;
      const below = deck && eye.y < deck.alt;
      // inside the deck itself
      if (deck) thick = Math.max(thick, clamp(1 - Math.abs(eye.y - deck.alt) / 140, 0, 1) * deck.cover);
      // draw the farther layer first
      overcast.mesh.renderOrder = below ? -4 : -1;
      cirrus.mesh.renderOrder = -5;

      const above = deck && !sky.moon ? clamp((eye.y - deck.alt) / 300, 0, 1) : 0;
      shared.uHorizon.value.copy(air.horizon).lerp(fair.horizon, above);
      domeU.uZenith.value.copy(air.zenith).lerp(fair.zenith, above);
      shared.uLit.value.copy(air.lit).lerp(fair.lit, above);
      shared.uShade.value.copy(air.shade).lerp(fair.shade, above);
      if (above) overcast.u.uFar.value = 34000;
      overcast.u.uDark.value = deck ? deck.dark * (1 - above) : 0;
      if (mesh) mesh.renderOrder = -2;

      const covered = below ? deck.cover : 0;
      deckHaze += (covered - deckHaze) * Math.min(1, dt * 2);
      const clearSky = 1 - Math.min(0.97, covered * covered);
      const night = !!sky.moon;
      domeU.uSun.value = night ? 0 : clearSky * (w.rain && below ? 0 : 1);
      cloudMat.uniforms.uGlint.value = w.rain ? 0.12 + above * 0.88 : clearSky;
      domeU.uMoon.value = night ? Math.max(0.25, clearSky) : 0;
      domeU.uStars.value = night ? clearSky : 0;
      domeU.uTime.value = time;
      light.strength = 1 - covered * 0.4;

      inCloud += (thick - inCloud) * Math.min(1, dt * 6);
      shared.uFlash.value = flash;
      domeU.uHaze.value = inCloud * 0.95;
      domeU.uHazeColor.value.copy(shared.uShade.value).lerp(shared.uLit.value, 0.7);
      return { inCloud, murk: domeU.uHazeColor.value, horizon: shared.uHorizon.value, above };
    },
  };
}
