// Smoke, fire, sparks and spray: one instanced draw call of noise-textured billboards.
// Premultiplied blending lets a particle start as glowing fire (additive) and end as soot.
import * as THREE from 'three';

const MAX = 4800;
export const DOT = 15, RING = 14; // atlas tiles; 0..13 are ragged puffs

function atlas() {
  const T = 128, c = document.createElement('canvas');
  c.width = c.height = T * 4;
  const x2 = c.getContext('2d'), img = x2.createImageData(T * 4, T * 4);
  const hash = (i, j, s) => { const n = Math.sin(i * 127.1 + j * 311.7 + s * 74.7) * 43758.5453; return n - Math.floor(n); };
  const noise = (x, y, s) => {
    const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
    const a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
    return (hash(i, j, s) * (1 - a) + hash(i + 1, j, s) * a) * (1 - b) + (hash(i, j + 1, s) * (1 - a) + hash(i + 1, j + 1, s) * a) * b;
  };
  const fbm = (x, y, s) => noise(x, y, s) * 0.5 + noise(x * 2.1, y * 2.1, s + 1) * 0.28 + noise(x * 4.3, y * 4.3, s + 2) * 0.15 + noise(x * 8.7, y * 8.7, s + 3) * 0.07;
  const clamp = (v) => Math.min(1, Math.max(0, v));
  for (let t = 0; t < 16; t++) {
    for (let py = 0; py < T; py++) {
      for (let px = 0; px < T; px++) {
        const dx = (px + 0.5) / T * 2 - 1, dy = (py + 0.5) / T * 2 - 1, r = Math.hypot(dx, dy);
        let shade = 1, alpha = 0;
        if (t === DOT) alpha = clamp(1 - r) ** 1.6;
        else if (t === RING) alpha = clamp(1 - Math.abs(r - 0.82) / 0.14) ** 2;
        else if (r < 1) {
          const density = (ox, oy) => clamp((0.9 - Math.hypot(ox, oy) + (fbm(ox * 2.6 + 7, oy * 2.6 + 7, t * 9) - 0.5) * 1.5) * 1.9);
          const d = density(dx, dy);
          alpha = d * clamp((1 - r) * 4);
          // lit from above: thinner towards the light reads as bright
          shade = clamp(0.5 + (d - density(dx - 0.12, dy - 0.22)) * 0.9 + (fbm(dx * 5 + 3, dy * 5 + 3, t * 5) - 0.5) * 0.9);
        }
        const k = ((Math.floor(t / 4) * T + py) * T * 4 + (t % 4) * T + px) * 4;
        img.data[k] = img.data[k + 1] = img.data[k + 2] = shade * 255;
        img.data[k + 3] = alpha * 255;
      }
    }
  }
  x2.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

const vertexShader = `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 iPos; attribute vec4 iShape; attribute vec4 iColor; attribute vec2 iMore; attribute vec3 iVel;
varying vec2 vUv; varying vec4 vColor; varying float vAdd; varying float vDepth;
void main() {
  vec4 mv = viewMatrix * vec4(iPos, 1.0);
  vec2 corner = position.xy, offset;
  if (iShape.w > 0.0) { // streak along the direction of travel
    vec2 axis = (viewMatrix * vec4(iVel, 0.0)).xy;
    axis = length(axis) > 0.001 ? normalize(axis) : vec2(1.0, 0.0);
    offset = axis * corner.x * iShape.x * (1.0 + iShape.w) + vec2(-axis.y, axis.x) * corner.y * iShape.x;
  } else {
    float c = cos(iShape.y), s = sin(iShape.y);
    offset = mat2(c, s, -s, c) * corner * iShape.x;
  }
  mv.xy += offset;
  float tile = iShape.z;
  vUv = (corner + 0.5) / 4.0 + vec2(mod(tile, 4.0), 3.0 - floor(tile / 4.0)) / 4.0;
  vColor = vec4(iColor.rgb, iColor.a * smoothstep(1.0, iMore.y, -mv.z));
  vAdd = iMore.x;
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`;

const fragmentShader = `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform sampler2D map; uniform float uLight, uNear, uFar; uniform vec3 uFog;
varying vec2 vUv; varying vec4 vColor; varying float vAdd; varying float vDepth;
void main() {
  #include <logdepthbuf_fragment>
  vec4 t = texture2D(map, vUv);
  float a = t.a * vColor.a;
  if (a < 0.004) discard;
  float fog = smoothstep(uNear, uFar, vDepth);
  vec3 smoke = mix(vColor.rgb * (0.35 + 1.3 * t.r) * uLight, uFog, fog);
  vec3 flame = vColor.rgb * (0.55 + 0.9 * t.r) * (1.0 - fog);
  gl_FragColor = vec4(mix(smoke, flame, vAdd), 1.0);
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb * a, a * (1.0 - vAdd));
}`;

export function createParticles(scene) {
  const base = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  geo.setAttribute('position', base.attributes.position);
  const attr = (name, n) => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX * n), n);
    a.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute(name, a);
    return a;
  };
  const aPos = attr('iPos', 3), aShape = attr('iShape', 4), aColor = attr('iColor', 4), aMore = attr('iMore', 2), aVel = attr('iVel', 3);
  const uniforms = { map: { value: atlas() }, uLight: { value: 1 }, uNear: { value: 1000 }, uFar: { value: 20000 }, uFog: { value: new THREE.Color() } };
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  scene.add(mesh);
  const list = [];

  const colors = new Map();
  const colorOf = (c) => {
    if (c.isColor) return c;
    if (!colors.has(c)) colors.set(c, new THREE.Color(c));
    return colors.get(c);
  };

  /** size grows from size to end; colour and glow drift from (color, add) to (color2, add2). */
  function emit(pos, o) {
    if (list.length >= MAX) return;
    const v = o.vel;
    list.push({
      x: pos.x, y: pos.y, z: pos.z, vx: v?.x ?? 0, vy: v?.y ?? 0, vz: v?.z ?? 0,
      drag: o.drag ?? 0, g: o.gravity ?? 0, s0: o.size ?? 1, s1: o.end ?? o.size ?? 1, ease: o.ease ?? 2,
      age: -(o.delay ?? 0), life: o.life ?? 1,
      c0: colorOf(o.color ?? 0xffffff), c1: colorOf(o.color2 ?? o.color ?? 0xffffff), k0: o.glow ?? 1, k1: o.glow2 ?? o.glow ?? 1, rate: o.cool ?? 1,
      a: o.alpha ?? 1, fade: o.fade ?? 1, fadeIn: o.fadeIn ?? 0,
      add0: o.add ?? 0, add1: o.add2 ?? o.add ?? 0, rot: o.rot ?? Math.random() * 6.283, spin: o.spin ?? (Math.random() - 0.5) * 0.7,
      tile: o.tile ?? Math.floor(Math.random() * 14), stretch: o.stretch ?? 0, near: o.near ?? 16, d: 0,
    });
  }

  function update(dt, camera, light, fog) {
    uniforms.uLight.value = light;
    if (fog) {
      uniforms.uNear.value = fog.near;
      uniforms.uFar.value = fog.far;
      uniforms.uFog.value.copy(fog.color);
    }
    const c = camera.position;
    let n = 0;
    for (const p of list) {
      p.age += dt;
      if (p.age >= p.life) continue;
      if (p.age > 0) {
        const k = Math.max(0, 1 - p.drag * dt);
        p.vx *= k; p.vy = p.vy * k + p.g * dt; p.vz *= k;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        p.rot += p.spin * dt;
      }
      p.d = (p.x - c.x) ** 2 + (p.y - c.y) ** 2 + (p.z - c.z) ** 2;
      list[n++] = p;
    }
    list.length = n;
    list.sort((a, b) => b.d - a.d); // far ones first
    let i = 0;
    for (const p of list) {
      if (p.age < 0) continue;
      const t = p.age / p.life;
      const size = p.s0 + (p.s1 - p.s0) * (1 - (1 - t) ** p.ease);
      const mix = Math.min(1, t * p.rate);
      const bright = p.k0 + (p.k1 - p.k0) * mix;
      const alpha = p.a * (1 - t) ** p.fade * (p.fadeIn ? Math.min(1, p.age / p.fadeIn) : 1);
      aPos.setXYZ(i, p.x, p.y, p.z);
      aShape.setXYZW(i, size, p.rot, p.tile, p.stretch);
      aColor.setXYZW(i, (p.c0.r + (p.c1.r - p.c0.r) * mix) * bright, (p.c0.g + (p.c1.g - p.c0.g) * mix) * bright, (p.c0.b + (p.c1.b - p.c0.b) * mix) * bright, alpha);
      aMore.setXY(i, p.add0 + (p.add1 - p.add0) * mix, p.near);
      aVel.setXYZ(i, p.vx, p.vy, p.vz);
      i++;
    }
    geo.instanceCount = i;
    for (const a of [aPos, aShape, aColor, aMore, aVel]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, Math.max(1, i) * a.itemSize);
      a.needsUpdate = true;
    }
  }

  return { emit, update, clear: () => (list.length = 0), get count() { return list.length; } };
}
