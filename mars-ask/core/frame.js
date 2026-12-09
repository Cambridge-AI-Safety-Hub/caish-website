// The frame: the 2.39:1 letterbox and the supers (short lines of tracked capitals) set in the
// bars and in the centre of the picture. DOM over the canvas, so the type is crisp at any
// pixel ratio and on every tier. Owner: look lead. Styles: core/frame.css.
//
// const frame = createFrame(document.getElementById('frame'));
// frame.setBars(0);                       // 0 = letterbox closed (2.39:1), 1 = bars fully retracted
// frame.drive(t, SUPERS);                 // each frame: shows the supers of a timed table (jump-safe)
// frame.show('dest', { text: 'DESTINATION: MARS', where: 'bottom' }, 1);   // or by hand
// frame.rect();                           // the visible picture in CSS px, for composition
//
// A super is { text, sub, where, align, mark }:
//   text   the line, in capitals. "LABEL: VALUE" is set with the label dimmed, the value bright.
//   sub    an optional smaller second line (centre supers only, a title card's subtitle)
//   where  'top' | 'bottom' (in that bar) | 'centre' (centre of the picture). Default 'bottom'.
//   align  'left' | 'centre' | 'right' (bars only; left and right sit on the picture's gutter)
//   mark   'roundel' draws the Bureau mark (a ring and a dot, tangerine) above a centre super

const NS = 'http://www.w3.org/2000/svg';

export function createFrame(host, { ratio = 2.39, maxBarFraction = 0.2 } = {}) {
  host.classList.add('mf');
  host.setAttribute('aria-hidden', 'true'); // the film's words are decoration: the page has its own title
  host.innerHTML = '';
  const top = el('div', 'mf-bar mf-top'), bottom = el('div', 'mf-bar mf-bottom'), centre = el('div', 'mf-centre');
  host.append(top, bottom, centre);
  const slots = { top, bottom, centre };
  const supers = new Map();
  let open = 0, barPx = 0;

  function layout() {
    const w = host.clientWidth || innerWidth, h = host.clientHeight || innerHeight;
    // The bars leave a 2.39:1 picture, but on tall screens never take more than maxBarFraction
    // of the height each (a phone held upright keeps a usable picture).
    barPx = Math.max(0, Math.min((h - w / ratio) / 2, h * maxBarFraction));
    host.style.setProperty('--mf-bar', barPx.toFixed(1) + 'px');
    apply();
  }
  function apply() {
    host.style.setProperty('--mf-open', open.toFixed(4));
    // a super in a bar too thin to hold it is set just inside the picture instead
    host.classList.toggle('mf-thin', barPx < 30);
  }
  addEventListener('resize', layout);
  layout();

  function make(id, spec) {
    const node = el('div', 'mf-super');
    node.dataset.id = id;
    const entry = { node, key: '', opacity: -1 };
    supers.set(id, entry);
    return entry;
  }
  function render(entry, spec) {
    const where = spec.where || 'bottom', align = spec.align || 'centre';
    const key = [spec.text, spec.sub, where, align, spec.mark].join('|');
    if (entry.key === key) return;
    entry.key = key;
    const n = entry.node;
    n.className = 'mf-super mf-' + where + ' mf-align-' + align;
    n.textContent = '';
    if (spec.mark === 'roundel') n.append(roundel());
    const line = el('div', 'mf-line');
    const m = /^([^:]+):\s*(.+)$/.exec(spec.text || '');
    if (m) line.append(el('span', 'mf-label', m[1] + ':'), document.createTextNode(' '), el('span', 'mf-value', m[2]));
    else line.append(el('span', 'mf-value', spec.text || ''));
    n.append(line);
    if (spec.sub) { n.append(el('div', 'mf-rule')); n.append(el('div', 'mf-sub', spec.sub)); }
    (slots[where] || bottom).append(n);
  }

  return {
    // 0 = closed (the letterbox), 1 = open (bars retracted off screen). Cheap: call every frame.
    setBars(amount) {
      const a = Math.min(1, Math.max(0, amount));
      if (Math.abs(a - open) < 1e-4) return;
      open = a; apply();
    },
    get bars() { return open; },
    // The visible picture in CSS px at the current opening.
    rect() {
      const w = host.clientWidth || innerWidth, h = host.clientHeight || innerHeight;
      const b = barPx * (1 - open);
      return { left: 0, top: b, right: w, bottom: h - b, width: w, height: h - 2 * b, bar: b };
    },
    // Shows (or updates) super `id` at `opacity` (0..1). Text and layout are only rebuilt when
    // they change, so this is cheap to call every frame.
    show(id, spec, opacity = 1) {
      const entry = supers.get(id) || make(id, spec);
      render(entry, spec);
      const o = Math.min(1, Math.max(0, opacity));
      if (Math.abs(o - entry.opacity) < 1e-3) return;
      entry.opacity = o;
      entry.node.style.opacity = o.toFixed(3);
      // the line settles as it arrives: tracking closes from 0.26em to 0.2em
      entry.node.style.setProperty('--mf-track', (0.2 + 0.06 * (1 - o) * (1 - o)).toFixed(4) + 'em');
      entry.node.hidden = o <= 0;
    },
    hide(id) { const e = supers.get(id); if (e) { e.opacity = 0; e.node.style.opacity = 0; e.node.hidden = true; } },
    // Jump-safe driver: shows every super of `table` at its opacity for film time `t`.
    // table entries: { id, text, sub, where, align, mark, start, end, fadeIn = 0.45, fadeOut = 0.45 }
    drive(t, table) {
      for (const s of table) {
        this.show(s.id, s, superOpacity(t, s));
        // A card whose second line arrives after its first (subStart, subFade in film seconds).
        if (s.subStart != null) {
          const e = supers.get(s.id);
          const a = Math.min(1, Math.max(0, (t - s.subStart) / (s.subFade || 1)));
          const o = a * a * (3 - 2 * a);
          // each part keeps its own resting opacity from the stylesheet (the rule's is 0.35, the second line's 0.72)
          if (e) for (const part of e.node.querySelectorAll('.mf-rule, .mf-sub')) part.style.opacity = (o * (part.classList.contains('mf-rule') ? 0.35 : 0.72)).toFixed(3);
        }
      }
    },
    clear() { for (const id of supers.keys()) this.hide(id); },
    setVisible(v) { host.hidden = !v; },
    layout,
    dispose() { removeEventListener('resize', layout); host.innerHTML = ''; supers.clear(); },
  };
}

// The opacity of a timed super at time t: eased in, held, eased out.
export function superOpacity(t, { start, end, fadeIn = 0.45, fadeOut = 0.45 }) {
  if (t <= start || t >= end) return 0;
  const a = Math.min(1, (t - start) / fadeIn, (end - t) / fadeOut);
  return a * a * (3 - 2 * a);
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function roundel() {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'mf-mark');
  const ring = document.createElementNS(NS, 'circle');
  ring.setAttribute('cx', '12'); ring.setAttribute('cy', '12'); ring.setAttribute('r', '9.5');
  ring.setAttribute('fill', 'none'); ring.setAttribute('stroke', 'currentColor'); ring.setAttribute('stroke-width', '2.2');
  const dot = document.createElementNS(NS, 'circle');
  dot.setAttribute('cx', '12'); dot.setAttribute('cy', '12'); dot.setAttribute('r', '3.4'); dot.setAttribute('fill', 'currentColor');
  svg.append(ring, dot);
  return svg;
}
