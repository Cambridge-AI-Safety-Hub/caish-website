// The final screen pass: the film's grade. Owner: look lead. See art-direction.md "The grade".
//
// Every frame of every scene is drawn into one offscreen buffer and then put on screen through
// this pass, which adds, in order: the entry dust (the old haze overlay), a warm halation
// around bright sources (high tier), a gentle gate weave, the grade (highlight shoulder, low
// saturation except in the oranges, walnut shadows and cream highlights, blacks lifted towards
// walnut), a vignette and fine animated grain.
//
// How colour flows, which is the one thing to know:
// The offscreen buffer is flagged so that three.js treats it exactly like the screen. Materials
// are tone mapped (ACES filmic) and converted to sRGB as they draw, and `toneMapped: false`
// still means "this colour lands as given". So a scene looks the same through the pass as it
// would without it, then the pass grades that picture. Values above 1 survive (half float), so
// an emissive with `toneMapped: false` and a colour brighter than 1 is what blooms hardest.
// The grade changes every colour a little. To make something land on screen at an exact colour
// (the CRT in its ready state must equal the DOM panel), feed it `look.ungrade(hex)`.

import * as THREE from 'three';
import { palette } from './palette.js';

const BLOOM_LEVELS = 5;

// ---- the grade, shared by the shader and the CPU mirror used by ungrade() ----
// Constants in display sRGB, 0..1.
const toUnit = (hex) => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const tintOf = (hex) => { const c = toUnit(hex); const l = lum(c); return c.map((v) => v / l); };

export const GRADE = {
  lift: toUnit(palette.walnut).map((v) => v * 0.32), // black lands at #130b07, a walnut black
  shadowTint: tintOf(palette.walnut),                // shadows lean walnut
  highTint: tintOf(palette.cream),                   // highlights lean cream
  split: 0.24,      // how far the shadows and highlights lean
  sat: 0.8,         // saturation of everything that is not orange
  satOrange: 1.06,  // saturation of the oranges (tangerine, mustard, rust, dust, phosphor)
  shoulder: 0.82,   // above this, highlights roll off softly instead of clipping
  contrast: 1.1,    // a gentle S around the mid-tones (pivot 0.42), for the references' weight
  pivot: 0.42,
};

const GRADE_GLSL = /* glsl */`
  uniform vec3 uLiftCol, uShadowTint, uHighTint;
  uniform float uLift, uSplit, uSat, uSatOrange, uShoulder, uContrast, uPivot;
  float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
  float hue(vec3 c) {
    float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b)), d = mx - mn;
    if (d < 1e-5) return 0.0;
    float h;
    if (mx == c.r) h = mod((c.g - c.b) / d, 6.0);
    else if (mx == c.g) h = (c.b - c.r) / d + 2.0;
    else h = (c.r - c.g) / d + 4.0;
    return h / 6.0;
  }
  float orangeness(vec3 c) {
    float h = hue(c);
    float mx = max(c.r, max(c.g, c.b));
    float s = mx > 1e-5 ? (mx - min(c.r, min(c.g, c.b))) / mx : 0.0;
    return smoothstep(0.005, 0.035, h) * (1.0 - smoothstep(0.13, 0.17, h)) * smoothstep(0.3, 0.5, s);
  }
  // Rolls highlights off above uShoulder by scaling the whole colour, so a hot amber stays amber
  // instead of clipping to yellow.
  vec3 shoulderCurve(vec3 c) {
    float k = uShoulder, r = 1.0 - k;
    float m = max(c.r, max(c.g, c.b));
    if (m <= k) return c;
    return c * ((k + r * (1.0 - exp(-(m - k) / r))) / m);
  }
  vec3 grade(vec3 c) {
    c = shoulderCurve(max(c, 0.0));
    float l = luma(c);
    c = mix(vec3(l), c, mix(uSat, uSatOrange, orangeness(c)));
    c = max(c, 0.0);
    // contrast as a smooth S: steeper through the mids, never crossing 0 or pushing past the shoulder
    vec3 x = clamp(c, 0.0, 1.0);
    vec3 s = mix(x * x / uPivot, 1.0 - (1.0 - x) * (1.0 - x) / (1.0 - uPivot), step(uPivot, x));
    c += (s - x) * (uContrast - 1.0) * 2.0;
    c = max(c, 0.0);
    l = luma(c);
    float lc = clamp(l, 0.0, 1.0);
    c *= mix(vec3(1.0), uShadowTint, (1.0 - lc) * (1.0 - lc) * uSplit);
    c *= mix(vec3(1.0), uHighTint, lc * lc * uSplit);
    vec3 lift = uLiftCol * uLift;
    return lift + c * (1.0 - lift);
  }
`;

// The CPU mirror of grade(), with the same constants. Used only to invert it.
function gradeCPU(c, liftAmount = 1) {
  const g = GRADE;
  const k = g.shoulder, r = 1 - k;
  c = c.map((v) => Math.max(v, 0));
  const m0 = Math.max(...c);
  if (m0 > k) { const f = (k + r * (1 - Math.exp(-(m0 - k) / r))) / m0; c = c.map((v) => v * f); }
  const l = lum(c);
  const mx = Math.max(...c), mn = Math.min(...c), d = mx - mn;
  let h = 0;
  if (d >= 1e-5) {
    if (mx === c[0]) h = (((c[1] - c[2]) / d) % 6 + 6) % 6;
    else if (mx === c[1]) h = (c[2] - c[0]) / d + 2;
    else h = (c[0] - c[1]) / d + 4;
    h /= 6;
  }
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const s = mx > 1e-5 ? d / mx : 0;
  const o = ss(0.005, 0.035, h) * (1 - ss(0.13, 0.17, h)) * ss(0.3, 0.5, s);
  const sat = g.sat + (g.satOrange - g.sat) * o;
  c = c.map((v) => Math.max(0, l + (v - l) * sat));
  c = c.map((v) => {
    const x = Math.min(1, Math.max(0, v));
    const sc = x < g.pivot ? x * x / g.pivot : 1 - (1 - x) * (1 - x) / (1 - g.pivot);
    return Math.max(0, v + (sc - x) * (g.contrast - 1) * 2);
  });
  const l2 = lum(c);
  const lc = Math.min(1, Math.max(0, l2));
  c = c.map((v, i) => v * (1 + (g.shadowTint[i] - 1) * (1 - lc) * (1 - lc) * g.split));
  c = c.map((v, i) => v * (1 + (g.highTint[i] - 1) * lc * lc * g.split));
  return c.map((v, i) => g.lift[i] * liftAmount + v * (1 - g.lift[i] * liftAmount));
}

// The colour (sRGB hex) to give an unlit, toneMapped:false material so that, after the grade,
// it shows on screen as `hex`. Exact at the centre of the frame with the film effects off (the
// dock and idle), to within 1/255. Colours darker than the lifted black cannot be reached and
// come back as black.
export function ungrade(hex) {
  const target = toUnit(hex);
  let x = target.slice();
  for (let i = 0; i < 60; i++) {
    const y = gradeCPU(x);
    x = x.map((v, j) => Math.min(1, Math.max(0, v + (target[j] - y[j]) * 1.1)));
  }
  const to8 = (v) => Math.round(Math.min(1, Math.max(0, v)) * 255);
  return (to8(x[0]) << 16) | (to8(x[1]) << 8) | to8(x[2]);
}

// What the grade does to a display colour (sRGB hex in, hex out). For checking only.
export function gradeHex(hex) {
  const c = gradeCPU(toUnit(hex));
  const to8 = (v) => Math.round(Math.min(1, Math.max(0, v)) * 255);
  return (to8(c[0]) << 16) | (to8(c[1]) << 8) | to8(c[2]);
}

const FULLSCREEN_VERT = /* glsl */`
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

// ---- the pass ----
// renderer: the one WebGLRenderer. Options: { tier: 'high'|'low', reducedMotion, lowSamples }.
// lowSamples: MSAA samples on the low tier (4 by default: nearly free on phone GPUs. The director
// passes 0 for software GL, where it is not).
export function createScreenPass(renderer, { tier = 'high', reducedMotion = false, lowSamples = 4 } = {}) {
  const size = new THREE.Vector2();
  renderer.getDrawingBufferSize(size);

  // Half float keeps values above 1 for the halation. A device that cannot render to half float
  // (rare in WebGL2, but possible on old phones) gets an 8-bit buffer: same grade, flatter glow.
  const gl = renderer.getContext();
  const hdr = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
  const bufferType = hdr ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const makeScene = (samples) => {
    const rt = new THREE.WebGLRenderTarget(Math.max(1, size.x), Math.max(1, size.y), {
      type: bufferType, depthBuffer: true, stencilBuffer: false, samples,
    });
    // Treat this buffer like the screen: three.js tone maps and sRGB-encodes into it, and honours
    // toneMapped: false (see the note at the top). Half float keeps values above 1 for the bloom.
    rt.isXRRenderTarget = true;
    rt.texture.colorSpace = THREE.SRGBColorSpace;
    rt.texture.generateMipmaps = false;
    return rt;
  };
  let sceneRT = makeScene(tier === 'high' ? 4 : lowSamples);

  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const quadScene = new THREE.Scene();
  quadScene.add(quad);
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const draw = (material, target) => {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(quadScene, quadCam);
  };

  // ---- bloom: a dual-filter chain at 1/2 .. 1/32 resolution ----
  const levels = [];
  const makeLevels = () => {
    for (const l of levels) l.dispose();
    levels.length = 0;
    let w = size.x, h = size.y;
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      w = Math.max(1, Math.floor(w / 2)); h = Math.max(1, Math.floor(h / 2));
      const t = new THREE.WebGLRenderTarget(w, h, { type: bufferType, depthBuffer: false, stencilBuffer: false });
      t.texture.generateMipmaps = false;
      levels.push(t);
    }
  };
  const downMat = new THREE.ShaderMaterial({
    uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uPrefilter: { value: 0 }, uThreshold: { value: 0.78 }, uKnee: { value: 0.22 } },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: /* glsl */`
      varying vec2 vUv;
      uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uPrefilter, uThreshold, uKnee;
      vec3 pre(vec3 c) {
        c = min(c, vec3(8.0));
        float br = max(c.r, max(c.g, c.b));
        float rq = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
        rq = rq * rq / (4.0 * uKnee + 1e-5);
        return c * max(rq, br - uThreshold) / max(br, 1e-4);
      }
      vec3 tap(vec2 uv) { vec3 c = texture2D(tSrc, uv).rgb; return uPrefilter > 0.5 ? pre(c) : c; }
      void main() {
        vec2 o = uTexel * 0.5;
        vec3 c = tap(vUv) * 4.0 + tap(vUv - o) + tap(vUv + o) + tap(vUv + vec2(o.x, -o.y)) + tap(vUv - vec2(o.x, -o.y));
        gl_FragColor = vec4(c / 8.0, 1.0);
      }`,
    depthTest: false, depthWrite: false, toneMapped: false,
  });
  const upMat = new THREE.ShaderMaterial({
    uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uWeight: { value: 1 } },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: /* glsl */`
      varying vec2 vUv;
      uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uWeight;
      void main() {
        vec2 o = uTexel * 0.5;
        vec3 c = texture2D(tSrc, vUv + vec2(-o.x * 2.0, 0.0)).rgb + texture2D(tSrc, vUv + vec2(o.x * 2.0, 0.0)).rgb
               + texture2D(tSrc, vUv + vec2(0.0, -o.y * 2.0)).rgb + texture2D(tSrc, vUv + vec2(0.0, o.y * 2.0)).rgb
               + (texture2D(tSrc, vUv + vec2(-o.x, o.y)).rgb + texture2D(tSrc, vUv + vec2(o.x, o.y)).rgb
               +  texture2D(tSrc, vUv + vec2(-o.x, -o.y)).rgb + texture2D(tSrc, vUv + vec2(o.x, -o.y)).rgb) * 2.0;
        gl_FragColor = vec4(c / 12.0 * uWeight, 1.0);
      }`,
    blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, toneMapped: false, transparent: true,
  });

  // ---- the composite ----
  const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
  const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  black.needsUpdate = true;
  const hazeRaw = toUnit(palette.dust);
  const compMat = new THREE.ShaderMaterial({
    defines: {},
    uniforms: {
      tScene: { value: sceneRT.texture }, tBloom: { value: black },
      uRes: { value: new THREE.Vector2(size.x, size.y) },
      uTime: { value: 0 }, uFilm: { value: 1 }, uBloom: { value: 0.9 },
      uBloomTint: { value: new THREE.Vector3(1.0, 0.62, 0.36) },   // halation: warm, reddening at the edge
      uGrain: { value: 0.05 }, uGrainSize: { value: 1 }, uVignette: { value: 0.42 }, uWeave: { value: 0.6 },
      uHaze: { value: 0 }, uHazeFlow: { value: 0 }, uHazeColor: { value: v3(hazeRaw) },
      uLiftCol: { value: v3(GRADE.lift) }, uLift: { value: 1 },
      uShadowTint: { value: v3(GRADE.shadowTint) }, uHighTint: { value: v3(GRADE.highTint) },
      uSplit: { value: GRADE.split }, uSat: { value: GRADE.sat }, uSatOrange: { value: GRADE.satOrange },
      uShoulder: { value: GRADE.shoulder }, uContrast: { value: GRADE.contrast }, uPivot: { value: GRADE.pivot },
    },
    vertexShader: FULLSCREEN_VERT,
    fragmentShader: /* glsl */`
      varying vec2 vUv;
      uniform sampler2D tScene, tBloom;
      uniform vec2 uRes;
      uniform float uTime, uFilm, uBloom, uGrain, uGrainSize, uVignette, uWeave, uHaze, uHazeFlow;
      uniform vec3 uBloomTint, uHazeColor;
      ${GRADE_GLSL}
      uint pcg(uint v) { uint s = v * 747796405u + 2891336453u; uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u; return (w >> 22u) ^ w; }
      float rnd(uvec3 p) { return float(pcg(p.x + pcg(p.y + pcg(p.z)))) / 4294967295.0; }
      float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        // gate weave: the frame drifts by a fraction of a pixel, as a print does in the gate
        float frameNo = floor(uTime * 24.0);
        vec2 weave = vec2(sin(frameNo * 0.37) + 0.5 * sin(frameNo * 1.13), cos(frameNo * 0.29) + 0.5 * sin(frameNo * 0.83)) / 1.5;
        vec2 uv = vUv + weave * uWeave * uFilm / uRes;
        vec3 c = texture2D(tScene, uv).rgb;
        #ifdef USE_BLOOM
          c += texture2D(tBloom, uv).rgb * uBloomTint * uBloom;
        #endif
        // the entry dust that hides the cut from orbit to the ground (moved here from the old overlay)
        if (uHaze > 0.0) {
          vec2 q = vec2((vUv.x - 0.5) * uRes.x / uRes.y, vUv.y - 0.5);
          float b1 = vn(q * 2.2 + vec2(0.0, -uHazeFlow * 1.6)) * 0.6 + vn(q * 4.7 + vec2(3.1, -uHazeFlow * 3.4)) * 0.4;
          float b2 = vn(q * vec2(9.0, 1.4) + vec2(7.0, -uHazeFlow * 6.0));
          float body = (b1 - 0.5) * 0.34 + (b2 - 0.5) * 0.14;
          c = mix(c, uHazeColor * (1.0 + body), uHaze);
        }
        c = grade(c);
        // vignette: the corners fall towards walnut
        vec2 d = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
        float r = length(d) / length(vec2(uRes.x / uRes.y, 1.0) * 0.5);
        float v = smoothstep(0.42, 1.08, r) * uVignette * uFilm;
        c = mix(c, c * vec3(0.5, 0.42, 0.36), v);
        // grain: fine, luminance-weighted (strongest in the mid-tones), a new field every film frame
        uvec2 cell = uvec2(gl_FragCoord.xy / uGrainSize);
        float g = (rnd(uvec3(cell, uint(frameNo))) + rnd(uvec3(cell + 7919u, uint(frameNo) + 31u)) - 1.0);
        float l = luma(c);
        c += g * uGrain * uFilm * (0.35 + 2.4 * l * (1.0 - l));
        // a static dither, always on, so flat dark gradients never band
        c += (rnd(uvec3(uvec2(gl_FragCoord.xy), 977u)) - 0.5) / 255.0;
        gl_FragColor = vec4(c, 1.0);
      }`,
    depthTest: false, depthWrite: false, toneMapped: false,
  });

  let currentTier = null;
  function setTier(name) {
    if (name === currentTier) return;
    currentTier = name;
    const high = name === 'high';
    const want = high ? 4 : lowSamples;
    if (sceneRT.samples !== want) {
      sceneRT.dispose();
      sceneRT = makeScene(want);
      compMat.uniforms.tScene.value = sceneRT.texture;
    }
    if (high) { compMat.defines.USE_BLOOM = ''; if (!levels.length) makeLevels(); }
    else { delete compMat.defines.USE_BLOOM; for (const l of levels) l.dispose(); levels.length = 0; compMat.uniforms.tBloom.value = black; }
    compMat.needsUpdate = true;
  }
  setTier(tier);

  function setSize() {
    renderer.getDrawingBufferSize(size);
    sceneRT.setSize(Math.max(1, size.x), Math.max(1, size.y));
    compMat.uniforms.uRes.value.set(size.x, size.y);
    // grain about 1.2 CSS pixels across, whatever the pixel ratio
    compMat.uniforms.uGrainSize.value = Math.max(1, renderer.getPixelRatio() * 1.2);
    if (levels.length) makeLevels();
  }
  setSize();

  function bloom() {
    let src = sceneRT.texture, sw = sceneRT.width, sh = sceneRT.height;
    for (let i = 0; i < levels.length; i++) {
      downMat.uniforms.tSrc.value = src;
      downMat.uniforms.uTexel.value.set(1 / sw, 1 / sh);
      downMat.uniforms.uPrefilter.value = i === 0 ? 1 : 0;
      draw(downMat, levels[i]);
      src = levels[i].texture; sw = levels[i].width; sh = levels[i].height;
    }
    // back up the chain, each level added onto the one above it (wider halos weigh a little less)
    const ac = renderer.autoClear;
    renderer.autoClear = false;
    for (let i = levels.length - 1; i > 0; i--) {
      upMat.uniforms.tSrc.value = levels[i].texture;
      upMat.uniforms.uTexel.value.set(1 / levels[i].width, 1 / levels[i].height);
      upMat.uniforms.uWeight.value = 0.85;
      draw(upMat, levels[i - 1]);
    }
    renderer.autoClear = ac;
    compMat.uniforms.tBloom.value = levels[0].texture;
  }

  const params = {
    film: 1,      // 0..1: weave, vignette and grain (the director fades them out before the dock)
    lift: 1,      // 0..1: how far blacks are lifted (0 = true black, for the first seconds in space)
    haze: 0,      // 0..1: the entry dust
    hazeFlow: 0,  // seconds: moves the dust billows
    time: 0,      // seconds: drives grain and weave (held still under reduced motion)
    bloom: 0.9,   // halation strength (high tier only)
    grain: 0.05,  // grain amplitude at full film
    vignette: 0.42,
  };

  return {
    params,
    get tier() { return currentTier; },
    setTier,
    setSize,
    // Draws `scene` from `camera` through the pass onto the canvas. Replaces renderer.render().
    render(scene, camera) {
      const ac = renderer.autoClear;
      renderer.setRenderTarget(sceneRT);
      renderer.autoClear = true;
      renderer.render(scene, camera);
      if (currentTier === 'high' && levels.length && params.bloom > 0) bloom();
      const u = compMat.uniforms;
      u.uFilm.value = params.film;
      u.uLift.value = params.lift;
      u.uHaze.value = params.haze;
      u.uHazeFlow.value = reducedMotion ? 0 : params.hazeFlow;
      u.uTime.value = reducedMotion ? 0 : params.time;
      u.uBloom.value = params.bloom;
      u.uGrain.value = reducedMotion ? 0 : params.grain;
      u.uVignette.value = params.vignette;
      u.uWeave.value = reducedMotion ? 0 : 0.6;
      draw(compMat, null);
      renderer.autoClear = ac;
    },
    ungrade,
    dispose() {
      sceneRT.dispose(); for (const l of levels) l.dispose();
      downMat.dispose(); upMat.dispose(); compMat.dispose(); quad.geometry.dispose(); black.dispose();
    },
  };
}
