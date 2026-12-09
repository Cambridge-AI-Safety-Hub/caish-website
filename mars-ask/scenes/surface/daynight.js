// Time of day: the same outpost at three hours. Owner: DAYNIGHT. Contract: surface/extras.js.
//
//   ?time=day     the scene as it was built: late afternoon, the sun low on the Camera's needle
//   ?time=dusk    the sun gone down behind the Camera, the Martian blue glow round the place it
//                 set, a butterscotch sky away from it; the lamps and portholes coming on
//   ?time=night   no sun. A dark teal-black sky full of steady stars (the air is too thin for
//                 them to twinkle much), the Milky Way faint across it, Phobos small and lumpy,
//                 Deimos a bright point; a faint amber glow on the horizon where the town is.
//                 The scene is carried by its own lamps (the portholes, the lamp standard
//                 reaching over the terminal, the picture tube's glow on the shelf and the
//                 sand) over a floor of moonlight and sky glow, so a sign 100 m off still reads
//                 by eye and every point of interest reads through the binoculars (which add a
//                 night glass's gain, core/lookaround.js). The Camera's windows are kept low and
//                 their halos small, so each reads as a window, not as a fire.
//   ?time=auto    (the default) follows the visitor's own clock: see timeOfDay() below.
//
// One world, one grade: nothing here is a filter. The module changes only what the scene
// already has (the sky's colours, the sun's height, the lights, the environment's strength,
// the colours of the custom-shaded ground and air, the gain of the windows and lamps) and adds
// only what a night has and a day does not (stars, the moons, the lamps' light and pools).
// Everything it changes is changed just before the scene is drawn and put back just after
// (scene.onBeforeRender / onAfterRender), so every other module keeps reading and writing the
// values it owns as if it were always day, and ?time=day is exactly the scene as built.
//
// Cost: nothing at all by day. At dusk and night one star field (one draw of points), one sky
// band, two small quads, three to five ground glows and halos, and four or five lights (three on
// the low tier: the forecourt lamp, the moonlight and the sky's glow, none casting shadows).
// Adding lights makes three.js compile the lit materials once more: at load, or
// at the moment auto mode first crosses from day to dusk.

import * as THREE from 'three';
import { SKY_GLSL, srgb } from './sky.js';

const D2R = Math.PI / 180;

// The visitor's local hour (0..24, fractional) -> 'day' | 'dusk' | 'night'. The thresholds.
export function timeOfDay(hour) {
  if (hour >= 7 && hour < 17) return 'day';
  if ((hour >= 17 && hour < 20) || (hour >= 5 && hour < 7)) return 'dusk';
  return 'night';
}

const LEVEL = { day: 0, dusk: 1, night: 2 };
const asked = (() => {
  try { const v = (new URLSearchParams(location.search).get('time') || '').toLowerCase(); return v in LEVEL ? v : 'auto'; } catch { return 'auto'; }
})();
function clockMode() { const d = new Date(); return timeOfDay(d.getHours() + d.getMinutes() / 60); }

// ---- the two presets. Day is whatever the scene says. Colours are display sRGB (as sky.js). ----
const DUSK = {
  sky: {
    uHorizon: srgb(0xc08a5c), uHorizonAnti: srgb(0x9a6a52), uSunGlow: srgb(0xe2d6c2),
    uMid: srgb(0x9a8888), uUpper: srgb(0x5e6c80), uZenith: srgb(0x2c3850),
    uAureole: srgb(0x9dbad8), uHazeCol: srgb(0x9a7462),
  },
  sunElev: 1.4,           // degrees: down behind the Camera's drum, the blue glow round it
  sunDim: 1,
  ambient: [0.6, 0.56, 0.58],     // the ground and the air in shade
  direct: [0.5, 0.42, 0.4],       // and where the low sun still reaches
  key: 0.42, keyCol: new THREE.Color(0xff9a62),
  fill: 0.75, fillCol: new THREE.Color(0x7f98ad),
  bounce: 0.55, env: 0.55,
  windows: 1.4, lamps: 1.45, practical: 0.55, stars: 0.1, moons: 0.3, haze: 0.95, halos: 0.45,
  moon: 0.35, skyglow: 0.35,
};
const NIGHT = {
  sky: {
    uHorizon: srgb(0x3a2e2a), uHorizonAnti: srgb(0x1c1c22), uSunGlow: srgb(0x6a4a30),
    uMid: srgb(0x1a2030), uUpper: srgb(0x111a28), uZenith: srgb(0x0b1019),
    uAureole: srgb(0x1a2433), uHazeCol: srgb(0x2c2424),
  },
  sunElev: -3.5,          // under the horizon: the "sun" direction now only places the town glow
  sunDim: 0,
  // The floor: a night on the plain is dark, never black. Moonlight (MOONLIGHT) and the sky's own
  // glow keep lettering on a sign 100 m off readable by eye, and the binoculars add a night
  // glass's gain on top (core/lookaround.js).
  ambient: [0.34, 0.32, 0.37],
  direct: [0.36, 0.34, 0.4],
  key: 0.05, keyCol: new THREE.Color(0x9fb3d4),   // the sun's light under the horizon: a breath
  fill: 0.38, fillCol: new THREE.Color(0x52697e),
  bounce: 0, env: 0.26,
  windows: 1.45, lamps: 1.5, practical: 1, stars: 1, moons: 1,
  haze: 0.6,              // the dust settles in the still cold: the skyline stands clearer
  halos: 0.4,             // the lit windows of the town carry a small halo (see windowHalos below)
  moon: 1.1,              // MOONLIGHT's intensity
  skyglow: 0.9,           // the sky's glow from above (a hemisphere light)
};
// Moonlight: from high behind the visitor's right shoulder (bearing 160, 48 degrees up), so the
// faces of the signs, posters and the mural, which all face the terminal, catch it. Cool silver.
// (A stylised moon: Phobos and Deimos stand in front, too small to light anything themselves.)
const MOONLIGHT = { bearing: 160, elev: 48, col: 0xc4d2ec };
const SKYGLOW = { sky: 0x7d8fb0, ground: 0x3a2c26 };
// Custom shaders' own colours (terrain, rocks, dust, devils, the creatures). Shade-side and
// lit-side names; anything else is left alone.
const AMBIENT_NAMES = new Set(['uLow', 'uDark', 'uCol', 'uShade', 'uDevilCol', 'uDevilShade', 'uBody', 'uLitRim', 'uGlow',
  'uBelly', 'uCream', 'uTeal', 'uTealDeep', 'uWalnut', 'uSkyBounce', 'uSkyFill', 'uSkyThrough']);
const DIRECT_NAMES = new Set(['uMidG', 'uCrest', 'uRim', 'uLit', 'uSkySun']);

const LAMP = 0xffc684;          // the lamp standards: warm tungsten behind amber glass
const TUBE = 0xffb347;          // the picture tube (palette.phosphor)
// Where the lamps are if the models have not arrived (dressing.js SET + the model's lamp disc).
const FALLBACK_HEADS = [
  { at: [-0.67, 3.84, -0.9], kind: 'forecourt' },
  { at: [-12.48, 3.84, -21.8], kind: 'bus' }, { at: [-10.32, 3.84, -21.8], kind: 'bus' },
  { at: [-18.1, 3.84, -50], kind: 'city' }, { at: [-15.9, 3.84, -50], kind: 'city' },
  { at: [12.1, 3.84, -60.5], kind: 'city' }, { at: [14.3, 3.84, -60.5], kind: 'city' },
];

function softDisc(size = 64) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.1, 'rgba(255,255,255,0.7)');
  grd.addColorStop(0.35, 'rgba(255,255,255,0.14)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// A seeded random, so the sky is the same on every visit.
function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function create(ctx, env) {
  const { scene, atmo, terrain, rig, heightAt } = env;
  const { camera, renderer } = ctx;
  const low = ctx.quality && ctx.quality.name === 'low';
  const reduced = !!ctx.reducedMotion;

  let target = LEVEL[asked === 'auto' ? clockMode() : asked];
  let s = target;                 // 0 day .. 1 dusk .. 2 night, eased towards target
  let nextCheck = 60;
  const mine = new Set();         // our own materials: never scaled

  // value at s for a preset key: day -> dusk -> night
  const k01 = (x) => Math.max(0, Math.min(1, x));
  function mix(day, key) { return s <= 1 ? day + (DUSK[key] - day) * s : DUSK[key] + (NIGHT[key] - DUSK[key]) * (s - 1); }
  const tmpA = new THREE.Vector3(), tmpC = new THREE.Color();
  function mixVec(out, day, dusk, night) {
    if (s <= 1) out.copy(day).lerp(dusk, s); else out.copy(dusk).lerp(night, s - 1);
    return out;
  }
  const one = new THREE.Vector3(1, 1, 1);
  const tint = { ambient: new THREE.Vector3(), direct: new THREE.Vector3() };
  const V = (a) => new THREE.Vector3(...a);
  const DA = V(DUSK.ambient), NA = V(NIGHT.ambient), DD = V(DUSK.direct), ND = V(NIGHT.direct);

  // ================= what a night adds =================
  const group = new THREE.Group();
  group.name = 'daynight';
  scene.add(group);
  const disposables = [];
  const keep = (x) => { disposables.push(x); return x; };

  // ---- the stars: steady points at infinity, dimmed by the dust near the horizon and over the
  // town's glow
  const rnd = seeded(1976);
  const N = low ? 1300 : 2800;
  const pos = new Float32Array(N * 3), mag = new Float32Array(N), tintA = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - u * u);
    // a few more stars along the galactic band (it crosses the sky high on the left)
    let x = r * Math.cos(a), y = Math.abs(u) * 0.98 + 0.02, z = r * Math.sin(a);
    const l = Math.hypot(x, y, z); x /= l; y /= l; z /= l;
    pos.set([x, y, z], i * 3);
    mag[i] = Math.pow(rnd(), 7.5);                          // most faint, a few bright
    const tw = rnd();
    const c = tw < 0.2 ? [0.78, 0.86, 1.0] : tw < 0.75 ? [1, 0.97, 0.92] : tw < 0.93 ? [1, 0.88, 0.7] : [1, 0.74, 0.55];
    tintA.set(c, i * 3);
  }
  const starGeo = keep(new THREE.BufferGeometry());
  starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  starGeo.setAttribute('aMag', new THREE.BufferAttribute(mag, 1));
  starGeo.setAttribute('aTint', new THREE.BufferAttribute(tintA, 3));
  const starMat = keep(new THREE.ShaderMaterial({
    uniforms: { uSunDir: atmo.uSunDir, uStrength: { value: 0 }, uPx: { value: 1 }, uR: { value: 3900 } },
    transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
    vertexShader: /* glsl */ `
      attribute float aMag; attribute vec3 aTint;
      uniform float uPx, uR, uStrength; uniform vec3 uSunDir;
      varying vec3 vCol; varying float vA;
      void main() {
        vec3 d = normalize(position);
        // extinction: the dusty air near the horizon, and the town's glow under the set sun
        float e = d.y;
        float ext = smoothstep(0.015, 0.22, e);
        float town = exp(-pow(acos(clamp(dot(d, normalize(vec3(uSunDir.x, 0.0, uSunDir.z))), -1.0, 1.0)) / 0.45, 2.0)) * (1.0 - smoothstep(0.0, 0.3, e));
        float b = (0.18 + 1.6 * aMag) * ext * (1.0 - 0.75 * town);
        // dusk: only the brightest show
        b *= smoothstep(0.0, 1.0, uStrength * 1.25 - (1.0 - aMag) * (1.0 - uStrength) * 1.2);
        float size = (1.0 + 2.1 * aMag) * uPx;
        gl_PointSize = max(size, 1.0);
        vA = b * min(1.0, size * size);      // sub-pixel stars lose brightness, not size
        vCol = aTint;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(d * uR, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vCol; varying float vA;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float a = (1.0 - smoothstep(0.35, 1.0, r)) * vA;
        if (a < 0.003) discard;
        gl_FragColor = vec4(vCol * a, 1.0);
      }`,
  }));
  mine.add(starMat);
  const stars = new THREE.Points(starGeo, starMat);
  stars.name = 'daynight-stars';
  stars.frustumCulled = false;
  stars.renderOrder = -6;          // first among the see-through things: dust and glass go over it
  group.add(stars);

  // ---- the Milky Way: a faint dusty band, high on the left of the town
  const bandMat = keep(new THREE.ShaderMaterial({
    uniforms: { uStrength: { value: 0 }, uPole: { value: new THREE.Vector3(0.62, 0.36, 0.7).normalize() } },
    side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      uniform float uStrength; uniform vec3 uPole;
      float h(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float n3(vec3 x) {
        vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(h(i), h(i + vec3(1,0,0)), f.x), mix(h(i + vec3(0,1,0)), h(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(h(i + vec3(0,0,1)), h(i + vec3(1,0,1)), f.x), mix(h(i + vec3(0,1,1)), h(i + vec3(1,1,1)), f.x), f.y), f.z);
      }
      void main() {
        vec3 d = normalize(vDir);
        float lat = dot(d, uPole);
        float band = exp(-lat * lat / (2.0 * 0.11 * 0.11));
        float cloud = n3(d * 9.0) * 0.55 + n3(d * 23.0) * 0.3 + n3(d * 61.0) * 0.15;
        float lane = smoothstep(0.42, 0.7, n3(d * 14.0 + 3.0)) * exp(-lat * lat / (2.0 * 0.035 * 0.035));
        float v = band * (0.35 + 0.9 * cloud) * (1.0 - 0.75 * lane);
        v *= smoothstep(0.05, 0.35, d.y);
        vec3 col = mix(vec3(0.75, 0.7, 0.62), vec3(0.62, 0.68, 0.78), cloud) * v * 0.05 * uStrength;
        if (max(col.r, col.b) < 0.001) discard;
        gl_FragColor = vec4(col, 1.0);
      }`,
  }));
  mine.add(bandMat);
  const band = new THREE.Mesh(keep(new THREE.SphereGeometry(4000, 48, 24)), bandMat);
  band.name = 'daynight-milkyway';
  band.frustumCulled = false;
  band.renderOrder = -7;
  group.add(band);

  // ---- the moons: Phobos about a quarter of a degree across (a third of the Moon from Earth),
  // irregular and dark-grey but bright against the night, gibbous; Deimos a point.
  function moonMat(seed, lumpy) {
    const m = new THREE.ShaderMaterial({
      uniforms: { uStrength: { value: 0 }, uSeed: { value: seed }, uLumpy: { value: lumpy }, uLight: { value: new THREE.Vector3(0.62, -0.3, 0.72).normalize() } },
      transparent: true, depthWrite: false, toneMapped: false, fog: false,
      vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform float uStrength, uSeed, uLumpy; uniform vec3 uLight;
        float h(vec2 p) { p = fract(p * vec2(234.34, 435.345) + uSeed); p += dot(p, p + 34.23); return fract(p.x * p.y); }
        float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        void main() {
          // a potato: an ellipse, turned, its outline pushed in and out
          float c = cos(0.45), s = sin(0.45);
          vec2 p = vec2(c * vUv.x - s * vUv.y, s * vUv.x + c * vUv.y) / vec2(1.0, 0.8);
          float ang = atan(p.y, p.x);
          float rr = 0.86 + uLumpy * (0.07 * sin(ang * 2.0 + uSeed * 3.0) + 0.05 * (n(vec2(ang * 1.6, uSeed)) - 0.5));
          float r = length(p) / rr;
          float edge = 1.0 - smoothstep(0.9, 1.0, r);
          if (edge <= 0.0) discard;
          vec3 N = vec3(p / rr, sqrt(max(0.0, 1.0 - r * r)));
          float lit = smoothstep(-0.08, 0.35, dot(N, uLight));
          // craters and Stickney, the big one
          float alb = 0.82 + 0.22 * n(p * 4.0) + 0.12 * n(p * 11.0);
          float st = length(p - vec2(-0.32, 0.12));
          alb *= 1.0 - 0.28 * smoothstep(0.34, 0.2, st) + 0.12 * smoothstep(0.32, 0.36, st) * smoothstep(0.42, 0.36, st);
          vec3 col = vec3(0.86, 0.8, 0.72) * alb * (0.05 + 1.15 * lit);
          gl_FragColor = vec4(col * uStrength, edge * min(1.0, uStrength * 1.5));
        }`,
    });
    mine.add(m);
    return keep(m);
  }
  const quad = keep(new THREE.PlaneGeometry(1, 1));
  const MOONS = [
    // bearing (degrees left of the axis), elevation, true diameter (degrees)
    { name: 'phobos', title: 'PHOBOS', bearing: 4.8, elev: 17.5, deg: 0.24, minPx: 6.5, mesh: new THREE.Mesh(quad, moonMat(0.37, 1)) },
    { name: 'deimos', title: 'DEIMOS', bearing: -36, elev: 22, deg: 0.04, minPx: 2.2, mesh: new THREE.Mesh(quad, moonMat(0.71, 0.6)) },
  ];
  for (const m of MOONS) {
    m.mesh.name = 'daynight-' + m.name;
    m.mesh.frustumCulled = false;
    m.mesh.renderOrder = -5;
    m.dir = new THREE.Vector3(-Math.sin(m.bearing * D2R) * Math.cos(m.elev * D2R), Math.sin(m.elev * D2R), -Math.cos(m.bearing * D2R) * Math.cos(m.elev * D2R));
    group.add(m.mesh);
  }

  // ---- the lamps' light: halos on the heads, pools on the sand, and real light on what is near
  const haloTex = keep(softDisc());
  const haloMat = keep(new THREE.SpriteMaterial({ map: haloTex, color: new THREE.Color(LAMP), blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false, transparent: true, opacity: 0 }));
  mine.add(haloMat);
  let heads = [];                 // [{ pos: Vector3, kind, halo }]
  const decals = [];
  const decalMat = keep(new THREE.ShaderMaterial({
    uniforms: { ...atmo, uLampCol: { value: srgb(LAMP) }, uK: { value: 0 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: /* glsl */ `
      attribute float aD;
      varying float vD; varying vec3 vWorld;
      void main() { vD = aD; vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      varying float vD; varying vec3 vWorld;
      uniform vec3 uLampCol; uniform float uK;
      ${SKY_GLSL}
      void main() {
        // the same fall-off as the terrain's own pools (terrain.js)
        float d = vD * 2.4;
        float a = uK / (1.0 + d * d * 3.0) * (1.0 - smoothstep(1.2, 2.4, d));
        a *= 1.0 - hazeAmount(vWorld);
        if (a < 0.002) discard;
        gl_FragColor = vec4(uLampCol * a, 1.0);
      }`,
  }));
  mine.add(decalMat);
  function makeDecal(x, z, radius) {
    const n = 14, P = [], D = [], I = [];
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
      const u = (i / n) * 2 - 1, v = (j / n) * 2 - 1;
      const px = x + u * radius, pz = z + v * radius;
      P.push(px, heightAt(px, pz) + 0.1, pz);
      D.push(Math.min(1, Math.hypot(u, v)));
    }
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
      I.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('aD', new THREE.Float32BufferAttribute(D, 1));
    g.setIndex(I);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, decalMat);
    m.name = 'daynight-pool';
    m.renderOrder = 2;
    group.add(m);
    decals.push(m);
  }

  // ---- the town's lit windows. Each porthole of the Camera is some 2 m across: at 430 m that is
  // three pixels on a laptop, and the haze pulls a quarter of its colour to the dark horizon, so
  // by night the hero of the skyline read as a black silhouette. Each lit window gets a soft halo,
  // as a lamp seen across a plain at night does: found from the windows mesh itself (its lit
  // vertices, grouped into windows), drawn a few metres in front of the wall towards the viewer
  // so the curved drum does not cut it, and hidden by the building when the window is round the
  // back.
  const winMat = keep(new THREE.SpriteMaterial({ map: haloTex, color: new THREE.Color(TUBE).multiplyScalar(1.1), blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false, transparent: true, opacity: 0 }));
  mine.add(winMat);
  const winHalos = [];
  let winBase = 0;
  let winFound = false, winMesh = null;
  function haloLevels() {
    const L = winMesh && winMesh.geometry.attributes.aLevel;
    if (!L) return;
    for (const h of winHalos) h.visible = L.getX(h.userData.idx) > 0.5;
  }
  function windowHalos() {
    const w = scene.getObjectByName('oxford-windows');
    if (!w) return;
    winFound = true;
    winMesh = w;
    w.updateWorldMatrix(true, false);
    const P = w.geometry.attributes.position, L = w.geometry.attributes.aLevel;
    if (!P || !L) return;
    const v = new THREE.Vector3(), cl = [];
    for (let i = 0; i < P.count; i++) {
      const lev = L.getX(i);
      if (lev < 0.8) continue;
      v.fromBufferAttribute(P, i).applyMatrix4(w.matrixWorld);
      let c = null;
      for (let k = cl.length - 1; k >= 0 && k >= cl.length - 40; k--) if (cl[k].p.distanceToSquared(v) < 2.6 * 2.6 * cl[k].s) { c = cl[k]; break; }
      if (!c) { c = { sum: new THREE.Vector3(), n: 0, p: v.clone(), s: 1, lev: 0, lo: v.clone(), hi: v.clone(), idx: i }; cl.push(c); }
      c.sum.add(v); c.n++; c.p.copy(c.sum).divideScalar(c.n); c.lev = Math.max(c.lev, lev); c.lo.min(v); c.hi.max(v);
    }
    for (const c of cl) {
      if (c.n < 3) continue;
      const size = Math.max(c.hi.x - c.lo.x, c.hi.y - c.lo.y, c.hi.z - c.lo.z);
      const h = new THREE.Sprite(winMat);
      h.name = 'daynight-window-halo';
      h.userData.at = c.p.clone();
      h.userData.idx = c.idx;   // a vertex of its window: when the window goes dark (finale.js), so does the halo
      h.scale.setScalar(Math.max(3, size * 1.7) * Math.min(1.25, c.lev / 1.4));
      group.add(h);
      winHalos.push(h);
    }
  }

  // Real lights, made only when a dusk or a night needs them (each light costs every lit pixel).
  let lights = null;
  function makeLights() {
    if (lights) return;
    const spot = new THREE.SpotLight(LAMP, 0, 11, 0.95, 0.75, 2);
    spot.name = 'daynight-forecourt-lamp';
    spot.position.set(...FALLBACK_HEADS[0].at);
    spot.target.position.set(-0.4, 0, 0.9);
    group.add(spot, spot.target);
    const tube = low ? null : new THREE.PointLight(TUBE, 0, 1.8, 2);
    if (tube) { tube.name = 'daynight-tube'; tube.position.set(0, 1.3, 0.6); group.add(tube); }
    const bus = low ? null : new THREE.PointLight(LAMP, 0, 14, 2);
    if (bus) { bus.name = 'daynight-bus-lamp'; bus.position.set(-11.4, 3.6, -21.8); group.add(bus); }
    const moon = new THREE.DirectionalLight(MOONLIGHT.col, 0);
    moon.name = 'daynight-moonlight';
    const mb = MOONLIGHT.bearing * D2R, me = MOONLIGHT.elev * D2R;
    moon.position.set(Math.sin(mb) * Math.cos(me), Math.sin(me), -Math.cos(mb) * Math.cos(me)).multiplyScalar(100);
    moon.target.position.set(0, 0, 0);
    moon.castShadow = false;
    const sky = new THREE.HemisphereLight(SKYGLOW.sky, SKYGLOW.ground, 0);
    sky.name = 'daynight-skyglow';
    group.add(moon, moon.target, sky);
    lights = { spot, tube, bus, moon, sky };
  }

  function placeHeads(list) {
    for (const h of heads) group.remove(h.halo);
    for (const d of decals) { group.remove(d); d.geometry.dispose(); }
    decals.length = 0;
    heads = list.map(({ at, kind }) => {
      const halo = new THREE.Sprite(haloMat);
      halo.position.set(at[0], at[1] - 0.06, at[2]);
      halo.scale.setScalar(kind === 'forecourt' ? 1.1 : 1.6);
      halo.name = 'daynight-halo';
      group.add(halo);
      return { pos: new THREE.Vector3(...at), kind, halo };
    });
    // one pool per standard (the pair of heads light one patch), away from the forecourt,
    // which has the terrain's own pool (pool 3)
    const standards = new Map();
    for (const h of heads) {
      if (h.kind === 'forecourt') continue;
      const key = Math.round(h.pos.x / 4) + ':' + Math.round(h.pos.z / 4);
      const s0 = standards.get(key) || { x: 0, z: 0, n: 0 };
      s0.x += h.pos.x; s0.z += h.pos.z; s0.n++;
      standards.set(key, s0);
    }
    for (const s0 of standards.values()) makeDecal(s0.x / s0.n, s0.z / s0.n, 6.5);
    // the desk view: the lamp's light spills past the terminal onto the sand left of it (the
    // fingerpost's corner) and right of it (round the OFF switch), the two strips of world that
    // show beside the chat
    makeDecal(-1.9, -3.8, 3.2);
    makeDecal(2.6, -1.6, 2.6);
    if (lights) {
      const f = heads.find((h) => h.kind === 'forecourt');
      if (f) lights.spot.position.copy(f.pos).add(tmpA.set(0, -0.05, 0));
      const b = heads.filter((h) => h.kind === 'bus');
      if (lights.bus && b.length) lights.bus.position.set((b[0].pos.x + b[b.length - 1].pos.x) / 2, b[0].pos.y - 0.2, b[0].pos.z);
    }
  }
  placeHeads(FALLBACK_HEADS.filter((h) => !low || h.kind === 'forecourt'));

  // The lamp discs in the loaded models, once the set dressing has arrived.
  let headsFound = false;
  function findHeads() {
    const dg = env.dressing && env.dressing.group;
    if (!dg || !env.dressing.ready) return;
    const list = [];
    const box = new THREE.Box3(), c = new THREE.Vector3();
    dg.updateMatrixWorld(true);
    for (const root of dg.children) {
      if (!/^dressing:lamp_standard/.test(root.name)) continue;
      root.traverse((o) => {
        if (!o.isMesh || !/^lamp_disc/.test(o.name)) return;
        box.setFromObject(o).getCenter(c);
        const forecourt = Math.hypot(c.x, c.z) < 4;
        const kind = forecourt ? 'forecourt' : c.z > -35 ? 'bus' : 'city';
        list.push({ at: [c.x, c.y, c.z], kind });
      });
    }
    headsFound = true;
    if (list.length) placeHeads(list);
  }

  // ================= what a dusk or a night changes, for the length of one draw =================
  // The scan for things to scale: custom-shader colours, window gains, lamp surfaces. Redone
  // about once a second, so things built later (the set dressing, the creatures) are included.
  let scaled = [], gains = [], lampMats = [];
  let scanAt = -1;
  function scan() {
    const uniformsSeen = new Set(), sc = [], gn = [], lm = new Set();
    const atmoObjs = new Set(Object.values(atmo));
    scene.traverse((o) => {
      if (!o.material || o === group || !o.visible && o.name !== 'dressing:courier') return;
      if (o.name === 'sky' || o.name.startsWith('daynight')) return;
      const list = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of list) {
        if (!m || mine.has(m)) continue;
        if (m.uniforms) {
          for (const [k, u] of Object.entries(m.uniforms)) {
            if (atmoObjs.has(u) || uniformsSeen.has(u) || !u || !u.value) continue;
            if (k === 'uGain' && typeof u.value === 'number') { uniformsSeen.add(u); gn.push(u); continue; }
            const amb = AMBIENT_NAMES.has(k), dir = DIRECT_NAMES.has(k);
            if (!amb && !dir) continue;
            if (!(u.value.isVector3 || u.value.isColor)) continue;
            uniformsSeen.add(u);
            sc.push([u, dir ? 'direct' : 'ambient']);
          }
        } else if (m.isMeshBasicMaterial && m.toneMapped === false && m.color && Math.max(m.color.r, m.color.g, m.color.b) > 1.05) {
          lm.add(m);   // a lamp surface (core/materials.js phosphor at more than 1)
        }
      }
    });
    scaled = sc; gains = gn; lampMats = [...lm];
  }

  // save -> change -> (draw) -> restore
  const saved = [];
  let applied = false;
  const sunSaved = new THREE.Vector3();
  const pool2 = new THREE.Vector3(), pool0 = new THREE.Vector3(), pool3 = new THREE.Vector4(), pool3c = new THREE.Vector3();
  const lightSaved = { key: 0, keyCol: new THREE.Color(), fill: 0, fillCol: new THREE.Color(), bounce: 0, env: 0 };
  const skyKeys = Object.keys(NIGHT.sky);
  const skySaved = skyKeys.map(() => new THREE.Vector3());
  let sunDimSaved = 1;
  const hazeSaved = [0, 0];

  function apply(cam) {
    if (s <= 1e-4) return;
    applied = true;
    // the sky
    skyKeys.forEach((k, i) => {
      const u = atmo[k];
      if (!u) return;
      skySaved[i].copy(u.value);
      mixVec(tmpA, skySaved[i], DUSK.sky[k], NIGHT.sky[k]);
      u.value.copy(tmpA);
    });
    sunSaved.copy(atmo.uSunDir.value);
    {
      const d = sunSaved, el0 = Math.asin(Math.max(-1, Math.min(1, d.y))) / D2R;
      const el = mix(el0, 'sunElev') * D2R;
      const hl = Math.hypot(d.x, d.z) || 1;
      atmo.uSunDir.value.set(d.x / hl * Math.cos(el), Math.sin(el), d.z / hl * Math.cos(el));
    }
    sunDimSaved = atmo.uSunDim.value;
    atmo.uSunDim.value = sunDimSaved * mix(1, 'sunDim');
    hazeSaved[0] = atmo.uGroundHaze.value; hazeSaved[1] = atmo.uFog.value;
    const hz = mix(1, 'haze');
    atmo.uGroundHaze.value *= hz; atmo.uFog.value *= hz;
    for (const h of winHalos) h.position.copy(cam.position).sub(h.userData.at).setLength(4).add(h.userData.at);
    // A halo is how a window too small to see reads from far off. Through the binoculars the
    // window itself is seen, so the halo goes (from a 20 degree lens down to 6).
    winMat.opacity = winBase * Math.min(1, Math.max(0, (cam.fov - 6) / 14));
    // the custom shaders' colours
    mixVec(tint.ambient, one, DA, NA);
    mixVec(tint.direct, one, DD, ND);
    saved.length = 0;
    for (const [u, kind] of scaled) {
      saved.push(u.value.clone());
      const t = tint[kind];
      if (u.value.isColor) { u.value.r *= t.x; u.value.g *= t.y; u.value.b *= t.z; }
      else u.value.multiply(t);
    }
    const wg = mix(1, 'windows');
    for (const u of gains) { saved.push(u.value); u.value *= wg; }
    const lg = mix(1, 'lamps');
    for (const m of lampMats) { saved.push(m.color.clone()); m.color.multiplyScalar(lg); }
    // the lights the scene already has
    if (rig) {
      lightSaved.key = rig.key.intensity; lightSaved.keyCol.copy(rig.key.color);
      lightSaved.fill = rig.fill.intensity; lightSaved.fillCol.copy(rig.fill.color);
      lightSaved.bounce = rig.bounce.intensity;
      const w = k01(s);
      rig.key.intensity *= mix(1, 'key');
      rig.key.color.lerp(s <= 1 ? DUSK.keyCol : tmpC.copy(DUSK.keyCol).lerp(NIGHT.keyCol, s - 1), w);
      rig.fill.intensity *= mix(1, 'fill');
      rig.fill.color.lerp(s <= 1 ? DUSK.fillCol : tmpC.copy(DUSK.fillCol).lerp(NIGHT.fillCol, s - 1), w);
      rig.bounce.intensity *= mix(1, 'bounce');
    }
    lightSaved.env = scene.environmentIntensity;
    scene.environmentIntensity *= mix(1, 'env');
    // the terrain's pools: the skyway's soffit and the tube brighter, and the lamp over the
    // terminal (pool 3, unused by the scene)
    if (terrain && terrain.uniforms && terrain.uniforms.uPoolCol) {
      const pc = terrain.uniforms.uPoolCol.value, pp = terrain.uniforms.uPools.value;
      const pr = mix(0, 'practical');
      pool0.copy(pc[0]); pc[0].multiplyScalar(1 + 2.2 * pr);
      pool2.copy(pc[2]); pc[2].multiplyScalar(1 + 5.0 * pr);
      if (pp.length > 3) {
        pool3.copy(pp[3]); pool3c.copy(pc[3]);
        const f = heads.find((h) => h.kind === 'forecourt');
        const fx = f ? f.pos.x : -0.67, fz = f ? f.pos.z : -0.9;
        pp[3].set(fx - 0.3, 0, fz - 0.1, 3.0);   // under the head, reaching round the terminal
        pc[3].copy(srgb(LAMP)).multiplyScalar(0.24 * pr);
      }
    }
    // stars and moons sit at infinity round whatever camera is drawing
    stars.position.copy(cam.position);
    band.position.copy(cam.position);
    const px = renderer.getPixelRatio();
    starMat.uniforms.uPx.value = px;
    const h = renderer.domElement.height || 600;
    const pxPerDeg = h / cam.fov;
    // Through the binoculars Phobos is seen whole, craters and all: dimmer, as the eye adapts to
    // it, so the night glass's gain does not burn it white (a 20 degree lens down to 1).
    const moonK = Math.min(1, 0.4 + cam.fov / 20);
    for (const m of MOONS) {
      m.mesh.material.uniforms.uStrength.value = (m.base || 0) * moonK;
      const deg = Math.max(m.deg, m.minPx * px / pxPerDeg);
      m.mesh.position.copy(cam.position).addScaledVector(m.dir, 3800);
      m.mesh.quaternion.copy(cam.quaternion);
      m.mesh.scale.setScalar(Math.tan(deg * D2R) * 3800 * (m.name === 'phobos' ? 1.15 : 1));
    }
  }
  function restore() {
    if (!applied) return;
    applied = false;
    skyKeys.forEach((k, i) => { if (atmo[k]) atmo[k].value.copy(skySaved[i]); });
    atmo.uSunDir.value.copy(sunSaved);
    atmo.uSunDim.value = sunDimSaved;
    atmo.uGroundHaze.value = hazeSaved[0]; atmo.uFog.value = hazeSaved[1];
    let i = 0;
    for (const [u] of scaled) u.value.copy(saved[i++]);
    for (const u of gains) u.value = saved[i++];
    for (const m of lampMats) m.color.copy(saved[i++]);
    if (rig) {
      rig.key.intensity = lightSaved.key; rig.key.color.copy(lightSaved.keyCol);
      rig.fill.intensity = lightSaved.fill; rig.fill.color.copy(lightSaved.fillCol);
      rig.bounce.intensity = lightSaved.bounce;
    }
    scene.environmentIntensity = lightSaved.env;
    if (terrain && terrain.uniforms && terrain.uniforms.uPoolCol) {
      const pc = terrain.uniforms.uPoolCol.value, pp = terrain.uniforms.uPools.value;
      pc[0].copy(pool0); pc[2].copy(pool2);
      if (pp.length > 3) { pp[3].copy(pool3); pc[3].copy(pool3c); }
    }
  }

  const prevBefore = scene.onBeforeRender, prevAfter = scene.onAfterRender;
  scene.onBeforeRender = function (r, sc, cam, rt) {
    prevBefore.call(this, r, sc, cam, rt);
    try { apply(cam); } catch (err) { restore(); throw err; }
  };
  scene.onAfterRender = function (r, sc, cam) {
    restore();
    prevAfter.call(this, r, sc, cam);
  };

  // the tube's light sits in front of the glass, wherever the terminal has been turned
  const anchorPos = new THREE.Vector3(), anchorQ = new THREE.Quaternion(), fwd = new THREE.Vector3();
  function placeTube() {
    if (!lights || !lights.tube) return;
    const a = scene.getObjectByName('screenAnchor');
    if (!a) return;
    a.getWorldPosition(anchorPos);
    a.getWorldQuaternion(anchorQ);
    fwd.set(0, 0, 1).applyQuaternion(anchorQ);
    lights.tube.position.copy(anchorPos).addScaledVector(fwd, 0.5).add(tmpA.set(0, -0.2, 0));
  }

  {
    window.__daynight = {
      get mode() { return ['day', 'dusk', 'night'][Math.round(s)]; }, get level() { return s; }, asked,
      set(mode) { if (mode in LEVEL) { target = LEVEL[mode]; s = target; } },
      // where a moon is on the page, in CSS pixels (capture scripts only)
      screen(name) {
        const m = MOONS.find((x) => x.name === name);
        if (!m) return null;
        const p = ctx.camera.position.clone().addScaledVector(m.dir, 3800).project(ctx.camera);
        const r = renderer.domElement.getBoundingClientRect();
        return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height, z: p.z };
      },
    };
  }

  return {
    update(frame) {
      const dt = Math.min(frame.dt || 0, 0.1);
      // auto: look at the clock once a minute; a change eases over forty seconds
      if (asked === 'auto') {
        nextCheck -= frame.dt || 0;
        if (nextCheck <= 0) { nextCheck = 60; target = LEVEL[clockMode()]; }
      }
      if (s !== target) {
        if (reduced) s = target;
        else s = s < target ? Math.min(target, s + dt / 40) : Math.max(target, s - dt / 40);
      }
      group.visible = s > 1e-4;
      if (!group.visible) return;
      if (!lights) makeLights();
      if (!headsFound) findHeads();
      if (frame.t - scanAt > 1 || frame.t < scanAt) { scanAt = frame.t; scan(); placeTube(); haloLevels(); }

      const pr = mix(0, 'practical');
      const st = mix(0, 'stars'), mo = mix(0, 'moons');
      starMat.uniforms.uStrength.value = st;
      bandMat.uniforms.uStrength.value = k01(s - 1);
      stars.visible = st > 0.01;
      band.visible = s > 1.2;
      for (const m of MOONS) {
        m.base = mo * (m.name === 'deimos' ? 1.1 : 1.25);
        m.mesh.material.uniforms.uStrength.value = m.base;
        m.mesh.visible = mo > 0.02;
        if (m.mesh.visible) m.mesh.userData.poi = { title: m.title }; else delete m.mesh.userData.poi;
      }
      haloMat.opacity = 0.55 * pr;
      if (!winFound) windowHalos();
      winBase = 0.6 * mix(0, 'halos');
      winMat.opacity = winBase;
      decalMat.uniforms.uK.value = 0.2 * pr;
      if (lights) {
        lights.spot.intensity = 6 * pr;
        if (lights.tube) lights.tube.intensity = 0.35 * pr;
        if (lights.bus) lights.bus.intensity = 34 * pr;
        lights.moon.intensity = mix(0, 'moon');
        lights.sky.intensity = mix(0, 'skyglow');
      }
    },
    dispose() {
      scene.onBeforeRender = prevBefore;
      scene.onAfterRender = prevAfter;
      restore();
      scene.remove(group);
      for (const d of decals) d.geometry.dispose();
      disposables.forEach((x) => x.dispose());
      if (window.__daynight) delete window.__daynight;
    },
  };
}
