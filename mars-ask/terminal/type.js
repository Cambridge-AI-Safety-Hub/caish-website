// Typefaces for the terminal. One set is in use at a time. The standard set is loaded by the
// page itself; the others are fetched from Google Fonts only when chosen.
//
// Choose a set with ?type=b in the address (a to j), or press Alt+T to step through them. The
// choice is remembered in this browser. This switch exists so the faces can be compared in
// place: once one is chosen for good, make it the default below and remove the rest.
// All ten can be compared side by side, live, on the review page (tools/faq-bot/review).
//
// Each set is a handful of CSS variables on #terminal (see terminal.css, "the type", and the
// block at its end, "the type sets"):
//   --mono        the reading face (questions, answers, notes)
//   --display     the label face (title, keycaps, status, property line)
//   --fs/--lh     reading size and line
//   --fs-small/--lh-small   notes, the counter, the tick box line
//   --cell-em     the advance width of one character of the reading face, in em. MEASURED in the
//                 browser, never guessed: it sets the hanging gutter (the prompt mark and list
//                 dashes sit in a column two cells wide), so a wrong value misaligns them.
//   --label-track, --label-scale   tracking and size of labels relative to the standard
//   --mono-weight, --bold-weight   text and bold weights (single-weight faces keep 400 for both
//                 and show bold as the terminals did, see --bold-shadow)
//   --glow        the phosphor glow on text
//   --bold-shadow how bold burns: for raster faces, a second strike one dot to the right, as
//                 DEC terminals drew bold, plus a hotter glow
//
// The sets come in two neighbourhoods. Raster terminals: d (Phosphor) and its neighbours g, h.
// Wide engineered monospaces: b (Martian) and its neighbours i, j.

const STORE = 'mars-ask-type';

const STACK = (face) => `"${face}", ui-monospace, Menlo, monospace`;
const PHOSPHOR_GLOW = '0 0 1px rgba(255, 179, 71, 0.5), 0 0 0.32em rgba(255, 179, 71, 0.32)';

export const TYPE_SETS = {
  a: {
    name: 'Bureau standard',
    faces: 'IBM Plex Mono text, Michroma labels',
    note: 'The page as it stands: a typewriter-descended mono for reading, Microgramma for the hardware.',
    fonts: null,
    vars: {},
  },
  b: {
    name: 'Martian',
    faces: 'Martian Mono throughout',
    note: 'One family, wide and even, drawn for screens: the label face and the reading face agree.',
    fonts: 'family=Martian+Mono:wght@300..700',
    // Martian Mono's advance is 700 units of 1000 at its standard width (measured: 0.700 em).
    // 13 px gives Plex's x-height (Martian's is 0.6 em, so 7.8 px) and 61 characters a line.
    // On a dark glass light text spreads, so the reading weight is a little under regular.
    vars: { '--mono': STACK('Martian Mono'), '--display': STACK('Martian Mono'),
      '--fs': '13px', '--lh': '24px', '--fs-small': '11px', '--lh-small': '20px', '--cell-em': '0.7',
      '--mono-weight': '360', '--bold-weight': '620',
      '--label-track': '0.16em', '--label-scale': '0.95' },
  },
  c: {
    name: 'Typing pool',
    faces: 'Courier Prime text, Special Elite labels',
    note: 'The memo, not the machine.',
    fonts: 'family=Courier+Prime:ital,wght@0,400;0,700;1,400&family=Special+Elite',
    vars: { '--mono': '"Courier Prime", "Courier New", monospace', '--display': '"Special Elite", "Courier New", monospace',
      '--fs': '16px', '--lh': '25px', '--cell-em': '0.6', '--label-track': '0.1em', '--label-scale': '1.18', '--bold-weight': '700' },
  },
  d: {
    name: 'Phosphor',
    faces: 'VT323 text, Share Tech Mono labels',
    note: 'A real terminal raster (the DEC VT320\'s), bold struck twice as the terminals did it.',
    fonts: 'family=VT323&family=Share+Tech+Mono',
    // VT323 is drawn on a grid of dots 0.08 em tall; its advance is 0.400 em (measured).
    // At 18.75 px a dot is 1.5 px, three device pixels on a Retina screen, so the raster is
    // crisp, and the capitals are exactly as tall as Plex Mono's at 15 px. One size for
    // everything, as on the real thing: notes and the counter differ by colour only.
    vars: { '--mono': STACK('VT323'), '--display': STACK('Share Tech Mono'),
      '--fs': '18.75px', '--lh': '24px', '--fs-small': '18.75px', '--lh-small': '24px', '--cell-em': '0.4',
      '--mono-weight': '400', '--bold-weight': '400',
      '--label-track': '0.16em', '--label-scale': '1.12',
      '--glow': PHOSPHOR_GLOW,
      '--bold-shadow': '0.08em 0 0 currentColor, 0 0 0.4em rgba(255, 217, 160, 0.45)' },
  },
  e: {
    name: 'Dot matrix',
    faces: 'Doto text, Michroma labels',
    note: 'A departures board.',
    fonts: 'family=Doto:wght@500..900',
    vars: { '--mono': '"Doto", ui-monospace, Menlo, monospace', '--fs': '16.5px', '--lh': '25px', '--cell-em': '0.6', '--mono-weight': '800', '--bold-weight': '900' },
  },
  f: {
    name: 'Seventies',
    faces: 'Fraunces text, Syncopate labels',
    note: 'Warm, soft, institutional.',
    fonts: 'family=Fraunces:ital,opsz,wght@0,9..144,400..700;1,9..144,400&family=Syncopate:wght@400;700',
    vars: { '--mono': '"Fraunces", Georgia, serif', '--display': '"Syncopate", "Arial Narrow", sans-serif',
      '--fs': '16.5px', '--lh': '26px', '--cell-em': '0.62', '--label-track': '0.16em', '--label-scale': '0.95', '--bold-weight': '650' },
  },
  g: {
    name: 'Fine raster',
    faces: 'DotGothic16 text, Share Tech Mono labels',
    note: 'A finer dot than Phosphor and lighter on the eye: an office terminal of 1982.',
    fonts: 'family=DotGothic16&family=Share+Tech+Mono',
    // DotGothic16 is drawn on a 16-dot em (a dot is 0.0625 em); its advance is 0.500 em
    // (measured). At 16 px every dot is one pixel and the raster is exact.
    vars: { '--mono': STACK('DotGothic16'), '--display': STACK('Share Tech Mono'),
      '--fs': '16px', '--lh': '24px', '--fs-small': '16px', '--lh-small': '24px', '--cell-em': '0.5',
      '--mono-weight': '400', '--bold-weight': '400',
      '--label-track': '0.16em', '--label-scale': '1.12',
      '--glow': PHOSPHOR_GLOW,
      '--bold-shadow': '0.0625em 0 0 currentColor, 0 0 0.4em rgba(255, 217, 160, 0.45)' },
  },
  h: {
    name: 'Control room',
    faces: 'Share Tech Mono throughout',
    note: 'Phosphor\'s label face set as text too: a clean engineering terminal, no visible dots.',
    fonts: 'family=Share+Tech+Mono',
    // Share Tech Mono's advance is 0.540 em (measured); 16.5 px gives a 62-character line.
    vars: { '--mono': STACK('Share Tech Mono'), '--display': STACK('Share Tech Mono'),
      '--fs': '16.5px', '--lh': '24px', '--fs-small': '13.5px', '--lh-small': '20px', '--cell-em': '0.54',
      '--mono-weight': '400', '--bold-weight': '400',
      '--label-track': '0.16em', '--label-scale': '1.12',
      '--glow': PHOSPHOR_GLOW,
      '--bold-shadow': '0.045em 0 0 currentColor, 0 0 0.4em rgba(255, 217, 160, 0.45)' },
  },
  i: {
    name: 'Azeret',
    faces: 'Azeret Mono throughout',
    note: 'Martian\'s nearest relative: as wide and as even, more geometric, with true italics.',
    fonts: 'family=Azeret+Mono:ital,wght@0,300..700;1,300..400',
    // Azeret Mono's advance is 0.650 em (measured).
    vars: { '--mono': STACK('Azeret Mono'), '--display': STACK('Azeret Mono'),
      '--fs': '14px', '--lh': '24px', '--fs-small': '11.5px', '--lh-small': '20px', '--cell-em': '0.65',
      '--mono-weight': '360', '--bold-weight': '620',
      '--label-track': '0.16em', '--label-scale': '0.98' },
  },
  j: {
    name: 'Spline',
    faces: 'Spline Sans Mono throughout',
    note: 'A grotesque mono: rounder and warmer than Martian, still engineered, with true italics.',
    fonts: 'family=Spline+Sans+Mono:ital,wght@0,300..700;1,300..400',
    // Spline Sans Mono's advance is 0.600 em (measured), the same as Plex Mono.
    vars: { '--mono': STACK('Spline Sans Mono'), '--display': STACK('Spline Sans Mono'),
      '--fs': '15px', '--lh': '24px', '--fs-small': '12px', '--lh-small': '20px', '--cell-em': '0.6',
      '--mono-weight': '380', '--bold-weight': '620',
      '--label-track': '0.16em', '--label-scale': '1.02' },
  },
};

export function applyType(root, { onChange } = {}) {
  const keys = Object.keys(TYPE_SETS);
  // d (Phosphor) chosen by Justin, 9 Dec 2026. ?type= still shows another set for one visit; the
  // choice is no longer remembered between visits, so everyone gets the default.
  const DEFAULT = 'd';
  const asked = new URLSearchParams(location.search).get('type');
  let current = (asked && TYPE_SETS[asked] && asked) || DEFAULT;
  if (!TYPE_SETS[current]) current = 'a';

  const loaded = new Set();
  const applied = new Set();
  function use(key) {
    const set = TYPE_SETS[key];
    if (set.fonts && !loaded.has(key)) {
      loaded.add(key);
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = `https://fonts.googleapis.com/css2?${set.fonts}&display=swap`;
      document.head.appendChild(link);
    }
    for (const name of applied) root.style.removeProperty(name);
    applied.clear();
    for (const [name, value] of Object.entries(set.vars)) { root.style.setProperty(name, value); applied.add(name); }
    root.dataset.type = key;
    current = key;
    try { localStorage.setItem(STORE, key); } catch { /* private mode */ }
    if (onChange) onChange(key, set);
  }
  use(current);

  addEventListener('keydown', (e) => {
    if (!e.altKey || e.metaKey || e.ctrlKey || e.code !== 'KeyT') return;
    e.preventDefault();
    use(keys[(keys.indexOf(current) + 1) % keys.length]);
  });
  return { get current() { return current; }, use };
}
