// Small shared maths for camera moves. Owner: integrator. Builders may import, not edit.

export const clamp01 = (x) => Math.min(1, Math.max(0, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
export const easeInOutCubic = (x) => { x = clamp01(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
export const easeOutCubic = (x) => 1 - Math.pow(1 - clamp01(x), 3);
export const easeInCubic = (x) => Math.pow(clamp01(x), 3);
export const easeOutExpo = (x) => (x >= 1 ? 1 : 1 - Math.pow(2, -10 * clamp01(x)));

// A deterministic hash, so the same seed gives the same dust and stars on every visit.
export function rand(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}
