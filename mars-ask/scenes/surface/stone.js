// The rock material: Martian basalt scattered on the plain. Lit by the low key with a wrap,
// edges turned to the sun glowing, then fogged into the sky. Also mergeParts(), shared by the
// concrete buildings. Owner: SURFACE.

import * as THREE from 'three';
import { SKY_GLSL, srgb, GROUND_NAME, groundLook } from './sky.js';
import { NOISE_GLSL } from './noise.js';

// opts: { colour (hex, ignored when the mesh has instance colours), lit (hex), detail (0..1:
// strata and grain for things seen up close), rim (0..1) }
export function createStoneMaterial(atmo, opts) {
  // ?ground=b|c: the plain's rocks are grey-brown basalt, whatever colour was asked for
  if (GROUND_NAME !== 'a') {
    const G = groundLook(null);
    opts = { ...opts, colour: G.stoneCol, lit: G.stoneLit };
  }
  return new THREE.ShaderMaterial({
    uniforms: {
      ...atmo,
      uCol: { value: srgb(opts.colour) },
      uLit: { value: srgb(opts.lit) },
      uDetail: { value: opts.detail ?? 0 },
      uRim: { value: opts.rim ?? 0.5 },
    },
    toneMapped: false,
    vertexShader: /* glsl */ `
      varying vec3 vWorld, vN, vTint;
      void main() {
        vec4 p = vec4(position, 1.0);
        vec3 n = normal;
        vTint = vec3(1.0);
        #ifdef USE_INSTANCING
          p = instanceMatrix * p;
          n = mat3(instanceMatrix) * n;
        #endif
        #ifdef USE_INSTANCING_COLOR
          vTint = instanceColor;
        #endif
        vec4 w = modelMatrix * p;
        vWorld = w.xyz;
        vN = normalize(mat3(modelMatrix) * n);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vWorld, vN, vTint;
      uniform vec3 uCol, uLit;
      uniform float uDetail, uRim;
      ${SKY_GLSL}
      ${NOISE_GLSL}
      void main() {
        vec3 N = normalize(vN);
        vec3 V = normalize(vWorld - cameraPosition);
        if (dot(N, V) > 0.0) N = -N;
        vec3 base = uCol;
        #ifdef USE_INSTANCING_COLOR
          base = vTint;
        #endif
        float g = vnoise(vWorld.xz * 0.9 + vWorld.y * 0.7) * 0.6 + vnoise(vWorld.xy * 3.1 + vWorld.z) * 0.4;
        float strata = smoothstep(0.0, 0.12, abs(fract(vWorld.y * 1.6 + vnoise(vWorld.xz * 0.8) * 0.5) - 0.5));
        base *= mix(1.0, (0.86 + 0.24 * g) * (0.9 + 0.1 * strata), uDetail);
        float ndl = dot(N, uKeyDir);
        float direct = clamp(ndl * 2.4 + 0.05, 0.0, 1.0) * uSunDim;
        vec3 lit = uLit * (base / max(uCol, vec3(0.01)));
        vec3 col = mix(base * (0.78 + 0.22 * N.y), lit, direct);
        // Back light: edges turned towards the sun catch it as a thin warm rim.
        float rim = pow(1.0 - clamp(dot(N, -V), 0.0, 1.0), 3.0) * pow(max(dot(V, uSunDir), 0.0), 2.0);
        col += uSunGlow * 0.7 * rim * uRim;
        gl_FragColor = vec4(applyFog(col, vWorld), 1.0);
      }`,
  });
}

// Joins geometries (each with a matrix) into one non-indexed geometry with positions and
// normals only. One draw call for a whole building.
export function mergeParts(parts) {
  let count = 0;
  const flat = parts.map(({ geo, matrix }) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (matrix) g.applyMatrix4(matrix);
    if (!g.attributes.normal) g.computeVertexNormals();
    count += g.attributes.position.count;
    return g;
  });
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3);
  let o = 0;
  for (const g of flat) {
    pos.set(g.attributes.position.array, o);
    nor.set(g.attributes.normal.array, o);
    o += g.attributes.position.count * 3;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.computeBoundingSphere();
  return out;
}
