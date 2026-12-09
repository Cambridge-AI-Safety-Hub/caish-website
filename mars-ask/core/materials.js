// The Bureau's materials: one small shared set, used for every physically shaded surface.
// Owner: look lead. See art-direction.md "The look: Materials".
//
// Every factory returns a new material (so you may change its colour), but they share their
// procedural textures and shader programs, so a second or tenth one is nearly free.
// Nothing here needs UVs: grain, board marks, orange peel and dust are mapped in world space,
// so they keep the same scale on a lathe, an extrusion or a rounded box.
//
//   plastic   moulded plastic: a coloured base under a clearcoat with faint orange peel (mustard)
//   lacquer   the tangerine pieces: deep, glossy, crisp reflections, a little wave in the coat
//   enamel    cream panels: satin, a soft coat
//   chrome    mirror metal, warm tint. Use thinly: bumpers, trim rings, the antenna
//   rubber    tyres, gaskets: dark walnut, matte, with a dusty sheen
//   glass     tinted glass (teal by default), transparent where you look through it and
//             mirror-bright at grazing angles (a fresnel sheen)
//   concrete  board-marked, warm grey, mottled, with soft paler wear on edges and bevels
//   phosphor  emissive, unlit: the CRT, lamps, windows. Values above 1 bloom
//
// Shared options on all lit factories:
//   dust: 0..1   settles Martian dust on upward-facing surfaces (colour, roughness, loses the coat)
//   dustColor    defaults to palette.dust
//   age: 0..2    how much this finish shows the years (default 1). The years themselves are set per
//                OBJECT in world space (setWearZones below), so one shared material is dirtier on
//                one sign than on the next, and none of it needs UVs. What age does:
//                  - dust settled on upward faces and packed into crevices (concave curvature)
//                  - a sand-blasted lower third, worst on faces turned into the wind: matte, paler
//                  - sun-faded paint on faces turned to the (low, westering) sun   (fade: 0..1)
//                  - chipped edges on convex curvature, showing primer or metal    (chip: 0..1)
//                  - rust streaks (metal, enamel) or run-off stains (concrete)     (rust: 0..1)
//                Wear is off until setWearOn(true) (the surface scene): in space the craft is new.
//                ?wear=0 | 1 | 2 in the page's address: none, the default, heavy (for comparison).

import * as THREE from 'three';
import { palette } from './palette.js';

// ---------------------------------------------------------------- procedural textures (once)

const smoothstep01 = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };

// Tileable value noise: the tile spans `period` cells across and `periodY` down (at most 512).
// Callers scale x and y so that one 512 px tile is exactly that many cells, so the tile repeats
// without a seam.
function makeNoise(seed) {
  let s = seed >>> 0;
  const rand = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const table = new Float32Array(512 * 512); // periods up to 512 cells
  for (let i = 0; i < table.length; i++) table[i] = rand();
  return (x, y, period, periodY = period) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const at = (i, j) => table[(((j % periodY) + periodY) % periodY) * 512 + (((i % period) + period) % period)];
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}

let textures = null;
function getTextures() {
  if (textures) return textures;
  // The concrete tile: 512 px = 1.2 m, eight boards of 15 cm, tie holes every 60 cm.
  // R = mottle (stains, aggregate, pores), G = board tone and wood-grain imprint, B = height.
  const N = 512, BOARD = 64;
  const noise = makeNoise(7), noise2 = makeNoise(11);
  const data = new Uint8Array(N * N * 4);
  const boardTone = Array.from({ length: N / BOARD }, (_, i) => noise2(i * 3.7, 0.5, 64) - 0.5);
  const fbm = (x, y, oct, base) => {
    let v = 0, a = 0.5, f = 1;
    for (let o = 0; o < oct; o++) { v += a * noise(x * f * base / N, y * f * base / N, base * f); a *= 0.5; f *= 2; }
    return v;
  };
  for (let y = 0; y < N; y++) {
    const board = Math.floor(y / BOARD), inB = (y % BOARD) / BOARD;
    for (let x = 0; x < N; x++) {
      const i = (y * N + x) * 4;
      const mottle = fbm(x, y, 5, 4);
      const cloud = fbm(x, y, 3, 2);
      // weathering: darker streaks that run down the face from the joints
      const streak = Math.pow(noise2(x / N * 18, y / N * 2, 18, 2), 4) * smoothstep01((noise(x / N * 4, y / N * 3, 4, 3) - 0.45) / 0.3);
      const speck = noise2(x * 0.875 + 17, y * 0.875 + 5, 448) - 0.5;
      // blowholes: the small pits of poured concrete, a few larger than the rest
      const pr = noise2(x * 0.75, y * 0.75, 384);
      const pore = pr > 0.9 ? Math.min(1, (pr - 0.9) / 0.05) : 0;
      // the board's imprint: a faint tone per board and a fine, broken grain along it
      const grain = noise(x / N * 5, (y + 7 * noise2(x / N * 3, y / 64, 3, 8)) / 2, 5, 256) * 0.5
                  + noise(x / N * 40, y, 40, 512) * 0.5;
      const seam = Math.min(inB, 1 - inB) * BOARD;
      const joint = seam < 1.6 ? 1 : seam < 3.2 ? (3.2 - seam) / 1.6 : 0;
      // tie holes: shallow round plugs, two per tile, set in the board joints' rhythm
      const hx = ((x % 256) - 128), hy = ((y % 256) - 96);
      const hd = Math.hypot(hx, hy);
      const hole = hd < 6 ? 1 : hd < 8 ? (8 - hd) / 2 : 0;
      const R = 0.52 + 0.4 * (mottle - 0.5) + 0.36 * (cloud - 0.5) + 0.22 * speck - 0.4 * pore - 0.18 * hole;
      const G = 0.5 + 0.34 * boardTone[board] + 0.2 * (grain - 0.5) - 0.06 * joint;
      // each board sits a hair proud of or behind its neighbour, so the joints catch light as steps
      const B = 0.6 + 0.12 * boardTone[board] + 0.14 * (grain - 0.5) + 0.08 * (mottle - 0.5) - 0.28 * joint - 0.6 * pore - 0.3 * hole;
      data[i] = Math.max(0, Math.min(255, R * 255));
      data[i + 1] = Math.max(0, Math.min(255, G * 255));
      data[i + 2] = Math.max(0, Math.min(255, B * 255));
      data[i + 3] = Math.max(0, Math.min(255, streak * 200)); // A = weathering streaks (vertical faces only)
    }
  }
  const concrete = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  concrete.wrapS = concrete.wrapT = THREE.RepeatWrapping;
  concrete.magFilter = THREE.LinearFilter;
  concrete.minFilter = THREE.LinearMipmapLinearFilter;
  concrete.generateMipmaps = true;
  concrete.anisotropy = 4;
  concrete.colorSpace = THREE.NoColorSpace;
  concrete.needsUpdate = true;

  // Orange peel: the soft, fine waviness of a sprayed coat. R = height.
  const P = 256, pn = makeNoise(23);
  const pd = new Uint8Array(P * P * 4);
  for (let y = 0; y < P; y++) for (let x = 0; x < P; x++) {
    const v = 0.6 * pn(x / 8, y / 8, P / 8) + 0.4 * pn(x / 3, y / 3, Math.round(P / 3));
    const i = (y * P + x) * 4;
    pd[i] = pd[i + 1] = pd[i + 2] = v * 255; pd[i + 3] = 255;
  }
  const peel = new THREE.DataTexture(pd, P, P, THREE.RGBAFormat);
  peel.wrapS = peel.wrapT = THREE.RepeatWrapping;
  peel.minFilter = THREE.LinearMipmapLinearFilter;
  peel.generateMipmaps = true;
  peel.colorSpace = THREE.NoColorSpace;
  peel.needsUpdate = true;
  textures = { concrete, peel };
  return textures;
}

// ---------------------------------------------------------------- wear: shared world state

// One set of uniforms shared by every Bureau material. Zones say how old each object is:
// A = (x, z, radius, age 0..1.2), B = (ground y, height of the object, fresh 0/1, seed). A mesh
// takes the zone whose centre is nearest its origin, relative to the zone's radius; a mesh in
// no zone takes the default age, varied by where it stands. "fresh" (the craft that has just
// landed) keeps only the dust kicked onto its lowest half metre: tyres and sills.
export const MAX_WEAR_ZONES = 32;
// ?wear=0 none, 1 the default, 2 heavy
export const WEAR_LEVEL = (() => {
  try { const v = new URLSearchParams(location.search).get('wear'); return v === '0' ? 0 : v === '2' ? 2 : 1; } catch { return 1; }
})();
const WEAR = {
  uBAgeOn: { value: 0 },
  uBAgeScale: { value: [0, 1, 1.75][WEAR_LEVEL] },
  uBAgeDefault: { value: 0.55 },
  uBSunDir: { value: new THREE.Vector3(0, 0.15, -1).normalize() },
  uBWind: { value: new THREE.Vector2(-0.45, 0.893) },
  uBZoneA: { value: Array.from({ length: MAX_WEAR_ZONES }, () => new THREE.Vector4(0, 0, 0.001, 0)) },
  uBZoneB: { value: Array.from({ length: MAX_WEAR_ZONES }, () => new THREE.Vector4(0, 2, 0, 0)) },
  uBZoneCount: { value: 0 },
  uBWearDust: { value: new THREE.Color(palette.dust) },   // what settles on things: the plain's dust
};
// zones: [{ x, z, r, age, ground, height, fresh, seed }]
export function setWearZones(zones) {
  const n = Math.min(zones.length, MAX_WEAR_ZONES);
  for (let i = 0; i < n; i++) {
    const z = zones[i];
    WEAR.uBZoneA.value[i].set(z.x, z.z, Math.max(0.05, z.r), z.age);
    WEAR.uBZoneB.value[i].set(z.ground || 0, Math.max(0.3, z.height || 2), z.fresh ? 1 : 0, z.seed || 0);
  }
  WEAR.uBZoneCount.value = n;
}
export function setWearOn(on) { WEAR.uBAgeOn.value = on ? 1 : 0; }
export function setWearSun(dir) { WEAR.uBSunDir.value.copy(dir); }
export function setWearWind(x, z) { WEAR.uBWind.value.set(x, z).normalize(); }
export function setWearDefault(age) { WEAR.uBAgeDefault.value = age; }
export function setWearDust(hex) { WEAR.uBWearDust.value.set(hex); }

// ---------------------------------------------------------------- the shared shader patch

const VERT_DECL = /* glsl */`
  varying vec3 vBWorld;
  varying vec3 vBNormal;
  varying vec4 vBZone;   // ground y, object height, fresh, seed
  varying float vBAge;
  uniform vec4 uBZoneA[${MAX_WEAR_ZONES}], uBZoneB[${MAX_WEAR_ZONES}];
  uniform int uBZoneCount;
  uniform float uBAgeDefault, uBAgeScale;
`;
// The zone is chosen from the mesh's origin, not the vertex, so a whole part ages as one.
const VERT_ZONE = /* glsl */`
  {
    vec3 bo = modelMatrix[3].xyz;
    float best = 1.0;
    // no zone: the default age, varied by where the thing stands
    float hv = fract(sin(dot(floor(bo.xz * 0.5), vec2(12.9898, 78.233))) * 43758.5453);
    vBAge = uBAgeDefault * (0.6 + 0.8 * hv);
    vBZone = vec4(0.0, 3.0, 0.0, hv * 17.0);
    for (int i = 0; i < ${MAX_WEAR_ZONES}; i++) {
      if (i >= uBZoneCount) break;
      float d = length(bo.xz - uBZoneA[i].xy) / uBZoneA[i].z;
      if (d < best) { best = d; vBAge = uBZoneA[i].w; vBZone = uBZoneB[i]; }
    }
    vBAge *= uBAgeScale;
  }
`;
const VERT_BODY = /* glsl */`
  #ifdef USE_INSTANCING
    vBWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
    vBNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
  #else
    vBWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
    vBNormal = normalize(mat3(modelMatrix) * objectNormal);
  #endif
` + VERT_ZONE;

const FRAG_DECL = /* glsl */`
  varying vec3 vBWorld;
  varying vec3 vBNormal;
  uniform sampler2D tBConcrete, tBPeel;
  varying vec4 vBZone;
  varying float vBAge;
  uniform float uBDust, uBPeel, uBPeelScale, uBTile, uBBump, uBWear, uBBoards;
  uniform vec3 uBDustColor;
  uniform float uBAgeOn, uBAge, uBFade, uBChip, uBRust, uBAgeScale;
  uniform vec3 uBChipColor, uBRustColor, uBSunDir, uBWearDust;
  uniform vec2 uBWind;
  // Triplanar weights from the world normal, sharpened so the blend zone stays narrow.
  vec3 bWeights(vec3 n) { vec3 w = pow(abs(n), vec3(6.0)); return w / (w.x + w.y + w.z); }
  // Bends n by the screen-space gradient of a height h (the method three.js uses for bump maps).
  vec3 bBump(vec3 n, float h, float scale, float faceDir) {
    vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
    float dhx = dFdx(h) * scale, dhy = dFdy(h) * scale;
    vec3 r1 = cross(sy, n), r2 = cross(n, sx);
    float det = dot(sx, r1) * faceDir;
    vec3 grad = sign(det) * (dhx * r1 + dhy * r2);
    return normalize(abs(det) * n - grad);
  }
`;

// Concrete: sample the tile on three planes. Vertical faces get board marks running
// horizontally, tops get only the mottle.
const FRAG_CONCRETE_SAMPLE = /* glsl */`
  vec3 bw = bWeights(vBNormal);
  vec2 uvX = vec2(vBWorld.z, vBWorld.y) / uBTile;
  vec2 uvZ = vec2(vBWorld.x, vBWorld.y) / uBTile;
  vec2 uvY = vec2(vBWorld.x, vBWorld.z) / uBTile;
  vec4 tX = texture2D(tBConcrete, uvX), tZ = texture2D(tBConcrete, uvZ), tY = texture2D(tBConcrete, uvY * 0.73);
  float cMottle = (tX.r - 0.45 * tX.a * uBBoards) * bw.x + (tZ.r - 0.45 * tZ.a * uBBoards) * bw.z + tY.r * bw.y;
  float cBoard = mix(0.5, (tX.g * bw.x + tZ.g * bw.z) / max(bw.x + bw.z, 1e-3), uBBoards * (1.0 - bw.y));
  float cHeight = mix(tY.r, tX.b * bw.x / max(bw.x + bw.z, 1e-3) + tZ.b * bw.z / max(bw.x + bw.z, 1e-3), uBBoards) * (1.0 - bw.y) + tY.r * bw.y;
  // edges and bevels: where the normal turns fast, the face is worn paler and rougher
  float bCurv = length(fwidth(vBNormal)) / max(length(fwidth(vBWorld)), 1e-4);
  float bEdge = smoothstep(3.0, 18.0, bCurv) * uBWear;
  diffuseColor.rgb *= (0.62 + 0.76 * cMottle) * (0.8 + 0.4 * cBoard);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.22 + vec3(0.02, 0.018, 0.012), bEdge);
`;

const FRAG_DUST = /* glsl */`
  float bDustAmt = 0.0, bBlast = 0.0, bFade = 0.0, bChipAmt = 0.0;
  #ifdef B_DUST
    float bDn = texture2D(tBConcrete, vBWorld.xz * 0.9).r;
    bDustAmt = smoothstep(0.25, 0.85, vBNormal.y + (bDn - 0.5) * 0.5) * uBDust;
    diffuseColor.rgb = mix(diffuseColor.rgb, uBDustColor * (0.85 + 0.3 * bDn), bDustAmt * 0.9);
  #endif
  // ---- the years (see "age" at the head of this file)
  if (uBAgeOn > 0.5 && uBAge > 0.0) {
    vec3 wN = normalize(vBNormal);
    float wGround = vBZone.x, wHeight = max(vBZone.y, 0.3), wSeed = vBZone.w;
    float wAbove = vBWorld.y - wGround;
    float wAge = vBAge * uBAge;
    // just landed: only what the jets threw onto the tyres and the sills
    if (vBZone.z > 0.5) wAge = 0.9 * uBAge * min(uBAgeScale, 1.2) * (1.0 - smoothstep(0.22, 0.55, wAbove));
    // a soft mottle (the orange-peel noise, which has no pores)
    float wn = texture2D(tBPeel, vBWorld.xz * 0.21 + vBWorld.y * vec2(0.13, 0.07) + wSeed).r * 0.6
             + texture2D(tBPeel, vBWorld.zy * 0.9 + vBWorld.x * 0.3).r * 0.4;
    vec3 wDust = uBWearDust * vec3(0.86, 0.72, 0.62);   // what settles: the plain's own dust
    // curvature from the screen-space change of the normal: + convex edges, - crevices
    vec3 dpx = dFdx(vBWorld), dpy = dFdy(vBWorld);
    float wCurv = (dot(dFdx(wN), dpx) + dot(dFdy(wN), dpy)) / max(dot(dpx, dpx) + dot(dpy, dpy), 1e-9);
    // 1. the sun: paint on faces turned to it goes chalky and pale
    vec3 sunH = normalize(vec3(uBSunDir.x, 0.0, uBSunDir.z));
    float sunward = clamp(dot(wN, sunH) * 0.85 + max(wN.y, 0.0) * 0.45, 0.0, 1.0);
    bFade = clamp(wAge * uBFade * sunward * (0.65 + 0.7 * wn), 0.0, 1.0);
    float wLum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(wLum), diffuseColor.rgb, 0.45) * 1.12 + 0.04, bFade * 0.7);
    // 2. the sand-blasted lower third, worst into the wind
    float into = clamp(dot(wN.xz, -uBWind) * 0.7 + 0.45, 0.0, 1.0);
    float low = 1.0 - smoothstep(0.15, 0.42, wAbove / wHeight);
    bBlast = clamp(wAge * low * into * (0.55 + 0.6 * wn) * smoothstep(-0.05, 0.03, wAbove), 0.0, 1.0);
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.33))), 0.5) * 1.15 * mix(vec3(1.0), wDust * 1.6, 0.45), bBlast * 0.75);
    // the blast pits the finish: a fine stipple of bare, dust-filled pocks
    float pit = smoothstep(0.58, 0.78, texture2D(tBPeel, vBWorld.xy * 7.0 + vBWorld.zx * 5.0).r);
    diffuseColor.rgb = mix(diffuseColor.rgb, wDust * 1.25, bBlast * pit * 0.55);
    // 3. streaks down vertical faces: rust under fixings, run-off on concrete
    if (uBRust > 0.0) {
      vec2 hp = abs(wN.x) > abs(wN.z) ? vec2(vBWorld.z, vBWorld.y) : vec2(vBWorld.x, vBWorld.y);
      float strk = texture2D(tBConcrete, vec2(hp.x * 0.45 + wSeed, hp.y * 0.08)).a / 0.78;
      float src = smoothstep(0.55, 0.8, texture2D(tBConcrete, vec2(hp.x * 0.45 + wSeed, 0.37)).g);
      float wS = clamp(strk * (0.35 + 0.65 * src), 0.0, 1.0) * (1.0 - abs(wN.y)) * wAge * uBRust;
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * uBRustColor, wS * 0.85);
    }
    // 4. chipped edges: convex curvature, broken by noise
    float edge = smoothstep(12.0, 60.0, wCurv);
    float wn2 = texture2D(tBConcrete, vBWorld.zy * 2.7 + vBWorld.x * 1.3).r;
    bChipAmt = clamp(edge * smoothstep(0.52, 0.6, wn2 + wAge * 0.12) * wAge * uBChip, 0.0, 1.0);
    diffuseColor.rgb = mix(diffuseColor.rgb, uBChipColor, bChipAmt);
    // 5. settled dust: on tops, and packed into crevices and the foot of things
    float up = smoothstep(0.25, 0.8, wN.y + (wn - 0.5) * 0.5);
    float crev = smoothstep(-8.0, -45.0, wCurv) * (0.5 + 0.5 * smoothstep(-0.2, 0.4, wN.y));
    float foot = (1.0 - smoothstep(0.0, 0.12, wAbove)) * smoothstep(-0.1, 0.0, wAbove);
    float settle = clamp(wAge * 1.25 * max(max(up * 0.95, crev * 0.9), foot * 0.85) * (0.75 + 0.5 * wn), 0.0, 1.0);
    diffuseColor.rgb = mix(diffuseColor.rgb, wDust * (0.85 + 0.3 * wn), settle * 0.9);
    bDustAmt = max(bDustAmt, settle);
  }
`;

function patch(material, opts) {
  // Closed solids draw their back faces into the shadow map: no acne on lit faces. An open
  // shell (a single-sided plane, a lathe with no cap) wants material.shadowSide = THREE.DoubleSide.
  if (material.shadowSide == null) material.shadowSide = THREE.BackSide;
  const { concrete = false, dust = 0, peel = 0, peelScale = 0.035, tile = 1.2, bump = 1, wear = 1, boards = 1, dustColor = palette.dust,
    age = 1, fade = 0, chip = 0, rust = 0, chipColor = 0x2a211b, rustColor = 0x8a4a2a } = opts;
  const tex = getTextures();
  const uniforms = {
    ...WEAR,
    uBAge: { value: age }, uBFade: { value: fade }, uBChip: { value: chip }, uBRust: { value: rust },
    uBChipColor: { value: new THREE.Color(chipColor) }, uBRustColor: { value: new THREE.Color(rustColor) },
    tBConcrete: { value: tex.concrete }, tBPeel: { value: tex.peel },
    uBDust: { value: dust }, uBDustColor: { value: new THREE.Color(dustColor) },
    uBPeel: { value: peel }, uBPeelScale: { value: peelScale },
    uBTile: { value: tile }, uBBump: { value: bump }, uBWear: { value: wear }, uBBoards: { value: boards },
  };
  material.userData.bureau = uniforms; // live handles: material.userData.bureau.uBDust.value = 0.5, .uBAge ...
  const defines = [];
  if (concrete) defines.push('B_CONCRETE');
  if (dust > 0) defines.push('B_DUST');
  if (peel > 0) defines.push('B_PEEL');
  const key = 'bureau2:' + defines.join(',');
  material.customProgramCacheKey = () => key;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const def = defines.map((d) => '#define ' + d + '\n').join('');
    shader.vertexShader = def + VERT_DECL + shader.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n' + VERT_BODY);
    // after <common>: vViewPosition and the uniforms three.js declares come first
    let fs = def + shader.fragmentShader.replace('#include <common>', '#include <common>\n' + FRAG_DECL);
    fs = fs.replace('#include <color_fragment>', '#include <color_fragment>\n'
      + '#ifdef B_CONCRETE\n' + FRAG_CONCRETE_SAMPLE + '\n#endif\n' + FRAG_DUST);
    fs = fs.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n'
      + '#ifdef B_CONCRETE\n roughnessFactor = clamp(roughnessFactor + (0.5 - cMottle) * 0.25 + bEdge * 0.08, 0.0, 1.0);\n#endif\n'
      + 'roughnessFactor = mix(roughnessFactor, 0.96, bDustAmt);\n'
      + 'roughnessFactor = mix(roughnessFactor, max(roughnessFactor, 0.78), max(bBlast, bChipAmt));\n');
    fs = fs.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n'
      + '#ifdef B_CONCRETE\n normal = bBump(normal, cHeight, 0.012 * uBBump, faceDirection);\n#endif\n');
    // the clearcoat: orange peel bends only the coat, as on a real sprayed finish
    fs = fs.replace('#include <clearcoat_normal_fragment_maps>', '#include <clearcoat_normal_fragment_maps>\n'
      + '#if defined(B_PEEL) && defined(USE_CLEARCOAT)\n { vec3 pw = bWeights(vBNormal);\n'
      + '   float ph = texture2D(tBPeel, vBWorld.zy / uBPeelScale).r * pw.x + texture2D(tBPeel, vBWorld.xy / uBPeelScale).r * pw.z + texture2D(tBPeel, vBWorld.xz / uBPeelScale).r * pw.y;\n'
      + '   clearcoatNormal = bBump(clearcoatNormal, ph, 0.0035 * uBPeel, faceDirection); }\n#endif\n');
    fs = fs.replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n'
      + '#ifdef USE_CLEARCOAT\n material.clearcoat *= (1.0 - bDustAmt) * (1.0 - 0.85 * bBlast) * (1.0 - 0.45 * bFade) * (1.0 - bChipAmt);\n'
      + ' material.clearcoatRoughness = mix(material.clearcoatRoughness, 0.35, bFade * 0.6);\n#endif\n');
    shader.fragmentShader = fs;
  };
  return material;
}

// ---------------------------------------------------------------- the factories

const col = (c) => (c instanceof THREE.Color ? c.clone() : new THREE.Color(c));

// The years, per finish: how much age shows (age), and how (fade, chip, rust). See the head of
// this file. Any of them may be passed to a factory to override its default.
const pickWear = (o, d) => ({
  age: o.age ?? d.age ?? 1, fade: o.fade ?? d.fade ?? 0, chip: o.chip ?? d.chip ?? 0, rust: o.rust ?? d.rust ?? 0,
  chipColor: o.chipColor ?? d.chipColor, rustColor: o.rustColor ?? d.rustColor,
});
const stripWear = ({ age, fade, chip, rust, chipColor, rustColor, ...rest }) => rest;

// Moulded plastic: the rover shell, the terminal shell. A coloured base under a clearcoat.
// Plastic does not chip: it scuffs paler.
export function plastic(color = palette.mustard, { dust = 0, roughness = 0.46, coat = 0.8, coatRoughness = 0.12, peel = 1, ...rest } = {}) {
  const w = pickWear(rest, { fade: 1, chip: 0.4, chipColor: col(color).lerp(new THREE.Color(palette.cream), 0.55).getHex() });
  return patch(new THREE.MeshPhysicalMaterial({
    color: col(color), roughness, metalness: 0, clearcoat: coat, clearcoatRoughness: coatRoughness,
    specularIntensity: 0.6, ...stripWear(rest),
  }), { dust, peel, ...w });
}

// Lacquer: the tangerine pieces. A deep glossy coat with crisp reflections and a faint wave.
// Chips show the cream primer.
export function lacquer(color = palette.tangerine, { dust = 0, peel = 0.45, ...rest } = {}) {
  const w = pickWear(rest, { fade: 1.15, chip: 0.8, chipColor: 0x9c8a74, rust: 0.25 });
  return patch(new THREE.MeshPhysicalMaterial({
    // a deeper body than the swatch: the coat's reflections bring it back up to tangerine
    color: col(color).multiplyScalar(0.64), roughness: 0.42, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.015,
    specularIntensity: 0.3, ...stripWear(rest),
  }), { dust, peel, peelScale: 0.08, ...w });
}

// Enamel: cream panels, hubcaps, the keycaps' light half. Satin with a soft coat.
// Vitreous enamel on steel: chips show dark metal, and rust weeps from them.
export function enamel(color = palette.cream, { dust = 0, ...rest } = {}) {
  const w = pickWear(rest, { fade: 0.55, chip: 1, chipColor: 0x2b221c, rust: 0.6 });
  return patch(new THREE.MeshPhysicalMaterial({
    color: col(color), roughness: 0.38, metalness: 0, clearcoat: 0.45, clearcoatRoughness: 0.22,
    specularIntensity: 0.55, ...stripWear(rest),
  }), { dust, peel: 1.4, peelScale: 0.03, ...w });
}

// Chrome: mirror metal with a warm tint. Thin parts only. Pitted and streaked with age.
export function chrome({ dust = 0, roughness = 0.06, ...rest } = {}) {
  const w = pickWear(rest, { age: 0.8, rust: 0.7, chip: 0.3, chipColor: 0x5a4636 });
  return patch(new THREE.MeshPhysicalMaterial({
    color: col(palette.chrome), roughness, metalness: 1, envMapIntensity: 1.15, ...stripWear(rest),
  }), { dust, ...w });
}

// Rubber: tyres, gaskets, cable. Dark walnut, matte, with a dusty sheen at grazing angles.
// Age greys it (the fade) and packs dust into the treads.
export function rubber(color = 0x2a1d16, { dust = 0, ...rest } = {}) {
  const w = pickWear(rest, { fade: 0.5 });
  return patch(new THREE.MeshPhysicalMaterial({
    color: col(color), roughness: 0.84, metalness: 0, specularIntensity: 0.35,
    sheen: 0.6, sheenColor: col(palette.dust).multiplyScalar(0.35), sheenRoughness: 0.65, ...stripWear(rest),
  }), { dust, ...w });
}

// Glass: tinted (teal by default), see-through face on, mirror-bright at grazing angles.
// Draws after opaque objects (transparent, no depth write).
// film: 0..1, how much the years film it with dust (heaviest low down and on upward faces),
// following the same per-object ages as the other materials. 0 for the CRT.
export function glass(color = palette.teal, { opacity = 0.28, sheen = 1, film = 1, ...rest } = {}) {
  const m = new THREE.MeshPhysicalMaterial({
    color: col(color), roughness: 0.04, metalness: 0, transparent: true, opacity, depthWrite: false,
    specularIntensity: 1, ior: 1.52, envMapIntensity: 1.5, clearcoat: 1, clearcoatRoughness: 0.02, ...stripWear(rest),
  });
  const uSheen = { value: sheen };
  const uFilm = { value: film };
  const uFilmColor = WEAR.uBWearDust;
  m.userData.bureau = { uSheen, uFilm };
  m.customProgramCacheKey = () => 'bureau2:glass';
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uSheen = uSheen;
    shader.uniforms.uBFilm = uFilm;
    shader.uniforms.uBFilmColor = uFilmColor;
    Object.assign(shader.uniforms, WEAR);
    shader.vertexShader = VERT_DECL + shader.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n' + VERT_BODY);
    shader.fragmentShader = 'uniform float uSheen, uBFilm, uBAgeOn;\nuniform vec3 uBFilmColor;\nvarying vec3 vBWorld;\nvarying vec3 vBNormal;\nvarying vec4 vBZone;\nvarying float vBAge;\n'
      + shader.fragmentShader.replace('#include <opaque_fragment>',
      '{ float fr = pow(1.0 - clamp(abs(dot(normalize(vViewPosition), normal)), 0.0, 1.0), 4.0);\n'
      + '  diffuseColor.a = mix(diffuseColor.a, 1.0, fr * uSheen);\n'
      + '  if (uBAgeOn > 0.5 && uBFilm > 0.0) {\n'
      + '    float above = vBWorld.y - vBZone.x;\n'
      + '    float age = vBZone.z > 0.5 ? 0.0 : vBAge;\n'
      + '    float lowF = 1.0 - smoothstep(0.0, max(vBZone.y, 0.5) * 0.8, above);\n'
      + '    float n = fract(sin(dot(floor(vBWorld.xy * 61.0 + vBWorld.z * 37.0), vec2(12.9898, 78.233))) * 43758.5);\n'
      + '    float f = clamp(age * uBFilm * (0.18 + 0.32 * lowF + 0.35 * smoothstep(0.3, 0.9, normalize(vBNormal).y)) * (0.85 + 0.3 * n), 0.0, 0.7);\n'
      + '    outgoingLight = mix(outgoingLight, uBFilmColor * 0.55, f);\n'
      + '    diffuseColor.a = mix(diffuseColor.a, 0.92, f);\n'
      + '  } }\n#include <opaque_fragment>');
  };
  return m;
}

// Board-marked concrete: Oxford. Warm grey, mottled, board joints and wood grain on vertical
// faces, tie-hole plugs, paler worn edges. `tile` is the size in metres of one texture tile
// (eight boards); bigger tiles for buildings seen from far away. Age stains it with run-off
// below its ledges and darkens its foot.
export function concrete(color = palette.concrete, { dust = 0, tile = 1.2, boards = 1, wear = 1, bump = 1, roughness = 0.9, ...rest } = {}) {
  // A touch cooler than the palette swatch, so that under the Bureau's warm key it lands on the
  // warm grey of the swatch instead of going salmon.
  const c = col(color).multiply(new THREE.Color(0.94, 0.98, 1.05));
  const w = pickWear(rest, { rust: 1, rustColor: 0x6f5a4c, chip: 0.25, chipColor: 0xc9bba6 });
  return patch(new THREE.MeshStandardMaterial({ color: c, roughness, metalness: 0, ...stripWear(rest) }),
    { concrete: true, dust, tile, boards, wear, bump, ...w });
}

// Phosphor: unlit emissive light. intensity 1 lands as the palette colour; above 1 it blooms.
export function phosphor(color = palette.phosphor, { intensity = 1.6, ...rest } = {}) {
  return new THREE.MeshBasicMaterial({ color: col(color).multiplyScalar(intensity), toneMapped: false, fog: false, ...rest });
}

// The shared textures, for anyone building their own shader on the same grain.
export function sharedTextures() { return getTextures(); }
