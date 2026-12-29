// Deterministic height field shared by collision and rendering.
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
export function heightAt(x, z) {
  // The corridor around the runway and its approaches stays perfectly flat.
  const dx = Math.max(0, Math.abs(x) - 900), dz = Math.max(0, Math.abs(z) - 6500);
  const k = smooth(0, 2500, Math.hypot(dx, dz));
  if (k === 0) return 0;
  const n = noise(x / 2600, z / 2600) * 0.7 + noise(x / 900, z / 900) * 0.3;
  return k * Math.pow(n, 2.2) * 950;
}
