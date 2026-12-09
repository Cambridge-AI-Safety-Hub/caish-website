// Mars from space, ray-traced in one full-screen pass. Owner: SPACE.
// The planet is not a mesh: a full-screen quad intersects each pixel's ray with a unit sphere,
// so the limb is perfect at every distance (from a 3-pixel point to 20 km up) and the precision
// stays good with the camera hundreds of radii away. The planet frame shares the scene's axes:
// the scene gives the camera position in planet radii (uCam) every frame.
//
// The planet is painted, not photographed, in the Bureau's palette, but it is a whole planet:
// dark maria and bright dusty uplands with ragged, wind-blown edges, three great impact basins,
// crater fields at four scales (fading out below the pixel), a dust storm veiling one limb, a
// cream polar cap. The British Isles are one bright upland among many, in the same colour,
// texture and relief as the others, with nothing around them that points at them: a viewer
// finds them on their own. Their strength is chosen by ?isles=a (subtlest), b (default) or c
// (clearest; still no halo). The terminator warms to tangerine before the night side falls to walnut (never to
// black). The air is a thin teal line on the limb over an apricot haze, brightest on the day side.
// Behind the planet, the same pass draws the faint band of the galaxy (the stars are in fx.js).
//
// THE PLANET IS THE GROUND THE VISITOR LANDS ON. Its colours are read from the surface's own
// table (scenes/surface/sky.js, groundLook(), chosen by ?ground=a|b|c), never set here:
//   plains        the ground's mid tone (mid)      maria   its stones, lit to shaded (rockLit, stoneCol)
//   plains shade  the ground's low tone (low)      uplands, dust storm  its crests (crest)
//   limb haze     the surface's haze (haze)        night side, polar cap, terminator, teal: as before
// So with ground b (the default) Mars from space is a butterscotch-ochre globe with darker
// grey-brown maria, as in approach photographs, and with ground a it is the old rust planet.

import * as THREE from 'three';
import { groundLook } from '../surface/sky.js';

const vertexShader = /* glsl */ `
varying vec3 vDir;
void main() {
  // A ray per pixel, in world (= planet frame) axes.
  vec3 v = vec3(position.x / projectionMatrix[0][0], position.y / projectionMatrix[1][1], -1.0);
  vDir = transpose(mat3(viewMatrix)) * v;
  gl_Position = vec4(position.xy, 0.99999, 1.0); // at the far plane: anything nearer covers it
}`;

const fragmentShader = /* glsl */ `
varying vec3 vDir;
uniform vec3 uCam, uSun, uN, uE, uNo, uPole;
uniform float uK;          // radians of planet arc per local degree of the map
uniform vec3 uBox;         // mask box: centre x, centre y, side (local degrees)
uniform vec3 uSeed;        // where in the noise the regional albedo is taken from (the map's layout)
uniform vec3 uIsle;        // the isles: x albedo towards upland, y relief, z coast crispness
uniform sampler2D uMask;
uniform float uPix;        // radians per pixel
uniform float uHalo, uWarm, uOct, uBandOn, uShow;
uniform vec3 uRust, uRustShade, uDust, uWalnut, uCream, uTangerine, uTeal, uHaze, uPoint, uBandN, uBandCol, uMaria, uMariaDark;
uniform vec4 uCraters[4];

uint pcg(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v.x ^ v.y ^ v.z;
}
float h3(vec3 c) { return float(pcg(uvec3(ivec3(c))) & 0xffffffu) / 16777215.0; }
float vnoise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
// Large-scale albedo: smooth, cheap, four octaves.
float lowfbm(vec3 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.07 + 13.1; a *= 0.5; }
  return s / 0.9375;
}
// Relief at every scale down to the pixel, faded out below the pixel footprint fw (radii).
float detail(vec3 p, float fw) {
  float h = 0.0, f = 24.0, a = 0.05 / 24.0;
  for (int i = 0; i < 12; i++) {
    if (float(i) >= uOct) break;
    float w = 1.0 - smoothstep(0.25, 0.6, f * fw);
    if (w <= 0.0) break;
    h += w * a * (vnoise(p * f) - 0.5);
    f *= 2.03; a *= 0.5;
  }
  return h;
}

vec3 bump(vec3 N, vec3 pos, float h) {
  vec3 dpx = dFdx(pos), dpy = dFdy(pos);
  float dhx = dFdx(h), dhy = dFdy(h);
  vec3 r1 = cross(dpy, N), r2 = cross(N, dpx);
  float det = dot(dpx, r1);
  if (abs(det) < 1e-30) return N;
  vec3 g = sign(det) * (dhx * r1 + dhy * r2);
  return normalize(abs(det) * N - g);
}

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

// A field of craters on a latitude-longitude grid of n cells per half-turn: at most one crater
// per cell (with probability dens), each wholly inside its cell's 3x3 neighbourhood, so nine
// lookups find every crater that can touch p. Adds to the height h (radii) and albedo factor a.
// Fades out when the craters are smaller than a few pixels (fw = pixel footprint, radii).
void craters(vec3 p, float n, float dens, float fw, inout float h, inout float a) {
  float cs = 3.14159265 / n;
  float lat = asin(clamp(p.y, -1.0, 1.0)), lon = atan(p.z, p.x);
  float pxs = fw / cs;
  if (pxs > 0.35) return;
  float fade = 1.0 - smoothstep(0.06, 0.35, pxs);
  vec2 gi = floor(vec2(lon, lat) / cs);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 c = gi + vec2(i, j);
    vec3 hc = vec3(mod(c.x, 2.0 * n), c.y, n * 7.0);
    if (h3(hc + 31.0) > dens) continue;
    float r = 0.12 + 0.34 * pow(h3(hc + 5.0), 2.2);
    vec2 o = (c + 0.5 + (vec2(h3(hc + 11.0), h3(hc + 17.0)) - 0.5) * (1.0 - 2.0 * r)) * cs;
    if (abs(o.y) > 1.2) continue;
    vec3 cc = vec3(cos(o.y) * cos(o.x), sin(o.y), cos(o.y) * sin(o.x));
    float rr = r * cs * cos(o.y);
    float d = length(p - cc) / rr;
    if (d > 2.2) continue;
    float age = h3(hc + 23.0);                       // old craters are shallow and soft
    float bowl = d < 1.0 ? (d * d - 1.0) : 0.0;
    float rim = exp(-pow((d - 1.0) / 0.16, 2.0)) * 0.35;
    float ejecta = exp(-pow((d - 1.0) / 0.55, 2.0));
    h += fade * (bowl * 0.55 + rim) * rr * mix(0.2, 0.06, age);
    a += fade * (ejecta * 0.07 * (1.0 - age) - (d < 0.85 ? 0.06 * (1.0 - age) : 0.0) + (d < 0.5 ? 0.05 * age : 0.0));
  }
}

vec3 surface(vec3 p, vec3 V, float fw) {
  // Map position on the patch around the landing normal.
  float cn = dot(p, uN);
  vec2 loc = vec2(atan(dot(p, uE), cn), atan(dot(p, uNo), cn)) / uK;
  vec2 uv = vec2((loc.x - uBox.x) / uBox.z + 0.5, 0.5 - (loc.y - uBox.y) / uBox.z);
  float inBox = step(0.25, cn) * step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
  // Near the ground the 1024-pixel mask would show its straight edges: warp the lookup with
  // noise a few texels wide, and break the coastline with fine noise, so the coast stays ragged
  // at every distance the dive reaches.
  vec2 warp = vec2(vnoise(p * 420.0), vnoise(p * 420.0 + 17.0)) - 0.5;
  warp += 0.45 * (vec2(vnoise(p * 1700.0 + 3.0), vnoise(p * 1700.0 + 29.0)) - 0.5);
  uv += warp * 0.0045;
  vec4 mm = texture(uMask, uv) * inBox;
  vec3 m = mm.rgb;
  float river = mm.a;
  float ragged = (vnoise(p * 2600.0) - 0.5) * 0.35 + (vnoise(p * 9000.0) - 0.5) * 0.15;

  float n1 = lowfbm(p * 2.3);
  float n2 = lowfbm(p * 9.0 + 4.0);
  float n3 = lowfbm(p * 40.0 + 9.0);

  // The regional albedo of Mars: dark maria and bright dusty uplands, their edges warped and
  // torn by the wind, on a rust plain. Everywhere the same, around the isles too.
  vec3 ps = p + uSeed;
  vec3 wq = ps + 0.32 * (vec3(lowfbm(ps * 2.1), lowfbm(ps * 2.1 + 5.0), lowfbm(ps * 2.1 + 9.0)) - 0.5);
  float maria = smoothstep(0.54, 0.66, lowfbm(wq * 1.45 + 7.0)) * (0.75 + 0.25 * n2);
  float upland = smoothstep(0.5, 0.64, lowfbm(wq * 1.25 + 2.0)) * (1.0 - 0.7 * maria);
  vec3 crust = uRust * (0.84 + 0.28 * n1) * mix(vec3(1.0), vec3(1.04, 0.97, 0.93), n2);
  vec3 uplandCol = uDust * (0.88 + 0.16 * n2) * (0.95 + 0.1 * (n3 - 0.5));
  crust = mix(crust, uplandCol, upland * 0.72);
  crust = mix(crust, mix(uMaria, uMariaDark, 0.4 + 0.25 * n3), maria * 0.7);
  // mottling: smaller dark and light patches, and wind streaks (light tails, long and thin)
  crust *= 0.9 + 0.2 * lowfbm(wq * 6.0 + 3.0);
  float streak = vnoise(vec3(dot(p, uE) * 9.0, dot(p, uNo) * 55.0, dot(p, uN) * 9.0) + 40.0);
  crust *= 1.0 + 0.06 * (streak - 0.5) * (1.0 - maria);

  // The isles: an upland like the others (same colour, texture and relief), at a strength the
  // page chooses. The coastline is as soft or as crisp as uIsle.z says.
  float rag = ragged * (1.0 - smoothstep(0.0003, 0.003, fw));
  float hardCoast = smoothstep(0.3, 0.7, m.r * 0.65 + m.g * 0.35 + rag);
  float softCoast = smoothstep(0.15, 0.85, m.g * 0.7 + m.b * 0.3 + rag * 0.5);
  float land = mix(softCoast, hardCoast, uIsle.z);
  vec3 alb = mix(crust, mix(uplandCol, uDust * 1.04, 0.3) * (0.97 + 0.06 * n3), land * uIsle.x);
  // The Thames valley: darker, damper-looking ground along the river, a little below the land.
  alb = mix(alb, uRustShade, 0.4 * river * land * uIsle.x);
  // Fine albedo variation that only shows close up: fields of dust and darker rock.
  float near = 1.0 - smoothstep(0.0004, 0.004, fw);
  alb *= 1.0 + near * 0.22 * (lowfbm(p * 700.0) - 0.5) + near * 0.12 * (vnoise(p * 3200.0) - 0.5);

  // The north polar cap: cream, with a ragged edge and a thin dark fringe.
  float lat = dot(p, uPole) + (lowfbm(p * 6.0) - 0.5) * 0.05;
  float cap = smoothstep(0.978, 0.992, lat) * (0.6 + 0.4 * lowfbm(p * 40.0));
  alb = mix(alb * (1.0 - 0.22 * smoothstep(0.96, 0.982, lat)), uCream * 0.72, cap);

  // Height in planet radii: uplands and the isles stand up a little, maria lie low; the great
  // basins and the crater fields; then fine relief down to the pixel.
  float h = upland * 0.002 - maria * 0.0015 + (m.b * 0.004 + m.g * 0.0012) * uIsle.y - river * 0.0006 * uIsle.y;
  float crater = 0.0;
  for (int i = 0; i < 4; i++) {
    vec4 c = uCraters[i];
    float d = length(p - c.xyz) / c.w;
    if (d < 2.2) {
      float bowl = d < 1.0 ? (d * d - 1.0) : 0.0;
      float rim = exp(-pow((d - 1.0) / 0.16, 2.0)) * 0.35;
      float ejecta = exp(-pow((d - 1.0) / 0.55, 2.0));
      h += (bowl * 0.55 + rim) * c.w * 0.1;
      // great basins have bright, dust-filled floors (like Hellas)
      crater += ejecta * 0.06 + (d < 0.85 ? 0.1 * smoothstep(0.85, 0.4, d) : 0.0);
    }
  }
  craters(p, 14.0, 0.28, fw, h, crater);
  craters(p, 38.0, 0.42, fw, h, crater);
  craters(p, 100.0, 0.5, fw, h, crater);
  craters(p, 260.0, 0.5, fw, h, crater);
  alb *= 1.0 + crater;
  // A regional dust storm on the far side of the disc: a bright veil that flattens what is under it.
  float storm = smoothstep(0.58, 0.8, lowfbm(wq * 2.4 + 21.0)) * smoothstep(0.1, -0.5, dot(p, uN));
  storm *= 0.7 + 0.3 * vnoise(vec3(dot(p, uE) * 30.0, dot(p, uNo) * 8.0, 1.0));
  alb = mix(alb, uDust * 1.08, storm * 0.75);
  h += detail(p, fw);

  vec3 N = bump(p, p, h);
  float mu = dot(p, uSun);
  float day = smoothstep(-0.06, 0.12, mu);    // a soft terminator: Mars has an atmosphere
  float ndl = max(dot(N, uSun), 0.0);
  // Mars is flat-lit near full phase: soften Lambert a little (a gentle Minnaert).
  float lit = pow(ndl, 0.75) * day;
  // The terminator warms: low sun through dusty air reddens the light towards tangerine.
  float dusk = (1.0 - smoothstep(0.0, 0.34, mu)) * smoothstep(-0.06, 0.04, mu);
  vec3 sunCol = mix(vec3(1.0, 0.97, 0.9), uTangerine / max(luma(uTangerine), 1e-3) * 0.55, dusk * 0.8);
  // The night side falls to walnut, not to black: a trace of skylight keeps the disc round.
  vec3 night = uWalnut * 0.55 * (0.7 + 0.3 * n1);
  return alb * 1.12 * lit * sunCol + night * (1.0 - day);
}

void main() {
  vec3 d = normalize(vDir);
  vec3 o = uCam;
  float dist = length(o);
  float tc = -dot(o, d);
  vec3 pc = o + tc * d;            // closest approach of the ray to the centre (stable when far)
  float rc = length(pc);
  float pixR = uPix * max(tc, 1e-5);

  // The warm point: while the disc is a few pixels across, a soft core makes Mars the brightest star.
  float rho = asin(min(1.0, 1.0 / dist));
  float ang = acos(clamp(dot(d, -o / dist), -1.0, 1.0));
  float rhoPx = rho / uPix;
  float halo = uHalo * exp(-pow(max(ang - rho, 0.0) / (uPix * 2.0), 2.0)) * (1.0 - smoothstep(3.0, 16.0, rhoPx));
  vec3 point = uPoint * halo * 1.7;
  vec3 add = uPoint * uHalo * 0.16 * exp(-max(ang - rho, 0.0) / (uPix * 8.0)) * (1.0 - smoothstep(3.0, 30.0, rhoPx));

  // The galaxy: a faint band of dust-coloured light, mottled, behind everything.
  float bl = dot(d, uBandN);
  float band = exp(-bl * bl / 0.007) * (0.35 + 0.65 * lowfbm(d * 5.0)) + exp(-bl * bl / 0.0012) * 0.5 * lowfbm(d * 13.0 + 5.0);
  add += uBandCol * band * uBandOn;

  // The air beyond the limb (rays that miss): an apricot haze hugging the ground, under a thin
  // line of teal. Lit on the day side, a faint rim all the way round.
  float hgt = rc - 1.0;
  float Hs = max(0.006, pixR * 0.9);
  vec3 sunDir = pc / max(rc, 1e-6);
  float limbLit = 0.12 + 0.88 * smoothstep(-0.3, 0.35, dot(sunDir, uSun));
  float lowAir = exp(-max(hgt, 0.0) / (Hs * 0.6));
  float highAir = exp(-pow(max(hgt - Hs * 1.1, 0.0) / (Hs * 1.4), 1.3)) * smoothstep(-0.2, 0.6, hgt / Hs);
  vec3 airCol = uHaze * lowAir * 0.55 + uTeal * highAir * 0.9;
  // (only once the disc is big enough to have a limb: before that the warm point stands for it)
  float outer = tc > 0.0 && hgt > 0.0 ? smoothstep(10.0, 40.0, rhoPx) : 0.0;
  add += airCol * limbLit * outer;

  vec3 col = vec3(0.0);
  float cover = 0.0;
  if (tc > 0.0 && rc < 1.0 + pixR) {
    float hh = sqrt(max(0.0, 1.0 - rc * rc));
    float th = tc - hh;
    vec3 p = normalize(o + th * d);
    float fw = pixR / max(dot(p, -d), 0.15);
    col = surface(p, -d, fw);
    // Aerial haze: the path through a thin shell of air (radius 1.04), apricot near the ground,
    // teal where the path grazes the limb.
    float sh = sqrt(max(0.0, 1.0816 - rc * rc));
    float tIn = max(tc - sh, 0.0);
    float path = max(th - tIn, 0.0);
    float air = 1.0 - exp(-path * 3.0);
    float l = smoothstep(-0.06, 0.35, dot(p, uSun));
    float graze = smoothstep(0.08, 0.3, path);
    vec3 hazeCol = mix(uHaze * 0.7, uTeal * 1.1 + uHaze * 0.25, graze);
    col = mix(col, hazeCol * l, air * 0.85);
    cover = clamp((1.0 - rc) / max(pixR, 1e-7) * 0.5 + 0.5, 0.0, 1.0);
  }
  col = mix(col, uHaze, uWarm);
  add *= 1.0 - uWarm * 0.5;
  // Premultiplied: the disc covers the stars, the glow adds over them.
  gl_FragColor = vec4(col * cover + add * (1.0 - cover) + point, cover) * uShow;
  #include <colorspace_fragment>
}`;

export function createPlanet({ palette, mask, landing, quality, bandNormal }) {
  const { n, east, north } = landing;
  // Three great basins and one large crater, placed by hand where the approach sees them (none
  // on the isles: the crater fields in the shader fall on them as on everything else).
  const K = mask.k;
  const at = (lx, ly) => n.clone().addScaledVector(east, Math.tan(lx * K)).addScaledVector(north, Math.tan(ly * K)).normalize();
  const craters = [[-31, -17, 0.26], [27, 9, 0.17], [-18, 24, 0.12], [14, -21, 0.07]]
    .map(([lx, ly, r]) => { const v = at(lx, ly); return new THREE.Vector4(v.x, v.y, v.z, r); });
  // The isles' strength (?isles=a, b or c): albedo towards upland, relief, coast crispness.
  const ISLES = { a: [0.2, 0.2, 0.0], b: [0.42, 0.55, 0.35], c: [0.9, 1.0, 1.0] };
  const pick = new URLSearchParams(globalThis.location ? location.search : '').get('isles');
  const isle = ISLES[pick] || ISLES.b;
  const ps = Number(new URLSearchParams(globalThis.location ? location.search : '').get('pseed'));
  // The map's layout: layout 6 of a search over nine puts the isles on the edge of a bright
  // upland complex, among maria and crater fields, with nothing isolating them. ?pseed=N (0 to 8)
  // shows another layout, for comparison.
  const seedN = ps >= 0 && new URLSearchParams(globalThis.location ? location.search : '').has('pseed') ? ps : 6;
  const SEED = [seedN * 1.7, seedN * 2.3, seedN * 0.9];

  const c = (hex) => new THREE.Color(hex);
  // the ground the visitor lands on (see the head of this file)
  const G = groundLook(palette);
  const uniforms = {
    uCam: { value: new THREE.Vector3(0, 0, 400) },
    uSun: { value: landing.sun.clone() },
    uN: { value: n.clone() }, uE: { value: east.clone() }, uNo: { value: north.clone() },
    uPole: { value: new THREE.Vector3(0, 1, 0) },
    uK: { value: K },
    uBox: { value: new THREE.Vector3(...mask.box) },
    uIsle: { value: new THREE.Vector3(...isle) },
    uSeed: { value: new THREE.Vector3(...SEED) },
    uMask: { value: mask.texture },
    uPix: { value: 0.001 },
    uHalo: { value: 0 },
    uWarm: { value: 0 },
    uBandOn: { value: 0 },
    uShow: { value: 0 },
    uOct: { value: quality.name === 'low' ? 9 : 11 },
    uRust: { value: c(G.mid) },
    uRustShade: { value: c(G.low) },
    uDust: { value: c(G.crest) },
    uMaria: { value: c(G.rockLit ?? palette.rustShade) },
    uMariaDark: { value: c(G.stoneCol ?? palette.walnut) },
    uWalnut: { value: c(palette.walnut) },
    uCream: { value: c(palette.cream) },
    uTangerine: { value: c(palette.tangerine) },
    // the limb's teal is lifted well above the swatch: a thin line has to glow to be seen
    uTeal: { value: c(palette.teal).multiplyScalar(2.6) },
    uHaze: { value: c(G.haze) },
    uPoint: { value: c(palette.phosphorHot) },
    uBandN: { value: (bandNormal || new THREE.Vector3(0, 0, 1)).clone() },
    uBandCol: { value: c(palette.dust).multiplyScalar(0.014) },
    uCraters: { value: craters },
  };
  const material = new THREE.ShaderMaterial({
    uniforms, vertexShader, fragmentShader,
    transparent: true, depthWrite: false, depthTest: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -2;
  return {
    mesh, uniforms,
    setQuality(q) { uniforms.uOct.value = q.name === 'low' ? 9 : 11; },
    dispose() { mesh.geometry.dispose(); material.dispose(); },
  };
}

function mulberry(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
