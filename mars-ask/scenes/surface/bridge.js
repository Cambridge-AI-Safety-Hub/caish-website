// The Bridge of Sighs, as the Bureau rebuilt it: a covered concrete skyway on two chamfered,
// flared piers, a row of round amber windows along each face, and under it a soffit of
// tungsten discs like the Bureau's own ceilings. It joins two long finned blocks. The walk
// passes under it, on the axis. Owner: SURFACE.

import * as THREE from 'three';
import { RoundedBoxGeometry } from '../../vendor/RoundedBoxGeometry.js';
import { BRIDGE } from './layout.js';
import { mergeParts } from './stone.js';
import { mergeGlow } from './glow.js';

const M = () => new THREE.Matrix4();
const HALF = 16;       // the skyway runs from block to block, x = -16 .. 16
const BLOCK = 11;      // the blocks' width beyond it

function rbox(w, h, d, x, y, z, r, seg = 2) {
  return { geo: new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2.1, h / 2.1, d / 2.1)), matrix: M().makeTranslation(x, y, z) };
}

// A flared pier: narrow at the foot, wide under the deck, every edge chamfered.
function pier(x, z) {
  const B = BRIDGE;
  const s = new THREE.Shape();
  const w0 = 0.8, w1 = 1.45, h = B.soffit + 0.2;
  s.moveTo(-w0, 0); s.lineTo(w0, 0); s.lineTo(w1, h - 1.6); s.lineTo(w1, h); s.lineTo(-w1, h); s.lineTo(-w1, h - 1.6); s.closePath();
  const d = 2.2;
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelThickness: 0.14, bevelSize: 0.14, bevelSegments: 1, curveSegments: 1 });
  g.translate(0, -0.4, -d / 2);
  return { geo: g, matrix: M().makeTranslation(x, 0, z) };
}

export function createBridge(concreteMat, glowMat) {
  const B = BRIDGE, z = B.z;
  const solid = [], glow = [];
  const hDeck = B.top - B.soffit, yDeck = (B.top + B.soffit) / 2;
  // the skyway: one moulded concrete beam with soft long edges
  solid.push(rbox(2 * HALF + 1, hDeck, B.depth, 0, yDeck, z, 0.75, 3));
  // string courses above and below the window row, proud of both faces
  for (const y of [B.soffit + 0.22, B.soffit + 1.5]) solid.push(rbox(2 * HALF, 0.16, B.depth + 0.3, 0, y, z, 0.07, 1));
  // the windows: round, framed in a ring, the ones over the axis brightest
  const ring = new THREE.TorusGeometry(0.4, 0.075, 6, 22);
  const yWin = B.soffit + 0.86;
  for (const face of [-1, 1]) {
    const fz = z + face * (B.depth / 2 + 0.02);
    for (let i = -10; i <= 10; i++) {
      const x = i * 1.5;
      const m = M().makeTranslation(x, yWin, fz);
      if (face < 0) m.multiply(M().makeRotationY(Math.PI));
      solid.push({ geo: ring.clone(), matrix: m });
      const lit = Math.abs(i) <= 7 ? 0.82 - Math.abs(i) * 0.025 : (i % 3 === 0 ? 0 : 0.6);
      glow.push({ geo: new THREE.CircleGeometry(0.33, 18), matrix: m.clone(), level: lit * 1.1, rim: 0.32 });
    }
  }
  ring.dispose();
  // the soffit: tungsten discs on a hexagonal grid
  for (let row = 0; row < 3; row++) {
    for (let i = -11; i <= 11; i++) {
      const x = i * 1.3 + (row % 2) * 0.65;
      if (Math.abs(x) > HALF - 0.8) continue;
      const g = new THREE.CircleGeometry(0.2, 14);
      g.rotateX(Math.PI / 2);
      glow.push({ geo: g, matrix: M().makeTranslation(x, B.soffit - 0.015, z - 1.0 + row * 1.0), level: 0.7 });
    }
  }
  // the piers
  for (const sx of [-1, 1]) solid.push(pier(sx * (B.inner + 0.9), z));
  // the blocks the skyway joins: long, finned, a few windows lit
  for (const sx of [-1, 1]) {
    const cx = sx * (HALF + BLOCK / 2);
    solid.push(rbox(BLOCK, B.pier, B.pierDepth + 4, cx, B.pier / 2 - 0.5, z, 0.4, 1));
    for (let k = 0; k <= 7; k++) {
      const fx = cx - BLOCK / 2 + 0.6 + k * (BLOCK - 1.2) / 7;
      solid.push(rbox(0.4, B.pier - 1.2, 0.9, fx, B.pier / 2, z + (B.pierDepth + 4) / 2 + 0.4, 0.12, 1));
      if (k < 7) for (let f = 0; f < 3; f++) {
        const lit = (k * 3 + f + (sx > 0 ? 1 : 0)) % 5 === 0 ? 1.0 : 0;
        glow.push({ geo: new THREE.PlaneGeometry(1.0, 2.2), matrix: M().makeTranslation(fx + (BLOCK - 1.2) / 14, 2.0 + f * 3.6, z + (B.pierDepth + 4) / 2 + 0.02), level: lit });
      }
    }
  }
  const group = new THREE.Group();
  group.name = 'skyway';
  const mesh = new THREE.Mesh(mergeParts(solid), concreteMat);
  mesh.name = 'skyway-concrete';
  const win = new THREE.Mesh(mergeGlow(glow), glowMat);
  win.name = 'skyway-windows';
  group.add(mesh, win);
  return group;
}

// Boxes the ground shader uses to cast the skyway's long shadow: the piers and the deck. The
// blocks are left out on purpose: at this sun their shadows would sweep across the whole axis.
export function bridgeShadowBoxes() {
  const B = BRIDGE, z = B.z;
  return [
    { min: [-B.inner - 2.3, 0, z - 1.2], max: [-B.inner + 0.5, B.soffit, z + 1.2] },
    { min: [B.inner - 0.5, 0, z - 1.2], max: [B.inner + 2.3, B.soffit, z + 1.2] },
    { min: [-HALF, B.soffit, z - B.depth / 2], max: [HALF, B.top, z + B.depth / 2] },
  ];
}
