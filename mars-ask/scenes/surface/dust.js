// Dust. Both computed in the vertex shader from film time alone, so any frame (a ?t= jump,
// Skip) shows the right picture:
//  - the descent wash: blown out from under the rover by its jets, then the ring at
//    touchdown, drifting downwind and settling;
//  - saltation (createMotes, kept under its old name for surface.js): no floating specks. Sand
//    grains hop along the ground in the wind, a few centimetres high, in short ballistic arcs,
//    drawn as the short streaks a film camera's shutter would make of them. Only near the
//    visitor: further out the moving sand is the streamers in the ground shader (terrain.js).
// Owner: SURFACE.

import * as THREE from 'three';
import { rand } from '../../core/ease.js';
import { srgb, groundLook } from './sky.js';
import { heightAt } from './layout.js';
import { GUST_GLSL, SAND_MODE } from './noise.js';

// The wind at the ground, m/s: off the skyline towards the visitor, a little to the left (see
// sky.js). The atmosphere's uWindDir is the same direction.
export const WIND = new THREE.Vector3(-0.45, 0, 0.893).multiplyScalar(1.2);

const VERT_COMMON = /* glsl */ `
  uniform float uTime, uViewH;
  uniform vec3 uWind, uSunDir;
  varying float vAlpha, vFwd;
  float pointSize(float worldSize, vec4 mv) {
    return worldSize * projectionMatrix[1][1] * uViewH * 0.5 / max(-mv.z, 0.05);
  }
`;

const FRAG = /* glsl */ `
  uniform vec3 uCol, uGlow;
  varying float vAlpha, vFwd;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = vAlpha * (1.0 - smoothstep(0.15, 0.5, d));
    if (a < 0.003) discard;
    gl_FragColor = vec4(mix(uCol, uGlow, vFwd), a);
  }
`;

function material(atmo, extraUniforms, vertexBody, colour) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      uTime: { value: 0 }, uViewH: { value: 800 },
      uWind: { value: WIND.clone() },
      uSunDir: atmo.uSunDir,
      uCol: { value: srgb(colour) },
      uGlow: { value: srgb(0xf0c896) },
      ...extraUniforms,
    },
    vertexShader: VERT_COMMON + vertexBody,
    fragmentShader: FRAG,
  });
}

export function createDescentDust(atmo, palette, quality, origin) {
  const N = 1100;
  const r = rand(99);
  const seed = new Float32Array(N * 4), extra = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    const ring = i % 5 >= 3; // 40 percent: the touchdown ring
    seed[i * 4] = ring ? 9.26 + r() * 0.2 : 8.55 + r() * 0.75;            // spawn (film seconds)
    seed[i * 4 + 1] = r() * Math.PI * 2;                                     // direction
    seed[i * 4 + 2] = ring ? 9 + r() * 12 : 4 + r() * 9;                     // initial speed m/s
    seed[i * 4 + 3] = 1.4 + r() * 1.4;                                       // life
    extra[i * 4] = ring ? 0.3 + r() * 0.8 : 0.8 + r() * 3.5;                 // rise
    extra[i * 4 + 1] = r();                                                  // size jitter
    extra[i * 4 + 2] = ring ? 1 : 0;
    extra[i * 4 + 3] = r();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  geo.setAttribute('aExtra', new THREE.BufferAttribute(extra, 4));
  const mat = material(atmo, { uOrigin: { value: origin.clone() } }, /* glsl */ `
    attribute vec4 aSeed, aExtra;
    uniform vec3 uOrigin;
    void main() {
      float age = uTime - aSeed.x;
      float life = aSeed.w;
      if (age < 0.0 || age > life) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vAlpha = 0.0; vFwd = 0.0; return; }
      float k = 1.6;
      float rr = 0.6 + aSeed.z / k * (1.0 - exp(-k * age));
      vec3 dir = vec3(cos(aSeed.y), 0.0, sin(aSeed.y));
      vec3 p = uOrigin + dir * rr + uWind * age * 0.25; // calm air: the ring spreads evenly
      p.y = 0.15 + aExtra.x * (1.0 - exp(-1.3 * age)) - 0.12 * age * aExtra.z;
      vec4 mv = viewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;
      float size = mix(0.5, 2.1, 1.0 - exp(-0.9 * age)) * (0.6 + 0.8 * aExtra.y);
      gl_PointSize = pointSize(size, mv);
      vAlpha = smoothstep(0.0, 0.18, age) * (1.0 - smoothstep(life * 0.3, life, age)) * 0.085 * smoothstep(3.0, 10.0, -mv.z);
      vec3 v = normalize(p - cameraPosition);
      vFwd = pow(max(dot(v, uSunDir), 0.0), 3.0) * 0.8;
    }`, palette.haze);
  const pts = new THREE.Points(geo, mat);
  pts.name = 'descent-dust';
  pts.frustumCulled = false;
  const LAST = 9.46 + 2.9; // every particle is dead after this film time
  let density = quality.particles;
  geo.setDrawRange(0, Math.floor(N * density));
  return {
    object3d: pts,
    update(t, viewH) {
      mat.uniforms.uTime.value = t;
      mat.uniforms.uViewH.value = viewH;
      pts.visible = t > 8.5 && t < LAST;
    },
    setDensity(k) { density = k; geo.setDrawRange(0, Math.floor(N * k)); },
    dispose() { geo.dispose(); mat.dispose(); },
  };
}

export function createMotes(atmo, palette, quality) {
  const N = 900;
  const r = rand(7);
  // per grain: base position in the box (x, z), hop period, phase, speed, hop height, size
  const base = new Float32Array(N * 2 * 4), end = new Float32Array(N * 2);
  for (let i = 0; i < N; i++) {
    const a = [r(), r(), r(), r()];
    for (let k = 0; k < 2; k++) {
      base.set(a, (i * 2 + k) * 4);
      end[i * 2 + k] = k;          // 0 = the grain now, 1 = the tail of its streak
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 2 * 3), 3));
  geo.setAttribute('aBase', new THREE.BufferAttribute(base, 4));
  geo.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
  const uniforms = {
    uTime: { value: 0 }, uBoxMin: { value: new THREE.Vector2() }, uBox: { value: 18 },
    uGround: { value: 0 }, uWind: { value: new THREE.Vector2(WIND.x, WIND.z).normalize() },
    uSunDir: atmo.uSunDir, uKeyDir: atmo.uKeyDir,
    uCol: { value: srgb(groundLook(palette).grain) }, uShade: { value: srgb(groundLook(palette).grainShade) },
    // the obstacle map from sand.js (when it exists): grains vanish inside things and ride up drifts
    uSandMap: { value: null }, uSandFrame: { value: new THREE.Vector4(0, 0, 1, 1) }, uSandOrigin: { value: new THREE.Vector2() },
    uHasMap: { value: 0 }, uGust: { value: 1 },
    uWindDir: atmo.uWindDir, uSandMode: { value: SAND_MODE },
  };
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    uniforms,
    vertexShader: /* glsl */ `
      attribute vec4 aBase;
      attribute float aEnd;
      uniform float uTime, uBox, uGround, uHasMap, uGust, uSandMode;
      uniform vec2 uBoxMin, uWind, uSandOrigin, uWindDir;
      ${GUST_GLSL}
      uniform vec4 uSandFrame;
      uniform sampler2D uSandMap;
      uniform vec3 uKeyDir;
      varying float vAlpha, vLit;
      void main() {
        float period = 0.22 + 0.4 * aBase.z;            // seconds per hop
        float speed = 1.6 + 2.6 * aBase.w;              // m/s downwind
        float hopH = 0.015 + 0.09 * aBase.z * aBase.z;  // metres
        // the tail of the streak is where the grain was 1/50 s ago (a film shutter)
        float t = uTime - aEnd * 0.02;
        vec2 W = uWind, P = vec2(-W.y, W.x);
        // a grain's track: downwind, wavering a little across the wind
        float along = aBase.x * uBox + speed * t;
        float across = aBase.y * uBox + 0.12 * sin(t * 2.0 + aBase.z * 30.0);
        vec2 q = W * along + P * across;
        // wrap into the box that follows the visitor
        vec2 rel = mod(q - uBoxMin, vec2(uBox));
        vec2 xz = uBoxMin + rel;
        float f = fract(t / period + aBase.z * 7.0);
        float y = uGround + hopH * 4.0 * f * (1.0 - f);
        float alive = 1.0;
        if (uHasMap > 0.5) {
          vec2 d = xz - uSandOrigin;
          vec2 uv = vec2(dot(d, uSandFrame.xy), dot(d, uSandFrame.zw));
          if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) {
            vec4 m = texture2D(uSandMap, uv);
            y += (m.r - 0.5) * 1.2;                     // up and over the drifts
            alive *= 1.0 - smoothstep(0.35, 0.6, m.g);  // never inside an object
            alive *= 1.0 - 0.8 * m.a;                   // few in the lee of one
          }
        }
        // grains travel in gusts: whole patches of the box go quiet and wake again
        float gust = clamp(0.45 + 0.8 * sin(uTime * 0.9 - along * 0.35 + across * 0.2 + aBase.y * 2.0), 0.0, 1.0);
        // ?sand=b: grains fly only in the sheet behind a passing gust front
        if (uSandMode > 0.5) { vec2 g = gustAt(xz); gust = g.x > 0.0 ? exp(-g.x / 20.0) * g.y * 1.3 : 0.0; }
        vec4 mv = viewMatrix * vec4(xz.x, y, xz.y, 1.0);
        gl_Position = projectionMatrix * mv;
        float dist = -mv.z;
        // wrap seams and the box's edge fade out; nothing beyond 9 m
        float edge = min(min(rel.x, uBox - rel.x), min(rel.y, uBox - rel.y));
        vAlpha = alive * mix(1.0, gust, uGust) * smoothstep(0.0, 1.5, edge) * smoothstep(0.25, 0.8, dist) * (1.0 - smoothstep(4.5, 9.0, dist))
               * (1.0 - aEnd * 0.85) * 0.75;
        vLit = 0.6 + 0.4 * f;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uCol, uShade;
      varying float vAlpha, vLit;
      void main() {
        if (vAlpha < 0.003) discard;
        gl_FragColor = vec4(mix(uShade, uCol, vLit), vAlpha);
      }`,
  });
  const lines = new THREE.LineSegments(geo, mat);
  lines.name = 'motes'; // the saltating grains (the name is what other modules look up)
  lines.frustumCulled = false;
  lines.renderOrder = 2;
  const low = quality.name === 'low';
  let k = quality.particles;
  const apply = () => geo.setDrawRange(0, 2 * Math.floor(N * (low ? 0.3 : 1) * Math.min(1, k)));
  apply();
  return {
    object3d: lines,
    material: mat,
    update(t, viewH, camPos) {
      uniforms.uTime.value = t;
      const s = uniforms.uBox.value;
      uniforms.uBoxMin.value.set(camPos.x - s / 2, camPos.z - s / 2);
      uniforms.uGround.value = heightAt(camPos.x, camPos.z) + 0.01;
      // only worth drawing when the visitor's eye is near the sand
      lines.visible = camPos.y - uniforms.uGround.value < 6;
    },
    setDensity(d) { k = d; apply(); },
    dispose() { geo.dispose(); mat.dispose(); },
  };
}
