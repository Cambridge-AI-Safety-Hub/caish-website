// Deterministic value noise for the surface (JS side), and the matching GLSL.
// Owner: SURFACE.

function hash(ix, iz, seed) {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iz | 0, 668265263) ^ Math.imul(seed | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// Value noise in -1..1.
export function noise2(x, z, seed = 0) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz, seed), b = hash(ix + 1, iz, seed);
  const c = hash(ix, iz + 1, seed), d = hash(ix + 1, iz + 1, seed);
  return (a + (b - a) * ux + (c - a + (d - c - b + a) * ux) * uz) * 2 - 1;
}

export function fbm2(x, z, octaves = 4, seed = 0) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < octaves; i++) { s += a * noise2(x * f, z * f, seed + i * 17); f *= 2.03; a *= 0.5; }
  return s;
}

export const NOISE_GLSL = /* glsl */ `
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x), u.y);
}
`;

// ?sand=b: gust fronts. Every PER seconds a gust front comes in off the plain along the wind,
// a ragged line across it, and runs past the visitor. gustAt(q) gives, for a point on the
// ground, how many metres the front has passed it by (negative: not yet arrived) and the
// gust's strength. Self-contained (its own noise), for any shader with uTime and uWindDir.
export const SAND_MODE = (() => {
  try { return (new URLSearchParams(location.search).get('sand') || '').toLowerCase() === 'b' ? 1 : 0; } catch { return 0; }
})();
export const GUST = { period: 19, speed: 9, start: -120 };
export const GUST_GLSL = /* glsl */ `
float gHash(vec2 p) { p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
float gNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), u.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float gustFrontAt(float acr, float k) {
  return ${GUST.start.toFixed(1)} + (gNoise(vec2(acr * 0.018, k * 3.7)) - 0.5) * 40.0 + (gNoise(vec2(acr * 0.07, k * 1.3 + 5.0)) - 0.5) * 8.0;
}
vec2 gustAt(vec2 q) {
  float k = floor(uTime / ${GUST.period.toFixed(1)}), tt = uTime - k * ${GUST.period.toFixed(1)};
  vec2 W = uWindDir;
  float acr = dot(q, vec2(-W.y, W.x));
  float f = gustFrontAt(acr, k) + ${GUST.speed.toFixed(1)} * tt;
  return vec2(f - dot(q, W), 0.6 + 0.4 * gHash(vec2(k, 1.7)));
}
`;
