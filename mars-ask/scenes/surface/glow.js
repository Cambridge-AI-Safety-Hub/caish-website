// Windows: the practical lights of Oxford. One unlit material for every window on the plain,
// lit or dark, with a brightness per window (an attribute), fogged by the same haze as the
// concrete but punching through it a little, as lamps do. Owner: SURFACE.

import * as THREE from 'three';
import { SKY_GLSL, srgb } from './sky.js';

// parts: [{ geo, matrix, level }] -> one non-indexed geometry with position and aLevel.
// level 0 is dark glass, 1 is a lit window, above 1 blooms on the high tier.
export function mergeGlow(parts) {
  let count = 0;
  // rim (optional, 0..1): the level at the part's edge as a share of its centre's, so a round
  // window reads as a lamp behind glass, hot in the middle, rather than a flat coin.
  const flat = parts.map(({ geo, matrix, level, rim }) => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    const n = g.attributes.position.count;
    let per = null;
    if (rim !== undefined) {
      const P = g.attributes.position.array;
      let rmax = 1e-6;
      for (let i = 0; i < n; i++) rmax = Math.max(rmax, Math.hypot(P[i * 3], P[i * 3 + 1]));
      per = new Float32Array(n);
      for (let i = 0; i < n; i++) per[i] = (level ?? 1) * (1 + (rim - 1) * Math.hypot(P[i * 3], P[i * 3 + 1]) / rmax);
    }
    if (matrix) g.applyMatrix4(matrix);
    count += n;
    return { g, level: level ?? 1, per };
  });
  const pos = new Float32Array(count * 3), lev = new Float32Array(count);
  let o = 0;
  for (const { g, level, per } of flat) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3);
    if (per) lev.set(per, o); else lev.fill(level, o, o + n);
    o += n;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('aLevel', new THREE.BufferAttribute(lev, 1));
  out.computeBoundingSphere();
  return out;
}

// colour: the lamp (palette.phosphor). dark: the glass of an unlit window.
export function createGlowMaterial(atmo, { colour, dark, gain = 1 }) {
  const uniforms = {
    ...atmo,
    uLamp: { value: srgb(colour) },
    uGlass: { value: srgb(dark) },
    uGain: { value: gain },
  };
  return new THREE.ShaderMaterial({
    uniforms,
    toneMapped: false,
    // The windows sit a few centimetres proud of their walls, and on the skyline (430 m and
    // more, near plane 0.05 m) the depth buffer cannot tell a few centimetres apart: without
    // this they z-fight with the wall, and the pattern of which pixels win reshuffles at every
    // sub-pixel turn of the head (the lit portholes of the Camera flickered as the view panned).
    // A few depth units forward: under a metre on the skyline, a fraction of a millimetre at the
    // skyway, far less than the depth of anything that stands in front of a window.
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -4,
    vertexShader: /* glsl */ `
      attribute float aLevel;
      varying float vLevel;
      varying vec3 vWorld;
      void main() {
        vLevel = aLevel;
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      varying float vLevel;
      varying vec3 vWorld;
      uniform vec3 uLamp, uGlass;
      uniform float uGain;
      ${SKY_GLSL}
      void main() {
        vec3 col = vLevel > 0.001 ? uLamp * vLevel * uGain : uGlass;
        float f = hazeAmount(vWorld);
        vec3 d = normalize(vWorld - cameraPosition);
        vec3 fogCol = skyColor(normalize(vec3(d.x, 0.012, d.z)), 0.0);
        // lamps carry through the haze further than the walls they sit in
        col = mix(col, fogCol, vLevel > 0.001 ? f * 0.72 : f);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}
