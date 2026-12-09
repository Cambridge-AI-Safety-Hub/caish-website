// The terminal's shell: one moulded wedge of mustard plastic, built as a signed distance field
// and meshed with surface nets, so every crease has a real fillet and every edge a soft radius.
// Owner: PROPS (terminal). Used by props/terminal3d.js only.
//
// Coordinates are the SCREEN frame: x across, y up the glass (it leans back), z out of the glass.
// The origin is the centre of the glass's bottom edge, on the glass plane. The shell is built for
// a screen BUILD_H tall. Between BAND[0] and BAND[1] (in y) every feature of the shell runs
// straight up the glass, so a taller or shorter screen stretches only that band: setHeight() is
// a single pass over the vertices, cheap enough for every resize.

import * as THREE from 'three';

export const LEAN = 7 * Math.PI / 180; // the wedge leans back: the camera looks a little down
export const BUILD_H = 0.6;          // the screen height the field is meshed at
export const BAND = [0.1, 0.4];      // the straight band that stretches with the screen
export const BEZEL = 0.065;          // visible width of the dark bezel around the glass
export const FACE_Z = 0.075;         // the mustard front face, in front of the glass plane
export const HALF_W = 0.68;          // half the shell's width
const EDGE_R = 0.085;                // the soft radius where the sides meet the profile
const OPEN_R = 0.075;                // corner radius of the opening the bezel sits in
const OPEN_DEPTH = 0.1;              // how far the opening goes back into the body
const LIP = 0.014;                   // the rounded lip of the opening

// The upper body in profile (z, y): a deep cabinet, its front face flat, its roof sloping down
// to the back in a long chamfer, as a tube's cabinet does. Convex, dilated by A_R.
const A_R = 0.065;
const A_POLY = [
  [FACE_Z - A_R, -0.12],
  [FACE_Z - A_R, BUILD_H + 0.165 - A_R],   // the brow, 10 cm above the bezel
  [-0.42, BUILD_H + 0.165 - A_R],
  [-0.86 + A_R, BUILD_H - 0.13],           // the roof slopes down to the back
  [-0.86 + A_R, -0.75],                    // the back runs down to the base (cut flat below)
  [FACE_Z - A_R, -0.75],
];
// In plan the body tapers towards the back, as a tube's cabinet does.
export const TAPER = 0.26;
export const halfWidth = (z) => HALF_W - TAPER * Math.max(0, -z - 0.04);

// The lower body in profile, in world-aligned coordinates (Z forward, Y up) relative to the
// glass's bottom edge: the sloping key shelf, its front lip, the underside, the flat base that
// sits on the pedestal, and the back sweeping out to it. Convex. Dilated by B_R.
const B_R = 0.05;

const B_POLY = [
  [0.0, -0.08],     // shelf, buried in the upper body (the crease is filleted by the union)
  [0.4, -0.235],    // shelf front edge
  [0.4, -0.3],      // bottom of the front lip
  [0.14, -0.385],   // underside meets the base
  [-0.3, -0.385],   // inside the upper body from here on
  [-0.3, -0.08],
];
const BASE_Y = -0.435;  // the flat base that sits on the pedestal's saddle (world-aligned)
const BASE_K = 0.07;    // the soft edge where the base meets the walls
const UNION_K = 0.05;

export function shellDims(lean) {
  const c = Math.cos(lean), s = Math.sin(lean);
  // the lowest point of the shell, in world-aligned Y relative to the glass's bottom edge
  const baseY = BASE_Y;
  // the shelf plane (world-aligned), offset out by B_R: a point on it and its normal
  const [p0, p1] = [B_POLY[0], B_POLY[1]];
  const ez = p1[0] - p0[0], ey = p1[1] - p0[1], len = Math.hypot(ez, ey);
  const nz = -ey / len, ny = ez / len; // outward (up and forward)
  const shelf = {
    a: [p0[0] + nz * B_R, p0[1] + ny * B_R], b: [p1[0] + nz * B_R, p1[1] + ny * B_R],
    normal: [nz, ny], dir: [ez / len, ey / len],
  };
  const yb = (BASE_Y + 0.86 * s) / c;                 // the back plane (z' = -0.86) at the base
  const backZ = -yb * s - 0.86 * c;
  const frontZ = Math.max(...B_POLY.map((p) => p[0])) + B_R;
  return { baseY, shelf, backZ, frontZ, cos: c, sin: s };
}

// ------------------------------------------------------------------ the field

const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const smax = (a, b, k) => -smin(-a, -b, k);

function roundBox2(px, py, hx, hy, r) {
  const qx = Math.abs(px) - hx + r, qy = Math.abs(py) - hy + r;
  return Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - r;
}
function polygon(px, py, V) {
  let d = (px - V[0][0]) ** 2 + (py - V[0][1]) ** 2, s = 1;
  for (let i = 0, j = V.length - 1; i < V.length; j = i, i++) {
    const ex = V[j][0] - V[i][0], ey = V[j][1] - V[i][1];
    const wx = px - V[i][0], wy = py - V[i][1];
    const t = Math.min(1, Math.max(0, (wx * ex + wy * ey) / (ex * ex + ey * ey)));
    const bx = wx - ex * t, by = wy - ey * t;
    d = Math.min(d, bx * bx + by * by);
    const c1 = py >= V[i][1], c2 = py < V[j][1], c3 = ex * wy > ey * wx;
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
  }
  return s * Math.sqrt(d);
}

function makeField(lean) {
  const c = Math.cos(lean), s = Math.sin(lean);
  const profile = (y, z) => {
    const dA = polygon(z, y, A_POLY) - A_R;
    const Y = y * c + z * s, Z = -y * s + z * c;   // screen frame to world-aligned
    const dB = polygon(Z, Y, B_POLY) - B_R;
    return smax(smin(dA, dB, UNION_K), BASE_Y - Y, BASE_K);
  };
  const openXY = (x, y) => roundBox2(x, y - BUILD_H / 2, 0.5 + BEZEL, BUILD_H / 2 + BEZEL, OPEN_R);
  const combine = (d2, ax, dO, z) => {
    const wx = d2 + EDGE_R, wy = ax - (halfWidth(z) - EDGE_R);
    const dE = Math.min(Math.max(wx, wy), 0) + Math.hypot(Math.max(wx, 0), Math.max(wy, 0)) - EDGE_R;
    const dOpen = Math.max(dO, -(z + OPEN_DEPTH));
    return smax(dE, -dOpen, LIP);
  };
  const sdf = (x, y, z) => combine(profile(y, z), Math.abs(x), openXY(x, y), z);
  return { profile, openXY, combine, sdf };
}

// ------------------------------------------------------------------ surface nets

// Returns an indexed BufferGeometry (position, normal) of the shell at BUILD_H, with the field's
// gradient as normals and every vertex pulled onto the surface.
export function buildShellGeometry(lean, step) {
  const F = makeField(lean);
  const x0 = -HALF_W - 2 * step, y0 = -0.56, z0 = -0.97;
  const nx = Math.ceil((2 * HALF_W + 4 * step) / step) + 1;
  const ny = Math.ceil((BUILD_H + 0.22 - y0) / step) + 1;
  const nz = Math.ceil((0.5 - z0) / step) + 1;
  const X = (i) => x0 + i * step, Y = (j) => y0 + j * step, Z = (k) => z0 + k * step;

  // The field factors: the profile depends on (y, z), the opening on (x, y).
  const prof = new Float32Array(ny * nz);
  for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) prof[j * nz + k] = F.profile(Y(j), Z(k));
  const open = new Float32Array(nx * ny);
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) open[i * ny + j] = F.openXY(X(i), Y(j));
  const field = new Float32Array(nx * ny * nz);
  const at = (i, j, k) => (i * ny + j) * nz + k;
  for (let i = 0; i < nx; i++) {
    const ax = Math.abs(X(i));
    for (let j = 0; j < ny; j++) {
      const dO = open[i * ny + j];
      for (let k = 0; k < nz; k++) field[at(i, j, k)] = F.combine(prof[j * nz + k], ax, dO, Z(k));
    }
  }

  // one vertex per cell that the surface crosses: the mean of its edge crossings
  const cellIndex = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
  const cid = (i, j, k) => (i * (ny - 1) + j) * (nz - 1) + k;
  const pos = [];
  const corners = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const v = new Float32Array(8);
  for (let i = 0; i < nx - 1; i++) for (let j = 0; j < ny - 1; j++) for (let k = 0; k < nz - 1; k++) {
    let inside = 0;
    for (let c = 0; c < 8; c++) { v[c] = field[at(i + corners[c][0], j + corners[c][1], k + corners[c][2])]; if (v[c] < 0) inside++; }
    if (inside === 0 || inside === 8) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of edges) {
      if ((v[a] < 0) === (v[b] < 0)) continue;
      const t = v[a] / (v[a] - v[b]);
      const A0 = corners[a], B0 = corners[b];
      sx += A0[0] + (B0[0] - A0[0]) * t; sy += A0[1] + (B0[1] - A0[1]) * t; sz += A0[2] + (B0[2] - A0[2]) * t; n++;
    }
    cellIndex[cid(i, j, k)] = pos.length / 3;
    pos.push(X(i) + (sx / n) * step, Y(j) + (sy / n) * step, Z(k) + (sz / n) * step);
  }

  // one quad per grid edge that the surface crosses, joining the four cells around it
  const idx = [];
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d);
  };
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
    const d0 = field[at(i, j, k)];
    if (i < nx - 1 && j > 0 && k > 0 && j < ny - 1 && k < nz - 1) {
      const d1 = field[at(i + 1, j, k)];
      if ((d0 < 0) !== (d1 < 0)) quad(cellIndex[cid(i, j - 1, k - 1)], cellIndex[cid(i, j, k - 1)], cellIndex[cid(i, j, k)], cellIndex[cid(i, j - 1, k)], d0 > 0);
    }
    if (j < ny - 1 && i > 0 && k > 0 && i < nx - 1 && k < nz - 1) {
      const d1 = field[at(i, j + 1, k)];
      if ((d0 < 0) !== (d1 < 0)) quad(cellIndex[cid(i - 1, j, k - 1)], cellIndex[cid(i - 1, j, k)], cellIndex[cid(i, j, k)], cellIndex[cid(i, j, k - 1)], d0 > 0);
    }
    if (k < nz - 1 && i > 0 && j > 0 && i < nx - 1 && j < ny - 1) {
      const d1 = field[at(i, j, k + 1)];
      if ((d0 < 0) !== (d1 < 0)) quad(cellIndex[cid(i - 1, j - 1, k)], cellIndex[cid(i, j - 1, k)], cellIndex[cid(i, j, k)], cellIndex[cid(i - 1, j, k)], d0 > 0);
    }
  }

  // pull every vertex onto the surface and take the field's gradient as its normal
  const count = pos.length / 3;
  const P = new Float32Array(pos), N = new Float32Array(count * 3);
  const e = 0.0015;
  for (let q = 0; q < count; q++) {
    let x = P[q * 3], y = P[q * 3 + 1], z = P[q * 3 + 2], gx = 0, gy = 0, gz = 0;
    for (let it = 0; it < 3; it++) {
      const d = F.sdf(x, y, z);
      gx = F.sdf(x + e, y, z) - F.sdf(x - e, y, z);
      gy = F.sdf(x, y + e, z) - F.sdf(x, y - e, z);
      gz = F.sdf(x, y, z + e) - F.sdf(x, y, z - e);
      const g2 = (gx * gx + gy * gy + gz * gz) / (4 * e * e);
      if (g2 < 1e-6) break;
      const k = d / g2 / (2 * e);
      // never move further than half a cell: a vertex must stay near its own cell
      const mx = Math.max(-step / 2, Math.min(step / 2, gx * k)), my = Math.max(-step / 2, Math.min(step / 2, gy * k)), mz = Math.max(-step / 2, Math.min(step / 2, gz * k));
      x -= mx; y -= my; z -= mz;
      if (it === 2 || Math.abs(d) < 1e-5) break;
    }
    const gl = Math.hypot(gx, gy, gz) || 1;
    P[q * 3] = x; P[q * 3 + 1] = y; P[q * 3 + 2] = z;
    N[q * 3] = gx / gl; N[q * 3 + 1] = gy / gl; N[q * 3 + 2] = gz / gl;
  }

  // The straight band must be exactly straight: snap its normals to the band's own plane.
  for (let q = 0; q < count; q++) {
    const y = P[q * 3 + 1];
    if (y > BAND[0] + step && y < BAND[1] - step) {
      const l = Math.hypot(N[q * 3], N[q * 3 + 2]) || 1;
      N[q * 3] /= l; N[q * 3 + 1] = 0; N[q * 3 + 2] /= l;
    }
  }

  // wind every triangle so its face agrees with the field's normal
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const wx = P[c] - P[a], wy = P[c + 1] - P[a + 1], wz = P[c + 2] - P[a + 2];
    const fx = uy * wz - uz * wy, fy = uz * wx - ux * wz, fz = ux * wy - uy * wx;
    const nxs = N[a] + N[b] + N[c], nys = N[a + 1] + N[b + 1] + N[c + 1], nzs = N[a + 2] + N[b + 2] + N[c + 2];
    if (fx * nxs + fy * nys + fz * nzs < 0) { const tmp = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = tmp; }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  geo.setIndex(count > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
  geo.userData.baseY = Float32Array.from({ length: count }, (_, q) => P[q * 3 + 1]);
  geo.computeBoundingSphere();
  return geo;
}

// Stretches the straight band so the shell frames a screen `h` metres tall.
export function setShellHeight(geo, h) {
  const base = geo.userData.baseY, P = geo.attributes.position.array;
  const dh = h - BUILD_H, k = (BAND[1] - BAND[0] + dh) / (BAND[1] - BAND[0]);
  for (let q = 0; q < base.length; q++) {
    const y = base[q];
    P[q * 3 + 1] = y <= BAND[0] ? y : y >= BAND[1] ? y + dh : BAND[0] + (y - BAND[0]) * k;
  }
  geo.attributes.position.needsUpdate = true;
  geo.computeBoundingSphere();
}
