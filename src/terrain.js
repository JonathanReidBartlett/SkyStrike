// Deterministic height fields, one per theme, shared by collision and rendering.
function hash(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function noise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const smooth = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
const base = (x, z, s) => noise(x / s, z / s) * 0.7 + noise(x / (s / 3), z / (s / 3)) * 0.3;

/**
 * ground: colours for low land. bands: [height, colour], highest first.
 * props: what gets scattered over the landscape. water: flat land away from base is sea.
 */
export const THEMES = {
  ocean: { label: 'Open ocean', seed: 251, scale: 2600, amp: 520, pow: 1, cut: 0.68, water: true,
    ground: [0x17527c, 0x164d75, 0x1a5884], bands: [[140, 0x55684a], [20, 0x4a7040], [1, 0xc9bb90]], props: 'palms' },
  fjord: { label: 'Northern fjords', seed: 277, scale: 2400, amp: 1100, pow: 1, cut: 0.47, water: true,
    ground: [0x22516b, 0x1f4a63, 0x255873], bands: [[380, 0xf4f7fa], [120, 0x6f7d86], [1, 0x4d5f55]], props: 'snowpines' },
  valley: { label: 'Green valley', seed: 0, scale: 2600, amp: 950, pow: 2.2,
    ground: [0x5d8143, 0x6f8f47, 0x8a8a4c], bands: [[520, 0xdfe6ea], [300, 0x7d705d], [60, 0x4f6b3a]], props: 'pines' },
  desert: { label: 'Desert', seed: 31, scale: 3400, amp: 620, pow: 2.6,
    ground: [0xd2ad6e, 0xc99f62, 0xdcbb7f], bands: [[380, 0x9a6b45], [120, 0xbd8a55]], props: 'cacti' },
  islands: { label: 'Island chain', seed: 57, scale: 2200, amp: 900, pow: 1, cut: 0.56, water: true,
    ground: [0x1d5f8a, 0x1c5a84, 0x216691], bands: [[180, 0x4d6b3c], [25, 0x3f7a42], [1, 0xd9c98f]], props: 'palms' },
  arctic: { label: 'Arctic', seed: 83, scale: 2400, amp: 1150, pow: 2,
    ground: [0xe8eef4, 0xdde6ee, 0xf2f5f8], bands: [[500, 0xffffff], [200, 0x8d99a8], [40, 0xcfd9e4]], props: 'snowpines' },
  autumn: { label: 'Autumn highlands', seed: 101, scale: 2100, amp: 1300, pow: 2.1,
    ground: [0x9a7b34, 0xa5622c, 0x7d7a3a], bands: [[800, 0xe6e9ec], [420, 0x6f6458], [70, 0x8a4a26]], props: 'autumn' },
  city: { label: 'Metro area', seed: 131, scale: 3600, amp: 420, pow: 2.8,
    ground: [0x6d7075, 0x777a7f, 0x5f7a52], bands: [[200, 0x56684a], [50, 0x66735c]], props: 'city' },
  volcanic: { label: 'Volcanic badlands', seed: 167, scale: 2000, amp: 1100, pow: 2.4,
    ground: [0x2e2a29, 0x38302d, 0x262323], bands: [[650, 0xd4481c], [400, 0x1b1818], [90, 0x46352f]], props: 'rocks' },
  mesa: { label: 'Red mesas', seed: 211, scale: 2300, amp: 900, pow: 1.7, terrace: 180,
    ground: [0xb5673f, 0xa95a37, 0xc0744a], bands: [[520, 0xd99a6c], [340, 0x8e3f2b], [160, 0xc46d43]], props: 'rocks' },
};

let theme = THEMES.valley;
let pads = [];
export const setTheme = (name) => { pads = []; theme = THEMES[name] ?? THEMES.valley; };
export const getTheme = () => theme;

/** Level the ground around these [x, z] points, so installations sit on it instead of inside it. */
export function setPads(points) {
  pads = [];
  pads = points.map(([x, z]) => ({ x, z, h: heightAt(x, z) }));
}
export const padKey = () => pads.map((p) => `${p.x},${p.z}`).join(';');

export function heightAt(x, z) {
  let h = terrainAt(x, z);
  for (const p of pads) {
    const d = Math.hypot(x - p.x, z - p.z);
    if (d < 600) h += (p.h - h) * (1 - smooth(260, 600, d));
  }
  return h;
}

function terrainAt(x, z) {
  // The corridor around the runway and its approaches stays perfectly flat.
  // At sea that corridor stretches east far enough to hold the carrier.
  const dx = Math.max(0, x - (theme.water ? 4200 : 900), -900 - x), dz = Math.max(0, Math.abs(z) - 6500);
  const k = smooth(0, 2500, Math.hypot(dx, dz));
  if (k === 0) return 0;
  const n = base(x + theme.seed * 1000, z - theme.seed * 700, theme.scale);
  const shaped = theme.cut ? Math.max(0, n - theme.cut) / (1 - theme.cut) : Math.pow(n, theme.pow);
  let h = shaped * theme.amp;
  if (h > 0 && !theme.terrace) { // ridges and gullies on the high ground; lowlands and sea stay as they were
    const ridge = 1 - Math.abs(noise(x / 430 + 3.7, z / 430 - 1.3) * 2 - 1);
    h += (ridge - 0.6) * Math.min(h * 0.24, 120);
  }
  if (theme.terrace) {
    const step = theme.terrace, f = h / step - Math.floor(h / step);
    h = (Math.floor(h / step) + smooth(0.7, 1, f)) * step;
  }
  return k * h;
}
