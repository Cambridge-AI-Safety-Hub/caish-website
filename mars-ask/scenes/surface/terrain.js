// The plain: a polar grid centred on the axis (fine near the visitor, coarse at the horizon),
// shaded by hand so the palette lands exactly. Rust in the low ground, dust on the crests,
// fine wind ripples that catch the low light. Long soft shadows from the key are traced in the
// fragment shader against a few boxes (the skyway, the craft, the terminal) and the nearest
// rocks, so they are the same on every tier and cost no shadow map. Practical lights (the
// skyway's windows, the jets) leave warm pools on the sand. Owner: SURFACE.
//
// The sand is alive (the maps and the clock are written by sand.js and atmosphere.js):
//  - the sand map, laid out along the wind round the scene, holds what the objects did to it:
//    R the sand's height (drifts banked on the windward side, scour hollows and a tail in the
//    lee), G how close an object is, B tyre ruts, A the wind shadow behind things. The ground
//    is raised by R in the vertex shader and lit by its slope;
//  - streamers of saltating sand snake across the ground downwind, in gusts, parting round
//    objects and dying in their lee;
//  - detail is a cue for nearness: below a few centimetres a pixel, small ripples with sharp
//    shadowed lee faces, coarse grains and granules with their own shadows appear, decided by
//    the pixel's footprint on the sand (so binoculars find them far away too);
//  - the dust devils' tracks (a map written by atmosphere.js) darken the far plain, and the
//    shadows of dust aloft drift across it;
//  - the craft's landing scorch and the tyre ruts soften with time (uSoften, uScorch).

import * as THREE from 'three';
import { heightAt } from './layout.js';
import { SKY_GLSL, srgb, groundLook } from './sky.js';
import { NOISE_GLSL, GUST_GLSL, SAND_MODE } from './noise.js';

// A 1 x 1 stand-in until a real map arrives: flat sand, nothing near.
function blankMap(r, g, b, a) {
  const t = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1, THREE.RGBAFormat);
  t.needsUpdate = true;
  return t;
}

export const MAX_BOXES = 8;
export const MAX_SPHERES = 24;
export const MAX_POOLS = 4;

export function createTerrain(atmo, palette, quality) {
  const rings = quality.name === 'high' ? 140 : 84;
  const segs = quality.terrainSegments;
  const cx = 0, cz = 6, r0 = 0.3, rMax = 4300;
  const count = 1 + rings * segs;
  const pos = new Float32Array(count * 3);
  pos[0] = cx; pos[1] = heightAt(cx, cz); pos[2] = cz;
  let o = 3;
  for (let i = 0; i < rings; i++) {
    const r = r0 * Math.pow(rMax / r0, i / (rings - 1));
    for (let j = 0; j < segs; j++) {
      const a = (j / segs) * Math.PI * 2 + (i % 2) * (Math.PI / segs);
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      pos[o++] = x; pos[o++] = heightAt(x, z); pos[o++] = z;
    }
  }
  const idx = [];
  for (let j = 0; j < segs; j++) idx.push(0, 1 + ((j + 1) % segs), 1 + j);
  for (let i = 0; i < rings - 1; i++) {
    const a0 = 1 + i * segs, b0 = 1 + (i + 1) * segs;
    for (let j = 0; j < segs; j++) {
      const j1 = (j + 1) % segs;
      idx.push(a0 + j, a0 + j1, b0 + j, a0 + j1, b0 + j1, b0 + j);
    }
  }
  // Wind every triangle counter-clockwise seen from above, so normals point up.
  for (let k = 0; k < idx.length; k += 3) {
    const a = idx[k] * 3, b = idx[k + 1] * 3, c = idx[k + 2] * 3;
    const cross = (pos[b + 2] - pos[a + 2]) * (pos[c] - pos[a]) - (pos[b] - pos[a]) * (pos[c + 2] - pos[a + 2]);
    if (cross < 0) { const t = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = t; }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const boxMin = Array.from({ length: MAX_BOXES }, () => new THREE.Vector3(0, -99, 0));
  const boxMax = Array.from({ length: MAX_BOXES }, () => new THREE.Vector3(0, -98, 0));
  const spheres = Array.from({ length: MAX_SPHERES }, () => new THREE.Vector4(0, -99, 0, 0.01));
  const pools = Array.from({ length: MAX_POOLS }, () => new THREE.Vector4(0, -99, 0, 1));
  const poolCol = Array.from({ length: MAX_POOLS }, () => new THREE.Vector3());

  const GL = groundLook(palette);
  const mat = new THREE.ShaderMaterial({
    toneMapped: false,
    uniforms: {
      ...atmo,
      // the ground's colours (?ground=a|b|c, sky.js)
      uLow: { value: srgb(GL.low) },
      uMidG: { value: srgb(GL.mid) },
      uCrest: { value: srgb(GL.crest, 0.92) },
      uDark: { value: srgb(GL.dark) },
      uRim: { value: srgb(GL.rim) },
      uBoxMin: { value: boxMin },
      uBoxMax: { value: boxMax },
      uSpheres: { value: spheres },
      uSphereCount: { value: 0 },
      uPools: { value: pools },
      uPoolCol: { value: poolCol },
      // the living sand (see the head of this file)
      uSandMap: { value: blankMap(128, 0, 0, 0) },
      uSandOrigin: { value: new THREE.Vector2(0, 0) },
      uSandFrame: { value: new THREE.Vector4(0, 0, 0, 0) },   // world -> map uv: (dot(d, xy), dot(d, zw))
      uSandTexel: { value: 0.125 },                          // metres per texel of the sand map
      uTrackMap: { value: blankMap(0, 0, 0, 0) },
      uTrackBox: { value: new THREE.Vector4(0, 0, 0, 0) },    // x0, z0, 1/size x, 1/size z
      uScorch: { value: new THREE.Vector4(0, -999, 1, 0) },   // x, z, radius, strength
      uSoften: { value: 1 },                                  // 1 fresh ruts .. 0 filled in
      uDetail: { value: quality.name === 'high' ? 1 : 0.0 },  // near detail (0 on the low tier)
      uStreamers: { value: quality.name === 'high' ? 1 : 0.6 },
      uSandMode: { value: SAND_MODE },                        // 0 steady wind (?sand=a), 1 gusts (?sand=b)
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorld, vN;
      uniform sampler2D uSandMap;
      uniform vec2 uSandOrigin;
      uniform vec4 uSandFrame;
      uniform float uSoften;
      void main() {
        vec3 p = position;
        // the drifts and hollows the objects have made, and the ruts
        vec2 d = p.xz - uSandOrigin;
        vec2 uv = vec2(dot(d, uSandFrame.xy), dot(d, uSandFrame.zw));
        if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) {
          vec4 m = texture2D(uSandMap, uv);
          p.y += (m.r - 0.5) * 1.2 - 0.05 * m.b * uSoften;
        }
        vWorld = p; vN = normal;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vWorld, vN;
      uniform vec3 uLow, uMidG, uCrest, uDark, uRim;
      uniform vec3 uBoxMin[${MAX_BOXES}], uBoxMax[${MAX_BOXES}];
      uniform vec4 uSpheres[${MAX_SPHERES}];
      uniform int uSphereCount;
      uniform vec4 uPools[${MAX_POOLS}];
      uniform vec3 uPoolCol[${MAX_POOLS}];
      uniform sampler2D uSandMap, uTrackMap;
      uniform vec2 uSandOrigin;
      uniform vec4 uSandFrame, uTrackBox, uScorch;
      uniform float uSandTexel, uSoften, uDetail, uStreamers, uSandMode;
      ${SKY_GLSL}
      ${NOISE_GLSL}
      ${GUST_GLSL}
      // 0 = lit, 1 = fully shadowed. The penumbra widens with the distance to the occluder (boxes:
      // the shadow deepens with the chord the ray cuts through the box, over a generous ramp, so a
      // pier's shadow has a dusk sun's soft edge rather than a ruled one).
      float shadowAt(vec3 p, vec3 L) {
        float s = 0.0;
        vec3 inv = 1.0 / L;
        for (int i = 0; i < ${MAX_BOXES}; i++) {
          vec3 t0 = (uBoxMin[i] - p) * inv, t1 = (uBoxMax[i] - p) * inv;
          vec3 a = min(t0, t1), b = max(t0, t1);
          float tn = max(max(a.x, a.y), a.z), tf = min(min(b.x, b.y), b.z);
          if (tf > max(tn, 0.0)) s = max(s, smoothstep(0.0, 0.35 * tn + 0.4, tf - max(tn, 0.0)) * (0.62 - 0.32 * smoothstep(8.0, 50.0, tn)));
        }
        for (int i = 0; i < ${MAX_SPHERES}; i++) {
          if (i >= uSphereCount) break;
          vec4 sp = uSpheres[i];
          vec3 oc = sp.xyz - p;
          float t = dot(oc, L);
          if (t > 0.0) {
            float d = length(oc - L * t);
            float pen = sp.w * 0.3 + t * 0.03;
            s = max(s, (1.0 - smoothstep(sp.w - pen, sp.w + pen, d)) * (0.85 - 0.3 * smoothstep(6.0, 40.0, t)));
          }
        }
        return s;
      }
      vec4 sandAt(vec2 q) {
        vec2 d = q - uSandOrigin;
        vec2 uv = vec2(dot(d, uSandFrame.xy), dot(d, uSandFrame.zw));
        if (uv.x <= 0.0 || uv.x >= 1.0 || uv.y <= 0.0 || uv.y >= 1.0) return vec4(0.5, 0.0, 0.0, 0.0);
        return texture2D(uSandMap, uv);
      }
      void main() {
        vec3 N = normalize(vN);
        vec3 V = vWorld - cameraPosition;
        float dist = length(V);
        V /= dist;
        vec2 q = vWorld.xz;
        vec2 W = uWindDir, P = vec2(-W.y, W.x);
        float along = dot(q, W), across = dot(q, P);
        // the size of this pixel on the sand, in metres: what detail it can hold
        float fp = max(length(dFdx(q)), length(dFdy(q)));
        float n1 = vnoise(q * 0.018), n2 = vnoise(q * 0.13 + 3.0), n3 = vnoise(q * 2.1);
        float near = 1.0 - smoothstep(10.0, 70.0, dist);

        // ---- what the objects did to the sand
        vec4 sm = sandAt(q);
        float hgt = (sm.r - 0.5) * 1.2;
        vec2 gradG = vec2(0.0), gradH = vec2(0.0);
        if (sm.g + abs(hgt) + sm.b + sm.a > 0.002) {
          vec4 su = sandAt(q + W * uSandTexel), sv = sandAt(q + P * uSandTexel);
          vec2 g = vec2(su.r - sm.r, sv.r - sm.r) * 1.2 / uSandTexel;
          vec2 grad = W * g.x + P * g.y;
          gradH = grad;
          N = normalize(vec3(N.x - grad.x, N.y, N.z - grad.y));
          gradG = vec2(su.g - sm.g, sv.g - sm.g) / uSandTexel;
        }

        // ?sand=b: where the gust front is, and how strong the lifted sheet behind it still is
        vec2 gust = vec2(-999.0, 0.0);
        float sheet = 0.0;
        if (uSandMode > 0.5) { gust = gustAt(q); sheet = gust.x > 0.0 ? exp(-gust.x / 24.0) * gust.y : 0.0; }

        // Wind ripples: long, slightly wandering crests across the wind, broken into patches,
        // creeping downwind.
        float ph = along * 5.2 + n2 * 7.0 + vnoise(q * 0.45) * 3.0 - uTime * 0.05;
        float rip = sin(ph);
        float patchy = smoothstep(0.25, 0.65, vnoise(q * 0.09 + 11.0)) * (1.0 - smoothstep(0.02, 0.12, abs(hgt)));
        N = normalize(N + near * (0.05 + 0.05 * patchy) * vec3(W.x, 0.0, W.y) * rip);

        // ---- near detail, by the pixel's footprint: ripples, grains, granules
        float rshadow = 0.0, coarse = smoothstep(0.0, -0.06, hgt);
        vec3 detailCol = vec3(0.0); float detailA = 0.0, grainK = 0.0;
        if (uDetail > 0.0 && fp < 0.025) {
          float lodR = (1.0 - smoothstep(0.006, 0.022, fp)) * uDetail;
          float lodG = (1.0 - smoothstep(0.003, 0.012, fp)) * uDetail;
          float lodP = (1.0 - smoothstep(0.005, 0.02, fp)) * uDetail;
          // the grain hashes need small numbers: measure from a corner near the camera (it moves
          // in 64 m steps, which the film's path never crosses)
          vec2 qd = q - floor(cameraPosition.xz / 64.0) * 64.0;
          // small ripples, a hand's width apart: a gentle stoss face and a steep lee face that
          // turns from the low sun. One spacing (a phase that changed spacing would fold into
          // loops); the crests wander slowly along their length, break off and start again, lie
          // in patches, and creep downwind a centimetre a second.
          const float wav = 0.1;
          float warp = (vnoise(vec2(across * 1.1, along * 0.12)) - 0.5) * 1.0 + (vnoise(vec2(across * 0.28, along * 0.05) + 5.0) - 0.5) * 2.2;
          // steady wind: a steady creep; gusts: still between them, a jolt forward as each passes
          float creep = uSandMode > 0.5 ? 0.03 * (floor(uTime / 19.0) + 1.0 - exp(-max(gust.x, 0.0) / 24.0)) : uTime * 0.01;
          float rph = along / wav + warp - creep / wav;
          float x = fract(rph);
          const float K = 0.74;
          float slope = x < K ? 1.0 / K : -1.0 / (1.0 - K);
          float crestBreak = smoothstep(0.25, 0.55, vnoise(vec2(across * 2.6, floor(rph) * 0.61 + 3.0)));
          float patchR = smoothstep(0.35, 0.65, vnoise(q * 0.45 + 13.0)) * (0.55 + 0.45 * vnoise(q * 0.13 + 2.0));
          float amp = 0.0045 * (0.4 + 0.6 * vnoise(q * 1.3 + 2.0)) * lodR * crestBreak * patchR * (1.0 - 0.7 * coarse);
          N = normalize(N - vec3(W.x, 0.0, W.y) * amp * slope / wav);
          // the crest's shadow covers its lee face and the trough beyond, if the light comes
          // from upwind
          vec2 Lt = -normalize(uKeyDir.xz);
          float c = max(dot(Lt, W), 0.0);
          float slen = clamp(amp / 0.14 / wav * c, 0.0, 0.8);
          float past = max(slen - (1.0 - K), 0.0);
          float inLee = smoothstep(K - 0.015, K + 0.03, x) + (1.0 - smoothstep(past - 0.04, past + 0.04, x)) * step(0.001, past);
          rshadow = clamp(inLee, 0.0, 1.0) * smoothstep(0.0008, 0.003, amp) * 0.55;
          // coarse grains: dark basalt and pale quartz-like specks in the rust
          float g1 = vnoise(qd * 150.0), g2 = vnoise(qd * 64.0 + 3.0);
          grainK = ((g1 - 0.5) * 0.55 + (g2 - 0.5) * 0.4) * lodG;
          float darkG = smoothstep(0.74, 0.86, vnoise(qd * 97.0 + 7.0)) * lodG;
          float paleG = smoothstep(0.8, 0.9, vnoise(qd * 83.0 + 1.7)) * lodG;
          detailCol = mix(uDark * 0.8, uRim, paleG / max(darkG + paleG, 1e-3));
          detailA = (darkG * 0.5 + paleG * 0.35) * (0.6 + 0.6 * coarse);
          // granules: small stones a centimetre or two across, more of them where the wind has
          // scoured the fines away. Backlit by the low sun: a dark body, a bright rim on the
          // side towards it, a shadow falling towards the visitor.
          if (lodP > 0.0) {
            const float CELL = 0.085;
            vec2 qr = mat2(0.799, 0.602, -0.602, 0.799) * qd;     // a grid at an angle to everything
            vec2 cell = floor(qr / CELL), f = fract(qr / CELL);
            float hs = h21(cell + 17.0);
            if (hs > 0.8 - 0.4 * coarse) {
              vec2 cc = vec2(h21(cell + 3.1), h21(cell + 9.7)) * 0.6 + 0.2;
              float rr = 0.07 + 0.16 * pow(h21(cell + 5.3), 2.0);
              vec2 dd = (f - cc) / rr;
              vec2 dw = mat2(0.799, -0.602, 0.602, 0.799) * dd;     // back to world axes
              float d2 = dot(dd, dd);
              vec2 Lr = mat2(0.799, 0.602, -0.602, 0.799) * Lt;
              vec2 so = (f - cc - Lr * rr * 0.8) / (rr * 1.2);
              float shadowA = (1.0 - smoothstep(0.5, 1.0, dot(so, so))) * smoothstep(0.8, 1.2, d2) * 0.3;
              vec3 pn = normalize(vec3(dw.x, sqrt(max(1.0 - d2, 0.0)) * 1.1, dw.y));
              float pl = clamp(dot(pn, uKeyDir) * 2.0 + 0.35, 0.0, 1.0);
              float rimL = smoothstep(0.55, 0.95, d2) * smoothstep(-0.1, 0.5, dot(normalize(dw + 1e-4), -Lt));
              float tone = h21(cell + 1.3);
              vec3 pc = mix(mix(uDark * 0.9, uLow, tone), uCrest * 0.8, step(0.85, tone)) * (0.55 + 0.6 * pl) + uRim * rimL * 0.35;
              float discA = 1.0 - smoothstep(0.65, 1.0, d2);
              detailCol = mix(detailCol, pc, discA);
              detailA = max(detailA, discA * lodP);
              grainK -= shadowA * lodP;
            }
          }
        }

        float shade = 0.0;
        if (dist < 160.0) shade = shadowAt(vWorld + N * 0.02, uKeyDir);
        float ndl = dot(N, uKeyDir);
        float direct = clamp(ndl * 4.5 + 0.1, 0.0, 1.0) * (1.0 - 0.8 * shade) * (1.0 - 0.5 * rshadow) * uSunDim;
        // Colour: rust in the low ground, dust where the sand lies high and dry. Fresh drifts
        // are paler (the fines settle there), scoured hollows darker and coarser.
        float dry = smoothstep(0.35, 0.8, n1 + 0.25 * (n2 - 0.5)) ;
        vec3 lit = mix(uMidG, uCrest, clamp(dry * 0.55 + max(hgt, 0.0) * 2.2, 0.0, 0.8));
        vec3 shadeCol = mix(uDark, uLow, 0.45 + 0.4 * n1);
        vec3 col = mix(shadeCol, lit, direct);
        col *= (0.92 + 0.14 * n2 + near * 0.1 * (n3 - 0.5)) * (1.0 - 0.16 * coarse);
        col *= 1.0 + grainK * 0.28;
        col = mix(col, detailCol * mix(0.55, 1.0, direct), clamp(detailA, 0.0, 1.0));
        // Ripple crests turned to the key catch a thin bright line.
        col += uRim * near * patchy * 0.10 * smoothstep(0.65, 1.0, rip) * (1.0 - shade);

        // ---- tyre ruts: compacted, darker and smoother, softening with time
        col *= 1.0 - 0.12 * sm.b * uSoften;

        // ---- the landing: the jets blew the fines off a disc of darker ground, threw them out
        // in rays and left a pale rim, with a scorch under the nozzles
        if (uScorch.w > 0.0) {
          vec2 dq = q - uScorch.xy;
          float dS = length(dq) / uScorch.z;
          if (dS < 1.9) {
            float ang = atan(dq.y, dq.x);
            float rays = vnoise(vec2(ang * 10.0, dS * 1.5)) * 0.7 + vnoise(vec2(ang * 31.0, dS * 4.0)) * 0.3;
            float core = 1.0 - smoothstep(0.25, 1.0, dS);
            float rim = smoothstep(0.8, 1.1, dS) * (1.0 - smoothstep(1.1, 1.85, dS));
            col *= 1.0 - uScorch.w * (0.22 * core + 0.12 * core * rays);
            col = mix(col, uCrest * (0.95 + 0.1 * rays) * mix(0.7, 1.0, direct), uScorch.w * rim * (0.25 + 0.4 * rays));
            col = mix(col, vec3(0.17, 0.10, 0.07), uScorch.w * 0.45 * (1.0 - smoothstep(0.0, 0.32, dS)) * (0.7 + 0.3 * rays));
          }
        }

        // ---- streamers: saltating sand snaking downwind in gusts, parting round objects. Thin
        // bright ribbons a hand or two wide and metres long (the contour lines of a noise field
        // stretched along the wind), drifting and writhing, with the grain in them racing
        // downwind; whole patches come and go as gusts pass.
        if (uSandMode < 0.5 && uStreamers > 0.0 && dist < 160.0 && fp < 0.8) {
          float t = uTime;
          // the parting: the ribbons' cross-wind coordinate is pushed away from objects
          float gp = dot(gradG, P);
          float acr = across - sign(gp) * min(abs(gp) * 0.6, 1.0) * sm.g * 1.6;
          float a = along - t * 1.9;
          float n = vnoise(vec2(acr * 0.55 + t * 0.09, a * 0.07)) * 0.7 + vnoise(vec2(acr * 1.3 - t * 0.13, a * 0.16 + 4.0)) * 0.3;
          float sharp = mix(9.0, 2.5, smoothstep(0.02, 0.35, fp));
          float ribbon = pow(1.0 - abs(n * 2.0 - 1.0), sharp);
          float gust = smoothstep(0.35, 0.7, vnoise(vec2(along * 0.03 - t * 0.12, acr * 0.05) + 7.0));
          float grain = mix(1.0, 0.45 + 0.9 * vnoise(vec2((along - t * 3.4) * 3.0, acr * 9.0)), 1.0 - smoothstep(0.02, 0.12, fp));
          float st = ribbon * gust * grain;
          st *= (1.0 - 0.95 * sm.a) * (1.0 - smoothstep(0.25, 0.6, sm.g));
          st *= (1.0 - smoothstep(80.0, 160.0, dist)) * mix(1.0, 0.45, smoothstep(0.05, 0.5, fp)) * uStreamers;
          // a pale film, brighter where the low sun catches it, and the faint shadow it throws
          float ns = vnoise(vec2(acr * 0.55 + t * 0.09 + 0.08, a * 0.07 - 0.05));
          float sh = pow(clamp(1.0 - abs(ns * 2.0 - 1.0), 0.0, 1.0), sharp) * gust * (1.0 - ribbon);
          col *= 1.0 - 0.07 * sh * (1.0 - smoothstep(30.0, 90.0, dist)) * uStreamers;
          col = mix(col, uCrest * (1.08 + 0.3 * direct), clamp(st * 0.6, 0.0, 0.6));
        }

        // ---- ?sand=b: the gust. A bright ragged lip where the front is, then a sheet of sand
        // racing downwind behind it, dying away over a few seconds; the sheet's shadow dims the
        // ground under it. Objects shelter their lee from it.
        if (uSandMode > 0.5 && uStreamers > 0.0 && dist < 220.0) {
          float lip = exp(-pow((gust.x - 1.5) / 2.6, 2.0)) * gust.y;
          float ar = along - uTime * 6.5;
          float tx = vnoise(vec2(ar * 0.7, across * 2.4)) * 0.6 + vnoise(vec2(ar * 2.2, across * 8.0)) * 0.4;
          tx = mix(tx, 0.55, smoothstep(0.05, 0.4, fp));
          float shelter = (1.0 - 0.9 * sm.a) * (1.0 - smoothstep(0.25, 0.6, sm.g));
          float st = clamp(sheet * (0.35 + 0.9 * tx) + lip * 0.9, 0.0, 1.3) * shelter * (1.0 - smoothstep(110.0, 220.0, dist)) * uStreamers;
          // ahead of the lip the ground lies still, in the shadow of the sheet coming
          float ahead = exp(-pow((gust.x + 5.0) / 5.0, 2.0)) * gust.y;
          col *= 1.0 - (0.2 * sheet + 0.12 * ahead) * shelter * (1.0 - smoothstep(60.0, 180.0, dist));
          col = mix(col, uCrest * (1.15 + 0.35 * direct), clamp(st * 0.8, 0.0, 0.85));
        }
        // ---- ?sand=b: slip faces. Where a drift's downwind face is steep, the gusts load its
        // crest and tongues of sand slide down it, a while after each gust has passed.
        if (uSandMode > 0.5 && dot(gradH, gradH) > 0.02) {
          float steep = smoothstep(0.15, 0.45, length(gradH)) * smoothstep(0.0, -0.3, dot(normalize(gradH), W));
          vec2 dn = -normalize(gradH), pr = vec2(-dn.y, dn.x);
          float ds = dot(q, dn), cr = dot(q, pr);
          float lane = floor(cr * 7.0);
          float tongue = smoothstep(0.45, 0.75, h21(vec2(lane, floor(uTime / 19.0))));
          float slide = fract(ds * 1.2 - uTime * 0.35 + h21(vec2(lane, 3.0)));
          float band = smoothstep(0.0, 0.08, slide) * (1.0 - smoothstep(0.08, 0.45, slide));
          float after = smoothstep(8.0, 30.0, gust.x) * (1.0 - smoothstep(90.0, 150.0, gust.x));
          float av = steep * tongue * band * after * (1.0 - smoothstep(0.3, 0.5, abs(fract(cr * 7.0) - 0.5) * 2.0 - 0.3));
          col = mix(col, col * vec3(0.82, 0.78, 0.76), av * 0.8);
          col += uRim * av * 0.08 * direct;
        }

        // ---- the far plain: dust devils' tracks and the shadows of dust aloft
        vec2 tuv = (q - uTrackBox.xy) * uTrackBox.zw;
        if (tuv.x > 0.0 && tuv.x < 1.0 && tuv.y > 0.0 && tuv.y < 1.0) {
          float tr = texture2D(uTrackMap, tuv).r;
          col = mix(col, col * vec3(0.66, 0.66, 0.72), tr * smoothstep(6.0, 30.0, dist));
        }
        float aloft = skyNoise(vec2(along - uTime * 7.0 + 400.0, across * 0.35) / 150.0 + 11.0);
        col *= 1.0 - 0.17 * smoothstep(0.52, 0.8, aloft) * smoothstep(40.0, 160.0, dist) * uHazeBanks;

        // Forward scattering: the sand towards the sun glows.
        float fwd = pow(max(dot(V, uSunDir), 0.0), 6.0);
        col += uSunGlow * fwd * 0.28 * (1.0 - 0.7 * shade) * smoothstep(4.0, 40.0, dist);
        // Practical light: warm pools from the windows and the jets.
        for (int i = 0; i < ${MAX_POOLS}; i++) {
          vec4 pl = uPools[i];
          float d = length(vWorld - pl.xyz) / pl.w;
          col += uPoolCol[i] / (1.0 + d * d * 3.0) * (1.0 - smoothstep(1.2, 2.4, d));
        }
        gl_FragColor = vec4(applyFog(col, vWorld), 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'terrain';
  mesh.frustumCulled = false;

  return {
    mesh,
    // boxes: [{ min:[x,y,z], max:[x,y,z] }] (at most MAX_BOXES)
    setBox(i, min, max) { boxMin[i].set(...min); boxMax[i].set(...max); },
    setSpheres(list) {
      const n = Math.min(list.length, MAX_SPHERES);
      for (let i = 0; i < n; i++) spheres[i].set(...list[i]);
      mat.uniforms.uSphereCount.value = n;
    },
    // A pool of warm light on the sand: centre, radius (metres), colour (linear add, sRGB units).
    setPool(i, x, y, z, radius, colour, k) { pools[i].set(x, y, z, radius); poolCol[i].copy(colour).multiplyScalar(k); },
    // The living sand (sand.js, atmosphere.js): the shader's uniforms, to write directly
    // (uSandMap, uSandOrigin, uSandFrame, uSandTexel, uTrackMap, uTrackBox, uScorch, uSoften,
    // uDetail, uStreamers).
    uniforms: mat.uniforms,
    material: mat,
    dispose() { geo.dispose(); mat.dispose(); mat.uniforms.uSandMap.value.dispose(); mat.uniforms.uTrackMap.value.dispose(); },
  };
}
