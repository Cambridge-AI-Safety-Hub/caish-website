// M-6, the Bureau motor pool's Mars car. Owner: PROPS. Interface: intro-design.md, "Props".
// Metres, +Y up, faces -Z, origin on the ground under the middle of the wheelbase.
//
// The design, before the model (art-direction.md, "The craft"):
//   Silhouette. A long, low moulded pebble, 3.5 m by 1.85 m, a soft wedge at the nose and a
//   round tail, sitting on six fat tyres held well outboard on swing arms, like a lunar buggy.
//   A teal bubble rises from the front of the roof. Luggage is strapped to a chrome rack
//   behind it, and a whip aerial with a ball tip stands at the back corner.
//   Proportions. Body 1.0 m deep from belly to roof, the bubble 0.5 m above that. Wheels a
//   third of the body's length apart. The beltline sits just below the middle of the body, so
//   the car looks planted, not tall.
//   Colour. Mustard moulded shell above the beltline, a cream sill below it, one raised
//   tangerine band round the whole car at the beltline. Walnut underneath. Chrome is thin:
//   bumpers, rings, rails, arms, the aerial.
//   The three things a viewer remembers:
//     1. The bubble: tinted teal, a chrome ring at its foot, a cream bench and an amber-lit
//        dash inside it.
//     2. The face: two bug-eye lamps in moulded pods on the bonnet (the Frogeye Sprite, a
//        British motor-pool car after all), a chrome blade bumper and a cream number plate.
//     3. The wheels: balloon tyres under mustard mudguards, with domed cream hubcaps that
//        carry the Bureau's ring-and-dot in tangerine.
//   And the joke, played straight: the roundel on the door, the stencilled unit number M-6,
//   UK-style number plates, and a small riveted property tag on the sill.
//
// Every form is a fillet: the shell is a lofted superellipse (no edge anywhere), trim is swept
// rounded profiles, the rest are lathes, capsules and rounded boxes. Materials come from
// core/materials.js: plastic (shell), enamel (cream), lacquer (tangerine), chrome, rubber, glass,
// phosphor (lamps). Everything static is merged per material, with vertex colours.
// Draw calls: 17 (8 merged body meshes, decals, lamp halos, 6 instanced wheel parts and arms,
// the aerial), plus 2 for the jets while firing. Triangles: about 56 000 high, 20 000 low.
// Geometry and textures are cached at module level, so a second rover is nearly free.

import * as THREE from 'three';
import { RoundedBoxGeometry } from '../vendor/RoundedBoxGeometry.js';
import { mergeParts, at, rodMatrix, glowTexture, sharedCache } from './lib/geo.js';
import * as M from '../core/materials.js';
import { palette as PAL } from '../core/palette.js';
import { loadModel } from './models.js';

// ---------------------------------------------------------------- dimensions

const TYRE_R = 0.34, TYRE_W = 0.3;
const WX = 1.13;                       // wheel centre, distance from the middle
const WZ = [-1.12, 0, 1.12];
// the shell: a stack of superellipse plan sections lofted along Y
const B = {
  yc: 0.97, Hu: 0.49, Hd: 0.49,        // middle height, half-heights above and below it
  mu: 7, md: 3.4,                      // vertical exponents: a flat roof, a soft rounded belly
  A0: 0.92, tumble: 0.085,             // half-width, and how much the sides lean in above the beltline
  Bf0: 1.76, wedge: 0.6, yW: 0.7,      // nose length, and how fast the nose leans back above yW
  Bb0: 1.66, rake: 0.14,               // tail length, and its lean
  nF: 2.35, nB: 3.4,                   // plan exponents: a rounder nose, a squarer tail
};
const YTOP = B.yc + B.Hu, YBOT = B.yc - B.Hd;
const BELT = [0.862, 0.948];           // the tangerine band
const Y_UNDER = 0.585;                 // walnut below this
const Y_SPLIT = 0.905;                 // cream below, mustard above (hidden under the band)
const CANOPY = { zc: -0.2, A: 0.6, Bf: 0.7, Bb: 0.58, n: 2.5, top: 1.98, lean: 0.14 };
const DESCENT_Y = 0.36;                // where the descent flames start (nozzle exits)
const DESCENT_XZ = [[-0.6, -0.56], [0.6, -0.56], [-0.6, 0.56], [0.6, 0.56]];
const CRUISE_X = [-0.32, 0.32];
const CRUISE_Y = 1.07;
const PIVOTS = [-0.62, 0.0, 0.62];     // swing-arm pivots on the sill, one per wheel pair
const PIVOT_X = 0.86, PIVOT_Y = 0.7;

// colours (display sRGB, converted by THREE.Color)
const C = {
  mustard: PAL.mustard, cream: PAL.cream, tang: PAL.tangerine, walnut: PAL.walnut,
  chrome: 0xffffff, nozzle: 0x3b2a20, rubber: 0x2b1e17, teal: PAL.teal,
};

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const spow = (v, e) => Math.sign(v) * Math.pow(Math.abs(v), e);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// ---------------------------------------------------------------- the shell's mathematics

// The plan section at vertical parameter phi (-pi/2 belly pole .. +pi/2 roof pole).
function section(phi) {
  const s = Math.sin(phi), c = Math.cos(phi);
  const up = s >= 0, m = up ? B.mu : B.md;
  const y = B.yc + (up ? B.Hu : B.Hd) * spow(s, 2 / m);
  const k = Math.pow(Math.abs(c), 2 / m);
  const d = y - B.yW, soft = (d + Math.sqrt(d * d + 0.014)) / 2;
  return {
    y,
    A: B.A0 * k * (1 - B.tumble * smooth(B.yc - 0.06, YTOP, y)),
    Bf: (B.Bf0 - B.wedge * soft) * k,
    Bb: (B.Bb0 - B.rake * Math.max(0, y - B.yc)) * k,
  };
}
function phiOfY(y) {
  const up = y >= B.yc;
  const t = clamp((y - B.yc) / (up ? B.Hu : B.Hd), -1, 1);
  return Math.asin(spow(t, (up ? B.mu : B.md) / 2));
}
// A point on the plan section S at angle th (0 = +X side, 3pi/2 = the nose, pi/2 = the tail).
function plan(S, th, out = V(0, 0, 0)) {
  const c = Math.cos(th), s = Math.sin(th);
  const n = s < 0 ? B.nF : B.nB;
  out.set(S.A * spow(c, 2 / n), S.y, (s < 0 ? S.Bf : S.Bb) * spow(s, 2 / n));
  return out;
}
function surf(phi, th, out) { return plan(section(phi), th, out); }
// The outward normal of the shell at (phi, th), by finite differences.
function surfNormal(phi, th, out = V(0, 0, 0)) {
  const e = 1e-3;
  const a = surf(phi, th - e, V()), b = surf(phi, th + e, V());
  const c = surf(clamp(phi - e, -1.5707, 1.5707), th, V()), d = surf(clamp(phi + e, -1.5707, 1.5707), th, V());
  out.crossVectors(b.sub(a), d.sub(c)).normalize();
  const p = surf(phi, th, V());
  if (out.dot(V(p.x, p.y - B.yc, p.z)) < 0) out.negate();
  return out;
}
function insideSection(S, x, z) {
  const n = z < 0 ? B.nF : B.nB, L = z < 0 ? S.Bf : S.Bb;
  if (S.A <= 0 || L <= 0) return false;
  return Math.pow(Math.abs(x) / S.A, n) + Math.pow(Math.abs(z) / L, n) <= 1;
}
// Height of the roof (or the belly) above the point (x, z).
function shellY(x, z, top = true) {
  let lo = 0, hi = top ? 1.5707 : -1.5707;
  for (let i = 0; i < 28; i++) {
    const mid = (lo + hi) / 2;
    if (insideSection(section(mid), x, z)) lo = mid; else hi = mid;
  }
  return section(lo).y;
}
// The angle th on the section S where the shell reaches x (front or back half).
function thAtX(S, x, front) {
  let lo = Math.PI, hi = front ? 2 * Math.PI : 0;
  // front half: th runs pi..2pi and x rises from -A to A. Back half: th runs pi..0, x rises too.
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (plan(S, mid).x < x) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}
// The angle th on section S where the shell reaches z, on the given side (+1 = +X).
function thAtZ(S, z, side) {
  let lo = side > 0 ? -Math.PI / 2 : 3 * Math.PI / 2, hi = side > 0 ? Math.PI / 2 : Math.PI / 2;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (plan(S, mid).z < z) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}
// A frame on the shell surface: { p, n } at height y, at x on the nose or tail.
function onFace(x, y, front) {
  const phi = phiOfY(y), th = thAtX(section(phi), x, front);
  return { p: surf(phi, th, V()), n: surfNormal(phi, th) };
}
function onFlank(z, y, side) {
  const phi = phiOfY(y), th = thAtZ(section(phi), z, side);
  return { p: surf(phi, th, V()), n: surfNormal(phi, th) };
}

// ---------------------------------------------------------------- geometry helpers

// The lofted shell, split into three bands (walnut belly, cream sill, mustard body) with smooth
// normals across the splits.
function buildShell(I, J) {
  const phis = [];
  for (let j = 1; j < J; j++) phis.push(-Math.PI / 2 + (Math.PI * j) / J);
  for (const y of [Y_UNDER, Y_SPLIT]) phis.push(phiOfY(y));
  // a few extra rings where the roof rolls over and the belly tucks, the tightest curves
  for (const y of [YTOP - 0.002, YTOP - 0.008, YTOP - 0.02, YBOT + 0.004, YBOT + 0.015]) phis.push(phiOfY(y));
  phis.sort((a, b) => a - b);
  const R = phis.length;
  const pos = new Float32Array((R * I + 2) * 3);
  const p = V(0, 0, 0);
  for (let r = 0; r < R; r++) {
    const S = section(phis[r]);
    for (let i = 0; i < I; i++) {
      plan(S, (i / I) * Math.PI * 2, p);
      p.toArray(pos, (r * I + i) * 3);
    }
  }
  const bot = R * I, top = R * I + 1;
  pos.set([0, YBOT, 0], bot * 3); pos.set([0, YTOP, 0], top * 3);
  const tri = [];
  const ringY = phis.map((ph) => section(ph).y);
  const band = (y) => (y < Y_UNDER ? 0 : y < Y_SPLIT ? 1 : 2);
  for (let i = 0; i < I; i++) tri.push([0, bot, (i + 1) % I, i]);
  for (let r = 0; r < R - 1; r++) {
    const b = band((ringY[r] + ringY[r + 1]) / 2);
    for (let i = 0; i < I; i++) {
      const a0 = r * I + i, a1 = r * I + (i + 1) % I, b0 = a0 + I, b1 = a1 + I;
      tri.push([b, a0, a1, b1], [b, a0, b1, b0]);
    }
  }
  for (let i = 0; i < I; i++) tri.push([2, (R - 1) * I + i, (R - 1) * I + (i + 1) % I, top]);
  // normals on the whole closed surface
  const all = new THREE.BufferGeometry();
  all.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  all.setIndex(tri.map((t) => t.slice(1)).flat());
  all.computeVertexNormals();
  let sum = 0;
  { const P = all.attributes.position, Nn = all.attributes.normal;
    for (let i = 0; i < R * I; i += 7) sum += Nn.getX(i) * P.getX(i) + Nn.getY(i) * (P.getY(i) - B.yc) + Nn.getZ(i) * P.getZ(i); }
  if (sum < 0) {
    for (const t of tri) { const x = t[2]; t[2] = t[3]; t[3] = x; }
    all.setIndex(tri.map((t) => t.slice(1)).flat());
    all.computeVertexNormals();
  }
  const nor = all.attributes.normal.array;
  nor.set([0, -1, 0], bot * 3); nor.set([0, 1, 0], top * 3);
  all.dispose();
  // one compact geometry per band
  return [0, 1, 2].map((b) => {
    const map = new Map(), P = [], N = [], idx = [];
    for (const t of tri) {
      if (t[0] !== b) continue;
      for (const v of t.slice(1)) {
        if (!map.has(v)) { map.set(v, P.length / 3); P.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); N.push(nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]); }
        idx.push(map.get(v));
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    g.setIndex(idx);
    return g;
  });
}

// A 2D profile swept along a path. path: [{ p, u, v }] where u, v are the profile's axes at that
// point. profile: [[a, b]] (p + u*a + v*b), as a closed loop when closedProfile.
function sweep(path, profile, { closedPath = false, closedProfile = true, caps = false } = {}) {
  const P = [], idx = [];
  const np = profile.length, nq = path.length;
  for (const f of path) for (let [a, b] of profile) {
    a *= f.sa ?? 1; b *= f.sb ?? 1;
    P.push(f.p.x + f.u.x * a + f.v.x * b, f.p.y + f.u.y * a + f.v.y * b, f.p.z + f.u.z * a + f.v.z * b);
  }
  const segQ = closedPath ? nq : nq - 1, segP = closedProfile ? np : np - 1;
  for (let q = 0; q < segQ; q++) for (let k = 0; k < segP; k++) {
    const q1 = (q + 1) % nq, k1 = (k + 1) % np;
    const a = q * np + k, b = q * np + k1, c = q1 * np + k1, d = q1 * np + k;
    idx.push(a, d, b, b, d, c);
  }
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  if (closedProfile) outwards(g, (p, n, i) => n.dot(p.sub(path[Math.floor(i / np)].p)));
  if (caps && !closedPath) {
    // round end caps: the profile's centre pushed out a little along the path, as a fan
    const parts = [g];
    for (const end of [0, nq - 1]) {
      const f = path[end], dir = (end === 0 ? path[0].p.clone().sub(path[1].p) : path[nq - 1].p.clone().sub(path[nq - 2].p)).normalize();
      const cp = [], ci = [];
      const ctr = f.p.clone().addScaledVector(dir, 0.35 * profileRadius(profile));
      cp.push(ctr.x, ctr.y, ctr.z);
      for (let [a, b] of profile) { a *= f.sa ?? 1; b *= f.sb ?? 1; cp.push(f.p.x + f.u.x * a + f.v.x * b, f.p.y + f.u.y * a + f.v.y * b, f.p.z + f.u.z * a + f.v.z * b); }
      for (let k = 0; k < np; k++) {
        const k1 = (k + 1) % np;
        if (end === 0) ci.push(0, 1 + k, 1 + k1); else ci.push(0, 1 + k1, 1 + k);
      }
      const cg = new THREE.BufferGeometry();
      cg.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3));
      cg.setIndex(ci);
      cg.computeVertexNormals();
      // the cap's winding depends on the profile's direction: point it outwards
      const n0 = new THREE.Vector3().fromBufferAttribute(cg.attributes.normal, 0);
      if (n0.dot(dir) < 0) { cg.setIndex(ci.map((_, i) => ci[i - (i % 3) + [0, 2, 1][i % 3]])); cg.computeVertexNormals(); }
      parts.push(cg);
    }
    g = joinGeos(parts);
  }
  return g;
}
const profileRadius = (pr) => Math.max(...pr.map(([a, b]) => Math.hypot(a, b)));
// Flips a geometry's winding if its normals point inwards. test(p, n, i) > 0 means outwards.
function outwards(g, test) {
  const P = g.attributes.position, N = g.attributes.normal, p = V(0, 0, 0), n = V(0, 0, 0);
  let sum = 0;
  for (let i = 0; i < P.count; i++) { p.fromBufferAttribute(P, i); n.fromBufferAttribute(N, i); sum += Math.sign(test(p, n, i)); }
  if (sum >= 0) return g;
  const a = g.index.array;
  for (let k = 0; k < a.length; k += 3) { const t = a[k + 1]; a[k + 1] = a[k + 2]; a[k + 2] = t; }
  g.computeVertexNormals();
  return g;
}
function joinGeos(list) {
  const P = [], N = [], idx = [];
  let base = 0;
  for (const g of list) {
    const p = g.attributes.position.array, n = g.attributes.normal.array;
    for (let i = 0; i < p.length; i++) { P.push(p[i]); N.push(n[i]); }
    for (const i of g.index.array) idx.push(i + base);
    base += p.length / 3;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  out.setIndex(idx);
  return out;
}
// A superellipse loop, half-sizes a and b, exponent n, k points (for sweep profiles).
function supLoop(a, b, n, k, ox = 0, oy = 0) {
  const out = [];
  for (let i = 0; i < k; i++) {
    const t = (i / k) * Math.PI * 2;
    out.push([ox + a * spow(Math.cos(t), 2 / n), oy + b * spow(Math.sin(t), 2 / n)]);
  }
  return out;
}
// The matrix that takes local +Y to direction `dir`, origin at `p`.
function alongY(p, dir) {
  const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.clone().normalize());
  return new THREE.Matrix4().compose(p, q, V(1, 1, 1));
}
// A lathe (around +Y) from [[r, y]] points.
const lathe = (pts, seg) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(Math.max(r, 1e-4), y)), seg);
// the same, for a profile listed from the top down (a dome from its crown to its rim)
const latheR = (pts, seg) => lathe([...pts].reverse(), seg);
const rbox = (w, h, d, r, seg = 3) => new RoundedBoxGeometry(w, h, d, seg, r);

// ---------------------------------------------------------------- the model

// A round lamp, axis +Y in the frame m, rim of radius r at y = 0.1: a reflector bowl that glows
// from a hot centre to an amber rim, and a bulb. (A glass cover only greyed it under the grade.)
function lampInside(add, m, r, seg, tint = null) {
  const inv = m.clone().invert(), q = V(0, 0, 0);
  // The grade rolls everything over about 1 onto the same amber, so the gradient lives below it:
  // a cream-hot centre a little over 1 (it blooms), falling to a dim amber at the rim.
  const hot = new THREE.Color(tint ?? PAL.phosphorHot).multiplyScalar(tint ? 2.0 : 1.5);
  const rim = new THREE.Color(tint ?? PAL.phosphor).multiplyScalar(tint ? 0.5 : 0.3);
  const grad = (x, y, z, nx, ny, nz, c) => {
    q.set(x, y, z).applyMatrix4(inv);
    const t = Math.min(1, Math.hypot(q.x, q.z) / r);
    return c.copy(hot).lerp(rim, smooth(0.35, 1.0, t));
  };
  const bowl = [];
  for (let i = 0; i <= 6; i++) { const t = i / 6; bowl.push([0.02 + (r - 0.02) * t, 0.1 - 0.05 * (1 - t * t)]); }
  add('glow', latheR(bowl, seg(24)), 0xffffff, m, 1, grad);
  add('glow', new THREE.SphereGeometry(r * 0.22, seg(12), seg(8)), 0xffffff, m.clone().multiply(at(0, 0.065, 0)), 1, () => hot.clone().multiplyScalar(2.2));
}

function buildGeometry(detail) {
  const hi = detail === 'high';
  const S = hi ? 1 : 0.5; // segment scale
  const seg = (n) => Math.max(6, Math.round(n * S));
  const parts = { mustard: [], cream: [], tang: [], chrome: [], rubber: [], walnut: [], glow: [], glass: [] };
  const rb = (w, h, d, r, sg = 3) => rbox(w, h, d, r, hi ? sg : Math.max(1, sg - 2));
  const add = (mat, geo, color, matrix, gain = 1, colorFn) => parts[mat].push({ geo, color, matrix, colorFn: colorFn ?? (gain === 1 ? undefined : (x, y, z, nx, ny, nz, c) => c.multiplyScalar(gain)) });

  // ---- the shell ----
  const [under, sill, body] = buildShell(hi ? 96 : 48, hi ? 44 : 22);
  add('rubber', under, C.walnut);
  add('cream', sill, C.cream);
  add('mustard', body, C.mustard);

  // ---- the tangerine band: a raised, rounded strip round the whole car ----
  {
    const N = hi ? 120 : 60, prof = [];
    const h = (BELT[1] - BELT[0]) / 2, ym = (BELT[0] + BELT[1]) / 2;
    const steps = hi ? 8 : 4;
    for (let i = 0; i <= steps; i++) {
      const t = -Math.PI / 2 + (Math.PI * i) / steps; // bottom edge round the face to the top edge
      prof.push([0.004 + 0.011 * Math.pow(Math.cos(t), 0.45), h * spow(Math.sin(t), 0.8)]);
    }
    const path = [];
    for (let i = 0; i < N; i++) {
      const th = (i / N) * Math.PI * 2;
      // the shell is not vertical at the nose: follow it at each height of the profile
      path.push({ th });
    }
    const P = [], idx = [];
    for (const f of path) for (const [a, b] of prof) {
      const phi = phiOfY(ym + b);
      const p = surf(phi, f.th, V()), n = surfNormal(phi, f.th);
      P.push(p.x + n.x * a, p.y + n.y * a, p.z + n.z * a);
    }
    const np = prof.length;
    for (let q = 0; q < N; q++) for (let k = 0; k < np - 1; k++) {
      const q1 = (q + 1) % N;
      const a = q * np + k, b = q * np + k + 1, c = q1 * np + k + 1, d = q1 * np + k;
      idx.push(a, b, d, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    outwards(g, (p, n) => n.x * p.x + n.z * p.z);
    add('tang', g, 0xe0632b);
  }

  // ---- the bubble canopy, its chrome foot ring, and what is inside ----
  const canopyBase = [];
  {
    const I = hi ? 56 : 32, J = hi ? 16 : 9;
    const base = [];
    for (let i = 0; i < I; i++) {
      const th = (i / I) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
      const x = CANOPY.A * spow(c, 2 / CANOPY.n), z = CANOPY.zc + (s < 0 ? CANOPY.Bf : CANOPY.Bb) * spow(s, 2 / CANOPY.n);
      base.push(V(x, shellY(x, z) - 0.004, z));
    }
    canopyBase.push(...base);
    const P = [];
    for (let j = 0; j < J; j++) {
      const ph = (j / J) * Math.PI / 2;
      const sc = Math.pow(Math.cos(ph), 0.72), h = Math.pow(Math.sin(ph), 1.15);
      for (const b of base) {
        P.push(b.x * sc, b.y + (CANOPY.top - b.y) * h, CANOPY.zc + (b.z - CANOPY.zc) * sc + CANOPY.lean * h);
      }
    }
    P.push(0, CANOPY.top, CANOPY.zc + CANOPY.lean);
    const idx = [], topI = J * I;
    for (let j = 0; j < J - 1; j++) for (let i = 0; i < I; i++) {
      const a = j * I + i, b = j * I + (i + 1) % I, c = b + I, d = a + I;
      idx.push(a, d, b, b, d, c);
    }
    for (let i = 0; i < I; i++) idx.push((J - 1) * I + i, topI, (J - 1) * I + (i + 1) % I);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    // orient outwards
    const n0 = V(0, 0, 0).fromBufferAttribute(g.attributes.normal, topI);
    if (n0.y < 0) { const a = g.index.array; for (let k = 0; k < a.length; k += 3) { const t = a[k + 1]; a[k + 1] = a[k + 2]; a[k + 2] = t; } g.computeVertexNormals(); }
    add('glass', g, C.teal);
    // the foot ring: a chrome half-round following the base
    const ring = base.map((p, i) => {
      const prev = base[(i + I - 1) % I], next = base[(i + 1) % I];
      const t = next.clone().sub(prev).normalize();
      const out = V(t.z, 0, -t.x).normalize(); // outward for this winding (checked below)
      if (out.dot(V(p.x, 0, p.z - CANOPY.zc)) < 0) out.negate();
      return { p: p.clone().add(V(0, 0.004, 0)), u: out, v: V(0, 1, 0) };
    });
    add('chrome', sweep(ring, supLoop(0.026, 0.024, 2.2, hi ? 8 : 6), { closedPath: true }), C.chrome);
  }
  {
    // inside: a cream bench, a walnut dash with an amber instrument strip, a chrome yoke
    const yb = shellY(0, 0);
    add('cream', rb(0.86, 0.1, 0.32, 0.04, 2), C.cream, at(0, yb + 0.06, 0.04));
    add('cream', rb(0.86, 0.26, 0.09, 0.04, 2), C.cream, at(0, yb + 0.2, 0.2, -0.22, 0, 0));
    add('walnut', rb(0.96, 0.12, 0.22, 0.045, 2), C.walnut, at(0, yb + 0.07, -0.6, 0.25, 0, 0));
    add('glow', rb(0.56, 0.02, 0.05, 0.008, 2), PAL.phosphor, at(0, yb + 0.135, -0.57, 0.25, 0, 0), 1.5);
    for (const x of [-0.3, 0.3]) add('glow', new THREE.CylinderGeometry(0.035, 0.035, 0.012, seg(16)), PAL.phosphorHot, at(x, yb + 0.13, -0.56, 0.25, 0, 0), 1.2);
    add('chrome', new THREE.TorusGeometry(0.085, 0.012, seg(8), seg(24)), C.chrome, at(0, yb + 0.22, -0.44, -0.5, 0, 0));
    add('chrome', new THREE.CylinderGeometry(0.014, 0.014, 0.16, seg(8)), C.chrome, at(0, yb + 0.16, -0.5, -0.5 + Math.PI / 2, 0, 0));
  }

  // ---- the bug-eye lamps: moulded pods on the bonnet, chrome bezels, lit reflectors ----
  const lampPts = [];
  for (const sx of [-1, 1]) {
    const f = onFace(sx * 0.47, 1.17, true);
    const axis = f.n.clone().multiplyScalar(0.35).add(V(sx * 0.05, 0.12, -1)).normalize();
    const base = f.p.clone().addScaledVector(axis, -0.02);
    const m = alongY(base, axis);
    add('mustard', lathe([[0.0, -0.1], [0.135, -0.1], [0.14, 0.0], [0.138, 0.05], [0.132, 0.085], [0.122, 0.1], [0.11, 0.104]], seg(24)), C.mustard, m);
    add('chrome', new THREE.TorusGeometry(0.104, 0.016, seg(8), seg(28)), C.chrome, m.clone().multiply(at(0, 0.104, 0, Math.PI / 2, 0, 0)));
    // the lamp: a lit reflector bowl, hot at its centre, and a bulb
    lampInside(add, m, 0.098, seg);
    lampPts.push({ p: base.clone().addScaledVector(axis, 0.16), color: PAL.phosphorHot, size: 0.55 });
  }
  // tail lamps: round tangerine lenses in chrome bezels, set into the tail
  for (const sx of [-1, 1]) {
    const f = onFace(sx * 0.66, 1.1, false);
    const m = alongY(f.p.clone().addScaledVector(f.n, -0.01), f.n);
    add('chrome', new THREE.TorusGeometry(0.075, 0.013, seg(8), seg(28)), C.chrome, m.clone().multiply(at(0, 0.012, 0, Math.PI / 2, 0, 0)));
    lampInside(add, m.clone().multiply(at(0, -0.075, 0)), 0.07, seg, PAL.tangerine);
    lampPts.push({ p: f.p.clone().addScaledVector(f.n, 0.05), color: PAL.tangerine, size: 0.32 });
  }
  // running lamps: small amber domes at the four corners of the band
  for (const [x, front] of [[-0.55, true], [0.55, true], [-0.6, false], [0.6, false]]) {
    const y = (BELT[0] + BELT[1]) / 2;
    const phi = phiOfY(y), S0 = section(phi);
    // at the corner, where the band turns: 50 degrees round from the side
    const th = front ? (x > 0 ? 2 * Math.PI - 0.55 : Math.PI + 0.55) : (x > 0 ? 0.6 : Math.PI - 0.6);
    const p = plan(S0, th), n = surfNormal(phi, th);
    add('glow', new THREE.SphereGeometry(0.03, seg(12), seg(8)), PAL.phosphor, at(p.x + n.x * 0.014, p.y, p.z + n.z * 0.014), 1.8);
    lampPts.push({ p: p.clone().addScaledVector(n, 0.04), color: PAL.phosphor, size: 0.2 });
  }

  // ---- the bonnet's chrome spine, ending in the Bureau's ring and dot ----
  {
    const N = hi ? 24 : 12, path = [];
    const zA = CANOPY.zc - CANOPY.Bf + 0.05;
    const yEnd = 1.1;
    for (let i = 0; i <= N; i++) {
      // walk down the bonnet's centreline from the canopy's foot to just above the band
      const t = i / N, y = shellY(0, zA) + (yEnd - shellY(0, zA)) * t;
      const f = t === 0 ? { p: V(0, shellY(0, zA), zA), n: V(0, 1, 0) } : onFace(0, y, true);
      if (f.p.z > zA) { f.p.z = zA; f.p.y = shellY(0, zA); }
      path.push({ p: f.p.clone(), n: f.n.clone() });
    }
    const fr = path.map((f, i) => {
      const nb = path[Math.min(N, i + 1)].p.clone().sub(path[Math.max(0, i - 1)].p).normalize();
      const u = V(1, 0, 0), v = f.n.clone().sub(nb.clone().multiplyScalar(f.n.dot(nb))).normalize();
      const t = i / N, taper = 0.55 + 0.45 * Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.5);
      return { p: f.p, u, v, sa: taper, sb: 1 };
    });
    add('chrome', sweep(fr, supLoop(0.022, 0.012, 2.4, hi ? 8 : 6, 0, 0.004), { caps: true }), C.chrome);
    const badge = onFace(0, 1.04, true);
    const bm = alongY(badge.p.clone().addScaledVector(badge.n, 0.004), badge.n);
    add('chrome', new THREE.CylinderGeometry(0.07, 0.074, 0.016, seg(32)), C.chrome, bm);
    add('tang', new THREE.TorusGeometry(0.046, 0.009, seg(8), seg(28)), PAL.tangerine, bm.clone().multiply(at(0, 0.011, 0, Math.PI / 2, 0, 0)));
    add('tang', new THREE.SphereGeometry(0.016, seg(12), seg(8)), PAL.tangerine, bm.clone().multiply(at(0, 0.008, 0, 0, 0, 0, 1, 0.5, 1)));
  }

  // ---- bumpers: chrome blades that wrap round nose and tail, with overriders ----
  for (const front of [true, false]) {
    const y = 0.64, phi = phiOfY(y), Sx = section(phi);
    const mid = front ? 1.5 * Math.PI : 0.5 * Math.PI, span = front ? 1.0 : 1.05;
    const N = hi ? 24 : 12, path = [];
    for (let i = 0; i <= N; i++) {
      const th = mid - span + (2 * span * i) / N;
      const p = plan(Sx, th), n = surfNormal(phi, th);
      const u = V(n.x, 0, n.z).normalize();
      path.push({ p: p.clone().addScaledVector(u, 0.03), u, v: V(0, 1, 0) });
    }
    add('chrome', sweep(path, supLoop(0.03, 0.042, 3.2, hi ? 12 : 8, 0.02, 0), { caps: true }), C.chrome);
    for (const d of [-0.42, 0.42]) {
      const th = mid + d;
      const p = plan(Sx, th), n = surfNormal(phi, th), u = V(n.x, 0, n.z).normalize();
      add('chrome', new THREE.CapsuleGeometry(0.028, 0.13, hi ? 3 : 2, seg(10)), C.chrome, at(p.x + u.x * 0.09, y + 0.01, p.z + u.z * 0.09));
    }
  }

  // ---- number plates, front and back: cream with a walnut rim (the lettering is a decal) ----
  const plates = [];
  for (const front of [true, false]) {
    const f = onFace(0, 0.765, front);
    const n = V(f.n.x, f.n.y * 0.4, f.n.z).normalize();
    const m = alongY(f.p.clone().addScaledVector(n, 0.004), n);
    add('walnut', rb(0.43, 0.024, 0.115, 0.01, 2), C.walnut, m);
    add('cream', rb(0.41, 0.026, 0.096, 0.008, 2), C.cream, m.clone().multiply(at(0, 0.002, 0)));
    plates.push({ m: m.clone().multiply(at(0, 0.0165, 0)), front });
  }

  // ---- cruise nozzles in the tail, descent nozzles under the sills ----
  const bell = (r0, r1, L) => lathe([
    [r0 * 0.6, L * 0.1], [r0 * 0.95, L * 0.35], [r1 * 0.92, L * 0.98], [r1 * 0.98, L * 1.0], // inside, mouth up
    [r1 * 1.06, L * 0.98], [r1 * 1.08, L * 0.92], [r0 * 1.15, L * 0.25], [r0 * 1.3, 0], [r0 * 1.3, -0.08],
  ].reverse(), seg(16));
  for (const x of CRUISE_X) {
    const f = onFace(x, CRUISE_Y, false);
    add('chrome', bell(0.065, 0.1, 0.12), C.chrome, at(x, CRUISE_Y, f.p.z - 0.02, Math.PI / 2, 0, 0));
    add('rubber', new THREE.CircleGeometry(0.06, seg(20)), C.nozzle, at(x, CRUISE_Y, f.p.z + 0.04, 0, 0, 0));
  }
  const cruiseZ = onFace(CRUISE_X[1], CRUISE_Y, false).p.z + 0.1;
  for (const [x, z] of DESCENT_XZ) {
    const yb = shellY(x, z, false);
    add('chrome', bell(0.07, 0.11, yb - DESCENT_Y + 0.02), C.chrome, at(x, yb + 0.02, z, Math.PI, 0, 0));
    add('rubber', new THREE.CircleGeometry(0.065, seg(20)), C.nozzle, at(x, DESCENT_Y + 0.05, z, Math.PI / 2, 0, 0));
  }

  // ---- the swing arms' pivot pods on the sill ----
  for (const sx of [-1, 1]) for (const z of PIVOTS) {
    const f = onFlank(z, PIVOT_Y, sx);
    add('cream', new THREE.CapsuleGeometry(0.06, 0.16, hi ? 3 : 2, seg(12)), C.cream, at(f.p.x, PIVOT_Y, z, Math.PI / 2, 0, 0));
    add('chrome', new THREE.CylinderGeometry(0.036, 0.036, 0.06, seg(14)), C.chrome, at(sx * (PIVOT_X + 0.045), PIVOT_Y, z, 0, 0, Math.PI / 2));
  }

  // ---- the roof rack and its luggage ----
  {
    const z0 = 0.5, z1 = 1.08, rx = 0.42, ry = 1.58;
    for (const sx of [-1, 1]) {
      const path = [];
      const N = hi ? 16 : 8;
      for (let i = 0; i <= N; i++) {
        const z = z0 + ((z1 - z0) * i) / N;
        // the rail curls down into the roof at each end
        const e = Math.min(i, N - i) / N;
        const dy = e < 0.08 ? -0.06 * (1 - e / 0.08) : 0;
        path.push({ p: V(sx * rx, ry + dy, z), u: V(1, 0, 0), v: V(0, 1, 0) });
      }
      add('chrome', sweep(path, supLoop(0.016, 0.016, 2, hi ? 10 : 6), { caps: true }), C.chrome);
      for (const z of [z0 + 0.04, (z0 + z1) / 2, z1 - 0.04]) {
        const yr = shellY(sx * rx, z);
        add('chrome', new THREE.CylinderGeometry(0.012, 0.016, ry - yr, seg(8)), C.chrome, at(sx * rx, (ry + yr) / 2, z));
        add('cream', latheR([[0, 0.03], [0.03, 0.028], [0.04, 0.0], [0.045, -0.02]], seg(14)), C.cream, at(sx * rx, yr, z));
      }
    }
    for (const z of [z0 + 0.1, z1 - 0.1]) add('chrome', new THREE.CylinderGeometry(0.013, 0.013, 2 * rx, seg(8)), C.chrome, at(0, ry, z, 0, 0, Math.PI / 2));
    // a cream trunk, and a tangerine case on top of it, both strapped down in walnut
    const trunk = { w: 0.7, h: 0.22, d: 0.4, x: 0.02, y: ry + 0.015 + 0.11, z: 0.8, ry: 0.0 };
    const caseB = { w: 0.44, h: 0.15, d: 0.27, x: -0.05, y: trunk.y + 0.11 + 0.075, z: 0.77, ry: 0.13 };
    add('cream', rb(trunk.w, trunk.h, trunk.d, 0.05), C.cream, at(trunk.x, trunk.y, trunk.z, 0, trunk.ry, 0));
    add('tang', rb(caseB.w, caseB.h, caseB.d, 0.045), C.tang, at(caseB.x, caseB.y, caseB.z, 0, caseB.ry, 0));
    add('chrome', new THREE.TorusGeometry(0.045, 0.009, seg(6), seg(16), Math.PI), C.chrome, at(caseB.x, caseB.y + caseB.h / 2, caseB.z, 0, caseB.ry, 0));
    for (const dx of [-0.2, 0.2]) {
      add('rubber', rb(0.05, trunk.h + 0.016, trunk.d + 0.016, 0.012, 2), C.walnut, at(trunk.x + dx, trunk.y, trunk.z, 0, trunk.ry, 0));
      add('chrome', rb(0.06, 0.04, 0.012, 0.005, 1), C.chrome, at(trunk.x + dx, trunk.y + 0.02, trunk.z - trunk.d / 2 - 0.012, 0, trunk.ry, 0));
    }
    add('rubber', rb(caseB.w + 0.014, caseB.h + 0.014, 0.045, 0.01, 2), C.walnut, at(caseB.x, caseB.y, caseB.z, 0, caseB.ry, 0));
  }

  // ---- the aerial's foot (the whip itself sways: it is its own mesh) ----
  const aerialFoot = V(0.56, shellY(0.56, 1.12), 1.12);
  add('chrome', latheR([[0, 0.06], [0.012, 0.06], [0.02, 0.03], [0.026, 0.01], [0.04, 0.0], [0.042, -0.02]], seg(16)), C.chrome, at(aerialFoot.x, aerialFoot.y, aerialFoot.z));

  // ---- door handle ----
  for (const sx of [-1, 1]) {
    const f = onFlank(0.2, 1.11, sx);
    add('chrome', new THREE.CapsuleGeometry(0.013, 0.1, seg(3), seg(8)), C.chrome, at(f.p.x + sx * 0.016, 1.11, 0.2, Math.PI / 2, 0, 0));
  }

  const merged = {};
  const empty = () => {
    const g = new THREE.BufferGeometry();
    for (const [n, k] of [['position', 3], ['normal', 3], ['color', 3]]) g.setAttribute(n, new THREE.Float32BufferAttribute([], k));
    return g;
  };
  for (const k in parts) merged[k] = parts[k].length ? mergeParts(parts[k]) : empty();

  // ---- one wheel, axis X, outer face +X ----
  const ws = hi ? 36 : 18, wp = hi ? 20 : 10;
  // a fat balloon section, a superellipse 0.255 m out: u runs round it, 0 at the tread
  const tyreAt = (u) => [0.255 + 0.085 * spow(Math.cos(u), 2 / 2.6), 0.15 * spow(Math.sin(u), 2 / 2.4)];
  const us = [];
  for (let i = 0; i < wp; i++) us.push((i / wp) * Math.PI * 2);
  // exact rings at the whitewall's two edges, so the band is crisp at any tessellation
  for (const u of [1.287, 1.714]) us.push(u - 0.012, u + 0.012);
  us.sort((a, b) => a - b);
  const tyreProfile = us.map(tyreAt);
  tyreProfile.push(tyreProfile[0]);
  const tyre = lathe(tyreProfile, ws).rotateZ(-Math.PI / 2);
  // the whitewall: a cream band on the outer sidewall, a black gap inside it, as on a 1958 saloon
  const wallColor = (x, y, z, nx, ny, nz, c) => {
    const r = Math.hypot(y, z);
    return x > 0.06 && r > 0.2355 && r < 0.2875 ? c.set(PAL.cream).multiplyScalar(0.92) : c;
  };
  const cap = mergeParts([
    // the domed hubcap
    { geo: latheR([[0, 0.205], [0.06, 0.2], [0.12, 0.185], [0.165, 0.163], [0.19, 0.14], [0.2, 0.12], [0.2, 0.08]], ws).rotateZ(-Math.PI / 2), color: C.cream },
  ]);
  const capRing = mergeParts([
    { geo: new THREE.TorusGeometry(0.085, 0.009, 4, hi ? 24 : 14), color: C.tang, matrix: at(0.191, 0, 0, 0, Math.PI / 2, 0) },
  ]);
  const hub = mergeParts([
    { geo: new THREE.TorusGeometry(0.2, 0.016, hi ? 6 : 4, ws), color: C.chrome, matrix: at(0.115, 0, 0, 0, Math.PI / 2, 0) },
    { geo: latheR([[0, 0.226], [0.024, 0.222], [0.034, 0.2], [0.036, 0.18]], seg(12)).rotateZ(-Math.PI / 2), color: C.chrome },
    { geo: new THREE.CylinderGeometry(0.16, 0.16, 0.04, seg(16), 1, true), color: C.nozzle, matrix: at(-0.13, 0, 0, 0, 0, Math.PI / 2) },
    { geo: new THREE.CylinderGeometry(0.05, 0.05, 0.1, seg(14)), color: C.chrome, matrix: at(-0.18, 0, 0, 0, 0, Math.PI / 2) },
  ]);
  const tyreM = mergeParts([{ geo: tyre, color: C.rubber, colorFn: wallColor }]);

  // ---- mudguards: a mustard arc over each tyre (they ride with the wheel, but do not spin) ----
  const guardPath = [];
  const GN = hi ? 16 : 10, GR = 0.44, GA = 1.14;
  for (let i = 0; i <= GN; i++) {
    const t = i / GN, a = -GA + 2 * GA * t;
    const p = V(0, Math.cos(a) * GR, Math.sin(a) * GR);
    // the guard narrows and thins towards its ends, like a pressed steel wing
    // towards each end it narrows a little and thins to a pressed lip, its valance easing out
    const e = smooth(0.45, 1, Math.abs(2 * t - 1));
    guardPath.push({ p, u: V(1, 0, 0), v: p.clone().normalize(), sa: 1 - 0.14 * e, sb: 1 - 0.7 * e });
  }
  // the section: a rounded strip bent down at both edges (a valance), so it reads as a wing
  const guardProfile = supLoop(0.2, 0.014, 2.6, hi ? 12 : 8, 0.015, 0).map(([a, b]) => [a, b - 0.075 * Math.pow(Math.abs((a - 0.015) / 0.2), 2.4)]);
  const guard = mergeParts([{ geo: sweep(guardPath, guardProfile, { caps: true }), color: C.mustard }]);

  // ---- swing arm: a unit chrome rod, placed per instance ----
  const arm = mergeParts([{ geo: new THREE.CylinderGeometry(1, 1, 1, seg(14)), color: C.chrome }]);

  // ---- the aerial whip ----
  const aerial = mergeParts([
    { geo: new THREE.CylinderGeometry(0.004, 0.0075, 1.25, seg(6)), color: C.chrome, matrix: at(0, 0.06 + 0.625, 0) },
  ]);
  const aerialBall = mergeParts([{ geo: new THREE.SphereGeometry(0.034, seg(16), seg(12)), color: C.tang, matrix: at(0, 1.33, 0) }]);

  // ---- the decals: door roundel, M-6, the property tag, number plates ----
  const decal = buildDecalGeometry(hi, plates);

  // ---- jets ----
  const descentFlame = buildFlame(DESCENT_XZ.map(([x, z]) => V(x, 0, z)), V(0, -1, 0), 1.0, 0.1, hi);
  const cruiseFlame = buildFlame(CRUISE_X.map((x) => V(x, 0, 0)), V(0, 0, 1), 1.0, 0.09, hi);

  return {
    ...merged, tyre: tyreM, cap, capRing, hub, guard, arm, aerial, aerialBall, decal,
    descentFlame, cruiseFlame, lampPts, aerialFoot, cruiseZ,
  };
}

// The flame: two shells per jet, a hot narrow core with shock diamonds and a wider soft
// envelope. Built along `dir` from each origin, length 1 (the group scales it), with attributes
// aS (0 at the nozzle, 1 at the tip) and aShell (0 core, 1 envelope).
function buildFlame(origins, dir, L, r0, hi) {
  const P = [], N = [], S = [], SH = [], idx = [];
  const rings = hi ? 28 : 14, segs = hi ? 14 : 8;
  const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir);
  const v = V(0, 0, 0), n = V(0, 0, 0);
  for (const o of origins) for (const shell of [0, 1]) {
    const base = P.length / 3;
    for (let i = 0; i <= rings; i++) {
      const s = i / rings;
      let r;
      if (shell === 0) {
        r = r0 * 0.62 * Math.pow(Math.max(0, 1 - s / 0.72), 0.6) * (1 - 0.2 * Math.pow(0.5 + 0.5 * Math.cos(s * Math.PI * 2 * 3.5), 3));
      } else {
        r = r0 * (1.0 + 0.75 * Math.sin(Math.min(1, s / 0.8) * Math.PI * 0.5)) * Math.pow(1 - s, 0.45);
      }
      for (let k = 0; k <= segs; k++) {
        const a = (k / segs) * Math.PI * 2;
        v.set(Math.cos(a) * r, s * L, Math.sin(a) * r).applyQuaternion(q).add(o);
        n.set(Math.cos(a), 0, Math.sin(a)).applyQuaternion(q);
        P.push(v.x, v.y, v.z); N.push(n.x, n.y, n.z); S.push(s); SH.push(shell);
      }
    }
    for (let i = 0; i < rings; i++) for (let k = 0; k < segs; k++) {
      const a = base + i * (segs + 1) + k, b = a + 1, c = a + segs + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('aS', new THREE.Float32BufferAttribute(S, 1));
  g.setAttribute('aShell', new THREE.Float32BufferAttribute(SH, 1));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

// ---------------------------------------------------------------- the decals

// One canvas: the right flank (top 448 rows), the left flank (next 448), the plate (last 128).
const ATLAS = { w: 1024, h: 1024, flankH: 448, plateY: 896 };
// The flank patch in world terms: z from FZ[0] (nose end) to FZ[1], y from FY[0] to FY[1].
const FZ = [-0.86, 1.18], FY = [0.6, 1.4];

function buildDecalGeometry(hi, plates) {
  const P = [], N = [], U = [], idx = [];
  const nz = hi ? 40 : 20, ny = hi ? 16 : 8;
  for (const side of [1, -1]) {
    const base = P.length / 3;
    const v0 = side > 0 ? 0 : ATLAS.flankH, v1 = v0 + ATLAS.flankH;
    for (let j = 0; j <= ny; j++) {
      const y = FY[0] + ((FY[1] - FY[0]) * j) / ny;
      for (let i = 0; i <= nz; i++) {
        const z = FZ[0] + ((FZ[1] - FZ[0]) * i) / nz;
        const f = onFlank(z, y, side);
        P.push(f.p.x + f.n.x * 0.0025, f.p.y + f.n.y * 0.0025, f.p.z + f.n.z * 0.0025);
        N.push(f.n.x, f.n.y, f.n.z);
        // reading direction: on the +X side the viewer's right is the nose, on the -X side the tail
        const u = side > 0 ? 1 - i / nz : i / nz;
        U.push(u, 1 - (v1 - (v1 - v0) * (j / ny)) / ATLAS.h);
      }
    }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nz; i++) {
      const a = base + j * (nz + 1) + i, b = a + 1, c = a + nz + 1, d = c + 1;
      if (side > 0) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
    }
  }
  // the plates: a quad on each, the plate region of the atlas
  for (const { m, front } of plates) {
    const base = P.length / 3;
    const w = 0.39, h = 0.084, n = V(0, 1, 0).transformDirection(m);
    // local plate axes: X across, Z up the plate (the box is laid on its back along Y)
    const corners = [[-w / 2, -h / 2], [w / 2, -h / 2], [-w / 2, h / 2], [w / 2, h / 2]];
    for (const [cx, cz] of corners) {
      // seen from the front the plate's +X is the viewer's left (the car faces -Z): mirror it
      const pt = V(front ? -cx : cx, 0, front ? cz : -cz).applyMatrix4(m);
      P.push(pt.x, pt.y, pt.z); N.push(n.x, n.y, n.z);
      const u = (cx + w / 2) / w, vv = (cz + h / 2) / h;
      U.push(u, 1 - (ATLAS.plateY + (1 - vv) * 128) / ATLAS.h);
    }
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(idx);
  faceAlign(g);
  g.computeBoundingSphere();
  return g;
}
// Every triangle must face along its vertex normal: flip any that face the other way.
function faceAlign(g) {
  const idx = g.index.array, P = g.attributes.position, Nn = g.attributes.normal;
  const a = V(0, 0, 0), b = V(0, 0, 0), c = V(0, 0, 0), n = V(0, 0, 0);
  for (let k = 0; k < idx.length; k += 3) {
    a.fromBufferAttribute(P, idx[k]); b.fromBufferAttribute(P, idx[k + 1]); c.fromBufferAttribute(P, idx[k + 2]);
    n.fromBufferAttribute(Nn, idx[k]);
    const face = b.sub(a).cross(c.sub(a));
    if (face.dot(n) < 0) { const t = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = t; }
  }
}

const DISPLAY = '"Michroma", "Eurostile", "Arial Narrow", sans-serif';
const hex = (n) => '#' + n.toString(16).padStart(6, '0');

// Paints the atlas. Called once, and again when Michroma has loaded.
function paintAtlas(cv) {
  const g = cv.getContext('2d');
  g.clearRect(0, 0, cv.width, cv.height);
  const W = ATLAS.w, H = ATLAS.flankH;
  // world (z, y) on the flank -> canvas pixels, for the side drawn into the band at oy
  for (const side of [1, -1]) {
    const oy = side > 0 ? 0 : H;
    const px = (z) => {
      const u = (z - FZ[0]) / (FZ[1] - FZ[0]);
      return (side > 0 ? 1 - u : u) * W;
    };
    const py = (y) => oy + (1 - (y - FY[0]) / (FY[1] - FY[0])) * H;
    const sx = W / (FZ[1] - FZ[0]), sy = H / (FY[1] - FY[0]); // px per metre
    g.save();
    g.beginPath(); g.rect(0, oy, W, H); g.clip();

    // the door's shut line: a rounded rectangle, a dark hairline with a pale lip on its lower edge
    const door = { z0: -0.66, z1: 0.3, y0: 0.63, y1: 1.37, r: 0.1 };
    const rr = (inset) => {
      const x0 = Math.min(px(door.z0), px(door.z1)) + inset, x1 = Math.max(px(door.z0), px(door.z1)) - inset;
      const y0 = py(door.y1) + inset, y1 = py(door.y0) - inset;
      const r = door.r * sx;
      g.beginPath();
      g.moveTo(x0 + r, y0); g.lineTo(x1 - r, y0); g.quadraticCurveTo(x1, y0, x1, y0 + r);
      g.lineTo(x1, y1 - r); g.quadraticCurveTo(x1, y1, x1 - r, y1); g.lineTo(x0 + r, y1);
      g.quadraticCurveTo(x0, y1, x0, y1 - r); g.lineTo(x0, y0 + r); g.quadraticCurveTo(x0, y0, x0 + r, y0);
    };
    rr(1.2); g.strokeStyle = 'rgba(255,244,220,0.35)'; g.lineWidth = 1.4; g.stroke();
    rr(0); g.strokeStyle = 'rgba(42,24,14,0.78)'; g.lineWidth = 1.6; g.stroke();

    // the Bureau roundel on the door: a cream disc, a tangerine ring and dot
    const rc = { z: -0.18, y: 1.155, R: 0.148 };
    const cx = px(rc.z), cy = py(rc.y);
    g.save(); g.translate(cx, cy); g.scale(1, sy / sx);
    g.fillStyle = hex(PAL.cream); g.beginPath(); g.arc(0, 0, rc.R * sx, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(58,35,23,0.35)'; g.lineWidth = 1.2; g.stroke();
    g.strokeStyle = hex(PAL.tangerine); g.lineWidth = rc.R * sx * 0.2;
    g.beginPath(); g.arc(0, 0, rc.R * sx * 0.66, 0, Math.PI * 2); g.stroke();
    g.fillStyle = hex(PAL.tangerine); g.beginPath(); g.arc(0, 0, rc.R * sx * 0.22, 0, Math.PI * 2); g.fill();
    g.restore();

    // the unit number, stencilled, behind the door
    const capH = 0.14 * sy;
    g.save();
    g.translate(px(0.74), py(1.15));
    g.font = `${Math.round(capH * 1.36)}px ${DISPLAY}`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = hex(PAL.walnut);
    g.scale(sx / sy, 1);
    const text = 'M-6';
    const tw = g.measureText(text).width;
    g.fillText(text, 0, 0);
    // stencil bridges: vertical gaps through the M and the 6
    g.globalCompositeOperation = 'destination-out';
    const wM = g.measureText('M').width, wD = g.measureText('M-').width;
    const left = -tw / 2, gap = Math.max(2, capH * 0.07);
    g.fillRect(left + wM * 0.5 - gap / 2, -capH, gap, capH * 2);
    g.fillRect(left + wD + (tw - wD) * 0.5 - gap / 2, -capH, gap, capH * 2);
    g.restore();
    g.globalCompositeOperation = 'source-over';
    // and the line under it, small and tracked
    g.save();
    g.font = `${Math.round(0.03 * sy)}px ${DISPLAY}`;
    g.fillStyle = 'rgba(58,35,23,0.85)';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    if ('letterSpacing' in g) g.letterSpacing = `${Math.round(0.03 * sy * 0.3)}px`;
    g.fillText('MOTOR POOL  /  MARS', px(0.74), py(1.025));
    g.restore();

    // the property tag, riveted to the sill behind the middle wheel
    const tag = { z: 0.52, y: 0.735, w: 0.17, h: 0.075 };
    const tx = px(tag.z) - (tag.w * sx) / 2, ty = py(tag.y) - (tag.h * sy) / 2, tw2 = tag.w * sx, th2 = tag.h * sy;
    g.fillStyle = '#d9d3c6'; roundRect(g, tx, ty, tw2, th2, 3); g.fill();
    g.strokeStyle = 'rgba(58,35,23,0.7)'; g.lineWidth = 1; roundRect(g, tx + 2.5, ty + 2.5, tw2 - 5, th2 - 5, 2); g.stroke();
    g.fillStyle = 'rgba(58,35,23,0.75)';
    for (const [rx, ry] of [[5, 5], [tw2 - 5, 5], [5, th2 - 5], [tw2 - 5, th2 - 5]]) { g.beginPath(); g.arc(tx + rx, ty + ry, 1.6, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = hex(PAL.walnut); g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `${Math.max(7, Math.round(th2 * 0.2))}px ${DISPLAY}`;
    if ('letterSpacing' in g) g.letterSpacing = '1px';
    g.fillText('PROPERTY OF', tx + tw2 / 2, ty + th2 * 0.36);
    g.fillText('THE BUREAU', tx + tw2 / 2, ty + th2 * 0.64);
    if ('letterSpacing' in g) g.letterSpacing = '0px';
    g.restore();
  }

  // the number plate: walnut lettering on cream, edge to edge
  const y0 = ATLAS.plateY;
  g.fillStyle = hex(PAL.cream); g.fillRect(0, y0, W, 128);
  g.strokeStyle = hex(PAL.walnut); g.lineWidth = 6; roundRect(g, 10, y0 + 10, W - 20, 108, 14); g.stroke();
  // the plate is 0.39 by 0.084 m on a 1024 by 128 strip: draw the type at its true proportions
  g.save(); g.translate(W / 2, y0 + 68); g.scale((W / 0.39) / (128 / 0.084), 1);
  g.fillStyle = hex(PAL.walnut); g.font = `74px ${DISPLAY}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  if ('letterSpacing' in g) g.letterSpacing = '14px';
  g.fillText('M-6', 7, 0);
  if ('letterSpacing' in g) g.letterSpacing = '0px';
  g.restore();
}
function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y);
}

const geometries = sharedCache(buildGeometry);
const atlas = sharedCache(() => {
  const cv = document.createElement('canvas');
  cv.width = ATLAS.w; cv.height = ATLAS.h;
  paintAtlas(cv);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  // repaint once the display face has arrived (the first paint may have used the fallback)
  if (document.fonts && !document.fonts.check(`20px ${DISPLAY}`)) {
    document.fonts.load(`20px ${DISPLAY}`).then(() => { paintAtlas(cv); tex.needsUpdate = true; }, () => {});
  }
  return tex;
});

const freeGeo = (g) => {
  for (const k in g) if (g[k] && g[k].isBufferGeometry) g[k].dispose();
};

// ---------------------------------------------------------------- materials

const FLAME_VERT = /* glsl */`
  attribute float aS;
  attribute float aShell;
  varying float vS;
  varying float vShell;
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    vS = aS; vShell = aShell;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vV = -mv.xyz;
    vN = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mv;
  }
`;
const FLAME_FRAG = /* glsl */`
  uniform float uThrust, uTime;
  uniform vec3 uCore, uMid, uEdge;
  varying float vS;
  varying float vShell;
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    float facing = abs(dot(normalize(vN), normalize(vV)));
    float s = vS;
    float flick = 0.9 + 0.1 * sin(uTime * 47.0 - s * 23.0) + 0.06 * sin(uTime * 83.0 + s * 9.0);
    vec3 col;
    if (vShell < 0.5) {
      // the core: white-hot at the nozzle, with three bright shock diamonds
      float d = pow(0.5 + 0.5 * cos(s * 6.2832 * 3.5), 6.0);
      col = uCore * (0.7 + 2.2 * d * (1.0 - s * 0.8)) * pow(facing, 0.8) * smoothstep(0.7, 0.1, s);
    } else {
      // the envelope: a thin amber-to-tangerine sheath, brightest at its silhouette like a
      // heat haze, fading out to the tip
      float rim = pow(1.0 - facing, 1.5);
      col = mix(uMid, uEdge, smoothstep(0.0, 0.6, s)) * (0.12 + 0.55 * rim) * pow(1.0 - s, 1.1);
    }
    col *= smoothstep(0.0, 0.03, s) * flick * uThrust;
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

function makeMaterials() {
  const vc = { vertexColors: true };
  const m = {
    mustard: M.plastic(0xffffff, { ...vc, dust: 0.0001 }),
    cream: M.enamel(0xffffff, { ...vc, dust: 0.0001 }),
    tang: M.lacquer(0xffffff, { ...vc, dust: 0.0001 }),
    chrome: M.chrome({ ...vc }),
    rubber: M.rubber(0xffffff, { ...vc, dust: 0.0001 }),
    walnut: M.plastic(0xffffff, { ...vc, roughness: 0.5, coat: 0.6, coatRoughness: 0.2 }),
    glow: new THREE.MeshBasicMaterial({ ...vc, toneMapped: false, fog: false }),
    glass: M.glass(PAL.teal, { opacity: 0.3, sheen: 1 }),
  };
  m.glass.side = THREE.FrontSide;
  // the sprayed coat's orange peel, kept faint: at this scale it reads as grit, not as a finish
  m.mustard.userData.bureau.uBPeel.value = 0.28;
  m.cream.userData.bureau.uBPeel.value = 0.3;
  m.tang.userData.bureau.uBPeel.value = 0.2;
  m.decal = M.plastic(0xffffff, {
    map: atlas.take('atlas'), transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, coat: 0.8,
  });
  m.flame = new THREE.ShaderMaterial({
    uniforms: {
      uThrust: { value: 0 }, uTime: { value: 0 },
      uCore: { value: new THREE.Color(PAL.phosphorHot).lerp(new THREE.Color(0xffffff), 0.6).multiplyScalar(2.4) },
      uMid: { value: new THREE.Color(PAL.phosphor).multiplyScalar(1.1) },
      uEdge: { value: new THREE.Color(PAL.tangerine).multiplyScalar(0.9) },
    },
    vertexShader: FLAME_VERT, fragmentShader: FLAME_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
  });
  m.jetGlow = new THREE.PointsMaterial({
    map: glowTexture(), color: new THREE.Color(PAL.phosphor).multiplyScalar(1.4), size: 1, sizeAttenuation: true,
    transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  });
  m.lampGlow = new THREE.PointsMaterial({
    map: glowTexture(), vertexColors: true, size: 1, sizeAttenuation: true,
    transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  });
  return m;
}

// ---------------------------------------------------------------- the rover

export function createRover(ctx) {
  const reduced = !!ctx.reducedMotion;
  let detail = ctx.quality?.name === 'low' ? 'low' : 'high';
  let geo = geometries.take(detail);
  const mat = makeMaterials();

  const group = new THREE.Group();
  group.name = 'rover';
  const chassis = new THREE.Group();   // drops when the suspension compresses
  chassis.name = 'rover-chassis';
  group.add(chassis);

  const statics = {};
  for (const k of ['mustard', 'cream', 'tang', 'chrome', 'rubber', 'walnut', 'glow', 'glass']) {
    const mesh = new THREE.Mesh(geo[k], mat[k]);
    mesh.name = 'rover-' + k;
    mesh.castShadow = k !== 'glass' && k !== 'glow';
    mesh.receiveShadow = k !== 'glow';
    statics[k] = mesh;
    chassis.add(mesh);
  }
  statics.glass.renderOrder = 1;
  const decal = new THREE.Mesh(geo.decal, mat.decal);
  decal.name = 'rover-decals';
  decal.receiveShadow = true;
  decal.renderOrder = 1;
  chassis.add(decal);

  // lamps' soft halo (the bloom does the rest on the high tier)
  const lampGeo = new THREE.BufferGeometry();
  {
    const P = [], Cc = [], c = new THREE.Color();
    for (const l of geo.lampPts) { P.push(l.p.x, l.p.y, l.p.z); c.set(l.color).multiplyScalar(l.size); Cc.push(c.r, c.g, c.b); }
    lampGeo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    lampGeo.setAttribute('color', new THREE.Float32BufferAttribute(Cc, 3));
  }
  const lampGlow = new THREE.Points(lampGeo, mat.lampGlow);
  mat.lampGlow.size = 0.42;
  lampGlow.renderOrder = 3;
  chassis.add(lampGlow);

  // wheels: four instanced parts that share the wheels' matrices, and mudguards that do not spin
  const wheelParts = [
    ['tyre', mat.rubber], ['cap', mat.cream], ['capRing', mat.tang], ['hub', mat.chrome],
  ].map(([k, m]) => {
    const im = new THREE.InstancedMesh(geo[k], m, 6);
    im.name = 'rover-wheel-' + k;
    im.castShadow = im.receiveShadow = true;
    im.frustumCulled = false;
    group.add(im);
    return [k, im];
  });
  const guards = new THREE.InstancedMesh(geo.guard, mat.mustard, 6);
  guards.name = 'rover-mudguards';
  const arms = new THREE.InstancedMesh(geo.arm, mat.chrome, 6);
  arms.name = 'rover-arms';
  for (const im of [guards, arms]) { im.castShadow = im.receiveShadow = true; im.frustumCulled = false; group.add(im); }

  // the aerial: a whip that sways from its foot
  const aerial = new THREE.Group();
  aerial.name = 'rover-aerial'; // a scene whose camera passes close behind the car may hide it
  aerial.position.copy(geo.aerialFoot);
  const whip = new THREE.Mesh(geo.aerial, mat.chrome);
  const ball = new THREE.Mesh(geo.aerialBall, mat.tang);
  whip.castShadow = ball.castShadow = true;
  aerial.add(whip, ball);
  aerial.rotation.x = 0.14; // raked back
  chassis.add(aerial);

  // jets
  const cruise = new THREE.Group(); cruise.position.set(0, CRUISE_Y, geo.cruiseZ - 0.02);
  const descent = new THREE.Group(); descent.position.set(0, DESCENT_Y, 0);
  const cruiseFlame = new THREE.Mesh(geo.cruiseFlame, mat.flame);
  const descentFlame = new THREE.Mesh(geo.descentFlame, mat.flame);
  const pts = (list) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(list.flat(), 3));
    return new THREE.Points(g, mat.jetGlow);
  };
  const cruiseGlow = pts(CRUISE_X.map((x) => [x, 0, 0.04]));
  const descentGlow = pts(DESCENT_XZ.map(([x, z]) => [x, -0.04, z]));
  cruise.add(cruiseFlame, cruiseGlow);
  descent.add(descentFlame, descentGlow);
  for (const o of [cruiseFlame, descentFlame, cruiseGlow, descentGlow]) { o.renderOrder = 2; o.frustumCulled = false; }
  cruise.visible = descent.visible = false;
  chassis.add(cruise, descent);

  // ---- state ----
  let roll = 0, drop = 0, thrust = 0, mode = 'cruise', time = 0;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = V(0, 0, 0), one = V(1, 1, 1);
  const a = V(0, 0, 0), b = V(0, 0, 0);

  function placeWheels() {
    const ang = roll / TYRE_R;
    for (let i = 0; i < 6; i++) {
      const s = i < 3 ? 1 : -1, z = WZ[i % 3];
      // right wheels: outer face +X. Left wheels: turned round, so they spin the other way locally.
      e.set(s > 0 ? -ang : ang, s > 0 ? 0 : Math.PI, 0, 'YXZ');
      q.setFromEuler(e);
      m4.compose(p.set(s * WX, TYRE_R, z), q, one);
      for (const [, im] of wheelParts) im.setMatrixAt(i, m4);
      e.set(0, s > 0 ? 0 : Math.PI, 0);
      q.setFromEuler(e);
      guards.setMatrixAt(i, m4.compose(p, q, one));
    }
    for (const [, im] of wheelParts) im.instanceMatrix.needsUpdate = true;
    guards.instanceMatrix.needsUpdate = true;
  }
  function placeArms() {
    for (let i = 0; i < 6; i++) {
      const s = i < 3 ? 1 : -1, k = i % 3;
      a.set(s * (PIVOT_X + 0.06), PIVOT_Y - drop, PIVOTS[k]);
      b.set(s * (WX - TYRE_W / 2 - 0.08), TYRE_R, WZ[k]);
      arms.setMatrixAt(i, rodMatrix(a, b, 0.032, m4));
    }
    arms.instanceMatrix.needsUpdate = true;
    chassis.position.y = -drop;
  }
  function applyThrust() {
    const on = thrust > 0.001;
    cruise.visible = on && mode === 'cruise';
    descent.visible = on && mode === 'descent';
    mat.flame.uniforms.uThrust.value = Math.min(1, thrust * 1.2);
    mat.jetGlow.opacity = Math.min(1, thrust);
  }
  placeWheels();
  placeArms();

  function setDetail(next) {
    if (next === detail) return;
    const old = detail;
    geo = geometries.take(next);
    detail = next;
    for (const k in statics) statics[k].geometry = geo[k];
    decal.geometry = geo.decal;
    for (const [k, im] of wheelParts) im.geometry = geo[k];
    guards.geometry = geo.guard; arms.geometry = geo.arm;
    whip.geometry = geo.aerial; ball.geometry = geo.aerialBall;
    cruiseFlame.geometry = geo.cruiseFlame;
    if (!model) descentFlame.geometry = geo.descentFlame;
    geometries.give(old, freeGeo);
    // the model at the new tier: the current one stays until the new one has arrived
    attachModel(next);
  }
  const off = ctx.events?.on?.('quality:change', ({ tier } = {}) => setDetail(tier === 'low' ? 'low' : 'high'));

  const dustMats = [mat.mustard, mat.cream, mat.tang, mat.rubber];

  // ---- the Blender model (models/craft.glb), swapped in for the coded craft once it arrives ----
  // The coded craft shows until then, and stays if the model cannot be loaded. The model's body
  // rides in the chassis (so the suspension lowers it); its six swing arms, each carrying its
  // wheel, are moved to a second root in the group, so they stay on the ground. The coded flames
  // are kept and re-seated at the model's two jet mouths (descent) and at its tail (cruise).
  const anchors = {
    cruise: CRUISE_X.map((x) => V(x, CRUISE_Y, geo.cruiseZ)),
    descent: DESCENT_XZ.map(([x, z]) => V(x, DESCENT_Y, z)),
  };
  const codedDescentGlowGeo = descentGlow.geometry;
  const codedParts = [...Object.values(statics), decal, ...wheelParts.map(([, im]) => im), guards, arms, whip, ball];
  let model = null, disposed = false, loadSeq = 0;
  const WHEELS = ['fl', 'fr', 'ml', 'mr', 'rl', 'rr'];

  function placeModelWheels() {
    if (!model) return;
    for (const w of model.wheels) w.node.rotation.x = -roll / w.r;
  }
  function detachModel() {
    if (!model) return;
    const md = model;
    model = null;
    chassis.remove(md.root);
    group.remove(md.armsRoot);
    md.flameGeo.dispose(); md.glowGeo.dispose(); md.lampGeo.dispose();
    for (const o of codedParts) o.visible = true;
    descentFlame.geometry = geo.descentFlame;
    descentGlow.geometry = codedDescentGlowGeo;
    lampGlow.geometry = lampGeo;
    descent.position.set(0, DESCENT_Y, 0);
    cruise.position.set(0, CRUISE_Y, geo.cruiseZ - 0.02);
    anchors.cruise.splice(0, Infinity, ...CRUISE_X.map((x) => V(x, CRUISE_Y, geo.cruiseZ)));
    anchors.descent.splice(0, Infinity, ...DESCENT_XZ.map(([x, z]) => V(x, DESCENT_Y, z)));
  }
  function installModel(m) {
    const root = m.root;
    const need = (n) => {
      const node = m.node(n);
      if (!node) throw new Error(`craft model has no node "${n}"`);
      return node;
    };
    root.updateMatrixWorld(true);
    // Fit: the coded craft's wheelbase and overall length (from its own geometry), against the
    // model's, measured the same way. Both face -Z with the origin on the ground under the
    // middle axle, so a uniform scale is the only transform.
    const wp = (n) => need(n).getWorldPosition(V(0, 0, 0));
    const modelWB = wp('wheel_rl').z - wp('wheel_fl').z;
    // (the antenna left out: it rakes back past the tail, and the coded whip is not measured either)
    const antenna = m.node('antenna');
    const modelBox = new THREE.Box3();
    root.traverse((o) => {
      if (!o.isMesh) return;
      for (let a = o; a; a = a.parent) if (a === antenna) return;
      modelBox.expandByObject(o);
    });
    const codedBox = new THREE.Box3();
    for (const k of ['mustard', 'cream', 'chrome', 'rubber', 'tang']) {
      if (!geo[k].boundingBox) geo[k].computeBoundingBox();
      codedBox.union(geo[k].boundingBox);
    }
    const codedWB = WZ[2] - WZ[0];
    const s = 0.5 * (codedWB / modelWB + (codedBox.max.z - codedBox.min.z) / (modelBox.max.z - modelBox.min.z));
    if (!(s > 0.5 && s < 2)) throw new Error(`craft model fit gave an implausible scale ${s}`);

    // the arms (with their wheels) to their own root, so the body can sink without them
    const armsRoot = new THREE.Group();
    armsRoot.name = 'rover-model-arms';
    const wheels = [];
    for (const w of WHEELS) {
      const r = wp('wheel_' + w).y; // origin on the ground, wheel origin on its axle
      armsRoot.attach(need('arm_' + w));
      wheels.push({ node: need('wheel_' + w), r: r * s });
    }
    root.scale.setScalar(s); armsRoot.scale.setScalar(s);
    root.name = 'rover-model';
    root.updateMatrixWorld(true); armsRoot.updateMatrixWorld(true);

    // descent jets: the coded flame, built at the two mouths (positions in the chassis frame)
    const mouths = ['jet_l_mouth', 'jet_r_mouth'].map((n) => need(n).getWorldPosition(V(0, 0, 0)));
    const mouthY = (mouths[0].y + mouths[1].y) / 2;
    const flameGeo = buildFlame(mouths.map((p) => V(p.x, 0, p.z)), V(0, -1, 0), 1.0, 0.12, detail === 'high');
    const glowGeo = new THREE.BufferGeometry();
    glowGeo.setAttribute('position', new THREE.Float32BufferAttribute(mouths.flatMap((p) => [p.x, -0.04, p.z]), 3));

    // cruise: from the tail of the body, half way up it
    const bodyBox = new THREE.Box3().setFromObject(need('body'));
    const cruiseY = bodyBox.min.y + 0.55 * (bodyBox.max.y - bodyBox.min.y);
    const tailZ = bodyBox.max.z;

    // lamp halos: at the two head lamps, and at the two halves of the tail-lamp cluster
    const P = [], Cc = [], c = new THREE.Color();
    const halo = (p, color, size) => { P.push(p.x, p.y, p.z); c.set(color).multiplyScalar(size); Cc.push(c.r, c.g, c.b); };
    for (const n of ['lamp_l', 'lamp_r']) halo(wp(n).add(V(0, 0, -0.06)), PAL.phosphorHot, 0.55);
    const tl = [V(0, 0, 0), V(0, 0, 0)], tn = [0, 0], v = V(0, 0, 0);
    need('tail_lamps').traverse((o) => {
      if (!o.isMesh) return;
      const pa = o.geometry.attributes.position;
      for (let i = 0; i < pa.count; i++) {
        v.fromBufferAttribute(pa, i).applyMatrix4(o.matrixWorld);
        const k = v.x < 0 ? 0 : 1;
        tl[k].add(v); tn[k]++;
      }
    });
    for (let k = 0; k < 2; k++) if (tn[k]) halo(tl[k].divideScalar(tn[k]).add(V(0, 0, 0.05)), PAL.tangerine, 0.32);
    const mLampGeo = new THREE.BufferGeometry();
    mLampGeo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    mLampGeo.setAttribute('color', new THREE.Float32BufferAttribute(Cc, 3));

    // the swap
    detachModel();
    model = { root, armsRoot, wheels, antenna: m.node('antenna'), flameGeo, glowGeo, lampGeo: mLampGeo };
    for (const o of codedParts) o.visible = false;
    chassis.add(root);
    group.add(armsRoot);
    descentFlame.geometry = flameGeo;
    descentGlow.geometry = glowGeo;
    lampGlow.geometry = mLampGeo;
    descent.position.set(0, mouthY, 0);
    cruise.position.set(0, cruiseY, tailZ - 0.02);
    anchors.cruise.splice(0, Infinity, ...CRUISE_X.map((x) => V(x, cruiseY, tailZ)));
    anchors.descent.splice(0, Infinity, ...mouths.map((p) => p.clone()));
    placeModelWheels();
    if (model.antenna) model.antenna.visible = aerial.visible;
  }
  function attachModel(tier) {
    const seq = ++loadSeq;
    loadModel('craft', { tier }).then((m) => {
      if (disposed || seq !== loadSeq || !m) return;
      try { installModel(m); } catch (err) {
        console.error('mars-ask rover: the craft model could not be fitted; keeping the coded craft.', err);
        detachModel();
      }
    });
  }
  attachModel(detail);

  return {
    object3d: group,
    // amount 0..1. mode 'cruise' (jets at the back) or 'descent' (jets underneath).
    setThrust(amount, m = 'descent') {
      thrust = Math.min(1, Math.max(0, amount || 0));
      mode = m === 'cruise' ? 'cruise' : 'descent';
      applyThrust();
    },
    // Distance rolled, in metres. The wheels turn to match.
    setRoll(metres) {
      if (metres === roll) return;
      roll = metres;
      placeWheels();
      placeModelWheels();
    },
    // 0 resting, 1 fully compressed (touchdown). The body sinks 18 cm, the wheels stay on the ground.
    setSuspension(amount) {
      const d = 0.18 * Math.min(1, Math.max(0, amount || 0));
      if (d === drop) return;
      drop = d;
      placeArms();
    },
    // Optional: Martian dust settled on the upward faces, 0..1 (0 in space, about 0.3 on Mars).
    setDust(amount) {
      const v = Math.min(1, Math.max(0, amount || 0));
      for (const m of dustMats) m.userData.bureau.uBDust.value = Math.max(0.0001, v);
    },
    // Where things are, in the rover's own frame, for effects that live in the scene.
    // (Re-seated in place when the Blender model arrives.)
    anchors,
    update(dt) {
      time += dt || 0;
      // a scene may hide the aerial by name ('rover-aerial'): the model's antenna follows it
      if (model?.antenna) model.antenna.visible = aerial.visible;
      if (!reduced) {
        // the whip sways a little, more when the jets push
        const k = 1 + 3 * thrust;
        aerial.rotation.x = 0.14 + k * (0.018 * Math.sin(time * 2.1) + 0.008 * Math.sin(time * 5.3 + 1));
        aerial.rotation.z = k * (0.014 * Math.sin(time * 1.7 + 0.6) + 0.006 * Math.sin(time * 4.4));
      }
      mat.flame.uniforms.uTime.value = reduced ? 0 : time;
      if (thrust > 0.001) {
        const flick = reduced ? 1 : 1 + 0.05 * Math.sin(time * 41) + 0.04 * Math.sin(time * 27 + 2) + 0.025 * Math.sin(time * 63);
        const len = (0.3 + 0.9 * thrust) * flick;
        if (mode === 'cruise') cruise.scale.set(1, 1, len * 1.3);
        else descent.scale.set(1, len, 1);
        mat.jetGlow.size = (mode === 'cruise' ? 0.7 : 0.95) * (0.6 + 0.4 * thrust) * flick;
      }
    },
    dispose() {
      off?.();
      disposed = true;
      detachModel(); // the model's meshes and materials are shared with models.js's cache: only unhooked
      for (const k in mat) if (k !== 'decal') mat[k].dispose();
      mat.decal.dispose();
      atlas.give('atlas', (t) => t.dispose());
      cruiseGlow.geometry.dispose(); descentGlow.geometry.dispose(); lampGeo.dispose();
      for (const [, im] of wheelParts) im.dispose();
      guards.dispose(); arms.dispose();
      geometries.give(detail, freeGeo);
    },
  };
}
