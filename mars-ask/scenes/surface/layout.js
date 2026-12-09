// Where everything stands on the plain, and the height of the ground. Owner: SURFACE.
//
// The whole scene is composed on one axis: the line x = 0, looking down -Z. Along it, from the
// camera outwards: the craft lands, the skyway spans the axis, the terminal stands on it, and
// on the horizon the Radcliffe Camera rises with the sun low behind it. The skyline is set out
// symmetrically about that line, as a planner would draw it. Bearings are degrees left of -Z.

import { noise2 } from './noise.js';

const D2R = Math.PI / 180;

export const ROVER = { x: 0, z: 11.0 };            // the craft lands here, on the axis, facing the camera
export const BRIDGE = {
  z: 5.6,          // centre line of the skyway
  depth: 3.2,      // the deck, front to back
  inner: 4.6,      // half the clear span between the piers
  outer: 11.5,     // the piers are the ends of two long blocks: their outer faces
  soffit: 6.4,     // underside of the deck
  top: 8.4,        // top of the deck
  pier: 12.5,      // height of the blocks
  pierDepth: 5.0,
};
// The sun the visitor sees: small and pale, low on the axis, above the Camera's lantern.
export const SUN = { bearing: 0, elevation: 8.6 };
// The light that models the forms: the same sun, cheated 22 degrees to the left, so every
// form has a lit edge and the shadows run long and soft towards camera right.
export const KEY = { bearing: 22, elevation: 8.0 };

export function dirFrom(bearingDeg, elevationDeg) {
  const e = elevationDeg * D2R, b = bearingDeg * D2R;
  return [-Math.sin(b) * Math.cos(e), Math.sin(e), -Math.cos(b) * Math.cos(e)];
}
export function sunDirection(elevationDeg = SUN.elevation) { return dirFrom(SUN.bearing, elevationDeg); }
export function keyDirection(elevationDeg = KEY.elevation) { return dirFrom(KEY.bearing, elevationDeg); }

export function atBearing(bearingDeg, distance) {
  const b = bearingDeg * D2R;
  return { x: -Math.sin(b) * distance, z: -Math.cos(b) * distance };
}

// The skyline, mirrored about the axis (the mast alone breaks it, on the side that stays in
// view beside the chat). s = scale against the real building.
export const LANDMARKS = [
  { kind: 'radcliffe', bearing: 0, d: 430, s: 1.3 },
  { kind: 'pylon', bearing: 6.6, d: 560, s: 1.0, h: 74 },        // St Mary's
  { kind: 'pylon', bearing: -6.6, d: 560, s: 1.0, h: 74 },       // All Saints
  { kind: 'tom', bearing: 11.6, d: 680, s: 1.5 },
  { kind: 'magdalen', bearing: -11.6, d: 680, s: 1.5 },
  { kind: 'cupola', bearing: 3.6, d: 760, s: 1.4 },             // the Sheldonian, low behind
  { kind: 'cupola', bearing: -3.6, d: 760, s: 1.4 },
  { kind: 'pylon', bearing: 16.8, d: 900, s: 1.0, h: 66 },
  { kind: 'pylon', bearing: -16.8, d: 900, s: 1.0, h: 66 },
  { kind: 'slab', bearing: 21.5, d: 1050, s: 1.0 },
  { kind: 'slab', bearing: -21.5, d: 1050, s: 1.0 },
  { kind: 'mast', bearing: 26.0, d: 820, s: 1.0, h: 120 },
].map((l) => ({ ...l, ...atBearing(l.bearing, l.d) }));

// Sand drifted against the buildings, and against the skyway's blocks and the terminal.
const MOUNDS = [
  ...LANDMARKS.filter((l) => l.kind !== 'mast').map((l) => ({ x: l.x, z: l.z, h: 5 + 3 * l.s, r: 34 * l.s })),
  { x: -BRIDGE.inner - 0.9, z: BRIDGE.z + 1.6, h: 0.45, r: 1.4 },
  { x: BRIDGE.inner + 0.9, z: BRIDGE.z + 1.6, h: 0.45, r: 1.4 },
  { x: -BRIDGE.inner - 0.9, z: BRIDGE.z - 1.7, h: 0.35, r: 1.3 },
  { x: BRIDGE.inner + 0.9, z: BRIDGE.z - 1.7, h: 0.35, r: 1.3 },
];

const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Distance from the avenue: the strip the visitor travels (behind the landing camera to the
// terminal), then a widening wedge down the axis to the skyline, kept low so nothing in the
// middle distance cuts into the Camera's base.
function corridor(x, z) {
  if (z > 30) return Math.hypot(x, z - 30);
  if (z >= -6) return Math.abs(x);
  return Math.max(0, Math.abs(x) - (-6 - z) * 0.12);
}

// Ground height in metres. Along the axis the plain is flat, so the craft, the skyway and the
// terminal stand at y = 0. Further out: broad swells, transverse dunes, drifts against walls.
export function heightAt(x, z) {
  let h = 4.0 * noise2(x / 460, z / 460, 1)
        + 1.8 * noise2(x / 140, z / 140, 2)
        + 0.5 * noise2(x / 38, z / 38, 3)
        + 0.12 * noise2(x / 9, z / 9, 4);
  const u = (x * 0.25 + z * 0.97) / 44 + 1.4 * noise2(x / 210, z / 210, 5);
  const ridge = 0.5 + 0.5 * Math.sin(u * Math.PI * 2);
  const mask = smooth(-0.2, 0.6, noise2(x / 320, z / 320, 6));
  h += 2.2 * ridge * ridge * ridge * mask;
  // Near the axis the plain is flat, with only faint ripples. The flat widens with distance so
  // the view down the axis to the skyline is clear.
  const c = corridor(x, z);
  const w = (1 - smooth(14, 44, c)) * (z < -6 ? 0.85 : 1);
  h = h * (1 - w) + w * 0.04 * noise2(x / 1.7, z / 1.7, 7);
  for (const m of MOUNDS) {
    const d2 = (x - m.x) ** 2 + (z - m.z) ** 2;
    if (d2 < 9 * m.r * m.r) h += m.h * Math.exp(-d2 / (m.r * m.r));
  }
  return h;
}

export const _corridor = corridor;
