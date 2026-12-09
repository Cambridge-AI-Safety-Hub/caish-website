// The terminal's smaller parts: the bezel, the pilot lamp, the keys and switches on the shelf,
// the engraved plate, the roundel, the tulip pedestal, the concrete plinth, the sand and the
// cable. Owner: PROPS (terminal). Used by props/terminal3d.js only.

import * as THREE from 'three';
import { RoundedBoxGeometry } from '../../vendor/RoundedBoxGeometry.js';
import { BEZEL } from './shell.js';

// ------------------------------------------------------------------ geometry helpers

// Joins geometries (each with position and normal, indexed or not) into one indexed geometry.
export function merge(list) {
  let vc = 0, ic = 0;
  const parts = list.map((g) => {
    const n = g.attributes.position.count, idx = g.index ? g.index.array : null;
    vc += n; ic += idx ? idx.length : n;
    return { g, n, idx };
  });
  const P = new Float32Array(vc * 3), N = new Float32Array(vc * 3), I = vc > 65535 ? new Uint32Array(ic) : new Uint16Array(ic);
  let vo = 0, io = 0;
  for (const { g, n, idx } of parts) {
    P.set(g.attributes.position.array.subarray(0, n * 3), vo * 3);
    N.set(g.attributes.normal.array.subarray(0, n * 3), vo * 3);
    if (idx) for (let i = 0; i < idx.length; i++) I[io + i] = idx[i] + vo; else for (let i = 0; i < n; i++) I[io + i] = vo + i;
    io += idx ? idx.length : n; vo += n;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  out.setIndex(new THREE.BufferAttribute(I, 1));
  out.computeBoundingSphere();
  return out;
}

// A lathe from a profile of [radius, y] points, with normals that follow the curve.
export function lathe(points, segments) {
  return new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y)), segments);
}

// Points along a smooth curve through [r, y] control points (Catmull-Rom), for lathe profiles.
export function smoothProfile(ctrl, perSpan = 6) {
  const c = new THREE.SplineCurve(ctrl.map(([r, y]) => new THREE.Vector2(r, y)));
  return c.getPoints((ctrl.length - 1) * perSpan).map((v) => [v.x, v.y]);
}

// ------------------------------------------------------------------ the bezel

// The dark bezel: a soft profile swept round the glass's rounded rectangle. It rises from the
// glass edge as a convex roll (never steeper than about 55 degrees, so from the dock camera it
// never covers the glass) to a narrow flat, then tucks back behind the shell's opening.
// Profile points are [d, z]: d outward from the glass edge, z out of the glass plane.
const BEZEL_PROFILE = (() => {
  const pts = [[-0.002, -0.004], [0.0, 0.0008]];
  for (let i = 1; i <= 10; i++) {
    const t = i / 10;
    pts.push([0.0015 + 0.0465 * t, 0.0008 + 0.041 * Math.sin(t * Math.PI / 2) ** 1.15]);
  }
  pts.push([0.054, 0.0435], [0.06, 0.0445], [BEZEL - 0.002, 0.0438], [BEZEL + 0.003, 0.04], [BEZEL + 0.006, 0.03], [BEZEL + 0.008, -0.07]);
  return pts;
})();
const ARC = 8; // segments per corner

export function bezelGeometry(corner) {
  const ring = 4 * (ARC + 1), rows = BEZEL_PROFILE.length;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ring * rows * 3), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(ring * rows * 3), 3));
  const idx = [];
  for (let r = 0; r < rows - 1; r++) for (let i = 0; i < ring; i++) {
    const a = r * ring + i, b = r * ring + (i + 1) % ring, c = a + ring, d = b + ring;
    idx.push(a, d, b, a, c, d);
  }
  geo.setIndex(idx);
  geo.userData.corner = corner;
  return geo;
}

// Lays the bezel round a glass w x h (its bottom edge at y = 0).
export function setBezelSize(geo, w, h) {
  const corner = geo.userData.corner;
  const P = geo.attributes.position.array, N = geo.attributes.normal.array;
  const ring = 4 * (ARC + 1);
  const centres = [[w / 2 - corner, h - corner], [-w / 2 + corner, h - corner], [-w / 2 + corner, corner], [w / 2 - corner, corner]];
  let o = 0;
  for (let r = 0; r < BEZEL_PROFILE.length; r++) {
    const [d, z] = BEZEL_PROFILE[r];
    const prev = BEZEL_PROFILE[Math.max(0, r - 1)], next = BEZEL_PROFILE[Math.min(BEZEL_PROFILE.length - 1, r + 1)];
    let td = next[0] - prev[0], tz = next[1] - prev[1];
    const tl = Math.hypot(td, tz) || 1; td /= tl; tz /= tl;
    const nd = -tz, nz = td; // the profile's normal: inward-and-out at the slope, out on the flat
    for (let c = 0; c < 4; c++) {
      for (let s = 0; s <= ARC; s++) {
        const a = (c + s / ARC) * Math.PI / 2;
        const cx = Math.cos(a), cy = Math.sin(a);
        P[o] = centres[c][0] + cx * (corner + d); P[o + 1] = centres[c][1] + cy * (corner + d); P[o + 2] = z;
        N[o] = cx * nd; N[o + 1] = cy * nd; N[o + 2] = nz;
        o += 3;
      }
    }
  }
  geo.attributes.position.needsUpdate = true;
  geo.attributes.normal.needsUpdate = true;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, h / 2, 0), Math.hypot(w / 2 + BEZEL, h / 2 + BEZEL) + 0.02);
}

// ------------------------------------------------------------------ the pilot lamp

// A chrome cup with a domed amber jewel, set into the bezel. Built along +Z.
export function lampGeometries() {
  const cup = lathe([[0, 0.0], [0.021, 0.0], [0.0222, 0.004], [0.0218, 0.009], [0.0198, 0.0118], [0.0166, 0.0118], [0.0158, 0.008]], 32).rotateX(Math.PI / 2);
  const jewel = new THREE.SphereGeometry(0.0158, 32, 12, 0, Math.PI * 2, 0, Math.PI * 0.42).rotateX(Math.PI / 2).translate(0, 0, 0.0005);
  return { cup, jewel };
}

let glowTex = null;
export function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.18, 'rgba(255,255,255,0.55)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.12)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

// ------------------------------------------------------------------ the shelf

// The key well, keycaps and toggles, laid out on the shelf. `place(u, v, lift)` returns a matrix
// for a point u metres across the shelf (0 = centre) and v metres down its slope from the crease,
// lifted `lift` off it, with +Y along the shelf's normal.
export function shelfLayout(place) {
  const pitch = 0.084, cap = 0.068;
  const capGeo = new RoundedBoxGeometry(cap, 0.032, cap, 3, 0.011);
  // dish the cap tops a little, as on a real keycap
  const P = capGeo.attributes.position;
  for (let i = 0; i < P.count; i++) {
    const y = P.getY(i);
    if (y > 0.012) P.setY(i, y - 0.0035 * (1 - Math.min(1, (P.getX(i) ** 2 + P.getZ(i) ** 2) / (cap * cap * 0.25))));
  }
  capGeo.computeVertexNormals();
  const cream = [], tangerine = [];
  // every cap by row and column, with its list and its index in it (for controls.js)
  const keys = [];
  const cols = 7, x0 = -0.09 - (cols - 1) * pitch / 2;
  for (let r = 0; r < 2; r++) for (let c = 0; c < cols; c++) {
    const m = place(x0 + c * pitch, 0.11 + r * 0.09, 0.016);
    const list = c === cols - 1 ? tangerine : cream;
    keys.push({ r, c, tan: list === tangerine, index: list.length, m, u: x0 + c * pitch, v: 0.11 + r * 0.09 });
    list.push(m);
  }
  // the long tangerine bar under the right-hand keys: the "send" key
  const barU = x0 + (cols + 0.5) * pitch + 0.006;
  const bar = place(barU, 0.155, 0.016);
  const barGeo = new RoundedBoxGeometry(0.078, 0.032, 0.158, 3, 0.012);

  // the well: a dark rubber tray the keys stand in
  const wellW = cols * pitch + 0.03 + 0.1, wellD = 0.21;
  const well = place(x0 + (cols - 1) * pitch / 2 + 0.05, 0.155, -0.006);
  const wellGeo = new RoundedBoxGeometry(wellW, 0.024, wellD, 3, 0.012);

  // three bat-handle toggles on a cream enamel plate, at the left
  const plateGeo = new RoundedBoxGeometry(0.2, 0.012, 0.1, 3, 0.005);
  const togglePlate = place(-0.5, 0.15, 0.0);
  const toggles = [];
  for (let i = 0; i < 3; i++) toggles.push({ m: place(-0.565 + i * 0.065, 0.155, 0.006), up: i !== 1, u: -0.565 + i * 0.065, v: 0.155 });
  return { capGeo, cream, tangerine, keys, bar, barU, barGeo, well, wellGeo, plateGeo, togglePlate, toggles, pitch, cap };
}

// A bat-handle toggle: hex nut, collar and a tapered lever with a ball tip, tilted.
export function toggleGeometry(up) {
  const nut = new THREE.CylinderGeometry(0.011, 0.011, 0.006, 6).translate(0, 0.003, 0);
  const collar = lathe([[0, 0.006], [0.0075, 0.006], [0.0075, 0.012], [0.0055, 0.014], [0, 0.014]], 16);
  const lever = lathe([[0, 0], [0.0032, 0], [0.0024, 0.036], [0, 0.036]], 12);
  const ball = new THREE.SphereGeometry(0.0046, 12, 8).translate(0, 0.037, 0);
  const tilt = new THREE.Matrix4().makeRotationX(up ? -0.42 : 0.42).setPosition(0, 0.012, 0);
  lever.applyMatrix4(tilt); ball.applyMatrix4(tilt);
  return merge([nut.toNonIndexed(), collar, lever, ball]);
}
// The same toggle in two pieces, so the lever can be thrown (props/terminal3d/controls.js): the
// nut and collar, fixed, and the lever with its ball, upright, its pivot at the origin. The
// pivot sits TOGGLE_PIVOT above the nut's foot, the lever's tilt is TOGGLE_TILT either way.
export const TOGGLE_PIVOT = 0.012, TOGGLE_TILT = 0.42;
export function toggleBaseGeometry() {
  const nut = new THREE.CylinderGeometry(0.011, 0.011, 0.006, 6).translate(0, 0.003, 0);
  const collar = lathe([[0, 0.006], [0.0075, 0.006], [0.0075, 0.012], [0.0055, 0.014], [0, 0.014]], 16);
  return merge([nut.toNonIndexed(), collar]);
}
export function toggleLeverGeometry() {
  const lever = lathe([[0, 0], [0.0032, 0], [0.0024, 0.036], [0, 0.036]], 12);
  const ball = new THREE.SphereGeometry(0.0046, 12, 8).translate(0, 0.037, 0);
  return merge([lever, ball]);
}

// ------------------------------------------------------------------ the engraved plate

// Cream enamel, engraved in Michroma, held by four chrome rivets. Drawn on a canvas, redrawn once
// the face has loaded. Returns { texture, aspect }.
export function plateTexture() {
  const W = 512, H = 200;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const draw = (face) => {
    g.fillStyle = '#efe2c6'; g.fillRect(0, 0, W, H);
    // a fine engraved border, inset
    g.strokeStyle = 'rgba(58,35,23,0.75)'; g.lineWidth = 2;
    g.strokeRect(14, 14, W - 28, H - 28);
    g.fillStyle = 'rgba(58,35,23,0.92)';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const line = (text, size, y, track) => {
      g.font = `${size}px ${face}`;
      if ('letterSpacing' in g) g.letterSpacing = `${track}px`;
      g.fillText(text, W / 2 + track / 2, y);
    };
    line('PROPERTY OF THE', 15, 48, 5);
    line('BUREAU OF MENTORED RESEARCH', 25, 86, 3);
    g.fillRect(150, 112, W - 300, 2);
    line('ENQUIRY TERMINAL  No. 7', 16, 138, 4);
    line('OXFORD SECTOR', 13, 164, 6);
    tex.needsUpdate = true;
  };
  draw('"Eurostile", "Arial Narrow", sans-serif');
  if (document.fonts && document.fonts.load) {
    document.fonts.load('25px Michroma').then((faces) => { if (faces && faces.length) draw('Michroma'); }, () => {});
  }
  return { texture: tex, aspect: W / H };
}

// ------------------------------------------------------------------ the roundel

// The Bureau's mark, a ring and a dot, moulded proud of the shell. Built in the XY plane, +Z out.
export function roundelGeometry(r) {
  const ring = new THREE.TorusGeometry(r, r * 0.085, 10, 64).scale(1, 1, 0.55);
  const dot = new THREE.SphereGeometry(r * 0.24, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(1, 1, 0.3);
  return merge([ring, dot]);
}

// ------------------------------------------------------------------ pedestal and plinth

// A tulip pedestal: a wide foot that sweeps up into a slim stem, flaring again under the cap.
export function pedestalGeometry(yFoot, yTop, segments) {
  const span = yTop - yFoot;
  const ctrl = [
    [0.3, yFoot + 0.012], [0.5, yFoot + 0.014], [0.575, yFoot + 0.022],
    [0.52, yFoot + 0.05], [0.32, yFoot + 0.1], [0.2, yFoot + 0.19],
    [0.158, yFoot + span * 0.62], [0.17, yTop - 0.08], [0.215, yTop - 0.012],
  ];
  const pts = [[0, yFoot], [0.3, yFoot], [0.58, yFoot + 0.004], [0.595, yFoot + 0.013], ...smoothProfile(ctrl.slice(1), 8), [0.225, yTop], [0, yTop]];
  return lathe(pts, segments);
}

// The cream saddle on top of the pedestal, and a thin chrome ring where they meet.
export function capGeometry(y, segments) {
  return lathe([[0, y], [0.3, y], [0.335, y + 0.006], [0.35, y + 0.022], [0.345, y + 0.036], [0.325, y + 0.045], [0, y + 0.045]], segments);
}

// A low round plinth of poured concrete, sunk into the ground, its top edge chamfered.
export function plinthGeometry(top, segments) {
  return lathe([[0, -0.2], [0.88, -0.2], [0.865, top - 0.03], [0.85, top - 0.008], [0.82, top], [0, top]], segments);
}

// Sand drifted against the plinth on the windward side, climbing over its rim, feathered into
// the ground at its outer edge (vertex alpha). Colour runs from shaded rust at the foot to dust
// on the crest.
export function driftGeometry(palette, plinthTop, R) {
  const NT = 96, NR = 26;
  const pos = [], col = [], idx = [];
  const rust = new THREE.Color(palette.rust), dust = new THREE.Color(palette.dust), shade = new THREE.Color(palette.rustShade);
  const windward = -2.25; // radians round Y: front left, where the wind has piled it
  const tmp = new THREE.Color();
  const sstep = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
  for (let t = 0; t <= NT; t++) {
    const th = (t / NT) * Math.PI * 2;
    const f = Math.pow(Math.max(0, Math.cos(th - windward)) * 0.85 + 0.15 * (0.5 + 0.5 * Math.cos(th * 2 + 0.7)), 1.2);
    const ripple = 1 + 0.08 * Math.sin(th * 9.0 + 1.3) * Math.sin(th * 4.0);
    const crest = plinthTop * (0.3 + 0.85 * f) * ripple;   // height of the sand at the plinth's wall
    const reach = 0.3 + 1.1 * Math.pow(f, 1.3);             // how far it runs out
    const r0 = R - 0.3, r1 = R + reach * 2.0;
    for (let r = 0; r <= NR; r++) {
      const k = r / NR;
      const rad = r0 + (r1 - r0) * Math.pow(k, 1.25);
      let y;
      if (rad < R) y = plinthTop - 0.03 + (crest - plinthTop + 0.03) * sstep((rad - r0) / (R - r0));
      else y = crest * Math.exp(-Math.pow((rad - R) / reach, 1.5));
      pos.push(Math.cos(th) * rad, Math.max(-0.03, y), -Math.sin(th) * rad);
      const lift = Math.min(1, y / (plinthTop * 1.1));
      // a little brighter than the swatches: lit by the standard model, the drift otherwise reads
      // a fifth darker than the traced plain it fades into, a dark blot round the plinth
      tmp.copy(shade).lerp(rust, 0.7 + 0.3 * lift).lerp(dust, 0.3 * lift).multiplyScalar(1.22);
      col.push(tmp.r, tmp.g, tmp.b, 1 - sstep((k - 0.55) / 0.45));
    }
  }
  for (let t = 0; t < NT; t++) for (let r = 0; r < NR; r++) {
    const a = t * (NR + 1) + r, b = a + NR + 1;
    idx.push(a, a + 1, b + 1, a, b + 1, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// A thick cable from the back of the pedestal's foot, over the plinth's edge and into the sand.
export function cableGeometry(yFoot, segments) {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.0, yFoot + 0.05, -0.44),
    new THREE.Vector3(0.05, yFoot + 0.05, -0.62),
    new THREE.Vector3(0.12, yFoot + 0.03, -0.8),
    new THREE.Vector3(0.2, yFoot - 0.02, -0.93),
    new THREE.Vector3(0.3, yFoot * 0.3, -1.02),
    new THREE.Vector3(0.42, -0.04, -1.2),
    new THREE.Vector3(0.6, -0.14, -1.55),
  ]);
  return new THREE.TubeGeometry(curve, segments, 0.028, 12, false);
}
