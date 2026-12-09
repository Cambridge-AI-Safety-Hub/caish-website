// Small geometry helpers for the props. Owner: PROPS.
// Everything static in a prop is merged into a few vertex-coloured meshes so a whole rover costs
// a handful of draw calls. Colours are given as sRGB hex and stored linear, as three.js expects.

import * as THREE from 'three';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _d = new THREE.Vector3();

// A part: { geo, color, matrix?, colorFn? }. colorFn(x, y, z, nx, ny, nz) -> THREE.Color (after the
// matrix) lets a part shade itself, for example dust at the foot of a slab.
// Returns one indexed BufferGeometry with position, normal, color and uv.
export function mergeParts(parts) {
  let vCount = 0, iCount = 0;
  const prepared = parts.map((p) => {
    const g = p.geo; // indexed or not, both handled below
    const n = g.attributes.position.count;
    const idx = g.index ? g.index.array : null;
    const ic = idx ? idx.length : n;
    vCount += n; iCount += ic;
    return { p, g, n, idx, ic };
  });
  const pos = new Float32Array(vCount * 3), nor = new Float32Array(vCount * 3);
  const col = new Float32Array(vCount * 3), uv = new Float32Array(vCount * 2);
  const index = vCount > 65535 ? new Uint32Array(iCount) : new Uint16Array(iCount);
  const nm = new THREE.Matrix3();
  const v = new THREE.Vector3(), n3 = new THREE.Vector3(), c = new THREE.Color();
  let vo = 0, io = 0;
  for (const { p, g, n, idx, ic } of prepared) {
    const m = p.matrix || _m.identity();
    nm.getNormalMatrix(m);
    const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
    const base = new THREE.Color(p.color ?? 0xffffff);
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(m);
      n3.fromBufferAttribute(N, i).applyMatrix3(nm).normalize();
      const k = (vo + i) * 3;
      pos[k] = v.x; pos[k + 1] = v.y; pos[k + 2] = v.z;
      nor[k] = n3.x; nor[k + 1] = n3.y; nor[k + 2] = n3.z;
      const cc = p.colorFn ? p.colorFn(v.x, v.y, v.z, n3.x, n3.y, n3.z, c.copy(base)) : base;
      col[k] = cc.r; col[k + 1] = cc.g; col[k + 2] = cc.b;
      if (p.uvFn) { const [a, b] = p.uvFn(v.x, v.y, v.z, n3.x, n3.y, n3.z); uv[(vo + i) * 2] = a; uv[(vo + i) * 2 + 1] = b; }
      else if (U) { uv[(vo + i) * 2] = U.getX(i); uv[(vo + i) * 2 + 1] = U.getY(i); }
    }
    for (let j = 0; j < ic; j++) index[io + j] = vo + (idx ? idx[j] : j);
    vo += n; io += ic;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setIndex(new THREE.BufferAttribute(index, 1));
  out.computeBoundingSphere();
  for (const p of parts) if (!p.keep) p.geo.dispose();
  return out;
}

// Matrix helpers.
export function at(x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz),
  );
}

// The matrix that turns a unit cylinder (radius 1, height 1, along +Y, centred) into a rod of
// radius r from a to b. Used for both merged parts and instanced suspension tubes.
export function rodMatrix(a, b, r, target = new THREE.Matrix4()) {
  _d.subVectors(b, a);
  const len = _d.length() || 1e-6;
  _q.setFromUnitVectors(_up, _d.multiplyScalar(1 / len));
  _s.set(r, len, r);
  return target.compose(_d.copy(a).add(b).multiplyScalar(0.5), _q, _s);
}

// A polygon with chamfered corners, w x h, centred, for slim extrusions with bevelled long edges.
export function chamferRect(w, h, ch) {
  const s = new THREE.Shape();
  const x = w / 2, y = h / 2;
  s.moveTo(-x + ch, -y); s.lineTo(x - ch, -y); s.lineTo(x, -y + ch); s.lineTo(x, y - ch);
  s.lineTo(x - ch, y); s.lineTo(-x + ch, y); s.lineTo(-x, y - ch); s.lineTo(-x, -y + ch); s.closePath();
  return s;
}

// A chamfered bar of the given cross-section, length 1 along +Y from y = 0 to y = 1, split into
// `steps` rings so vertex colours can vary along it.
export function chamferBarY(w, d, ch, steps = 1) {
  const g = new THREE.ExtrudeGeometry(chamferRect(w, d, ch), { depth: 1, steps, bevelEnabled: false });
  g.rotateX(-Math.PI / 2); // extrusion +Z becomes +Y, shape y becomes -Z
  return g;
}

// A soft round glow, drawn once, shared by every glow sprite and point.
let glowTex = null;
export function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  r.addColorStop(0.6, 'rgba(255,255,255,0.12)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

// Reference-counted shared resources: the first instance builds, the last one to be disposed frees.
export function sharedCache(build) {
  const entries = new Map();
  return {
    take(key) {
      let e = entries.get(key);
      if (!e) { e = { value: build(key), refs: 0 }; entries.set(key, e); }
      e.refs++;
      return e.value;
    },
    give(key, free) {
      const e = entries.get(key);
      if (!e) return;
      if (--e.refs <= 0) { free(e.value); entries.delete(key); }
    },
  };
}
