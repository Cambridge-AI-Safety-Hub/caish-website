// Shared GLSL for the things in the sky (skylife.js). Owner: SKYLIFE.
//
// The shoggoth and the banner are shaded by hand, like the sky they hang in (sky.js): display
// sRGB out, no tone mapping. The light is the scene's: the low sun behind the skyline (atmo
// uKeyDir), a teal sky fill from above and a warm rust bounce from below. Seen from the terminal
// everything up there is backlit, so most of what reads is the rim and the glow through thin
// parts, as with a parade balloon or a jellyfish against a low sun.

import * as THREE from 'three';
import { SKY_GLSL, srgb } from '../sky.js';

export { srgb };

export const NOISE_GLSL = /* glsl */ `
float sl_hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float sl_noise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(sl_hash(i), sl_hash(i + vec3(1,0,0)), f.x), mix(sl_hash(i + vec3(0,1,0)), sl_hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(sl_hash(i + vec3(0,0,1)), sl_hash(i + vec3(1,0,1)), f.x), mix(sl_hash(i + vec3(0,1,1)), sl_hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float sl_fbm(vec3 p) { return 0.5 * sl_noise(p) + 0.25 * sl_noise(p * 2.03 + 7.1) + 0.125 * sl_noise(p * 4.11 + 3.3) + 0.0625 * sl_noise(p * 8.3 + 1.7); }
`;

// Light for a soft living surface. N, V unit vectors (V towards the camera).
// thin: how much low sun comes through from behind (0 solid, 1 a membrane).
// gloss: Blinn exponent of the wet sheen; spec its strength.
export const LIGHT_GLSL = /* glsl */ `
${SKY_GLSL}
uniform vec3 uSkySun, uSkyFill, uSkyBounce, uSkyThrough;
vec3 slLight(vec3 albedo, vec3 N, vec3 V, float thin, float gloss, float spec, float rim) {
  vec3 L = normalize(uKeyDir);
  float ndl = dot(N, L);
  float wrap = max((ndl + 0.3) / 1.3, 0.0);
  vec3 amb = mix(uSkyBounce, uSkyFill, N.y * 0.5 + 0.5);
  vec3 col = albedo * (amb + uSkySun * wrap * 0.9);
  float behind = max(dot(-V, L), 0.0);              // 1 when the sun is straight behind the surface
  float edge = 1.0 - max(dot(N, V), 0.0);
  // the sun through the flesh: strongest where the surface is thin to the eye (its edges)
  col += uSkyThrough * (albedo * 0.6 + 0.08) * thin * pow(behind, 3.0) * (0.15 + 1.1 * edge * edge);
  // the rim: the low sun catching the silhouette
  col += uSkySun * rim * pow(edge, 2.2) * (0.12 + 0.9 * pow(behind, 1.5)) * smoothstep(-0.6, 0.2, ndl + 0.4);
  vec3 H = normalize(L + V);
  col += uSkySun * spec * pow(max(dot(N, H), 0.0), gloss) * step(0.0, ndl);
  // the wet sheen reflects the sky
  vec3 R = reflect(-V, N);
  col += skyColor(normalize(vec3(R.x, max(R.y, 0.02), R.z)), 0.0) * spec * 0.35 * pow(edge, 4.0);
  return col;
}
`;

export function lightUniforms(atmo) {
  return {
    ...atmo,
    uSkySun: { value: srgb(0xffd9b0, 1.05) },
    uSkyFill: { value: srgb(0x2e6e6a, 0.95).add(srgb(0xa9ad93, 0.22)) },
    uSkyBounce: { value: srgb(0xd9a066, 0.5) },
    uSkyThrough: { value: srgb(0xff9a5a, 0.8) },
  };
}

// The soft round sprite used for pilot lamps.
export function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.15, 'rgba(255,255,255,0.85)');
  grd.addColorStop(0.4, 'rgba(255,255,255,0.18)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
