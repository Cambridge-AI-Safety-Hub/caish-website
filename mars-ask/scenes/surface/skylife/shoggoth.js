// The shoggoth. Owner: SKYLIFE.
//
// The field's own picture of a large language model: a vast, soft, many-eyed thing with a
// small yellow smiley mask worn on one lobe, where a face is not. Here it is a grazing animal of
// the upper air, as unbothered as a parade balloon. Everything is built in code from four
// meshes (body, tentacles, eyes, mask) and moved on the GPU:
//   body       a sphere pushed out into lobes that swell out of step (it breathes), with slow
//              ripples running over it. Teal skin mottled with walnut, pale freckles, a cord
//              (the mask's strap) round its girth.
//   tentacles  tubes hung from the underside, swaying with a wave that runs down them, curling
//              at the tips, trailing behind as it moves.
//   eyes       instanced spheres set into the skin, each with its own lid: they blink out of
//              step and rest half closed, which is how a contented thing looks.
//   mask       a moulded plastic dome on a lobe, a smile painted on it.
// Units: the body's radius is 1. The caller scales the group (tens of metres a unit).

import * as THREE from 'three';
import { NOISE_GLSL, LIGHT_GLSL, lightUniforms, srgb } from './shade.js';

const SQ = new THREE.Vector3(1.1, 0.88, 1.0);   // the body is wider than it is tall

// The lobes: direction, size, sharpness, phase, rate of swelling.
const LOBES = [
  [[0.1, 1, 0.15], 0.42, 9.0, 0.0, 0.31],        // the crown: three big swellings
  [[-0.62, 0.7, -0.3], 0.4, 10.0, 1.7, 0.27],
  [[0.55, 0.72, -0.42], 0.36, 12.0, 3.1, 0.35],
  [[1, 0.1, 0.1], 0.34, 11.0, 4.4, 0.23],          // flanks
  [[-1, 0.12, 0.3], 0.36, 10.0, 0.9, 0.29],
  [[0.1, 0.3, -1], 0.34, 9.0, 2.4, 0.33],
  [[0.62, -0.12, 0.78], 0.46, 18.0, 5.2, 0.26],    // the nub that wears the mask
  [[-0.45, 0.5, 0.75], 0.3, 14.0, 3.8, 0.38],
  [[0.75, -0.25, -0.55], 0.26, 14.0, 1.2, 0.3],
  [[-0.7, -0.2, -0.65], 0.24, 15.0, 2.2, 0.41],
  [[0.3, 0.62, 0.72], 0.2, 22.0, 0.4, 0.45],       // small buds
  [[-0.2, 0.92, 0.4], 0.17, 24.0, 2.9, 0.5],
  [[0.88, 0.48, 0.2], 0.16, 24.0, 4.0, 0.43],
  [[-0.85, 0.45, -0.1], 0.15, 26.0, 1.4, 0.47],
  [[0.35, -0.45, -0.82], 0.24, 16.0, 0.7, 0.36],   // sagging lobes low down, between the tentacles
  [[-0.8, -0.4, 0.45], 0.22, 16.0, 3.3, 0.33],
  [[0.05, -0.5, 0.86], 0.2, 18.0, 4.8, 0.4],
  [[-0.3, 0.15, 0.95], 0.18, 20.0, 2.0, 0.37],
  [[0.95, -0.35, -0.1], 0.18, 20.0, 5.9, 0.42],
  [[0, -1, 0], -0.3, 2.0, 0.0, 0.0],               // flattens the underside
];
export const MASK_DIR = new THREE.Vector3(0.62, -0.12, 0.78).normalize();

const BODY_GLSL = /* glsl */ `
uniform float uNudge;
// Pulls a vertex this many metres towards the camera: at two kilometres the depth buffer
// cannot tell a mask from the skin it sits on.
vec4 nudged(vec4 w, float metres) {
  vec4 mv = viewMatrix * w;
  mv.xyz -= normalize(mv.xyz) * metres;
  return projectionMatrix * mv;
}
uniform vec4 uLobeA[${LOBES.length}];
uniform vec4 uLobeB[${LOBES.length}];
uniform float uTime;
const vec3 SQ = vec3(${SQ.x.toFixed(3)}, ${SQ.y.toFixed(3)}, ${SQ.z.toFixed(3)});
float bodyR(vec3 n) {
  float r = 1.0;
  for (int i = 0; i < ${LOBES.length}; i++) {
    float w = exp((dot(n, uLobeA[i].xyz) - 1.0) * uLobeB[i].x);
    r += uLobeA[i].w * w * (1.0 + 0.14 * sin(uTime * uLobeB[i].z + uLobeB[i].y));
  }
  r *= 1.0 + 0.028 * sin(uTime * 0.85);
  r += 0.011 * sin(dot(n, vec3(4.0, 7.0, 3.0)) + uTime * 0.9) + 0.007 * sin(dot(n, vec3(-6.0, 3.0, 8.0)) - uTime * 0.7);
  return r;
}
vec3 bodyPos(vec3 n) { return n * bodyR(n) * SQ; }
vec3 bodyNormal(vec3 n) {
  vec3 t1 = normalize(cross(n, abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 t2 = cross(n, t1);
  vec3 p = bodyPos(n), a = bodyPos(normalize(n + t1 * 0.02)), b = bodyPos(normalize(n + t2 * 0.02));
  return normalize(cross(a - p, b - p));
}
`;

// The same body in JS, for the one point that needs it on the CPU (where the mask sits).
function bodyR(n, t) {
  let r = 1;
  for (const [d, a, k, ph, rate] of LOBES) {
    const dd = n.x * d[0] + n.y * d[1] + n.z * d[2];
    r += a * Math.exp((dd - 1) * k) * (1 + 0.14 * Math.sin(t * rate + ph));
  }
  r *= 1 + 0.028 * Math.sin(t * 0.85);
  r += 0.011 * Math.sin(n.x * 4 + n.y * 7 + n.z * 3 + t * 0.9) + 0.007 * Math.sin(-n.x * 6 + n.y * 3 + n.z * 8 - t * 0.7);
  return r;
}

// Skin: teal, mottled with walnut, warmer underneath, freckled pale; the strap's cord.
const SKIN_GLSL = /* glsl */ `
uniform vec3 uTeal, uTealDeep, uWalnut, uCream, uBelly, uMaskDir, uStrapAxis;
vec3 skin(vec3 o, vec3 n) {
  float m = sl_fbm(o * 2.6);
  float patches = smoothstep(0.46, 0.62, sl_fbm(o * 1.5 + 3.7));
  vec3 c = mix(uTealDeep, uTeal, smoothstep(0.25, 0.75, m));
  c = mix(c, uWalnut, patches * 0.85);
  c = mix(c, uBelly, smoothstep(0.1, -0.7, n.y) * 0.75);
  // freckles, in rows that follow the lobes: only a pair of binoculars finds them
  float fr = smoothstep(0.86, 0.9, sl_noise(o * 30.0)) * smoothstep(0.35, 0.7, sl_noise(o * 2.5 + 9.0));
  c = mix(c, uCream, fr * 0.4);
  // fine wrinkles
  c *= 0.9 + 0.2 * sl_noise(o * 41.0);
  return c;
}
`;

function bodyUniforms(atmo, palette) {
  const lobeA = LOBES.map(([d, a]) => { const v = new THREE.Vector3(...d).normalize(); return new THREE.Vector4(v.x, v.y, v.z, a); });
  const lobeB = LOBES.map(([, , k, ph, rate]) => new THREE.Vector4(k, ph, rate, 0));
  const strapAxis = new THREE.Vector3().crossVectors(MASK_DIR, new THREE.Vector3(0.15, 1, -0.1)).normalize();
  return {
    ...lightUniforms(atmo),
    uLobeA: { value: lobeA }, uLobeB: { value: lobeB }, uTime: { value: 0 },
    uHaze: { value: 0.3 },
    uTeal: { value: srgb(palette.teal, 1.08) }, uTealDeep: { value: srgb(palette.tealDeep, 1.45) },
    uWalnut: { value: srgb(palette.walnut, 1.15) }, uCream: { value: srgb(palette.cream) },
    uBelly: { value: srgb(0x6a3a26) },
    uMaskDir: { value: MASK_DIR.clone() }, uStrapAxis: { value: strapAxis },
    uTrail: { value: new THREE.Vector3() },
    uCamObj: { value: new THREE.Vector3() },
    uNudge: { value: 1 },
    uDepth: { value: new THREE.Vector4(2000, 250, 0.99, 0.999) },
  };
}

// Depth. At two kilometres the scene's depth buffer has about a hundred steps across the whole
// animal (2 to 3 m each), so a tentacle and the skin it grows from tear into each other. Every
// shoggoth fragment writes its own depth instead, spread over the empty band between the
// farthest building and the sky dome (set by the caller each frame in uDepth: centre distance,
// half window, and the band's two ends), which gives it about ten times the steps. Nothing else
// in the scene lives in that band, so it still sorts correctly behind everything nearer.
const DEPTH_FRAG = /* glsl */ `
uniform vec4 uDepth;
void slDepth(vec3 world, float nudge) {
  float d = length(world - cameraPosition) - nudge;
  gl_FragDepth = mix(uDepth.z, uDepth.w, clamp((d - uDepth.x + uDepth.y) / (2.0 * uDepth.y), 0.0, 1.0));
}
`;

const HAZE_FRAG = /* glsl */ `
  vec3 vd = normalize(vWorld - cameraPosition);
  col = mix(col, skyColor(normalize(vec3(vd.x, max(vd.y, 0.004), vd.z)), 0.0), uHaze);
  gl_FragColor = vec4(col, 1.0);
`;

function bodyMaterial(u) {
  return new THREE.ShaderMaterial({
    uniforms: u, toneMapped: false, fog: false,
    vertexShader: /* glsl */ `
      ${BODY_GLSL}
      varying vec3 vObj, vN, vWorld, vNrm;
      void main() {
        vec3 n = normalize(position);
        vec3 p = bodyPos(n);
        vObj = n * bodyR(n);
        vNrm = n;
        vN = normalize(mat3(modelMatrix) * bodyNormal(n));
        vec4 w = modelMatrix * vec4(p, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      ${NOISE_GLSL}
      ${LIGHT_GLSL}
      ${SKIN_GLSL}
      ${DEPTH_FRAG}
      uniform float uHaze;
      varying vec3 vObj, vN, vWorld, vNrm;
      void main() {
        slDepth(vWorld, 0.0);
        vec3 N = normalize(vN), V = normalize(cameraPosition - vWorld);
        // a faint bump from the skin's own mottling
        float e = 0.08;
        float h0 = sl_noise(vObj * 9.0);
        N = normalize(N + 0.18 * (vec3(sl_noise(vObj * 9.0 + vec3(e, 0, 0)), sl_noise(vObj * 9.0 + vec3(0, e, 0)), sl_noise(vObj * 9.0 + vec3(0, 0, e))) - h0) / e * 0.1);
        vec3 alb = skin(vObj, vNrm);
        // the strap: an elastic cord round the girth from the mask's edges
        float band = abs(dot(normalize(vNrm), uStrapAxis));
        float onStrap = (1.0 - smoothstep(0.010, 0.018, band)) * step(0.3, 1.0 - dot(normalize(vNrm), uMaskDir));
        alb = mix(alb, uWalnut * 0.8, onStrap);
        float thin = 0.6 * smoothstep(-0.2, 0.6, 1.0 - dot(N, V));
        vec3 col = slLight(alb, N, V, thin, 34.0, 0.32 * (1.0 - onStrap), 0.85);
        ${HAZE_FRAG}
      }`,
  });
}

// ---------------------------------------------------------------- tentacles

function tentacleGeometry(count, segs, rad, rand) {
  const pos = [], s = [], root = [], par = [], ring = [], index = [];
  let v0 = 0;
  for (let k = 0; k < count; k++) {
    // roots spread round the underside, longer ones nearer the middle
    const a = (k / count) * Math.PI * 2 + rand() * 0.5;
    const inner = k % 4 === 0, flank = k % 4 === 2;
    const y = inner ? -0.9 - rand() * 0.07 : flank ? -0.15 - rand() * 0.25 : -0.5 - rand() * 0.3;
    const rr = Math.sqrt(1 - y * y);
    const d = new THREE.Vector3(Math.cos(a) * rr, y, Math.sin(a) * rr).normalize();
    const len = inner ? 1.7 + rand() * 0.8 : flank ? 0.55 + rand() * 0.5 : 0.8 + rand() * 0.7;
    const thick = (inner ? 0.12 : flank ? 0.085 : 0.11) * (0.75 + rand() * 0.45);
    const phase = rand() * 6.28, curl = (rand() < 0.5 ? -1 : 1) * (0.6 + rand() * 0.6), freq = 0.55 + rand() * 0.35;
    for (let i = 0; i <= segs; i++) {
      const si = i / segs;
      for (let j = 0; j <= rad; j++) {
        const th = (j / rad) * Math.PI * 2;
        pos.push(0, 0, 0);
        s.push(si);
        root.push(d.x, d.y, d.z, len);
        par.push(phase, thick, curl, freq);
        ring.push(Math.cos(th), Math.sin(th));
      }
    }
    for (let i = 0; i < segs; i++) {
      for (let j = 0; j < rad; j++) {
        const a0 = v0 + i * (rad + 1) + j, b0 = a0 + rad + 1;
        index.push(a0, a0 + 1, b0, a0 + 1, b0 + 1, b0);
      }
    }
    v0 += (segs + 1) * (rad + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aS', new THREE.Float32BufferAttribute(s, 1));
  g.setAttribute('aRoot', new THREE.Float32BufferAttribute(root, 4));
  g.setAttribute('aPar', new THREE.Float32BufferAttribute(par, 4));
  g.setAttribute('aRing', new THREE.Float32BufferAttribute(ring, 2));
  g.setIndex(index);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -1.2, 0), 3.4);
  return g;
}

function tentacleMaterial(u) {
  return new THREE.ShaderMaterial({
    uniforms: u, toneMapped: false, fog: false,
    vertexShader: /* glsl */ `
      ${BODY_GLSL}
      uniform vec3 uTrail;
      attribute float aS;
      attribute vec4 aRoot, aPar;
      attribute vec2 aRing;
      varying vec3 vObj, vN, vWorld;
      varying float vS, vSide, vMelt;
      vec3 centre(float s, vec3 r0, vec3 down, vec3 out1, vec3 out2) {
        float L = aRoot.w, ph = aPar.x, f = aPar.w;
        float sw = pow(s, 1.5);
        vec3 c = r0 + down * L * s;
        c += out1 * L * 0.28 * sw * sin(uTime * f - s * 4.2 + ph);
        c += out2 * L * 0.2 * sw * cos(uTime * f * 0.77 - s * 3.3 + ph * 1.7);
        // the tip curls up and over, opening and closing slowly
        float u = smoothstep(0.55, 1.0, s);
        float cs = aPar.z * (0.75 + 0.25 * sin(uTime * 0.37 + ph));
        c += out1 * L * 0.22 * cs * (1.0 - cos(u * 2.4)) - down * L * 0.16 * u * u * abs(cs);
        c += uTrail * L * s * s;
        return c;
      }
      void main() {
        vec3 d = normalize(aRoot.xyz);
        vec3 r0 = bodyPos(d) * 0.94;
        vec3 down = normalize(vec3(d.x * 1.1, -1.0 - d.y * 0.6, d.z * 1.1));
        vec3 out1 = normalize(vec3(d.x, 0.0, d.z) + vec3(1e-4));
        vec3 out2 = normalize(cross(down, out1));
        float s = aS;
        vec3 c = centre(s, r0, down, out1, out2);
        vec3 c2 = centre(min(s + 0.02, 1.0), r0, down, out1, out2);
        vec3 c1 = centre(max(s - 0.02, 0.0), r0, down, out1, out2);
        vec3 T = normalize(c2 - c1);
        vec3 B1 = normalize(cross(T, out2));
        vec3 B2 = cross(T, B1);
        float th = aPar.y * (1.0 - 0.9 * s) * (s < 0.12 ? 1.0 + (0.12 - s) * 4.0 : 1.0);
        vec3 nrm = aRing.x * B1 + aRing.y * B2;
        vec3 p = c + nrm * th;
        // near the root the tentacle takes the body's own skin and normal, so the seam vanishes
        float melt = 1.0 - smoothstep(0.04, 0.2, s);
        vObj = mix(p, d * bodyR(d) + (p - r0 / 0.94) * 0.3, melt);
        nrm = normalize(mix(nrm, bodyNormal(normalize(p / SQ)), melt * 0.85));
        vMelt = melt;
        vS = s;
        vSide = dot(nrm, -out1);     // the inner face, where the suckers are
        vN = normalize(mat3(modelMatrix) * nrm);
        vec4 w = modelMatrix * vec4(p, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      ${NOISE_GLSL}
      ${LIGHT_GLSL}
      ${SKIN_GLSL}
      ${DEPTH_FRAG}
      uniform float uHaze, uNudge;
      varying vec3 vObj, vN, vWorld;
      varying float vS, vSide, vMelt;
      void main() {
        slDepth(vWorld, -uNudge * 0.06 * vMelt);
        vec3 N = normalize(vN), V = normalize(cameraPosition - vWorld);
        vec3 alb = mix(uTealDeep * 1.5, uWalnut * 1.4, smoothstep(0.1, 0.9, vS));
        alb *= 0.85 + 0.3 * sl_noise(vObj * 14.0);
        // banded: faint rings down the length
        alb *= 0.95 + 0.05 * sin(vS * 60.0);
        // suckers: small pale dots in a row on the inner face, fewer towards the tip
        float row = smoothstep(0.6, 0.9, vSide) * smoothstep(0.75, 0.95, 0.5 + 0.5 * sin(vS * 140.0));
        alb = mix(alb, uCream * 0.8, row * 0.5 * (1.0 - vS));
        alb = mix(alb, skin(vObj, normalize(vObj)), vMelt);
        float thin = mix(0.35, 0.6 * smoothstep(-0.2, 0.6, 1.0 - dot(N, V)), vMelt);
        vec3 col = slLight(alb, N, V, thin, mix(30.0, 34.0, vMelt), mix(0.28, 0.32, vMelt), mix(0.75, 0.85, vMelt));
        ${HAZE_FRAG}
      }`,
  });
}

// ---------------------------------------------------------------- eyes

function eyeGeometry(count, wSeg, hSeg, rand) {
  const base = new THREE.SphereGeometry(1, wSeg, hSeg);
  const g = new THREE.InstancedBufferGeometry();
  g.index = base.index;
  g.setAttribute('position', base.getAttribute('position'));
  const eye = [], blink = [];
  // Most eyes on the front and flanks, a cluster near the top, a few large ones, many small.
  let placed = 0, tries = 0;
  const dirs = [];
  while (placed < count && tries < 5000) {
    tries++;
    const d = new THREE.Vector3(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1);
    if (d.lengthSq() > 1) continue;
    d.normalize().add(new THREE.Vector3(MASK_DIR.x, 0.05, MASK_DIR.z).multiplyScalar(0.8));
    if (d.lengthSq() < 0.05) continue;
    d.normalize();
    if (d.angleTo(MASK_DIR) < 0.42) continue;          // keep the mask's lobe clear
    const big = placed < 5;
    const size = big ? 0.085 + rand() * 0.05 : 0.035 + rand() * 0.04;
    if (dirs.some(([o, s]) => o.angleTo(d) < (s + size) * 1.15)) continue;
    dirs.push([d, size]);
    eye.push(d.x, d.y, d.z, size);
    blink.push(rand(), 4.5 + rand() * 7.5, rand() * 6.28, 0.45 + rand() * 0.35);
    placed++;
  }
  g.setAttribute('aEye', new THREE.InstancedBufferAttribute(new Float32Array(eye), 4));
  g.setAttribute('aBlink', new THREE.InstancedBufferAttribute(new Float32Array(blink), 4));
  g.instanceCount = placed;
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2.0);
  return g;
}

function eyeMaterial(u) {
  return new THREE.ShaderMaterial({
    uniforms: u, toneMapped: false, fog: false,
    vertexShader: /* glsl */ `
      ${BODY_GLSL}
      uniform vec3 uCamObj;
      attribute vec4 aEye, aBlink;
      varying vec3 vLocal, vLook, vN, vWorld, vObj;
      varying float vLid, vSize;
      void main() {
        vec3 d = normalize(aEye.xyz);
        vec3 c = bodyPos(d);
        vec3 tz = bodyNormal(d);
        vec3 tx = normalize(cross(vec3(0.0, 1.0, 0.0), tz));
        vec3 ty = cross(tz, tx);
        float sz = aEye.w;
        vec3 p = c - tz * sz * 0.42 + (tx * position.x + ty * position.y + tz * position.z) * sz;
        vLocal = position;
        vObj = d * 3.0 + position * sz;
        // where it looks: mostly out, partly at the visitor, wandering slowly
        vec3 toCam = normalize(uCamObj - c);
        vec3 wander = 0.35 * vec3(sin(uTime * 0.21 + aBlink.z), sin(uTime * 0.17 + aBlink.z * 1.3) * 0.6, 0.0);
        vec3 look = normalize(tz + toCam * 0.9 + tx * wander.x + ty * wander.y);
        vLook = vec3(dot(look, tx), dot(look, ty), dot(look, tz));
        // the lid: resting half closed, a slow blink now and then, each eye on its own clock
        float x = fract(uTime / aBlink.y + aBlink.x);
        float shut = x < 0.06 ? sin(3.14159 * x / 0.06) : 0.0;
        vLid = mix(aBlink.w, -1.1, shut);
        vN = normalize(mat3(modelMatrix) * (tx * position.x + ty * position.y + tz * position.z));
        vec4 w = modelMatrix * vec4(p, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
        vSize = aEye.w;
      }`,
    fragmentShader: /* glsl */ `
      ${NOISE_GLSL}
      ${LIGHT_GLSL}
      ${SKIN_GLSL}
      ${DEPTH_FRAG}
      uniform float uHaze, uNudge;
      varying vec3 vLocal, vLook, vN, vWorld, vObj;
      varying float vLid, vSize;
      void main() {
        slDepth(vWorld, uNudge * vSize * 0.35);
        vec3 N = normalize(vN), V = normalize(cameraPosition - vWorld);
        vec3 l = normalize(vLocal);
        float a = dot(l, normalize(vLook));
        vec3 alb = mix(uCream * vec3(0.8, 0.74, 0.6), uTeal * 0.75, smoothstep(0.6, 0.64, a));
        alb = mix(alb, vec3(0.05, 0.035, 0.03), smoothstep(0.84, 0.87, a));
        float lid = smoothstep(vLid - 0.04, vLid + 0.02, l.y);
        float lash = smoothstep(0.12, 0.0, abs(l.y - vLid)) * (1.0 - lid);
        alb = mix(alb, uWalnut * 0.6, lash * 0.7);
        alb = mix(alb, skin(vObj, vec3(0.0, 0.3, 0.0)) * 0.85, lid);
        float gloss = mix(90.0, 30.0, lid), spec = mix(0.9, 0.25, lid);
        vec3 col = slLight(alb, N, V, 0.2 * lid, gloss, spec, 0.5);
        ${HAZE_FRAG}
      }`,
  });
}

// ---------------------------------------------------------------- the mask

function maskTexture(palette) {
  const S = 256, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#efbf3c';
  g.fillRect(0, 0, S, S);
  // a little wear: paler where it was handled, a scuff or two
  const grd = g.createRadialGradient(S * 0.42, S * 0.38, 4, S / 2, S / 2, S * 0.5);
  grd.addColorStop(0, 'rgba(255,236,170,0.35)');
  grd.addColorStop(1, 'rgba(160,110,30,0.25)');
  g.fillStyle = grd;
  g.fillRect(0, 0, S, S);
  const ink = '#' + palette.walnut.toString(16).padStart(6, '0');
  g.fillStyle = ink;
  g.strokeStyle = ink;
  // eyes: two upright ovals
  for (const x of [0.37, 0.63]) {
    g.beginPath();
    g.ellipse(S * x, S * 0.38, S * 0.045, S * 0.085, 0, 0, Math.PI * 2);
    g.fill();
  }
  // the smile
  g.lineWidth = S * 0.045;
  g.lineCap = 'round';
  g.beginPath();
  g.arc(S * 0.5, S * 0.47, S * 0.24, Math.PI * 0.2, Math.PI * 0.8);
  g.stroke();
  // dimples
  g.lineWidth = S * 0.022;
  for (const sgn of [-1, 1]) {
    const ax = S * 0.5 + sgn * S * 0.24 * Math.cos(Math.PI * 0.2), ay = S * 0.47 + S * 0.24 * Math.sin(Math.PI * 0.2);
    g.beginPath();
    g.moveTo(ax - sgn * S * 0.02, ay - S * 0.035);
    g.lineTo(ax + sgn * S * 0.02, ay + S * 0.025);
    g.stroke();
  }
  // scuffs
  g.globalAlpha = 0.18;
  g.strokeStyle = '#7a5418';
  g.lineWidth = 1.5;
  for (let i = 0; i < 9; i++) {
    const x = S * (0.15 + 0.7 * ((i * 0.618) % 1)), y = S * (0.15 + 0.7 * ((i * 0.377 + 0.2) % 1));
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + 10 + i, y + 3 - i % 4); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;  // the shader works in display values, like the sky
  t.anisotropy = 4;
  return t;
}

function maskGeometry(segments) {
  const R = 0.34;
  const prof = [[0.3, -0.012], [0.32, -0.018], [0.338, -0.012], [0.34, 0.0], [0.325, 0.014], [0.29, 0.032], [0.23, 0.052], [0.16, 0.066], [0.08, 0.073], [0, 0.075]];
  const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), segments);
  g.userData.R = R;
  return g;
}

function maskMaterial(u, tex) {
  return new THREE.ShaderMaterial({
    uniforms: { ...u, tFace: { value: tex } }, toneMapped: false, fog: false,
    vertexShader: /* glsl */ `
      uniform float uNudge;
      varying vec3 vN, vWorld, vLocal;
      void main() {
        vLocal = position;
        vN = normalize(mat3(modelMatrix) * normal);
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      ${LIGHT_GLSL}
      ${DEPTH_FRAG}
      uniform sampler2D tFace;
      uniform float uHaze, uNudge;
      varying vec3 vN, vWorld, vLocal;
      void main() {
        slDepth(vWorld, uNudge * 0.03);
        vec3 N = normalize(vN), V = normalize(cameraPosition - vWorld);
        vec3 alb = texture2D(tFace, vec2(0.5 + vLocal.x / 0.7, 0.5 - vLocal.z / 0.7)).rgb;
        if (vLocal.y < 0.0) alb *= 0.6;                 // the rolled rim's underside
        // moulded plastic: it lifts in the sky fill a little more than skin does
        vec3 col = slLight(alb, N, V, 0.12, 70.0, 0.75, 0.6);
        col += alb * 0.32;
        ${HAZE_FRAG}
      }`,
  });
}

// ---------------------------------------------------------------- assembly

function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const TIERS = {
  high: { body: [64, 40], tentacles: 16, segs: 20, rad: 7, eyes: 30, eyeSeg: [10, 7], mask: 36 },
  low: { body: [36, 22], tentacles: 9, segs: 12, rad: 5, eyes: 16, eyeSeg: [8, 5], mask: 20 },
};

export function createShoggoth({ atmo, palette, tier = 'high' }) {
  const T = TIERS[tier] || TIERS.high;
  const rand = mulberry(6);
  const u = bodyUniforms(atmo, palette);
  const group = new THREE.Group();
  group.name = 'shoggoth';

  const bodyGeo = new THREE.SphereGeometry(1, T.body[0], T.body[1]);
  bodyGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.8);
  const body = new THREE.Mesh(bodyGeo, bodyMaterial(u));
  const tent = new THREE.Mesh(tentacleGeometry(T.tentacles, T.segs, T.rad, rand), tentacleMaterial(u));
  const eyes = new THREE.Mesh(eyeGeometry(T.eyes, T.eyeSeg[0], T.eyeSeg[1], rand), eyeMaterial(u));
  const tex = maskTexture(palette);
  const mask = new THREE.Mesh(maskGeometry(T.mask), maskMaterial(u, tex));
  const maskHolder = new THREE.Group();
  maskHolder.add(mask);
  mask.rotation.y = -0.3;    // worn a little crooked
  mask.scale.setScalar(0.6);
  group.add(body, tent, eyes, maskHolder);
  for (const m of [body, tent, eyes, mask]) { m.castShadow = false; m.receiveShadow = false; }

  const n = new THREE.Vector3(), up = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  const xAx = new THREE.Vector3(), zAx = new THREE.Vector3(), basis = new THREE.Matrix4();
  const inv = new THREE.Matrix4();
  const tris = (g, inst = 1) => (g.index ? g.index.count / 3 : g.attributes.position.count / 3) * inst;

  return {
    group,
    uniforms: u,
    triangles: tris(bodyGeo) + tris(tent.geometry) + tris(eyes.geometry, eyes.geometry.instanceCount) + tris(mask.geometry),
    // t: seconds (frozen under reduced motion). trail: object-space drag (the way it is not going).
    update(t, camera, haze, trail) {
      u.uTime.value = t;
      u.uHaze.value = haze;
      u.uNudge.value = group.scale.x;
      if (trail) u.uTrail.value.copy(trail);
      group.updateMatrixWorld();
      inv.copy(group.matrixWorld).invert();
      u.uCamObj.value.copy(camera.position).applyMatrix4(inv);
      // the depth band: beyond the farthest building, short of the sky dome
      const nr = camera.near, fr = camera.far, at = (z) => (fr / (fr - nr)) * (1 - nr / z);
      const cd = camera.position.distanceTo(group.position);
      u.uDepth.value.set(cd, group.scale.x * 5.0, at(1200), at(Math.min(4000, fr * 0.66)));
      // the mask rides its lobe as it breathes
      n.copy(MASK_DIR);
      const r = bodyR(n, t);
      // its outward normal, from the same finite difference the shader uses
      const t1 = new THREE.Vector3().crossVectors(n, Y).normalize(), t2 = new THREE.Vector3().crossVectors(n, t1);
      const p = n.clone().multiplyScalar(r).multiply(SQ);
      const pa = n.clone().addScaledVector(t1, 0.02).normalize(); pa.multiplyScalar(bodyR(pa, t)).multiply(SQ);
      const pb = n.clone().addScaledVector(t2, 0.02).normalize(); pb.multiplyScalar(bodyR(pb, t)).multiply(SQ);
      up.crossVectors(pa.sub(p), pb.sub(p)).normalize();
      if (up.dot(n) < 0) up.negate();
      maskHolder.position.copy(p).addScaledVector(up, -0.03);
      // the face's top (its local -z) towards the body's up
      zAx.copy(Y).addScaledVector(up, -up.y).normalize().negate();
      xAx.crossVectors(up, zAx);
      basis.makeBasis(xAx, up, zAx);
      maskHolder.quaternion.setFromRotationMatrix(basis);
    },
    dispose() {
      for (const m of [body, tent, eyes, mask]) { m.geometry.dispose(); m.material.dispose(); }
      tex.dispose();
    },
  };
}
