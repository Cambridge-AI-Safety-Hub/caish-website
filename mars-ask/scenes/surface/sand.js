// Living sand, and the years on every object. Owner: SURFACE (ground).
// Contract: scenes/surface/extras.js. create(ctx, env) -> { update(frame), dispose() }.
//
// 1. The obstacle map. Once objects stand on the plain (they arrive one by one), this module
//    finds where each one meets the sand, from its geometry at run time, and works out what
//    years of a steady wind would have done there, on a grid laid out ALONG the wind (so every
//    wind effect is a sweep along a row):
//      R  the sand's height: a bank on the windward side, a scour hollow hard against the lee
//         and round the flanks (the horseshoe vortex), then a low tail of sand downwind
//      G  how close an object is (the streamers part round it, grains never enter it)
//      B  tyre ruts behind the parked vehicles
//      A  the wind shadow behind each object (no streamers, few grains)
//    The ground shader (terrain.js) raises and lights the sand by it; the grains (dust.js) ride it.
// 2. The years: every object gets a wear zone (core/materials.js setWearZones) with its own age,
//    so no two are equally dirty. The craft has just landed: it is "fresh". The terminal is kept
//    smart. Rocks near the scene get their own little drifts too.
// 3. The landing scorch and the ruts soften slowly with time.
// 4. Real pebbles: a few hundred small stones within a few metres of the camera, wherever it is,
//    half sunk in the sand (the shader gives the grains and granules; this gives the parallax).
//    And one half-buried object, for whoever looks closely: a paperclip, just short of the
//    amnesty bin (high tier only).
// 5. Two behaviours, chosen by the address (for comparison; a is the default):
//      ?sand=a  a steady wind: long low streamers snaking downwind, ripples creeping steadily
//      ?sand=b  gusts: every 19 s a ragged front comes in off the plain, lifts a sheet of sand a
//               metre or so high (a low veil, here, plus the sheet on the ground), races past
//               and dies away; between gusts the sand lies still; the ripples jolt forward as
//               each gust passes; tongues of sand slide down the drifts' steep faces after it.
// The clock for all moving sand (atmo.uTime) is written here, frozen under reduced motion.

import * as THREE from 'three';
import { setWearZones, setWearOn, setWearSun, setWearWind, setWearDefault, setWearDust } from '../../core/materials.js';
import { groundLook } from './sky.js';
import { createStoneMaterial } from './stone.js';
import { chrome } from '../../core/materials.js';
import { GUST_GLSL, GUST, SAND_MODE } from './noise.js';
import { SKY_GLSL } from './sky.js';
import { rand } from '../../core/ease.js';

// The region the map covers (world x, z), and its resolution. Everything the visitor walks past.
const REGION = { x0: -20, x1: 20, z0: -46, z1: 20 };
const TEXEL = 0.14;

function hash2(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

// Separable box blur, radius r cells, in place (twice gives a soft bell).
function blur(src, nu, nv, r, tmp) {
  if (r < 1) return src;
  const k = 1 / (2 * r + 1);
  for (let j = 0; j < nv; j++) {
    const o = j * nu;
    let acc = 0;
    for (let i = -r; i <= r; i++) acc += src[o + Math.min(nu - 1, Math.max(0, i))];
    for (let i = 0; i < nu; i++) {
      tmp[o + i] = acc * k;
      acc += src[o + Math.min(nu - 1, i + r + 1)] - src[o + Math.max(0, i - r)];
    }
  }
  for (let i = 0; i < nu; i++) {
    let acc = 0;
    for (let j = -r; j <= r; j++) acc += tmp[Math.min(nv - 1, Math.max(0, j)) * nu + i];
    for (let j = 0; j < nv; j++) {
      src[j * nu + i] = acc * k;
      acc += tmp[Math.min(nv - 1, j + r + 1) * nu + i] - tmp[Math.max(0, j - r) * nu + i];
    }
  }
  return src;
}
const blur2 = (a, nu, nv, r, tmp) => blur(blur(a, nu, nv, r, tmp), nu, nv, r, tmp);

// Sweeps along the wind (+i is downwind). down: each cell keeps the max of itself and its
// upwind neighbour, decayed (what lies downwind of an object). up: the reverse (upwind of it).
function sweepDown(src, nu, nv, decay, out) {
  for (let j = 0; j < nv; j++) {
    const o = j * nu;
    let run = 0;
    for (let i = 0; i < nu; i++) { run = Math.max(src[o + i], run * decay); out[o + i] = run; }
  }
  return out;
}
function sweepUp(src, nu, nv, decay, out) {
  for (let j = 0; j < nv; j++) {
    const o = j * nu;
    let run = 0;
    for (let i = nu - 1; i >= 0; i--) { run = Math.max(src[o + i], run * decay); out[o + i] = run; }
  }
  return out;
}

export function create(ctx, env) {
  const { scene, atmo, terrain, dressing, heightAt } = env;
  const reduced = !!ctx.reducedMotion;
  let low = ctx.quality && ctx.quality.name === 'low';
  const U = terrain.uniforms;

  // ---- the wind frame and the grid
  const W = new THREE.Vector2().copy(atmo.uWindDir.value).normalize();
  const P = new THREE.Vector2(-W.y, W.x);
  setWearWind(W.x, W.y);
  // ?ground=a|b|c (sky.js): what settles on things is the plain's own dust, and the terminal's
  // own sand drift (props/terminal3d, vertex coloured from the rust palette) is tinted to match
  const GL = groundLook(ctx.palette);
  setWearDust(GL.wearDust);
  let driftTinted = !GL.drift;
  function tintDrift() {
    const d = scene.getObjectByName('terminal-drift');
    if (!d || !d.material) return;
    const want = new THREE.Color(GL.drift), was = new THREE.Color(ctx.palette.dust);
    d.material.color.setRGB(want.r / was.r, want.g / was.g, want.b / was.b);
    driftTinted = true;
  }
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const [x, z] of [[REGION.x0, REGION.z0], [REGION.x1, REGION.z0], [REGION.x0, REGION.z1], [REGION.x1, REGION.z1]]) {
    const u = x * W.x + z * W.y, v = x * P.x + z * P.y;
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
  }
  const NU = Math.ceil((u1 - u0) / TEXEL), NV = Math.ceil((v1 - v0) / TEXEL);
  const LU = NU * TEXEL, LV = NV * TEXEL;
  const origin = new THREE.Vector2(W.x * u0 + P.x * v0, W.y * u0 + P.y * v0);
  const N = NU * NV;
  const occ = new Float32Array(N), ruts = new Float32Array(N);
  const tmp = new Float32Array(N), a1 = new Float32Array(N), a2 = new Float32Array(N), a3 = new Float32Array(N);
  const height = new Float32Array(N), near = new Float32Array(N);
  const pix = new Uint8Array(N * 4);
  const tex = new THREE.DataTexture(pix, NU, NV, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.NoColorSpace;
  const cellOf = (x, z) => {
    const u = (x - origin.x) * W.x + (z - origin.y) * W.y, v = (x - origin.x) * P.x + (z - origin.y) * P.y;
    return [u / TEXEL, v / TEXEL];
  };
  function stamp(arr, x, z, radius, w) {
    const [ci, cj] = cellOf(x, z);
    const r = Math.max(0.5, radius / TEXEL), rr = Math.ceil(r);
    const i0 = Math.round(ci), j0 = Math.round(cj);
    for (let dj = -rr; dj <= rr; dj++) for (let di = -rr; di <= rr; di++) {
      const i = i0 + di, j = j0 + dj;
      if (i < 0 || j < 0 || i >= NU || j >= NV) continue;
      const d = Math.hypot(i - ci, j - cj) / r;
      if (d > 1) continue;
      const k = j * NU + i;
      arr[k] = Math.max(arr[k], w * (d < 0.6 ? 1 : (1 - d) / 0.4));
    }
  }
  // Height of the sand and how near an object is, for JS (the pebbles).
  function mapAt(x, z) {
    const [ci, cj] = cellOf(x, z);
    const i = Math.round(ci), j = Math.round(cj);
    if (i < 0 || j < 0 || i >= NU || j >= NV) return [0, 0];
    return [height[j * NU + i], near[j * NU + i]];
  }

  // ---- what stands on the plain, read from the scene at run time
  const v3 = new THREE.Vector3(), va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3();
  const box = new THREE.Box3();
  const cache = new Map(); // object uuid -> { pts: Float32Array of x,z, zone, wheels }
  const inRegion = (x, z) => x > REGION.x0 && x < REGION.x1 && z > REGION.z0 && z < REGION.z1;

  // Points where an object's surfaces meet the sand: samples of every triangle that reaches
  // down to within 0.3 m of the ground, kept below 0.4 m.
  function groundPoints(root, ground) {
    const pts = [];
    root.updateWorldMatrix(true, true);
    root.traverse((o) => {
      if (!o.isMesh || !o.visible || !o.geometry) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      if (mats.every((m) => m && m.transparent)) return;      // glass, the terminal's own sand
      const g = o.geometry, pos = g.attributes.position;
      if (!pos) return;
      const idx = g.index;
      const nTri = idx ? idx.count / 3 : pos.count / 3;
      const mats4 = o.isInstancedMesh ? Array.from({ length: o.count }, (_, k) => { const m = new THREE.Matrix4(); o.getMatrixAt(k, m); return m.premultiply(o.matrixWorld); }) : [o.matrixWorld];
      for (const mw of mats4) {
        for (let t = 0; t < nTri; t++) {
          const ia = idx ? idx.getX(t * 3) : t * 3, ib = idx ? idx.getX(t * 3 + 1) : t * 3 + 1, ic = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
          va.fromBufferAttribute(pos, ia).applyMatrix4(mw);
          vb.fromBufferAttribute(pos, ib).applyMatrix4(mw);
          vc.fromBufferAttribute(pos, ic).applyMatrix4(mw);
          if (Math.min(va.y, vb.y, vc.y) > ground + 0.3) continue;
          const len = Math.max(va.distanceTo(vb), vb.distanceTo(vc), vc.distanceTo(va));
          const n = Math.min(14, Math.max(1, Math.ceil(len / 0.1)));
          for (let p = 0; p <= n; p++) for (let q = 0; q <= n - p; q++) {
            const b0 = p / n, b1 = q / n, b2 = 1 - b0 - b1;
            const y = va.y * b0 + vb.y * b1 + vc.y * b2;
            if (y > ground + 0.4) continue;
            pts.push(va.x * b0 + vb.x * b1 + vc.x * b2, va.z * b0 + vb.z * b1 + vc.z * b2);
          }
        }
      }
    });
    return new Float32Array(pts);
  }

  function describe(root, kind) {
    box.setFromObject(root);
    if (box.isEmpty()) return null;
    const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
    const ground = heightAt(cx, cz);
    const h = box.max.y - ground;
    const wheels = [];
    root.traverse((o) => { if (/^wheel/i.test(o.name) && !/arm|guard|hub|well/i.test(o.name)) wheels.push(o); });
    const seed = hash2(Math.round(cx * 10), Math.round(cz * 10));
    let age = 0.3 + 0.75 * seed;
    if (wheels.length >= 4) age = 0.6 + 0.3 * seed;                  // parked vehicles: dusty
    const zone = {
      x: cx, z: cz, r: Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2 + 0.4,
      age, ground, height: Math.max(0.5, h), fresh: false, seed: seed * 13.7,
    };
    if (kind === 'terminal') { zone.age = 0.42; zone.r = Math.max(zone.r, 1.6); }
    if (kind === 'skyway') { zone.age = 0.9; zone.height = 12.5; }
    const flat = h < 0.1;                                            // a painted ring: no drift
    return { zone, flat, wheels: wheels.length >= 4 ? wheels : null, root, h };
  }

  let objects = [];   // [{ uuid, info, pts }]
  let lastSig = '', dirtyAt = -1, built = false;
  function survey() {
    const list = [];
    for (const child of dressing.group.children) {
      if (!child.visible) continue;
      const p = child.position;
      if (!inRegion(p.x, p.z)) continue;                             // the courier, far behind
      list.push([child, 'dressing']);
    }
    const terminal = scene.getObjectByName('terminal');
    if (terminal) list.push([terminal, 'terminal']);
    const skyway = scene.getObjectByName('skyway');
    if (skyway) list.push([skyway, 'skyway']);
    return list;
  }
  function signature(list) { return list.map(([o]) => o.uuid).join(','); }

  function rebuild(list, roverObj) {
    occ.fill(0); ruts.fill(0);
    const zones = [];
    for (const [obj, kind] of list) {
      let c = cache.get(obj.uuid);
      if (!c) {
        const info = describe(obj, kind);
        if (!info) continue;
        c = { info, pts: info.flat ? new Float32Array(0) : groundPoints(obj, info.zone.ground) };
        cache.set(obj.uuid, c);
      }
      zones.push(c.info.zone);
      const pts = c.pts;
      for (let k = 0; k < pts.length; k += 2) stamp(occ, pts[k], pts[k + 1], 0.1, 1);
      // tyre ruts: the vehicle drove in forwards (its local -Z) along a gentle curve, so its
      // tracks run out behind it
      if (c.info.wheels) {
        const ry = obj.rotation.y, fx = -Math.sin(ry), fz = -Math.cos(ry);
        const side = hash2(obj.position.x, obj.position.z) > 0.5 ? 1 : -1;
        for (const w of c.info.wheels) {
          w.getWorldPosition(v3);
          for (let s = 0; s < 30; s += 0.06) {
            const bend = side * s * s / (2 * 42);
            const x = v3.x - fx * s + -fz * bend, z = v3.z - fz * s + fx * bend;
            stamp(ruts, x, z, 0.16, 1 - 0.5 * (s / 30));
          }
        }
      }
    }
    // the rocks near the avenue get their own small drifts and tails
    const rocks = scene.getObjectByName('rocks');
    if (rocks) {
      const m = new THREE.Matrix4(), pos = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
      rocks.traverse((im) => {
        if (!im.isInstancedMesh) return;
        for (let k = 0; k < im.count; k++) {
          im.getMatrixAt(k, m); m.premultiply(im.matrixWorld); m.decompose(pos, q, sc);
          if (!inRegion(pos.x, pos.z)) continue;
          const r = Math.max(sc.x, sc.z) * 0.75;
          if (r > 0.08) stamp(occ, pos.x, pos.z, r, Math.min(1, r * 2.5));
        }
      });
    }
    // The years: one zone per object, nearest the visitor first (there are at most 32). The
    // craft is fresh, and comes before everything.
    zones.sort((A, B) => Math.hypot(A.x, A.z) - Math.hypot(B.x, B.z));
    if (roverObj) {
      const p = roverObj.position;
      zones.unshift({ x: p.x, z: p.z, r: 3.6, age: 0, ground: heightAt(p.x, p.z), height: 2.2, fresh: true, seed: 1 });
    }
    setWearZones(zones);

    // ---- the wind's work, in the wind frame (+i downwind)
    const dk = (len) => Math.exp(-TEXEL / len);
    const ob = a1; ob.set(occ); blur2(ob, NU, NV, 1, tmp);           // the footprint, softened
    const bank = sweepUp(ob, NU, NV, dk(1.4), a2);                    // upwind of things
    blur2(bank, NU, NV, 3, tmp);
    const scour = sweepDown(ob, NU, NV, dk(0.35), a3);                // hard in the lee
    const ring = near; ring.set(occ); blur2(ring, NU, NV, 4, tmp);    // round the flanks
    for (let k = 0; k < N; k++) {
      const o = Math.min(1, occ[k]);
      const outside = 1 - Math.min(1, ob[k] * 1.5);
      const flank = Math.max(0, ring[k] * 1.6 - o) * (1 - o);
      height[k] = (0.32 * bank[k] * (1 - 0.4 * o) - 0.09 * (Math.max(0, scour[k] - ob[k]) + 0.6 * flank) * outside);
    }
    // the tail: sand settling in the lee, a metre or two behind
    const t1 = sweepDown(ob, NU, NV, dk(2.6), a2), t2 = a3; sweepDown(ob, NU, NV, dk(0.7), t2);
    for (let k = 0; k < N; k++) height[k] += 0.28 * Math.max(0, t1[k] - t2[k]) * (1 - Math.min(1, occ[k]));
    blur2(height, NU, NV, 2, tmp);
    // how near an object is, and the wind shadow
    near.set(occ); blur2(near, NU, NV, 4, tmp);
    const shelter = sweepDown(ob, NU, NV, dk(4.5), a2);
    blur(shelter, NU, NV, 2, tmp);
    blur(ruts, NU, NV, 1, tmp);
    for (let k = 0; k < N; k++) {
      const h = Math.max(-0.28, Math.min(0.5, height[k]));
      height[k] = h;
      near[k] = Math.min(1, near[k] * 1.8);
      pix[k * 4] = Math.round(Math.max(0, Math.min(255, (0.5 + h / 1.2) * 255)));
      pix[k * 4 + 1] = Math.round(near[k] * 255);
      pix[k * 4 + 2] = Math.round(Math.min(1, ruts[k] * 1.3) * 255);
      pix[k * 4 + 3] = Math.round(Math.min(1, shelter[k] * (1 - Math.min(1, occ[k]))) * 255);
    }
    tex.needsUpdate = true;
    U.uSandMap.value = tex;
    U.uSandOrigin.value.copy(origin);
    U.uSandFrame.value.set(W.x / LU, W.y / LU, P.x / LV, P.y / LV);
    U.uSandTexel.value = TEXEL;
    if (motes) {
      const mu = motes.material.uniforms;
      mu.uSandMap.value = tex; mu.uSandOrigin.value.copy(origin);
      mu.uSandFrame.value.set(W.x / LU, W.y / LU, P.x / LV, P.y / LV);
      mu.uHasMap.value = 1;
    }
    built = true;
    pebblesDirty = true;
    if (clip) placeClip();
  }

  // ---- the grains (dust.js createMotes): they read the map too
  const motes = scene.getObjectByName('motes');
  if (motes && motes.material.uniforms) motes.material.uniforms.uWind.value.copy(W);

  // ---- pebbles near the camera
  const PEBBLES = low ? 0 : 240;
  let pebbles = null, pebbleGeo = null, pebbleMat = null, pebblesDirty = true, followCamera = null;
  const lastCell = new THREE.Vector2(1e9, 1e9);
  if (PEBBLES) {
    pebbleGeo = new THREE.IcosahedronGeometry(1, 0);
    const r = rand(311);
    const pp = pebbleGeo.attributes.position;
    for (let i = 0; i < pp.count; i++) pp.setXYZ(i, pp.getX(i) * (0.85 + 0.3 * r()), pp.getY(i) * (0.6 + 0.25 * r()), pp.getZ(i) * (0.85 + 0.3 * r()));
    if (pebbleGeo.index) pebbleGeo = pebbleGeo.toNonIndexed();
    pebbleGeo.computeVertexNormals();
    pebbleMat = createStoneMaterial(atmo, { colour: ctx.palette.rustShade, lit: ctx.palette.rust, detail: 1, rim: 0.7 });
    pebbles = new THREE.InstancedMesh(pebbleGeo, pebbleMat, PEBBLES);
    pebbles.name = 'pebbles-near';
    pebbles.frustumCulled = false;
    pebbles.count = 0;
    const col = new THREE.Color();
    for (let i = 0; i < PEBBLES; i++) pebbles.setColorAt(i, col.setRGB(0.3, 0.2, 0.16));
    scene.add(pebbles);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const dark = [0x3b / 255, 0x27 / 255, 0x20 / 255], rust = new THREE.Color(ctx.palette.rust);
    const place = (cam) => {
      const STEP = 0.36, R = 6.0;
      const ci = Math.floor(cam.x / STEP), cj = Math.floor(cam.z / STEP), n = Math.ceil(R / STEP);
      let k = 0;
      for (let dj = -n; dj <= n && k < PEBBLES; dj++) for (let di = -n; di <= n && k < PEBBLES; di++) {
        const i = ci + di, j = cj + dj;
        const h = hash2(i, j);
        const x = (i + hash2(j, i + 7)) * STEP, z = (j + hash2(i + 3, j + 11)) * STEP;
        if (Math.hypot(x - cam.x, z - cam.z) > R) continue;
        const [hd, nr] = built ? mapAt(x, z) : [0, 0];
        const scoured = hd < -0.02 ? 0.3 : 0;
        if (h > 0.3 + scoured || nr > 0.35) continue;
        let size = 0.007 + 0.026 * Math.pow(hash2(i * 3 + 1, j * 5 + 2), 3);
        if (hash2(i + 31, j - 17) > 0.96) size = 0.04 + 0.05 * hash2(i, j + 99);  // the odd stone, half buried
        const sink = size > 0.04 ? 0.5 : 0.3;
        p.set(x, heightAt(x, z) + hd - size * sink, z);
        e.set(hash2(i + 5, j) * 0.8, hash2(i, j + 5) * 6.28, hash2(i + 9, j + 2) * 0.8);
        q.setFromEuler(e);
        s.set(size * (0.8 + 0.5 * hash2(i + 2, j)), size * (0.6 + 0.4 * hash2(i, j + 2)), size);
        m.compose(p, q, s);
        pebbles.setMatrixAt(k, m);
        const t = hash2(i - 4, j + 4);
        col.setRGB(dark[0] + (rust.r - dark[0]) * t * 0.7, dark[1] + (rust.g - dark[1]) * t * 0.7, dark[2] + (rust.b - dark[2]) * t * 0.7);
        pebbles.setColorAt(k, col);
        k++;
      }
      pebbles.count = k;
      pebbles.instanceMatrix.needsUpdate = true;
      if (pebbles.instanceColor) pebbles.instanceColor.needsUpdate = true;
    };
    // Re-laid when the camera has moved half a metre: from update() (the camera as the scene
    // set it) and from onBeforeRender (a camera moved later, by a look-around or binoculars;
    // three.js calls it only while there is something to draw, hence both).
    followCamera = (cam) => {
      const high = cam.y - heightAt(cam.x, cam.z) > 5;
      if (high) { pebbles.count = 0; lastCell.set(1e9, 1e9); return; }
      const cx = Math.round(cam.x / 0.5), cz = Math.round(cam.z / 0.5);
      if (!pebblesDirty && cx === lastCell.x && cz === lastCell.y) return;
      lastCell.set(cx, cz); pebblesDirty = false;
      place(cam);
    };
    pebbles.onBeforeRender = (renderer, sc, camera) => followCamera(camera.position);
    followCamera(ctx.camera.position);
  }

  // ---- the paperclip that did not quite make it to the amnesty
  let clip = null, clipGeo = null, clipMat = null;
  if (!low) {
    const pts = [];
    const arc = (cx, cy, r, a0, a1) => { for (let k = 0; k <= 8; k++) { const a = a0 + (a1 - a0) * k / 8; pts.push(new THREE.Vector3(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0)); } };
    pts.push(new THREE.Vector3(0.2, 0.9, 0), new THREE.Vector3(0.2, -0.6, 0));
    arc(0, -1.0, 0.2, 0, -Math.PI);
    pts.push(new THREE.Vector3(-0.2, 0.5, 0));
    arc(0.2, 2.1, 0.4, Math.PI, 0);
    pts.push(new THREE.Vector3(0.6, 0.0, 0));
    arc(0, -1.6, 0.6, 0, -Math.PI);
    pts.push(new THREE.Vector3(-0.6, 1.5, 0));
    clipGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), 90, 0.05, 6, false);
    clipGeo.scale(0.015, 0.015, 0.015);
    clipMat = chrome({ roughness: 0.25, rust: 0.6 });
    clip = new THREE.Mesh(clipGeo, clipMat);
    clip.name = 'paperclip';
    clip.visible = false;
    scene.add(clip);
  }
  function placeClip() {
    const bin = dressing.group.getObjectByName('dressing:paperclip_amnesty');
    if (!bin) return;
    // a stride short of the bin, on the visitor's side, lying in the sand half buried
    const a = bin.rotation.y;
    const x = bin.position.x + Math.cos(a) * 0.55 + Math.sin(a) * 0.5, z = bin.position.z - Math.sin(a) * 0.55 + Math.cos(a) * 0.5;
    const [hd] = mapAt(x, z);
    clip.position.set(x, heightAt(x, z) + hd - 0.001, z);
    clip.rotation.set(-Math.PI / 2 + 0.3, 0, 2.1);   // tipped, one end under the sand
    clip.visible = true;
  }

  // ---- ?sand=b: the lifted sheet behind each gust front, as a low veil following the front
  let veil = null, veilGeo = null, veilMat = null;
  if (SAND_MODE) {
    veilGeo = new THREE.PlaneGeometry(1, 1, low ? 48 : 120, 3).translate(0, 0.5, 0);
    veilMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
      uniforms: { ...atmo, uCamAcr: { value: 0 }, uGround: { value: 0 }, uSpan: { value: 180 },
        uCol: { value: new THREE.Vector3(0.93, 0.72, 0.5) } },
      vertexShader: /* glsl */ `
        uniform float uCamAcr, uGround, uSpan, uTime;
        uniform vec2 uWindDir;
        varying vec3 vWorld; varying float vY, vX, vStr, vBehind;
        ${GUST_GLSL}
        void main() {
          vec2 W = uWindDir, P = vec2(-W.y, W.x);
          float acr = uCamAcr + position.x * uSpan;
          float k = floor(uTime / ${GUST.period.toFixed(1)}), tt = uTime - k * ${GUST.period.toFixed(1)};
          float str = 0.6 + 0.4 * gHash(vec2(k, 1.7));
          float f = gustFrontAt(acr, k) + ${GUST.speed.toFixed(1)} * tt;
          float y = position.y;
          // the sheet leans back from its lip: its top trails a few metres behind
          vec2 q = W * (f - 1.0 - y * 6.0) + P * acr;
          vec3 p = vec3(q.x, uGround + y * 2.1 * str, q.y);
          vWorld = p; vY = y; vX = position.x; vStr = str; vBehind = tt;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uCol;
        varying vec3 vWorld; varying float vY, vX, vStr, vBehind;
        ${SKY_GLSL}
        ${GUST_GLSL}
        void main() {
          vec2 W = uWindDir, P = vec2(-W.y, W.x);
          float acr = dot(vWorld.xz, P), al = dot(vWorld.xz, W);
          float streak = gNoise(vec2(acr * 0.8, vY * 3.0 - uTime * 2.0)) * 0.6 + gNoise(vec2(acr * 3.0 + al, vY * 9.0 - uTime * 4.0)) * 0.4;
          float a = (1.0 - smoothstep(0.1, 1.0, vY + 0.25 * streak)) * (0.35 + 0.65 * streak) * vStr;
          a *= smoothstep(0.5, 0.35, abs(vX)) * smoothstep(0.0, 2.0, vBehind);   // ends, and the first moment
          vec3 V = normalize(vWorld - cameraPosition);
          float toward = pow(max(dot(V, uSunDir), 0.0), 4.0);
          vec3 col = uCol * (0.85 + 0.25 * streak) + uSunGlow * toward * 0.4;
          float hz = hazeAmount(vWorld);
          col = mix(col, skyColor(normalize(vec3(V.x, max(V.y, 0.012), V.z)), 0.0), hz);
          a *= 0.8 * (1.0 - hz * 0.5) * smoothstep(0.6, 3.0, length(vWorld - cameraPosition));
          if (a < 0.004) discard;
          gl_FragColor = vec4(col, a);
        }`,
    });
    veil = new THREE.Mesh(veilGeo, veilMat);
    veil.name = 'sand-veil';
    veil.frustumCulled = false;
    veil.renderOrder = 2;
    scene.add(veil);
  }

  // ---- quality
  const applyQuality = () => {
    low = ctx.quality && ctx.quality.name === 'low';
    U.uDetail.value = low ? 0 : 1;
    U.uStreamers.value = low ? 0.6 : 1;
    atmo.uHazeBanks.value = low ? 0.6 : 1;
    if (pebbles) pebbles.visible = !low;
  };
  applyQuality();
  const offQ = ctx.events && ctx.events.on ? ctx.events.on('quality:change', applyQuality) : null;

  let roverObj = null, scorchBuilt = 0, idleSince = -1;
  return {
    update(frame) {
      const t = frame.t;
      // the clock of everything that blows (frozen under reduced motion)
      atmo.uTime.value = reduced ? 37 : t;
      setWearOn(true);
      setWearSun(atmo.uSunDir.value);
      setWearDefault(0.55);
      if (!driftTinted) tintDrift();
      if (followCamera && pebbles.visible) followCamera(ctx.camera.position);
      if (veil) {
        const c = ctx.camera.position;
        veilMat.uniforms.uCamAcr.value = c.x * P.x + c.z * P.y;
        veilMat.uniforms.uGround.value = heightAt(c.x, c.z);
      }

      // the set changes as objects arrive: rebuild the map once they have settled for a moment
      if (!roverObj) {
        roverObj = scene.getObjectByName('rover');
        // until the first map is built, the craft at least is known to be fresh
        if (roverObj && !built) {
          const p = roverObj.position;
          setWearZones([{ x: p.x, z: p.z, r: 3.6, age: 0, ground: heightAt(p.x, p.z), height: 2.2, fresh: true, seed: 1 }]);
        }
      }
      const list = survey();
      const sig = signature(list);
      const now = performance.now();
      if (sig !== lastSig) { lastSig = sig; dirtyAt = now; }
      if (dirtyAt >= 0 && now - dirtyAt > 350) { dirtyAt = -1; rebuild(list, roverObj); }

      // The landing, read from the craft itself (not from film times, which may be retimed):
      // the scorch builds while its jets are within a couple of metres of the sand, then
      // softens over minutes behind the chat; the ruts soften too.
      const idle = frame.phase === 'idle';
      if (idle && idleSince < 0) idleSince = t;
      if (roverObj) {
        const jetsOnSand = roverObj.position.y < 2.0;
        if (idle) scorchBuilt = 1;
        else if (jetsOnSand && frame.dt > 0) scorchBuilt = Math.min(1, scorchBuilt + frame.dt / 0.6);
        const since = idleSince < 0 ? 0 : Math.max(0, t - idleSince);
        const scorch = scorchBuilt * (reduced ? 0.8 : 0.45 + 0.55 * Math.exp(-since / 300));
        U.uScorch.value.set(roverObj.position.x, roverObj.position.z, 3.3, scorch);
        U.uSoften.value = reduced ? 0.75 : 0.45 + 0.35 * Math.exp(-since / 900);
      }
    },
    dispose() {
      if (offQ) offQ();
      if (pebbles) { scene.remove(pebbles); pebbleGeo.dispose(); pebbleMat.dispose(); pebbles.dispose(); }
      if (clip) { scene.remove(clip); clipGeo.dispose(); clipMat.dispose(); }
      if (veil) { scene.remove(veil); veilGeo.dispose(); veilMat.dispose(); }
      tex.dispose();
      setWearOn(false);
      setWearZones([]);
    },
  };
}
