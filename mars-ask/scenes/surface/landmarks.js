// Oxford, as the Bureau's architects rebuilt it in 1969: poured, board-marked concrete, still
// recognisable by outline. Owner: SURFACE.
//
// - The Radcliffe Camera, the anchor: a battered sixteen-sided podium, a drum ringed by slab
//   fins where the paired columns were, a band of round portholes glowing amber between them,
//   a ribbed shallow dome and a lantern.
// - The spires become tapering pylons on finned towers. Tom Tower keeps its octagon and an
//   ogee crown in stepped rings. Magdalen keeps its four corner pinnacles as blade fins. The
//   Sheldonian is a low octagonal cupola with a saucer roof. Far out, long slab blocks, and one
//   slender mast with an aviation lamp.
// Every building is lathe and extrude profiles with chamfers, in real metres, merged into one
// concrete mesh and one window mesh for the whole skyline (two draw calls).

import * as THREE from 'three';
import { RoundedBoxGeometry } from '../../vendor/RoundedBoxGeometry.js';
import { LANDMARKS, heightAt } from './layout.js';
import { mergeParts } from './stone.js';
import { mergeGlow } from './glow.js';
import { rand } from '../../core/ease.js';

const V2 = (r, y) => new THREE.Vector2(r, y);
const M = () => new THREE.Matrix4();
const TAU = Math.PI * 2;

function lathe(profile, segs, phase = 0) {
  return new THREE.LatheGeometry(profile.map(([r, y]) => V2(Math.max(r, 0.001), y)), segs, phase);
}
// An n-sided prism from y0 to y1, circumradius r, with a small chamfer at the top.
function prism(r, y0, y1, n = 8, phase = Math.PI / 8, ch = 0.25) {
  return lathe([[0, y0], [r, y0], [r, y1 - ch], [r - ch, y1], [0, y1]], n, phase);
}
// A chamfered block: base at y, centred on x and z.
function block(w, h, d, x = 0, y = 0, z = 0, r = 0.35, rotY = 0) {
  const g = new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2.2, h / 2.2, d / 2.2));
  const m = M().makeRotationY(rotY).setPosition(x, y + h / 2, z);
  return { geo: g, matrix: m };
}
function at(geo, x = 0, y = 0, z = 0, rotY = 0) { return { geo, matrix: M().makeRotationY(rotY).setPosition(x, y, z) }; }

// A round window facing outwards from the axis at angle a (radians, 0 = +Z), on radius r.
function porthole(glow, r, y, a, size, level, segs = 14) {
  const g = new THREE.CircleGeometry(size, segs);
  g.rotateY(a);
  glow.push({ geo: g, matrix: M().makeTranslation(Math.sin(a) * r, y, Math.cos(a) * r), level });
}
// A window on a flat face that looks along +Z (local), centred at x, y, z.
function pane(glow, w, h, x, y, z, level, rotY = 0) {
  const g = new THREE.PlaneGeometry(w, h);
  glow.push({ geo: g, matrix: M().makeRotationY(rotY).multiply(M().makeTranslation(x, y, z)), level });
}

// ---- the buildings: origin on the ground at the foot, real metres, front (+Z) to the visitor ----

function radcliffe(rng) {
  const s = [], g = [];
  // The podium: sixteen battered faces, a chamfered lip, and a shadow reveal under the drum.
  s.push(at(lathe([[0, -6], [20.2, -6], [19.4, 6.0], [18.8, 7.2], [17.6, 7.8], [0, 7.8]], 16, 0)));
  s.push(at(lathe([[0, 7.7], [15.0, 7.7], [15.0, 8.8], [0, 8.8]], 32, 0)));
  // The drum, and its ring of slab fins where the paired columns stood.
  const R = 14.2, BAYS = 24;
  s.push(at(lathe([[0, 8.7], [R, 8.7], [R, 24.4], [0, 24.4]], 48, 0)));
  for (let i = 0; i < BAYS; i++) {
    const a = (i + 0.5) / BAYS * TAU;
    const fin = new RoundedBoxGeometry(0.95, 15.8, 3.2, 1, 0.22);
    s.push({ geo: fin, matrix: M().makeRotationY(a).multiply(M().makeTranslation(0, 8.8 + 7.9, R + 1.2)) });
    // the porthole band: one round window per bay, all lit (the Camera is open)
    porthole(g, R + 0.02, 17.2, i / BAYS * TAU, 1.55, 1.7 + 0.3 * rng(), 18);
    // tall slot windows under and over it, dark glass
    pane(g, 1.3, 4.2, 0, 11.6, R + 0.02, 0, i / BAYS * TAU);
    pane(g, 1.3, 3.0, 0, 21.6, R + 0.02, rng() < 0.12 ? 0.8 : 0, i / BAYS * TAU);
  }
  // The entablature: a deep chamfered ring that caps the fins.
  s.push(at(lathe([[0, 24.2], [17.2, 24.2], [17.2, 25.6], [16.4, 26.4], [0, 26.4]], 48, 0)));
  // The attic, with a ring of small dark portholes, then a step to the dome.
  s.push(at(lathe([[0, 26.3], [13.8, 26.3], [13.8, 29.4], [14.6, 29.6], [14.6, 30.4], [0, 30.4]], 48, 0)));
  for (let i = 0; i < 32; i++) porthole(g, 13.82, 27.9, (i + 0.5) / 32 * TAU, 0.55, rng() < 0.2 ? 0.9 : 0, 10);
  // The dome: shallow, with sixteen raised ribs.
  const dome = lathe(Array.from({ length: 12 }, (_, i) => {
    const t = i / 11, a = t * Math.PI / 2;
    return [13.6 * Math.cos(a) + 0.01, 30.3 + 9.0 * Math.pow(Math.sin(a), 0.85)];
  }), 128, 0);
  const pos = dome.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    let f = (Math.atan2(z, x) / TAU) * 16 % 1; if (f < 0) f += 1;
    const k = 1 + 0.035 * Math.exp(-((Math.min(f, 1 - f) / 0.035) ** 2)) * (y < 38.5 ? 1 : 0.3);
    pos.setXYZ(i, x * k, y + (k - 1) * 4, z * k);
  }
  dome.computeVertexNormals();
  s.push(at(dome));
  // The lantern: a drum with eight lit portholes, a saucer cap, a needle.
  s.push(at(prism(3.0, 38.6, 42.4, 16, 0, 0.15)));
  for (let i = 0; i < 8; i++) porthole(g, 3.02, 40.5, (i + 0.5) / 8 * TAU, 0.62, 1.4, 10);
  s.push(at(lathe([[0, 42.3], [4.2, 42.3], [4.2, 42.8], [2.4, 43.6], [0, 43.6]], 24, 0)));
  s.push(at(lathe([[0.55, 43.5], [0.35, 46.5], [0.06, 49.0], [0, 49.2]], 8, 0)));
  return { s, g, top: [0, 49.2, 0] };
}

// A spire as a tapering pylon on a tower with corner fins.
function pylon(rng, l) {
  const s = [], g = [];
  const H = l.h || 70;
  s.push(block(10, 22, 10, 0, -4, 0, 0.4));
  s.push(block(11, 1.2, 11, 0, 17.5, 0, 0.3));
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) s.push(block(1.4, 9.5, 1.4, x * 4.6, 18.6, z * 4.6, 0.2));
  s.push(block(8.2, 9.0, 8.2, 0, 18.6, 0, 0.3));
  // the pylon: four faces tapering to a needle, its arrises chamfered (an octagon of alternating radius)
  const shaft = lathe([[0, 27.4], [5.0, 27.4], [0.35, H - 3], [0.12, H], [0, H + 0.2]], 4, Math.PI / 4);
  s.push(at(shaft));
  s.push(at(lathe([[0, 27.4], [4.2, 27.4], [0.3, H - 3]], 4, 0)));
  // a slot of windows up the tower's face, one or two lit
  for (let k = 0; k < 4; k++) pane(g, 1.0, 2.6, 0, 3 + k * 3.6, 5.03, rng() < 0.35 ? 1.0 : 0);
  return { s, g };
}

function tom(rng) {
  const s = [], g = [];
  s.push(block(40, 12, 9, 0, -4, 0, 0.4));               // the college front, half buried
  s.push(block(14, 26, 11, 0, -4, 0, 0.4));              // the gate tower
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    s.push(at(prism(1.9, -4, 24.5, 8), x * 6.8, 0, z * 5.3));
    s.push(at(lathe([[0, 0], [2.1, 0], [0.2, 5.5], [0, 5.7]], 8, Math.PI / 8), x * 6.8, 24.5, z * 5.3));
  }
  // the octagon, finned
  s.push(at(prism(5.2, 22, 31.2, 8, Math.PI / 8)));
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * TAU;
    s.push({ geo: new RoundedBoxGeometry(0.7, 9.0, 1.2, 1, 0.15), matrix: M().makeRotationY(a).multiply(M().makeTranslation(0, 26.6, 5.2)) });
  }
  // Wren's ogee, recast as stepped concrete rings
  const steps = [[6.0, 31.2], [6.0, 32.0], [5.6, 32.0], [5.6, 33.4], [5.0, 33.4], [5.0, 34.8], [4.0, 34.8], [4.0, 36.0],
    [2.6, 36.0], [2.6, 37.0], [1.3, 37.0], [1.3, 38.8], [0.5, 38.8], [0.2, 43.0], [0, 43.2]];
  s.push(at(lathe([[0, 31.2], ...steps], 8, Math.PI / 8)));
  for (let k = 0; k < 3; k++) pane(g, 1.4, 2.4, (k - 1) * 3.2, 8, 5.53, k === 1 ? 1.1 : (rng() < 0.3 ? 0.8 : 0));
  return { s, g };
}

function magdalen(rng) {
  const s = [], g = [];
  s.push(block(10, 46, 10, 0, -4, 0, 0.45));
  for (const y of [12, 24, 34]) s.push(block(10.8, 0.9, 10.8, 0, y, 0, 0.25));
  s.push(block(11.2, 2.4, 11.2, 0, 41.6, 0, 0.3));
  // the four pinnacles as tall blade fins, set diagonally at the corners
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const fin = lathe([[0, 0], [1.1, 0], [0.9, 7], [0.15, 11.5], [0, 11.8]], 4, Math.PI / 4);
    s.push(at(fin, x * 4.7, 44, z * 4.7));
  }
  // deep slot windows, two lit
  for (let k = 0; k < 3; k++) pane(g, 1.2, 7.5, 0, 16 + k * 9, 5.03, rng() < 0.4 ? 1.0 : 0);
  return { s, g };
}

function cupola(rng) {
  const s = [], g = [];
  s.push(at(lathe([[0, -6], [18, -6], [18, -1], [9.5, 1.6], [6.6, 2.0], [0, 2.0]], 8, Math.PI / 8)));
  s.push(at(prism(6.0, 1.8, 8.0, 8, Math.PI / 8)));
  for (let i = 0; i < 8; i++) porthole(g, 5.55, 5.0, (i + 0.5) / 8 * TAU, 1.0, rng() < 0.5 ? 1.1 : 0, 12);
  s.push(at(lathe([[0, 7.9], [8.2, 7.9], [8.2, 8.5], [3.0, 10.0], [1.6, 10.2], [0, 10.2]], 16, 0)));
  s.push(at(prism(1.4, 10.1, 12.6, 8)));
  s.push(at(lathe([[0, 12.5], [1.9, 12.5], [0.1, 16.0], [0, 16.1]], 8, Math.PI / 8)));
  return { s, g };
}

function slab(rng) {
  const s = [], g = [];
  s.push(block(70, 26, 16, 0, -4, 0, 0.5));
  for (let k = 0; k < 4; k++) s.push(block(71, 0.9, 17, 0, 4 + k * 5.4, 0, 0.3));
  for (let k = 0; k < 4; k++) for (let i = 0; i < 12; i++) {
    if (rng() < 0.18) pane(g, 4.2, 2.4, -30 + i * 5.45, 6.6 + k * 5.4, 8.05, 0.9);
  }
  return { s, g };
}

function mast() {
  const s = [], g = [];
  s.push(block(6, 4, 6, 0, -2, 0, 0.3));
  s.push(at(lathe([[0, 1.5], [1.3, 1.5], [0.35, 118], [0, 118.5]], 8, Math.PI / 8)));
  for (const y of [60, 92]) s.push(block(9, 0.5, 0.6, 0, y, 0, 0.1));
  return { s, g, lamp: [0, 119.2, 0] };
}

const BUILD = { radcliffe, pylon, tom, magdalen, cupola, slab, mast };

export function createLandmarks(concreteMat, glowMat, sinkBy = 3) {
  const solids = [], glows = [], lamps = [];
  let anchor = null;    // the tip of the Camera's needle, where the sun is set
  const rng = rand(1969);
  for (const l of LANDMARKS) {
    const ground = Math.min(heightAt(l.x, l.z), heightAt(l.x + 10, l.z), heightAt(l.x - 10, l.z));
    const face = Math.atan2(-l.x, -l.z); // turn each building's front (+Z) to the terminal
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(l.x, ground - sinkBy * l.s, l.z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), face),
      new THREE.Vector3(l.s, l.s, l.s),
    );
    const b = BUILD[l.kind](rng, l);
    for (const p of b.s) solids.push({ geo: p.geo, matrix: p.matrix ? m.clone().multiply(p.matrix) : m });
    for (const p of b.g) glows.push({ geo: p.geo, matrix: p.matrix ? m.clone().multiply(p.matrix) : m, level: p.level });
    if (b.lamp) lamps.push(new THREE.Vector3(...b.lamp).applyMatrix4(m));
    if (b.top && !anchor) anchor = new THREE.Vector3(...b.top).applyMatrix4(m);
  }
  const group = new THREE.Group();
  group.name = 'oxford';
  const solid = new THREE.Mesh(mergeParts(solids), concreteMat);
  solid.name = 'oxford-concrete';
  const windows = new THREE.Mesh(mergeGlow(glows), glowMat);
  windows.name = 'oxford-windows';
  group.add(solid, windows);
  return { group, lamps, anchor };
}
