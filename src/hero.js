// The scene behind the menus: two Super Hornet style jets cruising over a cloud deck at sunset.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { makeJet, animateJet, jetColor } from './jet.js';

const SPEED = 110;
const SUN = new THREE.Vector3(0.42, 0.085, 0.9).normalize();

export function createHero(renderer) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 1, 6000);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Sky and the cloud sea below it are one shader: cheap enough to run on a phone.
  const uniforms = { sun: { value: SUN }, drift: { value: 0 } };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(3000, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms,
    vertexShader: `
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `
      #include <common>
      #include <logdepthbuf_pars_fragment>
      uniform vec3 sun; uniform float drift; varying vec3 vDir;

      float cell(vec2 p) { p = mod(p, 289.0); return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
        return mix(mix(cell(i), cell(i + vec2(1, 0)), u.x), mix(cell(i + vec2(0, 1)), cell(i + 1.0), u.x), u.y);
      }
      float billow(vec2 p, float detail) {
        float v = 0.0, a = 0.5;
        for (int i = 0; i < 6; i++) {
          v += a * mix(0.5, noise(p), clamp(detail - float(i), 0.0, 1.0));
          p = mat2(1.7, 1.2, -1.2, 1.7) * p;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        #include <logdepthbuf_fragment>
        vec3 d = normalize(vDir);
        float h = d.y, s = max(dot(d, sun), 0.0);
        vec3 horizon = vec3(0.72, 0.17, 0.035), mid = vec3(0.065, 0.055, 0.14), top = vec3(0.004, 0.012, 0.045);
        vec3 c = mix(horizon, mid, smoothstep(0.0, 0.2, h));
        c = mix(c, top, smoothstep(0.17, 0.62, h));
        c += vec3(1.0, 0.36, 0.06) * pow(s, 18.0) * 0.6 + vec3(1.0, 0.65, 0.25) * pow(s, 260.0) * 1.2;
        c += vec3(1.6, 1.3, 0.9) * smoothstep(0.99965, 0.9998, s);
        if (h < 0.0) {
          float dist = 130.0 / max(-h, 0.004);
          vec2 p = (d.xz * dist - vec2(0.0, drift)) / 170.0;
          // fade out fine detail far away so it doesn't sparkle
          float detail = clamp(8.0 - log2(max(dist, 1.0) / 90.0), 1.0, 6.0);
          float here = billow(p, detail), towardSun = billow(p + normalize(sun.xz) * 0.22, detail);
          float cover = smoothstep(0.42, 0.57, here);
          float lit = clamp((here - towardSun) * 6.0 + 0.3, 0.0, 1.0);
          vec3 gap = vec3(0.012, 0.008, 0.03);
          vec3 shade = vec3(0.065, 0.028, 0.07), glow = vec3(0.78, 0.27, 0.13);
          vec3 cloud = mix(shade, glow, lit * lit) + vec3(0.35, 0.16, 0.05) * pow(s, 6.0) * cover;
          cloud *= 0.8 + 0.6 * smoothstep(0.5, 0.85, here);
          vec3 deck = mix(gap, cloud, cover);
          float haze = smoothstep(350.0, 3200.0, dist);
          // the deck melts into the sky towards the horizon
          deck = mix(deck, c * 0.92, haze);
          c = mix(deck, c, smoothstep(-0.03, 0.0, h));
        }
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  sky.renderOrder = -1;
  scene.add(sky);

  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.3;
  const sunlight = new THREE.DirectionalLight(0xffb070, 3.4);
  sunlight.position.copy(SUN).multiplyScalar(100);
  const fill = new THREE.DirectionalLight(0xc2c8da, 1.5);
  fill.position.set(-60, 45, -10); // lights the side we see; the sun rims from behind
  scene.add(sunlight, fill, new THREE.HemisphereLight(0x8fa8e0, 0x80503c, 0.8));

  // The title scene shows whichever jet you last chose.
  const fly = (color, type) => {
    const j = makeJet(color, 1, 'player', type);
    scene.add(j);
    return j;
  };
  let lead, wing, shown;
  function setPlane(type) {
    if (type === shown) return;
    if (shown) scene.remove(lead, wing);
    shown = type;
    const color = jetColor(type);
    lead = fly(color, type);
    wing = fly(new THREE.Color(color).multiplyScalar(0.84).getHex(), type);
  }
  setPlane('hornet');
  const state = { speed: 230, gear: 0, throttle: 1, pitch: 0, flaps: 0, tanks: 0, brake: 0, hook: 0 };

  let w = 1, h = 1, t = 0;
  function resize(width, height) {
    w = width; h = height;
    camera.aspect = w / h;
    // Put the jet beside the menu on wide screens and above it on tall ones.
    if (w > h) camera.setViewOffset(w, h, -w * 0.19, h * 0.02, w, h);
    else camera.setViewOffset(w, h, 0, h * 0.14, w, h);
    camera.updateProjectionMatrix();
  }

  function render(dt) {
    if (!still) t += dt;
    uniforms.drift.value = (t * SPEED) % (170 * 289);
    lead.position.set(0, Math.sin(t * 0.7) * 0.35, 0);
    lead.rotation.set(Math.sin(t * 0.5) * 0.02 + 0.02, 0, Math.sin(t * 0.33) * 0.16 + 0.1, 'YXZ');
    // where the wingman fits depends on the shape of the screen
    const [wx, wy, wz] = w > h ? [7, 4, 26] : [19, 6, 23];
    wing.position.set(wx + Math.sin(t * 0.4) * 1.2, wy + Math.sin(t * 0.9) * 0.5, wz);
    wing.rotation.set(0.02, 0, Math.sin(t * 0.33 - 0.7) * 0.13 + 0.06, 'YXZ');
    animateJet(lead, { ...state, roll: Math.sin(t * 0.33 + 1.5) * 0.25 }, dt);
    animateJet(wing, { ...state, roll: Math.sin(t * 0.33 + 0.8) * 0.2 }, dt);
    // a slow drift around the front quarter
    const a = -2.35 + Math.sin(t * 0.09) * 0.38, far = w > h ? 37 : 37 * Math.max(1, (h / w) * 0.72);
    camera.position.set(Math.sin(a) * far, 7.5 + Math.sin(t * 0.13) * 2.5, Math.cos(a) * far);
    camera.lookAt(0, -0.3, 0);
    sky.position.copy(camera.position);
    renderer.render(scene, camera);
  }
  return { render, resize, setPlane };
}
