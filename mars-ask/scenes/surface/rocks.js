// Rock scatter: one instanced, jittered icosahedron, many sizes, sunk into the sand. Small
// near the walk, a few boulders further out. Returns the nearest big ones as shadow spheres
// for the ground shader. Owner: SURFACE.

import * as THREE from 'three';
import { heightAt, ROVER, BRIDGE } from './layout.js';
import { rand } from '../../core/ease.js';
import { noise2 } from './noise.js';
import { groundLook } from './sky.js';

function rockGeometry(detail = 2) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + 0.28 * noise2(x * 1.7 + 4, z * 1.7 + y * 2.1, 31) + 0.12 * noise2(y * 3.1, x * 3.3, 32);
    p.setXYZ(i, x * k, Math.max(y, -0.6) * k, z * k);
  }
  g.computeVertexNormals();
  return g;
}

function blocked(x, z) {
  if (Math.abs(x) < 4.5 && z > -8 && z < 32) return true;  // the axis the camera travels
  if (Math.abs(x) < 9 && z > -3 && z < 30 && Math.abs(x) > 4.5 && ((x * 7 + z * 3) % 1 + 1) % 1 > 0.35) return true; // thinned beside it
  if (Math.hypot(x - ROVER.x, z - ROVER.z) < 6) return true;
  if (Math.abs(z - BRIDGE.z) < 7 && Math.abs(x) < 28) return true;
  return false;
}

export function createRocks(material, quality, palette) {
  const max = quality.name === 'high' ? 900 : 340;
  const r = rand(4242);
  // Two meshes of the same rock: the pebbles (three in four) are an 80-triangle stone, only the
  // larger rocks, which come close enough to show their facets, get the 320-triangle one.
  const geoBig = rockGeometry(2), geoSmall = rockGeometry(1);
  const big = new THREE.InstancedMesh(geoBig, material, max);
  const small = new THREE.InstancedMesh(geoSmall, material, max);
  big.name = 'rocks'; small.name = 'rocks-pebbles';
  const mesh = new THREE.Group();
  mesh.name = 'rocks';
  mesh.add(big, small);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const dark = new THREE.Color(), rust = new THREE.Color(), c = new THREE.Color();
  // Colours as raw sRGB numbers (the stone shader is not colour managed).
  const fromHex = (col, hex) => col.setRGB(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255, THREE.LinearSRGBColorSpace);
  const GL = groundLook(palette);
  fromHex(dark, GL.rockDark); fromHex(rust, GL.rockLit);
  const shadowCasters = [];
  let n = 0, nb = 0, ns = 0, tries = 0;
  while (n < max && tries < max * 6) {
    tries++;
    const u = r();
    const dist = 3 + 300 * Math.pow(u, 2.4);
    const a = r() * Math.PI * 2;
    const x = Math.cos(a) * dist, z = 8 + Math.sin(a) * dist;
    if (blocked(x, z)) continue;
    let s = 0.08 + 0.55 * Math.pow(r(), 4);
    if (r() < 0.015 && dist > 25) s = 0.8 + r() * 0.9;  // the odd boulder, away from the axis
    const pebble = s < 0.25;
    s *= 1 + dist / 120;                             // keep far rocks readable
    const sy = s * (0.6 + 0.4 * r());
    const y = heightAt(x, z) - sy * 0.15;
    e.set(r() * 0.5, r() * Math.PI * 2, r() * 0.5);
    q.setFromEuler(e);
    m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s * (0.8 + 0.4 * r()), sy, s));
    c.copy(rust).lerp(dark, r() * 0.9);
    const target = pebble ? small : big, k = pebble ? ns++ : nb++;
    target.setMatrixAt(k, m);
    target.setColorAt(k, c);
    if (dist < 60 && s > 0.2) shadowCasters.push({ x, y: y + sy * 0.35, z, rad: s * 0.85, score: s / (4 + dist) });
    n++;
  }
  for (const [im, cnt] of [[big, nb], [small, ns]]) {
    im.count = Math.max(1, cnt);
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.computeBoundingSphere();
  }
  shadowCasters.sort((A, B) => B.score - A.score);
  return {
    mesh,
    shadowSpheres: shadowCasters.map((s) => [s.x, s.y, s.z, s.rad]),
    setDensity(k) { big.count = Math.max(1, Math.floor(nb * k)); small.count = Math.max(1, Math.floor(ns * k)); },
    dispose() { geoBig.dispose(); geoSmall.dispose(); big.dispose(); small.dispose(); },
  };
}
