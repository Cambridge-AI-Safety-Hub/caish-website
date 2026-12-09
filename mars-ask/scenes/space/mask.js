// The British Isles as a terrain mask for the planet shader. Owner: SPACE.
// Rasterised once at start-up from the Natural Earth rings in data/gb-outline.js into a
// square local equirectangular frame centred near Oxford: x = (lon - lon0) cos(lat0), y = lat - lat0,
// in "local degrees". Channels: R = hard land mask, G = soft beach band, B = broad relief,
// A = the Thames valley (a soft band the planet shader darkens and lowers, so the dive ends over
// a river valley, not over a line cut into the land).
// Blurs are done in JS (box blur x3), not with ctx.filter, which Safari does not support.

import * as THREE from 'three';
import { GREAT_BRITAIN, IRELAND, ISLANDS, OXFORD } from '../../data/gb-outline.js';

// Lechlade to the estuary, through Oxford, Reading and London. [lon, lat]
const THAMES = [[-1.69, 51.69], [-1.45, 51.72], [-1.26, 51.75], [-1.27, 51.67], [-1.12, 51.6], [-0.97, 51.47],
  [-0.9, 51.54], [-0.72, 51.55], [-0.6, 51.48], [-0.5, 51.43], [-0.3, 51.41], [-0.12, 51.5], [0.0, 51.49],
  [0.37, 51.45], [0.75, 51.5]];

export function buildIslandMask(size = 1024) {
  const cos0 = Math.cos(OXFORD[1] * Math.PI / 180);
  const toLocal = ([lon, lat]) => [(lon - OXFORD[0]) * cos0, lat - OXFORD[1]];
  const rings = [GREAT_BRITAIN, IRELAND, ...ISLANDS].map((r) => r.map(toLocal));

  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const r of rings) for (const [x, y] of r) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const side = Math.max(x1 - x0, y1 - y0) * 1.22; // about 10% padding each side
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  // Row 0 of the texture is the north edge: v = 0.5 - (y - cy) / side.
  const px = (x, y) => [((x - cx) / side + 0.5) * size, (0.5 - (y - cy) / side) * size];

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#000';
  g.fillRect(0, 0, size, size);
  g.fillStyle = '#fff';
  for (const r of rings) {
    g.beginPath();
    r.forEach((p, i) => { const [a, b] = px(p[0], p[1]); if (i) g.lineTo(a, b); else g.moveTo(a, b); });
    g.closePath();
    g.fill();
  }
  const img = g.getImageData(0, 0, size, size).data;
  const hard = new Float32Array(size * size);
  for (let i = 0; i < hard.length; i++) hard[i] = img[i * 4] / 255;

  g.fillStyle = '#000';
  g.fillRect(0, 0, size, size);
  g.strokeStyle = '#fff';
  g.lineWidth = size / 640;
  g.lineJoin = g.lineCap = 'round';
  g.beginPath();
  THAMES.map(toLocal).forEach((p, i) => { const [a, b] = px(p[0], p[1]); if (i) g.lineTo(a, b); else g.moveTo(a, b); });
  g.stroke();
  const rimg = g.getImageData(0, 0, size, size).data;
  const riverLine = new Float32Array(size * size);
  for (let i = 0; i < riverLine.length; i++) riverLine[i] = rimg[i * 4] / 255;
  const river = blur(riverLine, size, Math.max(1, Math.round(size / 700)));
  const soft = blur(hard, size, Math.round(size / 220));
  const broad = blur(hard, size, Math.round(size / 48));

  const out = new Uint8Array(size * size * 4);
  for (let i = 0; i < hard.length; i++) {
    out[i * 4] = hard[i] * 255;
    out[i * 4 + 1] = Math.min(255, soft[i] * 255);
    out[i * 4 + 2] = Math.min(255, broad[i] * 255);
    out[i * 4 + 3] = Math.min(255, river[i] * 2.2 * 255);
  }
  const texture = new THREE.DataTexture(out, size, size, THREE.RGBAFormat);
  texture.colorSpace = THREE.NoColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;

  // The middle of the British Isles (by land area), for aiming the approach.
  let sx = 0, sy = 0, sw = 0;
  for (let j = 0; j < size; j += 4) for (let i = 0; i < size; i += 4) {
    const w = hard[j * size + i];
    if (w > 0.5) { sx += i; sy += j; sw++; }
  }
  const centroid = [(sx / sw / size - 0.5) * side + cx, (0.5 - sy / sw / size) * side + cy];

  return { texture, box: [cx, cy, side], centroid };
}

// Three passes of a running-sum box blur in each direction: close to a Gaussian.
function blur(src, n, r) {
  let a = Float32Array.from(src), b = new Float32Array(src.length);
  for (let pass = 0; pass < 3; pass++) {
    boxLine(a, b, n, r, 1, n);  // rows
    boxLine(b, a, n, r, n, 1);  // columns
  }
  return a;
}

function boxLine(src, dst, n, r, step, stride) {
  const inv = 1 / (2 * r + 1);
  for (let line = 0; line < n; line++) {
    const base = line * stride;
    let acc = 0;
    for (let k = -r; k <= r; k++) acc += src[base + Math.min(n - 1, Math.max(0, k)) * step];
    for (let i = 0; i < n; i++) {
      dst[base + i * step] = acc * inv;
      const add = Math.min(n - 1, i + r + 1), sub = Math.max(0, i - r);
      acc += src[base + add * step] - src[base + sub * step];
    }
  }
}
