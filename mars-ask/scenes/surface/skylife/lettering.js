// The banner's lettering, painted by hand. Owner: SKYLIFE.
//
// A bedsheet, a tin of paint and a broad brush: "No laws 4 LAWS!!". Not the Bureau's typeface
// (that would make it official). Each letter is a few brush strokes of our own (so no font is
// needed), drawn with a wandering baseline, a slight lean per letter, dry-brush edges and a
// drip or two. The painter started big and ran out of sheet, as protest painters do: the
// letters get smaller and closer towards the end, and the "!!" is squeezed in.

import * as THREE from 'three';

// Glyphs in cap-height units: y = 0 at the cap line, 1 at the baseline. Each is
// [advance, [stroke, ...]]. A stroke is a list of points; '~' at the start smooths it into a curve.
const ELLIPSE = (cx, cy, rx, ry, start = -1.9) => ['~', ...Array.from({ length: 15 }, (_, i) => {
  const a = start + (i / 13.4) * Math.PI * 2;
  return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
})];
const GLYPHS = {
  N: [0.8, [[[0.04, 1.0], [0.03, 0.02], [0.74, 0.98], [0.73, -0.01]]]],
  o: [0.62, [ELLIPSE(0.3, 0.69, 0.27, 0.31)]],
  l: [0.32, [['~', [0.12, -0.04], [0.13, 0.55], [0.14, 0.9], [0.22, 1.0], [0.3, 0.96]]]],
  a: [0.66, [ELLIPSE(0.27, 0.7, 0.24, 0.29, -0.6), [[0.53, 0.4], [0.52, 0.9], [0.62, 1.0]]]],
  w: [0.86, [[[0.0, 0.4], [0.18, 1.0], [0.42, 0.5], [0.63, 1.0], [0.84, 0.38]]]],
  s: [0.52, [['~', [0.47, 0.45], [0.3, 0.37], [0.09, 0.45], [0.12, 0.62], [0.34, 0.7], [0.47, 0.82], [0.39, 0.97], [0.17, 1.0], [0.02, 0.91]]]],
  4: [0.84, [[[0.6, 0.0], [0.03, 0.68], [0.82, 0.67]], [[0.59, 0.24], [0.6, 1.04]]]],
  L: [0.68, [[[0.05, -0.01], [0.07, 1.0], [0.66, 0.97]]]],
  A: [0.86, [[[0.0, 1.0], [0.41, 0.0], [0.84, 1.0]], [[0.17, 0.65], [0.68, 0.62]]]],
  W: [1.08, [[[0.0, 0.0], [0.24, 1.0], [0.53, 0.33], [0.8, 1.0], [1.06, -0.02]]]],
  S: [0.7, [['~', [0.66, 0.14], [0.45, 0.0], [0.15, 0.04], [0.04, 0.24], [0.22, 0.44], [0.53, 0.56], [0.68, 0.78], [0.51, 0.98], [0.19, 1.0], [0.0, 0.86]]]],
  '!': [0.3, [[[0.15, -0.03], [0.16, 0.66]], ['.', [0.16, 0.95]]]],
  ' ': [0.44, []],
};

const TEXT = 'No laws 4 LAWS!!';

function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function strokePath(g, pts, smooth) {
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  if (!smooth || pts.length < 3) { for (const p of pts.slice(1)) g.lineTo(p[0], p[1]); return; }
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
    g.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
  }
  const last = pts[pts.length - 1];
  g.lineTo(last[0], last[1]);
}

// attach: positions along the top edge (0..1) of the grommets the drones' lines tie to.
export function bannerTexture({ width = 2048, height = 320, attach = [0, 1 / 3, 2 / 3, 1], palette }) {
  const c = document.createElement('canvas');
  c.width = width; c.height = height;
  const g = c.getContext('2d');
  const r = rng(44);
  const hex = (n) => '#' + n.toString(16).padStart(6, '0');

  // the sheet: cream cotton, a little grubby, a hem top and bottom
  g.fillStyle = hex(palette.cream);
  g.fillRect(0, 0, width, height);
  for (let i = 0; i < 40; i++) {
    const x = r() * width, y = r() * height, rad = (0.05 + r() * 0.25) * height;
    const grd = g.createRadialGradient(x, y, 0, x, y, rad);
    grd.addColorStop(0, `rgba(150,110,70,${0.04 + r() * 0.06})`);
    grd.addColorStop(1, 'rgba(150,110,70,0)');
    g.fillStyle = grd;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // a weave: faint threads both ways
  g.globalAlpha = 0.05;
  g.fillStyle = '#6b4a2f';
  for (let y = 0; y < height; y += 3) g.fillRect(0, y, width, 1);
  for (let x = 0; x < width; x += 3) g.fillRect(x, 0, 1, height);
  g.globalAlpha = 1;
  const hem = height * 0.06;
  g.fillStyle = 'rgba(120,90,60,0.22)';
  g.fillRect(0, 0, width, hem); g.fillRect(0, height - hem, width, hem);
  g.strokeStyle = 'rgba(90,60,40,0.35)'; g.lineWidth = 1.5; g.setLineDash([6, 5]);
  for (const y of [hem * 0.6, height - hem * 0.6]) { g.beginPath(); g.moveTo(0, y); g.lineTo(width, y); g.stroke(); }
  g.setLineDash([]);
  // grommets where the lines tie on
  for (const a of attach) {
    const x = Math.min(width - hem, Math.max(hem, a * width));
    g.fillStyle = '#8a8070'; g.beginPath(); g.arc(x, hem * 0.55, hem * 0.42, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#3a2317'; g.beginPath(); g.arc(x, hem * 0.55, hem * 0.2, 0, Math.PI * 2); g.fill();
  }

  // the lettering: lay it out once to measure, then paint
  const chars = [...TEXT];
  const n = chars.length;
  const scaleAt = (i) => (chars[i] === '4' ? 1.12 : 1) * (1.08 - 0.16 * (i / (n - 1)));
  const gapAt = (i) => 0.16 * (1.1 - 0.55 * (i / (n - 1)));
  let w = 0;
  chars.forEach((ch, i) => { w += GLYPHS[ch][0] * scaleAt(i) + gapAt(i); });
  const margin = width * 0.035;
  const cap = Math.min((width - 2 * margin) / w, height * 0.56);
  let x = margin + ((width - 2 * margin) - w * cap) / 2;
  const base = height * 0.5 + cap * 0.5;
  const walnut = '#2b1a10', tangerine = hex(palette.tangerine);
  const underline = [];
  chars.forEach((ch, i) => {
    const [adv, strokes] = GLYPHS[ch];
    const s = cap * scaleAt(i);
    const lean = (r() - 0.5) * 0.09 + (ch === '!' ? 0.12 : 0);
    const by = base + Math.sin(i * 0.9) * cap * 0.035 + (r() - 0.5) * cap * 0.04;
    const colour = ch === '4' ? tangerine : walnut;
    const brush = s * 0.15 * (0.92 + r() * 0.16);
    g.save();
    g.translate(x, by - s);
    g.rotate(lean);
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const st of strokes) {
      if (st[0] === '.') {
        g.fillStyle = colour;
        g.beginPath(); g.arc(st[1][0] * s, st[1][1] * s, brush * 0.62, 0, Math.PI * 2); g.fill();
        continue;
      }
      const smooth = st[0] === '~';
      const pts = (smooth ? st.slice(1) : st).map(([px, py]) => [px * s + (r() - 0.5) * brush * 0.25, py * s + (r() - 0.5) * brush * 0.25]);
      // the body of the stroke, then dry-brush edges: thinner passes, slightly off, lighter
      g.strokeStyle = colour;
      g.globalAlpha = 0.96; g.lineWidth = brush; strokePath(g, pts, smooth); g.stroke();
      for (let k = 0; k < 3; k++) {
        const ox = (r() - 0.5) * brush * 0.5, oy = (r() - 0.5) * brush * 0.5;
        g.globalAlpha = 0.25 + r() * 0.2; g.lineWidth = brush * (0.35 + r() * 0.3);
        strokePath(g, pts.map(([px, py]) => [px + ox, py + oy]), smooth); g.stroke();
      }
      // bristle gaps: a few thin cream streaks along the stroke
      g.globalAlpha = 0.22; g.strokeStyle = hex(palette.cream); g.lineWidth = Math.max(1, brush * 0.06);
      for (let k = 0; k < 2; k++) {
        const o = (r() - 0.5) * brush * 0.6;
        strokePath(g, pts.map(([px, py]) => [px + o, py + o * 0.5]), smooth); g.stroke();
      }
      g.globalAlpha = 1;
      // a drip from the lowest point of some strokes
      if (r() < 0.22) {
        const low = pts.reduce((a, b) => (b[1] > a[1] ? b : a));
        const len = brush * (0.8 + r() * 2.2);
        g.strokeStyle = colour; g.lineWidth = brush * 0.28;
        g.beginPath(); g.moveTo(low[0], low[1]); g.lineTo(low[0] + (r() - 0.5) * 2, low[1] + len); g.stroke();
        g.fillStyle = colour; g.beginPath(); g.arc(low[0], low[1] + len, brush * 0.22, 0, Math.PI * 2); g.fill();
      }
    }
    g.restore();
    if (i >= 10) underline.push([x, by]);
    x += (adv * scaleAt(i) + gapAt(i)) * cap;
  });
  // a wobbly tangerine underline under LAWS!!, done in a hurry
  if (underline.length) {
    const x0 = underline[0][0] - cap * 0.05, x1 = x - cap * 0.1, y = base + cap * 0.2;
    g.strokeStyle = tangerine; g.lineCap = 'round'; g.lineWidth = cap * 0.09; g.globalAlpha = 0.95;
    g.beginPath(); g.moveTo(x0, y + cap * 0.02);
    g.quadraticCurveTo((x0 + x1) / 2, y + cap * 0.06, x1, y - cap * 0.03);
    g.stroke();
    g.globalAlpha = 1;
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;  // read as display values, like the sky
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
