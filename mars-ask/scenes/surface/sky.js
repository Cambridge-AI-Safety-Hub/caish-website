// The dusk sky and the shared atmosphere. Owner: SURFACE.
//
// A dusty apricot horizon, hottest under the sun, rising through a pale greyed band into the
// Bureau's teal and a deep teal overhead. The sun is small and pale, low on the axis, and round
// it the sky goes BLUE: Martian dust is just the size to scatter blue light forward, so on Mars
// the sunset is blue in a butterscotch sky. The blue ring lies above the horizon only; the
// horizon under the sun keeps its apricot. Every
// surface material fogs towards the same skyColor() through two layers of haze: a thin
// distance haze, and a dense ground haze that lies in the low ground and thins with height, so
// the buildings stand up out of it in layers (the skyway clear, the Camera half veiled, the
// far pylons only their tops).
// The ground haze is not uniform: it is dust lifted by the wind, so it lies in long banks that
// drift downwind across the far plain (a building may clear and veil again while you read).
// Colours are display sRGB and the shaders are not tone mapped. Values above 1 (the sun) bloom.
//
// uTime and uWindDir are shared too: moving sand (sand.js), the dust devils (atmosphere.js) and
// the haze all read the same wind. It blows off the skyline towards the visitor, a little to
// their left, roughly along the low sun's light, so ripple lee faces turn away from the sun and
// fall into shadow, the tails behind things point at the visitor, and the devils beside the
// Camera wander away from it.

import * as THREE from 'three';

export function srgb(hex, k = 1) {
  return new THREE.Vector3(((hex >> 16) & 255) / 255 * k, ((hex >> 8) & 255) / 255 * k, (hex & 255) / 255 * k);
}

// The ground's palette, chosen by the address (for comparison): ?ground=a | b | c.
//   a  today's look: red-orange rust sand, apricot horizon (the default for now)
//   b  butterscotch and ochre dust, grey-brown basalt stones: less saturated and a little
//      lighter, so the mustard, tangerine and teal objects are the colour in the frame;
//      shadows a touch cooler
//   c  a paler tan "lander photograph" ground under a slightly pinker butterscotch sky, the
//      most restrained of the three
// Every value is display sRGB hex. The blue lens round the sun is the same in all three.
export const GROUND_NAME = (() => {
  try { const v = (new URLSearchParams(location.search).get('ground') || '').toLowerCase(); return v === 'a' || v === 'c' ? v : 'b'; } catch { return 'b'; }   // b (butterscotch) chosen by Justin, 9 Dec 2026
})();
const LOOKS = {
  a: null, // filled from the palette below
  // (second pass: the first came out bleached; the grade boosts only the oranges, so a less
  // orange ground needs to be deeper and warmer than it looks in a swatch)
  b: {
    low: 0x684c3a, mid: 0x9a6c45, crest: 0xc19a6a, dark: 0x3c302c, rim: 0xe8c89a,
    rockDark: 0x37302b, rockLit: 0x6a5b4f, stoneCol: 0x463e38, stoneLit: 0x7a6858,
    horizon: 0xd2a878, horizonAnti: 0xae8468, sunGlow: 0xf3dcb4, mid2: 0xaeac98, haze: 0xc9a27a,
    upper: null, zenith: null, grain: 0xcda57a, grainShade: 0x6e5440, wearDust: 0xbb9468, drift: 0xc19a6a,
  },
  c: {
    low: 0x7a604e, mid: 0xa88566, crest: 0xceac86, dark: 0x463a36, rim: 0xefd6b2,
    rockDark: 0x3a3431, rockLit: 0x766658, stoneCol: 0x4c4440, stoneLit: 0x86766a,
    horizon: 0xd6b090, horizonAnti: 0xb88e7c, sunGlow: 0xf2dcc6, mid2: 0xb3a597, haze: 0xd0ab8e,
    upper: 0x66837f, zenith: 0x34504e, grain: 0xd8b894, grainShade: 0x7c6352, wearDust: 0xc6a27e, drift: 0xceac86,
  },
};
export function groundLook(palette) {
  if (GROUND_NAME !== 'a') return LOOKS[GROUND_NAME];
  return {
    low: palette.rustShade, mid: palette.rust, crest: palette.dust, dark: 0x52281a, rim: 0xf2c48a,
    rockDark: 0x3b2720, rockLit: palette.ground, stoneCol: null, stoneLit: null,
    horizon: palette.dust, horizonAnti: 0xb0704a, sunGlow: 0xf6d6a2, mid2: 0xa9ad93, haze: palette.dust,
    upper: null, zenith: null, grain: 0xe2b07c, grainShade: 0x8a4a2c, wearDust: palette.dust, drift: null,
  };
}

// One uniforms object shared by every surface material (the same JS objects, so one write
// updates them all).
export function createAtmosphere(palette) {
  const G = groundLook(palette);
  return {
    uSunDir: { value: new THREE.Vector3(0, 0.15, -1).normalize() },  // the sun as seen
    uKeyDir: { value: new THREE.Vector3(-0.37, 0.14, -0.92).normalize() }, // the light that models the forms
    uHorizon: { value: srgb(G.horizon) },
    uHorizonAnti: { value: srgb(G.horizonAnti) }, // away from the sun the horizon goes rose-rust
    uSunGlow: { value: srgb(G.sunGlow) },         // round the sun: hot phosphor, paled by dust
    uMid: { value: srgb(G.mid2) },                // the greyed band between apricot and teal
    uUpper: { value: srgb(G.upper ?? palette.teal) },
    uZenith: { value: srgb(G.zenith ?? palette.tealDeep) },
    uSunCol: { value: srgb(0xf6f7ff, 3.2) },      // the disc: a pale cold white, hot enough to halate
    uHazeCol: { value: srgb(G.haze) },
    uDust: { value: 0 },                          // 0..1, entry dust at the start of touchdown
    uFog: { value: 0.0009 },                      // exp2 density of the distance haze
    uGroundHaze: { value: 0.0018 },               // density of the ground haze at y = 0
    uHazeHeight: { value: 11.0 },                 // metres over which the ground haze halves (about)
    uAureole: { value: srgb(0x86a7c0) },          // the Martian blue round the sun
    uTime: { value: 0 },                          // seconds, frozen under reduced motion (sand.js writes it)
    uWindDir: { value: new THREE.Vector2(-0.45, 0.893) }, // where the wind blows TO, on the ground plane (x, z)
    uHazeBanks: { value: 1 },                     // 0..1: how much the haze lies in moving banks
    // the air's variants (atmosphere.js, ?air=): ice cirrus, a passing dust front
    uCirrus: { value: 0 },                        // 0..1: high water-ice cloud (air=c)
    uFront: { value: 0 },                         // 0..1: a dust front standing over the plain (air=b)
    uSunDim: { value: 1 },                        // 1 the low sun as it is, less when dust hides it
  };
}

export const SKY_GLSL = /* glsl */ `
uniform vec3 uSunDir, uKeyDir, uHorizon, uHorizonAnti, uSunGlow, uMid, uUpper, uZenith, uSunCol, uHazeCol;
uniform float uDust, uFog, uGroundHaze, uHazeHeight, uTime, uHazeBanks, uCirrus, uFront, uSunDim;
uniform vec3 uAureole;
uniform vec2 uWindDir;
float skyHash(vec2 p) { p = fract(p * vec2(234.34, 435.345)); p += dot(p, p + 34.23); return fract(p.x * p.y); }
float skyNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(skyHash(i), skyHash(i + vec2(1.0, 0.0)), u.x), mix(skyHash(i + vec2(0.0, 1.0)), skyHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
vec3 skyColor(vec3 d, float disc) {
  float e = clamp(d.y, 0.0, 1.0);
  vec3 sh = normalize(vec3(uSunDir.x, 0.0, uSunDir.z));
  vec3 dh = normalize(vec3(d.x, 0.0, d.z) + vec3(1e-5));
  float side = dot(dh, sh) * 0.5 + 0.5;
  float a = acos(clamp(dot(d, uSunDir), -1.0, 1.0));
  vec3 hor = mix(uHorizonAnti, uHorizon, smoothstep(0.15, 0.85, side));
  // the horizon burns paler and brighter under the sun
  hor = mix(hor, uSunGlow, exp(-a * a / (2.0 * 0.32 * 0.32)) * 0.75);
  vec3 col = mix(hor, uMid, smoothstep(0.015, 0.20, e));
  col = mix(col, uUpper, smoothstep(0.12, 0.48, e));
  col = mix(col, uZenith, smoothstep(0.42, 1.0, e));
  // The Martian aureole: a cool blue lens of forward-scattered light round the sun, some 12
  // degrees across, whitest at the disc. Lifted off the horizon (the long low path reddens it), so
  // the apricot under the sun and the skyline's haze keep their warmth.
  float lift = smoothstep(0.004, 0.07, e);
  float lens = exp(-a * a / (2.0 * 0.12 * 0.12));
  col = mix(col, uAureole * (0.95 + 0.3 * exp(-a / 0.05)), lens * 0.85 * lift * uSunDim);
  // a thin ring where the blue meets the butterscotch: the sky warms just outside the lens
  col += (uSunGlow - uAureole) * 0.08 * exp(-pow((a - 0.25) / 0.06, 2.0)) * lift * uSunDim;
  // Twilight ice cirrus (air=c): thin strands of water-ice cloud very high up, drifting on the
  // wind aloft, pale and cold, and pearly near the sun (Martian twilight clouds are iridescent).
  if (uCirrus > 0.0 && d.y > 0.0) {
    vec2 cp = d.xz / (d.y + 0.05);
    vec2 wa = vec2(0.93, 0.37);
    vec2 cq = vec2(dot(cp, wa), dot(cp, vec2(-wa.y, wa.x))) * 1.6;
    cq.x -= uTime * 0.006;
    float warpC = skyNoise(cq * 0.7 + 4.0);
    cq.y += warpC * 0.8;
    float n = skyNoise(vec2(cq.x * 0.9, cq.y * 5.5)) * 0.5 + skyNoise(vec2(cq.x * 2.3, cq.y * 14.0) + 3.0) * 0.32
            + skyNoise(vec2(cq.x * 6.0, cq.y * 37.0) + 7.0) * 0.18;
    float body = smoothstep(0.35, 0.72, skyNoise(cq * 0.32 + 9.0));
    float strands = smoothstep(0.5, 0.78, n) * body;
    float horizonFade = smoothstep(0.035, 0.16, e) * (1.0 - smoothstep(0.75, 1.0, e) * 0.5);
    float litC = 0.55 + 0.75 * exp(-a / 0.45);
    vec3 pearl = 0.5 + 0.5 * cos(6.2831 * (vec3(0.0, 0.33, 0.67) + a * 2.6 + n * 1.3));
    vec3 cc = mix(vec3(0.83, 0.88, 0.94), pearl * vec3(1.0, 0.96, 1.04), 0.4 * exp(-a / 0.35));
    col = mix(col, cc * litC, strands * horizonFade * uCirrus * 0.7);
  }
  // the disc's own glow: tight, white going blue
  col += mix(uSunGlow, vec3(0.78, 0.89, 1.0), 0.5 + 0.45 * lift) * (exp(-a / 0.018) * 0.55 + exp(-a / 0.06) * 0.08) * uSunDim;
  col = mix(col, uSunCol, disc * (1.0 - smoothstep(0.0050, 0.0064, a)) * uSunDim);
  // A dust front over the plain (air=b): the low sky browns and the blue goes out of it.
  col = mix(col, uHazeCol * vec3(0.78, 0.6, 0.46), uFront * 0.55 * (1.0 - smoothstep(0.0, 0.45, e)));
  return mix(col, uHazeCol, uDust);
}
// What a surface at world position p fades to, seen from the camera: the distance haze, then
// the ground haze integrated along the ray (exponential in height, so it is thick in the low
// ground and thin over the tops).
float hazeAmount(vec3 p) {
  vec3 v = p - cameraPosition;
  float dist = length(v);
  float f1 = 1.0 - exp(-pow(dist * uFog, 2.0));
  float y0 = max(cameraPosition.y, 0.0), y1 = max(p.y, 0.0), H = uHazeHeight;
  float e0 = exp(-y0 / H), e1 = exp(-y1 / H);
  float dy = y1 - y0;
  float avg = abs(dy) > 0.05 ? H * (e0 - e1) / dy : e0;
  // The ground haze is lifted dust: it lies in long banks, drifting downwind. Faded in from 60 m
  // so nothing near the visitor flickers.
  vec2 wq = vec2(dot(p.xz, uWindDir), dot(p.xz, vec2(-uWindDir.y, uWindDir.x)));
  float bank = skyNoise(vec2(wq.x - uTime * 7.0, wq.y * 0.35) / 160.0) * 0.65 + skyNoise(wq / 55.0 + vec2(-uTime * 0.12, 3.1)) * 0.35;
  float od = uGroundHaze * dist * avg * (1.0 + uHazeBanks * (bank - 0.5) * 0.9 * smoothstep(60.0, 220.0, dist)) * (1.0 + 2.2 * uFront);
  float f = 1.0 - (1.0 - f1) * exp(-od);
  f = max(f, uDust * (1.0 - exp(-dist * 0.06)));
  return clamp(f, 0.0, 1.0);
}
vec3 applyFog(vec3 col, vec3 p) {
  vec3 d = normalize(p - cameraPosition);
  return mix(col, skyColor(normalize(vec3(d.x, 0.012, d.z)), 0.0), hazeAmount(p));
}
`;

export function createSky(atmo) {
  const mat = new THREE.ShaderMaterial({
    uniforms: atmo,
    side: THREE.BackSide,
    depthWrite: false,
    toneMapped: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      ${SKY_GLSL}
      void main() { gl_FragColor = vec4(skyColor(normalize(vDir), 1.0), 1.0); }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(4500, 48, 24), mat);
  mesh.name = 'sky';
  mesh.frustumCulled = false;
  mesh.renderOrder = 10; // drawn after the ground and buildings, so hidden sky is never shaded
  return mesh;
}

// Puts a material from core/materials.js (concrete) into this sky's haze: its fog is replaced
// by applyFog(), so a building melts into the horizon colour of its own direction. The world
// position comes from the Bureau patch's vBWorld varying.
export function hazed(material, atmo) {
  const inner = material.onBeforeCompile;
  const key = material.customProgramCacheKey ? material.customProgramCacheKey() : 'std';
  material.fog = false;
  material.customProgramCacheKey = () => key + ':surface-haze';
  material.onBeforeCompile = (shader, renderer) => {
    inner.call(material, shader, renderer);
    Object.assign(shader.uniforms, atmo);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + SKY_GLSL)
      .replace('#include <dithering_fragment>', 'gl_FragColor.rgb = applyFog(gl_FragColor.rgb, vBWorld);\n#include <dithering_fragment>');
  };
  return material;
}
