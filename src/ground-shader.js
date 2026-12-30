// Adds detail to the terrain in the pixel shader: fields, rivers, roads, rock strata, dunes, waves and more.
import * as THREE from 'three';

// What each landscape shows. Colours are for the farm fields and exposed rock.
const LOOK = {
  valley: { fields: 1, river: 1, roads: 1, rock: 0x776a58, field: [0x6e9440, 0xb9a04e, 0x8a6b45] },
  autumn: { fields: 0.8, river: 1, roads: 1, rock: 0x6f6257, field: [0xc08a2e, 0x8f4a25, 0x77803a], snow: 780 },
  desert: { roads: 1, dunes: 1, strata: 0.35, rock: 0x94603d, field: [0x6f8a44, 0xc9a86a, 0xb08a55], fields: 0.18 },
  mesa: { roads: 1, strata: 1, rock: 0x8c3f2a, dunes: 0.3 },
  arctic: { river: 1, roads: 0.6, ice: 1, rock: 0x6d7886, snow: 120 },
  city: { city: 1, river: 1, roads: 1, rock: 0x6b6f66 },
  volcanic: { lava: 1, strata: 0.3, rock: 0x201b1a },
  ocean: { water: 1, rock: 0x6b665c },
  islands: { water: 1, rock: 0x6c6255, fields: 0.35, field: [0x57913f, 0xa8a457, 0x6f7a3a] },
  fjord: { water: 1, rock: 0x586069, snow: 360 },
};

const HEAD = /* glsl */`
uniform float uTime, uLight, uWater, uFields, uRiver, uRoads, uDunes, uStrata, uLava, uCity, uSnow, uIce;
uniform vec3 uRock, uFieldA, uFieldB, uFieldC, uSky;
varying vec3 vWorld;
varying vec3 vSlope;
float h21(vec2 p) { p = mod(p, 289.0); p = fract(p * vec2(0.1031, 0.1137)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.13); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { return vn(p) * 0.55 + vn(p * 2.13 + 17.1) * 0.3 + vn(p * 4.41 + 5.7) * 0.15; }
// A line of half-width w at distance d, anti-aliased so it doesn't sparkle far away.
float stripe(float d, float w) { float a = fwidth(d) + 0.001; return (1.0 - smoothstep(w - a, w + a, d)) * clamp(2.5 * w / a, 0.0, 1.0); }
`;

const BODY = /* glsl */`
{
  vec2 p = vWorld.xz;
  float y = vWorld.y;
  float flatness = normalize(vSlope).y;
  float dist = distance(cameraPosition, vWorld);
  float near = 1.0 - smoothstep(350.0, 2200.0, dist);
  float mid = 1.0 - smoothstep(2500.0, 9000.0, dist);
  bool base = abs(p.x) < 700.0 && abs(p.y) < 2600.0;
  bool sea = uWater > 0.5 && y < -0.3 && !base;
  vec3 c = diffuseColor.rgb;

  if (sea) {
    float t = uTime;
    float swell = fbm(p / 420.0 + vec2(t * 0.015, 0.0));
    c *= 0.78 + 0.45 * swell;
    float ripple = vn(p / 17.0 + vec2(t * 0.55, t * 0.3)) + vn(p / 39.0 - vec2(t * 0.2, t * 0.35));
    c *= 1.0 + (ripple - 1.0) * 0.45 * mid;
    // whitecaps, and sun glinting off the chop
    c = mix(c, vec3(0.75, 0.82, 0.85), smoothstep(1.55, 1.8, ripple) * smoothstep(0.55, 0.75, swell) * mid * uLight * uLight);
    totalEmissiveRadiance += vec3(1.0, 0.9, 0.7) * smoothstep(1.45, 1.75, vn(p / 6.0 + t) + vn(p / 11.0 - t * 1.3)) * near * 0.35 * uLight;
    // reflect the sky at grazing angles
    float graze = pow(1.0 - clamp((cameraPosition.y - y) / max(dist, 1.0), 0.0, 1.0), 6.0);
    c = mix(c, uSky, graze * 0.55);
  } else {
    // broad patches of lighter and darker ground, then grain close up
    c *= 0.8 + 0.4 * fbm(p / 460.0);
    c = mix(c, c * vec3(1.18, 1.06, 0.8), smoothstep(0.52, 0.75, fbm(p / 1300.0 + 9.0)));
    c *= 1.0 + (vn(p / 37.0) - 0.5) * 0.3 * mid;
    c *= 1.0 + (vn(p / 6.0) - 0.5) * 0.28 * near;

    bool shore = uWater > 0.5 && y < 3.5 && !base;
    float low = (1.0 - smoothstep(35.0, 90.0, y)) * smoothstep(0.95, 0.985, flatness);

    // patchwork of fields, with furrows and hedgerows
    if (uFields > 0.0 && low > 0.0 && !shore) {
      vec2 q = mat2(0.92, -0.39, 0.39, 0.92) * p + vec2(vn(p / 520.0), vn(p / 520.0 + 31.0)) * 130.0; // no two boundaries quite straight
      q.x += 190.0 * h21(vec2(floor(q.y / 230.0), 3.0));
      vec2 size = vec2(330.0, 230.0), cell = floor(q / size), f = fract(q / size) * size;
      if (h21(cell + 21.0) < 0.45) { // some plots are split in two
        size.x *= 0.5;
        cell = floor(q / size) + 57.0;
        f = fract(q / size) * size;
      }
      float pick = h21(cell), farmed = step(1.0 - uFields * 0.85, h21(floor(q / 1400.0) + 40.0) * 0.6 + h21(cell + 7.0) * 0.4);
      vec3 crop = pick < 0.4 ? uFieldA : pick < 0.72 ? uFieldB : uFieldC;
      crop *= 0.8 + 0.4 * h21(cell + 11.0);
      float along = h21(cell + 5.0) < 0.5 ? f.x : f.y;
      crop *= 1.0 + 0.2 * sin(along * 0.7) * (1.0 - smoothstep(150.0, 800.0, dist));
      crop *= 1.0 + (vn(p / 24.0) - 0.5) * 0.25 * mid;
      c = mix(c, crop, farmed * low * 0.74);
      float edge = min(min(f.x, size.x - f.x), min(f.y, size.y - f.y));
      c = mix(c, c * 0.45, stripe(edge, 4.0) * farmed * low);
    }

    if (uCity > 0.0 && low > 0.0) {
      vec2 cell = floor(p / 160.0), f = fract(p / 160.0) * 160.0;
      float pick = h21(cell), built = step(0.35, fbm(p / 1500.0));
      vec3 block = pick < 0.18 ? vec3(0.09, 0.18, 0.06) : mix(vec3(0.16, 0.16, 0.17), vec3(0.45, 0.37, 0.3), h21(cell + 3.0));
      block *= 0.75 + 0.5 * h21(floor(p / 32.0));
      c = mix(c, block, built * low);
      float street = min(min(f.x, 160.0 - f.x), min(f.y, 160.0 - f.y));
      c = mix(c, vec3(0.035), stripe(street, 9.0) * built * low);
      totalEmissiveRadiance += vec3(1.0, 0.72, 0.3) * stripe(street, 2.0) * built * low * (1.0 - smoothstep(0.3, 0.7, uLight)) * 0.7;
    }

    if (uDunes > 0.0) {
      float flats = smoothstep(0.93, 0.985, flatness) * uDunes;
      float wave = sin((p.x * 0.82 + p.y * 0.57) / 34.0 + vn(p / 260.0) * 11.0);
      c *= 1.0 + 0.2 * wave * flats * mid;
      c *= 1.0 + 0.12 * sin((p.x * 0.4 - p.y) / 190.0 + vn(p / 900.0) * 9.0) * flats;
    }

    // bare rock on the steep faces
    float steep = 1.0 - smoothstep(0.76, 0.93, flatness + (vn(p / 80.0) - 0.5) * 0.12);
    c = mix(c, uRock * (0.7 + 0.6 * fbm(vec2(p.x + p.y, y * 3.0) / 70.0)), steep * 0.85);
    if (uStrata > 0.0) {
      float layer = sin(y / 9.0 + vn(p / 340.0) * 4.0) * 0.6 + sin(y / 27.0 + 1.7) * 0.4;
      c *= 1.0 + 0.45 * layer * uStrata * (1.0 - smoothstep(0.8, 0.97, flatness));
    }

    // tundra: frozen lakes and wind-scoured patches break up the white
    if (uIce > 0.5 && !base) {
      float flats = smoothstep(0.96, 0.99, flatness) * (1.0 - smoothstep(30.0, 70.0, y));
      float scoured = smoothstep(0.56, 0.7, fbm(p / 390.0 + 21.0) + (vn(p / 45.0) - 0.5) * 0.12);
      c = mix(c, vec3(0.2, 0.19, 0.17) * (0.7 + 0.6 * vn(p / 28.0)), scoured * flats * 0.8);
      float lake = fbm(p / 850.0 + 47.0);
      // snowy bank, then clouded ice with pressure cracks
      c = mix(c, vec3(0.85, 0.88, 0.92), smoothstep(0.645, 0.66, lake) * flats);
      vec3 ice = mix(vec3(0.2, 0.36, 0.5), vec3(0.55, 0.68, 0.76), fbm(p / 110.0));
      ice += 0.25 * stripe(abs(vn(p / 75.0) - 0.5), 0.012) * mid;
      c = mix(c, ice, smoothstep(0.668, 0.68, lake + (vn(p / 60.0) - 0.5) * 0.04) * flats);
    }

    if (uSnow > 0.0 && uIce < 0.5 || uSnow > 0.0 && y > 60.0) {
      float snow = smoothstep(uSnow - 50.0, uSnow + 90.0, y + (fbm(p / 150.0) - 0.5) * 260.0) * smoothstep(0.62, 0.82, flatness);
      c = mix(c, vec3(0.78, 0.82, 0.88) * (0.88 + 0.2 * vn(p / 55.0)), snow);
    }

    if (uLava > 0.0) {
      float crack = fbm(p / 560.0 + 3.0);
      float glow = stripe(abs(crack - 0.5), 0.008) * (1.0 - smoothstep(120.0, 260.0, y));
      float pulse = 0.75 + 0.25 * sin(uTime * 1.7 + p.x / 90.0);
      c = mix(c, vec3(0.02), stripe(abs(crack - 0.5), 0.028) * 0.8);
      totalEmissiveRadiance += vec3(1.0, 0.22, 0.02) * glow * pulse;
    }

    if (uRiver > 0.0 && !base) {
      float flow = fbm(p / 2600.0 + 3.1) + (vn(p / 300.0) - 0.5) * 0.025;
      float wet = (1.0 - smoothstep(25.0, 60.0, y)) * smoothstep(800.0, 1100.0, abs(p.x)) * uRiver;
      vec3 water = uIce > 0.5 ? vec3(0.32, 0.52, 0.66) : mix(vec3(0.025, 0.12, 0.2), uSky, 0.3);
      c = mix(c, c * 1.3 + 0.03, stripe(abs(flow - 0.5), 0.017) * wet);
      c = mix(c, water, stripe(abs(flow - 0.5), 0.0085) * wet);
    }

    if (uRoads > 0.0 && y < 160.0) {
      float x1 = -430.0 - 90.0 * sin(p.y / 900.0);
      float x2 = 1500.0 + 520.0 * sin(p.y / 2100.0) + 170.0 * sin(p.y / 730.0);
      float z3 = -5300.0 + 430.0 * sin(p.x / 1500.0);
      float d = min(min(abs(p.x - x1), abs(p.x - x2)), abs(p.y - z3));
      float on = uRoads * (1.0 - smoothstep(100.0, 160.0, y));
      c = mix(c, c * 1.25 + 0.04, stripe(d, 15.0) * on * 0.7);
      c = mix(c, vec3(0.045, 0.045, 0.05), stripe(d, 8.0) * on);
      float dash = step(0.5, fract((p.x + p.y) / 24.0));
      c = mix(c, vec3(0.6, 0.55, 0.3), stripe(d, 0.5) * dash * near * on);
    }

    // surf along the beaches
    if (shore && y > -0.3) {
      float foam = (1.0 - smoothstep(0.3, 2.6, y)) * smoothstep(0.35, 0.75, vn(p / 14.0 + vec2(uTime * 0.5)) + 0.2 * sin(y * 4.0 - uTime * 2.0));
      c = mix(c, vec3(0.8, 0.86, 0.88), foam * (0.25 + 0.75 * uLight));
    }
  }
  diffuseColor.rgb = c;
}
`;

export function groundMaterial(name) {
  const look = LOOK[name] ?? LOOK.valley;
  const color = (hex) => ({ value: new THREE.Color(hex) });
  const num = (v) => ({ value: v ?? 0 });
  const field = look.field ?? [0x6e9440, 0xb9a04e, 0x8a6b45];
  const uniforms = {
    uTime: num(0), uLight: num(1), uSky: color(0x78b4e8),
    uWater: num(look.water), uFields: num(look.fields), uRiver: num(look.river), uRoads: num(look.roads),
    uDunes: num(look.dunes), uStrata: num(look.strata), uLava: num(look.lava), uCity: num(look.city),
    uSnow: num(look.snow), uIce: num(look.ice),
    uRock: color(look.rock), uFieldA: color(field[0]), uFieldB: color(field[1]), uFieldC: color(field[2]),
  };
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld;\nvarying vec3 vSlope;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvSlope = objectNormal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${HEAD}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${BODY}`);
  };
  return { material, uniforms };
}
