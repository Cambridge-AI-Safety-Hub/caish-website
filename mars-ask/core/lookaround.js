// Looking around from the terminal, and the binoculars. Owner: integrator.
//
// THE INTERACTION. The visitor stands at the terminal and may turn their head. Turning is by
// direction, never by clicking things in the world (the world is not a menu):
//   - drag the world outside the chat panel (mouse or touch): the world follows the finger;
//   - the arrow keys, when the focus is not in the chat (left and right turn, up and down look);
//   - two small keycaps at the edges of the screen (press to turn a step, hold to keep turning);
//   - the bearing strip along the top: a compass tape whose brighter ticks mark directions with
//     something in them. A click or tap on the tape turns to that bearing (and to the thing
//     there, if the tick is one of those). Shift and an arrow key turn to the next one.
// The head turns about the visitor's standing point (the dock position) with a critically
// damped spring: eased and slightly weighted, never a game camera. Pitch is kept between
// looking at your feet and looking up at the sky; yaw goes all the way round.
//
// THE CHAT PANEL while the head turns. The panel is a DOM element laid exactly over the 3D
// screen at the dock (core/fit.js). Turning keeps it there: every frame the screen's four
// corners are projected with the camera and #terminal gets the projective transform (a CSS
// matrix3d homography) that carries the panel's own rectangle onto that quad. So the chat stays
// printed on the glass, in perspective, for as long as the glass is in view, and is interactive
// there. When the glass leaves the view (or the binoculars go up) the panel fades out and is
// hidden from the pointer and the Tab key; it comes back as the glass comes back. At rest the
// transform is removed altogether, so the dock is pixel for pixel what it was.
// RETURN TO TERMINAL (and Escape) turns back to the exact dock pose. Focusing, clicking or
// typing in the chat while turned away returns first (quickly), then the key lands as usual.
//
// THE BINOCULARS (button, or B). The visitor owns the zoom. Raised, they always start at MAG_START
// (4 times the naked-eye view, the dock's own field of view) on whatever is in the middle of the
// view: nothing is framed for them. Beside the button sit the magnifications (STEPS: 2, 4, 8 and
// 16 times, the current one lit), a minus and a plus key (also - and + on the keyboard), and the
// mouse wheel or a trackpad pinch steps through them. Every change eases over about a quarter of
// a second about the middle of the view, so the thing under the crosshair stays put. Dragging
// never changes the zoom. The magnification is kept while they are up and goes back to MAG_START
// when they are lowered.
// FRAME IT is an offer, never a seizure: when the crosshair is on or near a point of interest a
// key naming it appears ("Frame the fingerpost", and F; names from poiLabel) with corner brackets
// round the thing in the view, and pressing it centres the thing worth reading (its focus, see
// below) and sets the magnification from its angular size so that it fills the field with a
// margin, between MAG_MIN and MAG_MAX. Stepping to the next thing with Shift and an arrow, or a
// tick on the strip, while they are up centres it but keeps the magnification, unless that would
// be uselessly tight or loose for it (TIGHT, LOOSE): then the step that fits it is chosen.
// A two-lobed mask with feathered edges, a faint coloured fringe and a soft blur at the rim, a
// faint reticle whose ticks follow the zoom, a short focus pull as they settle, turning that
// scales with the zoom, and a readout of bearing, range and magnification on a small dark plate
// (range by raycasting into the scene, with the ground found by marching the terrain's own
// height function). At night they add gain, as a night glass does (the level comes from
// scenes/surface/daynight.js). Sounds for raising, lowering and each step: core/binosound.js.
//
// Points of interest: any Object3D in the surface scene with userData.poi (shape { title,
// label?, focus?, span? }; the title is internal and never shown, the label is what Frame it calls
// it, see poiLabel). focus names one or more nodes inside
// the object whose box is what the binoculars frame (a sign's plate, not its post); without it
// the whole box is framed. span (metres) overrides the size to frame. The scene is scanned about
// once a second, so things added later (creatures, drones) are found without a list.
//
// AT REST the bearing strip and the Binoculars key sit in the widest strip of world beside the
// cabinet (its projected box), so they never lie on the bezel; while turned away they go back
// to the top and bottom centre.
//
// Rules: keyboard operable, visible focus, real buttons with plain names; screen readers are not
// told about the scenery (the strip, mask and readout are aria-hidden). Reduced motion: turns
// and the binoculars cut instead of moving. Created only when there is a WebGL scene.

import * as THREE from 'three';
import { SCREEN_WIDTH } from './fit.js';
import { heightAt } from '../scenes/surface/layout.js';
import { createBinoSound } from './binosound.js';

const D2R = Math.PI / 180;
const PITCH_MIN = -58 * D2R;          // down to the sand at your feet
const PITCH_MAX = 42 * D2R;           // up to the sky above the skyline
// URL switches for comparing designs (the defaults are the designed page):
//   ?look=a  free turning: drag, arrow keys, edge keycaps, the bearing strip (default)
//   ?look=b  the Bureau's telescope: no free turning; the view steps between detents, each a
//            composed view of something worth seeing
//   ?optic=a binoculars, two lobes (default with look=a)
//   ?optic=b a single round telescope field with a brass rim and a fine crosshair
//            (default with look=b)
//   ?optic=c no mask: only the zoom and the readout
// The zoom is the visitor's (STEPS, Frame it), the same for all three.
const PARAMS = new URLSearchParams(globalThis.location ? location.search : '');
export const LOOK_MODE = PARAMS.get('look') === 'b' ? 'b' : 'a';
export const OPTIC = /^[abc]$/.test(PARAMS.get('optic') || '') ? PARAMS.get('optic') : (LOOK_MODE === 'b' ? 'b' : 'a');
// The zoom before anything has been ranged or framed, against the dock's 35 degree lens (17x is
// 2.1 degrees tall).
const MAG = { a: 17, b: 25, c: 12 }[OPTIC];
// zoomA: a change of magnification settles in about a quarter of a second (2.4 times T)
const SMOOTH = { wide: 0.2, bino: 0.46, drag: 0.1, dragBino: 0.26, home: 0.3, homeFast: 0.15, glass: 0.22, slew: 0.42, zoom: 0.45, zoomA: 0.105 };
// Through the binoculars a press, a hold and a keycap turn by a share of the field of view, so
// turning is as brisk at 16 times as at 2 (in fields per second, not degrees).
const KEY_STEP = { wide: 12, bino: 0.22 };     // degrees per press (bino: times the field)
const KEY_RATE = { wide: 70, bino: 1.6 };      // degrees per second while held (bino: fields)
const BUTTON_STEP = { wide: 30, bino: 0.7 };
// The magnifications (times the naked-eye view), where they start, and Frame it's range.
const STEPS = [2, 4, 8];   // Justin, 9 Dec 2026: start at 2x, go no further than 8x
const MAG_START = 2, MAG_MIN = STEPS[0], MAG_MAX = STEPS[STEPS.length - 1];
// Stepping to a thing keeps the magnification unless it is over TIGHT times what fits the thing
// (most of it out of the field) or under 1/LOOSE of it (a speck).
const TIGHT = 2.5, LOOSE = 8;
// The near plane while the binoculars are up (metres): fixed, see place().
const NEAR_BINO = 0.5;
// The field of view for the telescope (look=b) never narrower or wider than this (degrees).
const FOV_MIN = 0.6, FOV_MAX = 34;
// Framing: the thing must lie inside FIELD of the lobes' radius, with MARGIN round it.
const FIELD = 0.9, MARGIN = 1.1;
// Magnification and vertical field of view (degrees) against the naked-eye field `wide`.
const fovForMag = (wide, m) => 2 * Math.atan(Math.tan(wide / 2 * Math.PI / 180) / m) * 180 / Math.PI;
const magForFov = (wide, f) => Math.tan(wide / 2 * Math.PI / 180) / Math.tan(f / 2 * Math.PI / 180);
const nearestStep = (m) => STEPS.reduce((a, s) => (Math.abs(Math.log(s / m)) < Math.abs(Math.log(a / m)) ? s : a), STEPS[0]);
// What Frame it calls a point of interest ("Frame the fingerpost"): its own label if it was
// registered with one, else this table (by its internal title), else a name made from the title.
const LABELS = {
  alignment_fingerpost: 'the fingerpost', counter_board: 'the counter', signpost: 'the signpost',
  omnibus: 'the bus', shelter: 'the bus shelter', departures_board: 'the departures board',
  bicycle: 'the bicycle', lost_property: 'the lost property office', automat: 'the automat',
  crates: 'the crates', ai_box: 'the AI box', bollards_and_planter: 'the bollards', tanker: 'the tanker',
  call_box: 'the call box', pneumatic_post: 'the pneumatic post', great_filter: 'the Great Filter',
  plaques: 'the plaques', frieze: 'the frieze', mural: 'the mural', off_switch: 'the off switch',
  paperclip_amnesty: 'the paperclip amnesty', goodharts_lawn: "Goodhart's lawn",
  red_teamer_plinth: 'the red teamer', schelling_point: 'the Schelling point',
  lion_terminal: 'the lion terminal', nested_optimisers: 'the nested optimizers',
  chestertons_fence: "Chesterton's fence", courier: 'the courier',
  datacenter_y: 'the datacenter', 'datacenter_y:plate': 'the datacenter plate',
  'datacenter_y:hoarding': 'the hoarding', 'datacenter_y:notice': 'the notice board',
  SHOGGOTH: 'the shoggoth', DEMONSTRATION: 'the drones', PHOBOS: 'Phobos', DEIMOS: 'Deimos',
};
function poiLabel(poi) {
  if (poi.label) return poi.label;
  const t = String(poi.title || '');
  if (LABELS[t]) return LABELS[t];
  if (/^poster_/.test(t)) return 'the poster';
  if (/^statue/.test(t)) return 'the statue';
  if (/^lamp/.test(t)) return 'the lamp';
  return 'the ' + t.replace(/^(props|art|lab)\//, '').replace(/[:_]+/g, ' ').replace(/\b[a-z]$/, '').trim().toLowerCase();
}
const fmtMag = (m) => (m < 9.95 && Math.abs(m - Math.round(m)) > 0.05 ? m.toFixed(1) : String(Math.round(m)));
const HOLD_DELAY = 280;               // ms before a held key or keycap turns continuously
const SCAN_MS = 1000;                 // points of interest are looked for this often
const RANGE_MS = 140;                 // the rangefinder samples this often while raised

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// A critically damped spring (as in SmoothDamp): returns [value, velocity].
function damp(cur, target, vel, T, dt) {
  const omega = 2 / Math.max(1e-4, T), x = omega * dt;
  const e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = cur - target;
  const temp = (vel + omega * change) * dt;
  return [target + (change + temp) * e, (vel - omega * temp) * e];
}

// The optic's field for a viewport: its circles (two overlapping lobes, one round field, or
// none) and its scale in pixels per radian at full magnification.
function opticFor(vw, vh) {
  const ppr = (vh / 2) / (Math.tan(17.5 * D2R) / MAG);
  if (OPTIC === 'a') {
    const r = Math.min(0.47 * vh, 0.305 * vw), d = 0.62 * r;
    return { r, d, cx: vw / 2, cy: vh / 2, ppr, centres: [vw / 2 - d, vw / 2 + d] };
  }
  if (OPTIC === 'b') {
    const r = 0.46 * Math.min(vw, vh);
    return { r, d: 0, cx: vw / 2, cy: vh / 2, ppr, centres: [vw / 2] };
  }
  return { r: 0, d: 0, cx: vw / 2, cy: vh / 2, ppr, centres: [] };
}

export function createLookAround(opts) {
  const { camera, events, reducedMotion, host, terminalRoot, panel, getPose, getAnchor, getScene, wake } = opts;
  const doc = document.documentElement;

  // ---- state ----
  let enabled = false, destroyed = false;
  let yaw = 0, pitch = 0, tYaw = 0, tPitch = 0, vYaw = 0, vPitch = 0;   // offsets from the dock, radians
  let bino = 0, tBino = 0, vBino = 0;
  let docked = true, returning = false, fastHome = false;
  let dragging = null;               // { id, x, y, moved }
  const keys = new Map();            // key -> { dir, since }
  let holdButton = null;             // { dir, since, held }
  let busyUntil = 0;
  let panelStyled = false, panelShown = 'shown';
  let pois = [], targets = [], lastScan = -1e9;
  let range = null, lastRange = -1e9, aimed = null;
  let focusPulled = false, lastGain = 1;
  let restDirty = true, restAt = 0;
  // zoom: the log of the narrow field of view, sprung (the telescope's detents each have their own)
  let zCur = 0, zT = 0, zVel = 0, zInit = false;
  let detents = [], detent = -1, detentFov = null;
  // framed: { obj, fov } while the binoculars follow a point of interest (framed with Frame it,
  // or stepped to), till a hand moves them; fitted: Frame it has just fitted it (no offer then).
  // mag: the magnification asked for (the view eases to it); offer: the point of interest Frame
  // it would frame now, or null.
  let framed = null, fitted = false, mag = MAG_START, offer = null;
  let wheelAcc = 0, wheelAt = 0, wheelStepAt = 0;
  const snd = createBinoSound(events);
  const warnedFocus = new Set();
  const narrowMQ = matchMedia('(max-width: 700px)');
  const isNarrow = () => narrowMQ.matches;
  const q = new THREE.Quaternion(), qy = new THREE.Quaternion(), qx = new THREE.Quaternion();
  const Y = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0);
  const fwd = new THREE.Vector3(), v3 = new THREE.Vector3(), f0v = new THREE.Vector3(), v4 = new THREE.Vector4();
  const ray = new THREE.Raycaster();
  ray.camera = camera;   // sprites (the drones' lamps, the halos) need it to be raycast at all

  // ---- the controls ----
  const ui = document.createElement('div');
  ui.className = 'lk-ui';
  ui.innerHTML = `
    <div class="lk-glass" aria-hidden="true">
      <div class="lk-soft"></div>
      <svg class="lk-mask"></svg>
      <svg class="lk-reticle"></svg>
      <svg class="lk-brackets"><path></path></svg>
      <div class="lk-readout"><span class="lk-brg"></span><span class="lk-sep"></span><span class="lk-rng"></span><span class="lk-sep"></span><span class="lk-mag"></span></div>
    </div>
    <div class="lk-tape" aria-hidden="true"><canvas></canvas></div>
    <button type="button" class="lk-key lk-left" aria-label="Turn the view left" aria-keyshortcuts="ArrowLeft"><span aria-hidden="true">&lsaquo;</span></button>
    <button type="button" class="lk-key lk-right" aria-label="Turn the view right" aria-keyshortcuts="ArrowRight"><span aria-hidden="true">&rsaquo;</span></button>
    <div class="lk-row">
      <div class="lk-zoom" role="group" aria-label="Magnification">
        <button type="button" class="lk-z lk-z-out" aria-label="Less magnification" aria-keyshortcuts="-">&minus;</button>
        ${STEPS.map((s) => `<button type="button" class="lk-z lk-z-step" data-mag="${s}" aria-pressed="false" aria-label="${s} times">${s}&times;</button>`).join('')}
        <button type="button" class="lk-z lk-z-in" aria-label="More magnification" aria-keyshortcuts="+">+</button>
      </div>
      <button type="button" class="lk-cap lk-frame" aria-keyshortcuts="F" disabled><span class="lk-frame-word">Frame it</span><kbd aria-hidden="true">F</kbd></button>
      <button type="button" class="lk-cap lk-bino-btn" aria-pressed="false" aria-keyshortcuts="${LOOK_MODE === 'b' ? 'T' : 'B'}"><span class="lk-bino-word">Binoculars</span><kbd aria-hidden="true">${LOOK_MODE === 'b' ? 'T' : 'B'}</kbd></button>
      <button type="button" class="lk-cap lk-return" aria-keyshortcuts="Escape" hidden>Return to terminal</button>
    </div>`;
  const $ = (s) => ui.querySelector(s);
  const glass = $('.lk-glass'), mask = $('.lk-mask'), reticle = $('.lk-reticle');
  const brgEl = $('.lk-brg'), rngEl = $('.lk-rng'), magEl = $('.lk-mag');
  const zoomOut = $('.lk-z-out'), zoomIn = $('.lk-z-in'), frameBtn = $('.lk-frame'), frameWord = $('.lk-frame-word');
  const brackets = $('.lk-brackets'), bracketPath = $('.lk-brackets path');
  const stepBtns = [...ui.querySelectorAll('.lk-z-step')];
  const tape = $('.lk-tape'), tapeCanvas = $('.lk-tape canvas'), tctx = tapeCanvas.getContext('2d');
  const leftKey = $('.lk-left'), rightKey = $('.lk-right'), binoBtn = $('.lk-bino-btn'), homeBtn = $('.lk-return'), row = $('.lk-row');
  document.body.appendChild(ui);
  if (reducedMotion) doc.classList.add('lk-rm');
  doc.classList.add('lk-mode-' + LOOK_MODE, 'lk-optic-' + OPTIC);
  if (LOOK_MODE === 'b') {
    leftKey.setAttribute('aria-label', 'Previous view'); rightKey.setAttribute('aria-label', 'Next view');
    binoBtn.hidden = false;
  }

  let L = opticFor(innerWidth, innerHeight);
  // (the Binoculars / Telescope button's label is set by setBinoButton() below, once defined)
  const SVGNS = 'http://www.w3.org/2000/svg';
  function svg(tag, attrs, parent) {
    const n = document.createElementNS(SVGNS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }
  function buildGlass() {
    const vw = host.clientWidth || innerWidth, vh = host.clientHeight || innerHeight;
    L = opticFor(vw, vh);
    const { r, d, cx, cy, centres } = L;
    for (const sv of [mask, reticle, brackets]) { if (sv !== brackets) sv.replaceChildren(); sv.setAttribute('viewBox', `0 0 ${vw} ${vh}`); sv.setAttribute('width', vw); sv.setAttribute('height', vh); }
    const soft = $('.lk-soft'), ro = $('.lk-readout');
    if (OPTIC === 'c') {
      // no mask: the zoom and the readout only
      soft.style.display = 'none';
      ro.style.top = (vh - 96) + 'px';
      return;
    }
    // Everything is drawn from the OUTLINE of the field (the union of its circles), never per
    // circle, so no ring or shadow crosses the middle of the view where two lobes overlap.
    const defs = svg('defs', {}, mask);
    const blur = (id, sd) => { const f = svg('filter', { id, x: '-20%', y: '-20%', width: '140%', height: '140%' }, defs); svg('feGaussianBlur', { stdDeviation: sd.toFixed(1) }, f); };
    blur('lk-b1', r * 0.012); blur('lk-b2', r * (OPTIC === 'b' ? 0.012 : 0.04)); blur('lk-b3', r * 0.12);
    // a mask: white inside the union at radius rOut, black inside it at rIn (each softened)
    const band = (id, rOut, rIn, bOut, bIn) => {
      const m = svg('mask', { id, maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: vw, height: vh }, defs);
      svg('rect', { x: 0, y: 0, width: vw, height: vh, fill: rOut ? 'black' : 'white' }, m);
      if (rOut) { const g = svg('g', { filter: `url(#${bOut})` }, m); for (const x of centres) svg('circle', { cx: x, cy, r: rOut, fill: 'white' }, g); }
      const g2 = svg('g', { filter: `url(#${bIn})` }, m); for (const x of centres) svg('circle', { cx: x, cy, r: rIn, fill: 'black' }, g2);
    };
    const full = (fill, opacity, m) => svg('rect', { x: 0, y: 0, width: vw, height: vh, fill, opacity, mask: `url(#${m})` }, mask);
    if (OPTIC === 'a') {
      band('lk-out', 0, r * 0.985, null, 'lk-b2');             // outside the eyepieces
      band('lk-vig', r * 1.02, r * 0.74, 'lk-b1', 'lk-b3');     // the eyepieces' own darkening towards the rim
      band('lk-warm', r * 1.03, r * 0.985, 'lk-b1', 'lk-b1');   // the chromatic fringe: warm just outside,
      band('lk-cool', r * 0.985, r * 0.94, 'lk-b1', 'lk-b1');   // cool just inside
      full('#0c0805', 0.5, 'lk-vig'); full('#d4551f', 0.22, 'lk-warm'); full('#5fb3ad', 0.14, 'lk-cool'); full('#0c0805', 1, 'lk-out');
    } else {
      // the telescope: a hard field stop, a brass rim catching the light, a deep vignette
      const grad = svg('radialGradient', { id: 'lk-brass', cx: '42%', cy: '30%', r: '75%' }, defs);
      svg('stop', { offset: '0%', 'stop-color': '#f0d59a' }, grad);
      svg('stop', { offset: '45%', 'stop-color': '#b08a3c' }, grad);
      svg('stop', { offset: '100%', 'stop-color': '#5a3f1a' }, grad);
      band('lk-out', 0, r * 1.035, null, 'lk-b2');
      band('lk-rim', r * 1.035, r * 0.995, 'lk-b1', 'lk-b1');
      band('lk-vig', r * 1.0, r * 0.62, 'lk-b1', 'lk-b3');
      band('lk-cool', r * 0.995, r * 0.965, 'lk-b1', 'lk-b1');
      full('#0c0805', 0.62, 'lk-vig'); full('#5fb3ad', 0.12, 'lk-cool');
      svg('rect', { x: cx - r * 1.04, y: cy - r * 1.04, width: r * 2.08, height: r * 2.08, fill: 'url(#lk-brass)', mask: 'url(#lk-rim)' }, mask);
      full('#0c0805', 1, 'lk-out');
    }
    // the soft rim: blur over the picture in a band just inside the outline (a CSS mask made
    // from the same union, so the band does not cross the middle either)
    soft.style.display = '';
    const circ = (rr) => centres.map((x) => `<circle cx="${x}" cy="${cy}" r="${rr}"/>`).join('');
    const ring = `<svg xmlns="http://www.w3.org/2000/svg" width="${vw}" height="${vh}"><defs><filter id="a" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="${(r * 0.05).toFixed(1)}"/></filter><mask id="m"><rect width="${vw}" height="${vh}" fill="black"/><g fill="white">${circ(r)}</g><g fill="black" filter="url(#a)">${circ(r * 0.8)}</g></mask></defs><rect width="${vw}" height="${vh}" fill="white" mask="url(#m)"/></svg>`;
    const url = `url("data:image/svg+xml,${encodeURIComponent(ring)}")`;
    soft.style.maskImage = soft.style.webkitMaskImage = url;
    soft.style.maskSize = soft.style.webkitMaskSize = '100% 100%';
    ro.style.top = (OPTIC === 'a' ? cy + 0.86 * Math.sqrt(Math.max(0, r * r - d * d)) : cy + 0.8 * r) + 'px';
    buildReticle(retFov || opticFov());
  }
  // The reticle, drawn for a field of view: its cross is a fixed share of the field, its ticks
  // fall on a round number of degrees (0.05 to 5) no closer than 12 pixels, longer every fifth.
  let retFov = 0;
  function buildReticle(fovDeg) {
    retFov = fovDeg;
    reticle.replaceChildren();
    if (OPTIC === 'c') return;
    const vh = host.clientHeight || innerHeight;
    const { r, cx, cy } = L;
    const ppd = (vh / 2) / Math.tan(fovDeg / 2 * D2R) * D2R;
    const stepDeg = [0.05, 0.1, 0.2, 0.5, 1, 2, 5].find((s) => s * ppd >= 12) || 5;
    const sp = stepDeg * ppd;
    if (OPTIC === 'a') {
      // a broken cross with stadia ticks
      const g = svg('g', { stroke: 'rgba(255, 179, 71, 0.42)', 'stroke-width': 1, fill: 'none', 'shape-rendering': 'crispEdges' }, reticle);
      const line = (x1, y1, x2, y2) => svg('line', { x1, y1, x2, y2 }, g);
      const len = 0.62 * r, gap = 0.06 * len;
      line(cx - len, cy, cx - gap, cy); line(cx + gap, cy, cx + len, cy);
      line(cx, cy + gap, cx, cy + 0.68 * len); line(cx, cy - gap, cx, cy - 0.29 * len);
      for (let i = 1; i * sp <= len; i++) {
        const h = i % 5 === 0 ? 7 : 3.5;
        for (const sg of [-1, 1]) line(cx + sg * i * sp, cy - h, cx + sg * i * sp, cy + h);
      }
      for (let i = 1; i * sp <= 0.68 * len && i <= 8; i++) line(cx - 3.5, cy + i * sp, cx + 3.5, cy + i * sp);
      svg('circle', { cx, cy, r: 1.2, fill: 'rgba(255, 179, 71, 0.55)', stroke: 'none' }, reticle);
    } else {
      // a fine crosshair right across the field, as etched on a graticule
      const g = svg('g', { stroke: 'rgba(16, 10, 6, 0.72)', 'stroke-width': 1, fill: 'none', 'shape-rendering': 'crispEdges' }, reticle);
      svg('line', { x1: cx - r, y1: cy, x2: cx + r, y2: cy }, g);
      svg('line', { x1: cx, y1: cy - r, x2: cx, y2: cy + r }, g);
      if (LOOK_MODE === 'a') {
        for (let i = 1; i * sp <= 0.5 * r; i++) for (const sg of [-1, 1]) {
          const h = i % 5 === 0 ? 6 : 3;
          svg('line', { x1: cx + sg * i * sp, y1: cy - h, x2: cx + sg * i * sp, y2: cy + h }, g);
        }
      }
    }
  }

  // ---- the tape ----
  let tapeW = 0, tapeH = 0, tapeSpan = 120, tapeHover = -1, tapeDirty = true, lastHeading = NaN;
  function sizeTape() {
    const rect = tape.getBoundingClientRect();
    tapeW = rect.width; tapeH = rect.height;
    const dpr = Math.min(2, devicePixelRatio || 1);
    tapeCanvas.width = Math.round(tapeW * dpr); tapeCanvas.height = Math.round(tapeH * dpr);
    tctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    tapeSpan = LOOK_MODE === 'b' ? 360 : tapeW < 260 ? 100 : 120;
    tapeDirty = true;
  }

  // ---- geometry helpers ----
  function eye() { return getPose().position; }
  function dockForward(out) { return out.set(0, 0, -1).applyQuaternion(getPose().quaternion); }
  function heading() {               // compass bearing of the view, degrees clockwise from -Z (the avenue)
    camera.getWorldDirection(fwd);
    return ((Math.atan2(fwd.x, -fwd.z) / D2R) % 360 + 360) % 360;
  }
  function bearingOf(p) {
    const e = eye();
    return ((Math.atan2(p.x - e.x, -(p.z - e.z)) / D2R) % 360 + 360) % 360;
  }
  const pitchLimits = () => {
    const el0 = Math.asin(THREE.MathUtils.clamp(dockForward(f0v).y, -1, 1));
    return [PITCH_MIN - el0, PITCH_MAX - el0];
  };
  function clampPitch(p) { const [lo, hi] = pitchLimits(); return Math.min(hi, Math.max(lo, p)); }
  // Turn the head towards a world direction (yaw, and pitch if asked).
  function aimAt(dir, withPitch) {
    const f0 = dockForward(f0v);
    const y0 = Math.atan2(-f0.x, -f0.z), yd = Math.atan2(-dir.x, -dir.z);
    tYaw = yaw + wrap((yd - y0) - yaw);
    if (withPitch) {
      const el0 = Math.asin(THREE.MathUtils.clamp(f0.y, -1, 1));
      tPitch = clampPitch(Math.atan2(dir.y, Math.hypot(dir.x, dir.z)) - el0);
    }
    undock();
  }
  function opticFov() {
    const vh = host.clientHeight || innerHeight;
    return 2 * Math.atan((vh / 2) / L.ppr) / D2R;
  }
  function fov() {
    const wide = getPose().fov;
    return Math.exp(Math.log(wide) + (zCur - Math.log(wide)) * bino);
  }
  const raised = () => tBino > 0.5;

  // ---- leaving and returning to the dock ----
  function undock() {
    returning = false;
    busyUntil = performance.now() + 400;
    if (docked) {
      docked = false;
      homeBtn.hidden = LOOK_MODE === 'b';   // the telescope's own Step back is the way home
      doc.classList.add('lk-away');
      unplaceRest();
    }
    wake();
  }
  function goHome(fast = false) {
    if (docked) return;
    if (tBino > 0.5) snd.lower();
    yaw = wrap(yaw); tYaw = 0; tPitch = 0; tBino = 0;
    returning = true; fastHome = fast; detent = -1; detentFov = null;
    framed = null; fitted = false; lastPoi = null; mag = MAG_START; setOffer(null);
    doc.classList.remove('lk-raised');
    keys.clear(); holdButton = null; dragging = null;
    doc.classList.remove('lk-dragging');
    setBinoButton();
    busyUntil = performance.now() + 400;
    wake();
  }
  function arrive() {
    yaw = pitch = tYaw = tPitch = vYaw = vPitch = 0; bino = tBino = vBino = 0;
    returning = false; docked = true;
    const ae = document.activeElement;
    homeBtn.hidden = true;
    doc.classList.remove('lk-away', 'lk-raised');
    restDirty = true;
    // Focus would otherwise be left on a button that has just been hidden: on a keyboard and
    // mouse, the question box is where a returning visitor wants it.
    if (ae === homeBtn || ae === binoBtn) {
      const box = questionBox();
      if (box && matchMedia('(pointer: fine)').matches) box.focus({ preventScroll: true });
      else ae.blur();
    }
    clearPanel();
    events.emit('look:home', {});
  }
  function setBino(on) {
    if (LOOK_MODE === 'b' && !on) { goHome(); return; }   // stepping back from the telescope is going home
    tBino = on ? 1 : 0;
    // Up: always at the start magnification, on whatever is in the middle of the view. Down: the
    // magnification is forgotten.
    mag = MAG_START; framed = null; fitted = false;
    // From the resting view the middle of the screen is the cabinet's flank: the visitor is
    // looking at the open strip of world beside it (where the Binoculars key sits), so that is
    // where they go up.
    if (on && docked && LOOK_MODE === 'a' && restCx != null) {
      const vw = host.clientWidth || innerWidth;
      camera.updateMatrixWorld();
      v3.set(restCx / vw * 2 - 1, 0, 0.5).unproject(camera).sub(camera.position).normalize();
      aimAt(v3, true);
    }
    if (on) { undock(); focusPulled = false; snd.raise(); } else { busyUntil = performance.now() + 500; setOffer(null); snd.lower(); }
    if (on && LOOK_MODE === 'a') {
      if (performance.now() - lastScan > 200) scan(performance.now());
      lastRange = -1e9;   // range, and look for something to offer, at once
    }
    showZoom();
    if (on && LOOK_MODE === 'b') {
      if (!detents.length) scan(performance.now());
      // start on the detent nearest to where the visitor was looking
      const h = heading();
      let best = 0, bd = Infinity;
      detents.forEach((dt, k) => { const off = Math.abs(wrap((dt.b - h) * D2R)); if (off < bd) { bd = off; best = k; } });
      goDetent(best);
    }
    setBinoButton();
    doc.classList.toggle('lk-raised', on);
    wake();
  }
  function setBinoButton() {
    const on = tBino > 0.5;
    binoBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    binoBtn.querySelector('.lk-bino-word').textContent = LOOK_MODE === 'b'
      ? (on ? 'Step back' : 'Telescope') : (on ? 'Lower binoculars' : 'Binoculars');
  }

  // ---- the panel on the glass ----
  function clearPanel() {
    if (!panelStyled) return;
    panelStyled = false; panelShown = 'shown';
    for (const p of ['transform', 'transformOrigin', 'opacity', 'visibility', 'transition', 'willChange']) terminalRoot.style[p] = '';
  }
  // 'shown', 'faded' (invisible but still focusable: on the way home, so a typed letter can land
  // in the question box) or 'hidden' (out of the pointer's and the Tab key's way).
  function showPanel(mode) {
    if (mode === panelShown) return;
    const was = panelShown;
    panelShown = mode;
    const on = mode === 'shown';
    terminalRoot.style.transition = reducedMotion ? 'none' : (on ? 'opacity 160ms ease-out' : was === 'shown' ? 'opacity 160ms ease-in, visibility 0s linear 160ms' : 'none');
    terminalRoot.style.opacity = on ? '1' : '0';
    terminalRoot.style.visibility = mode === 'hidden' ? 'hidden' : 'visible';
  }
  // The box the visitor types into: the question, or the password while the gate is up.
  function questionBox() {
    for (const sel of ['#message', 'input[type=password]']) {
      const el = panel.querySelector(sel);
      if (el && !el.disabled && !el.closest('[hidden]')) return el;
    }
    return null;
  }
  function focusQuestion() {
    const box = questionBox();
    if (!box) return;
    if (panelShown === 'hidden') showPanel('faded');
    box.focus({ preventScroll: true });
  }
  const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  function registerPanel() {
    if (docked) { clearPanel(); return; }
    const pose = getPose(), rect = pose.rect;
    if (!rect || !terminalRoot.classList.contains('is-shown')) return;
    const vw = host.clientWidth || innerWidth, vh = host.clientHeight || innerHeight;
    const anchor = getAnchor();
    anchor.updateWorldMatrix(true, false);
    camera.updateMatrixWorld();
    const hw = SCREEN_WIDTH / 2, hh = (pose.screenHeight || SCREEN_WIDTH * rect.height / rect.width) / 2;
    // top-left, top-right, bottom-right, bottom-left, as the DOM rectangle's corners
    const local = [[-hw, hh], [hw, hh], [hw, -hh], [-hw, -hh]];
    const pts = [];
    let behind = false, minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < 4; i++) {
      corners[i].set(local[i][0], local[i][1], 0).applyMatrix4(anchor.matrixWorld);
      v4.set(corners[i].x, corners[i].y, corners[i].z, 1).applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
      if (v4.w < 0.05) { behind = true; break; }
      const x = (v4.x / v4.w * 0.5 + 0.5) * vw, y = (0.5 - v4.y / v4.w * 0.5) * vh;
      pts.push([x, y]);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    if (!panelStyled) { panelStyled = true; terminalRoot.style.transformOrigin = '0 0'; terminalRoot.style.willChange = 'transform'; }
    const offView = behind || maxX < 4 || minX > vw - 4 || maxY < 4 || minY > vh - 4;
    if (offView || bino > 0.02 || tBino > 0.5) { showPanel(returning ? 'faded' : 'hidden'); if (behind) return; }
    else showPanel('shown');
    // The homography from the panel's own rectangle to the projected quad (Heckbert's
    // square-to-quad, composed with the rectangle-to-square scaling), as a CSS matrix3d.
    const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = pts;
    const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
    let a, b, c, d, e, f, g, h;
    if (Math.abs(sx) < 1e-9 && Math.abs(sy) < 1e-9) {
      a = x1 - x0; b = x3 - x0; c = x0; d = y1 - y0; e = y3 - y0; f = y0; g = 0; h = 0;
    } else {
      const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2;
      const den = dx1 * dy2 - dx2 * dy1;
      g = (sx * dy2 - dx2 * sy) / den; h = (dx1 * sy - sx * dy1) / den;
      a = x1 - x0 + g * x1; b = x3 - x0 + h * x3; c = x0;
      d = y1 - y0 + g * y1; e = y3 - y0 + h * y3; f = y0;
    }
    // u = (x - left) / width, v = (y - top) / height
    const W = rect.width, H = rect.height, l = rect.left, t = rect.top;
    const m = [
      a / W, b / H, c - a * l / W - b * t / H,
      d / W, e / H, f - d * l / W - e * t / H,
      g / W, h / H, 1 - g * l / W - h * t / H,
    ];
    const k = (n) => +n.toPrecision(10);
    terminalRoot.style.transform = `matrix3d(${k(m[0])},${k(m[3])},0,${k(m[6])},${k(m[1])},${k(m[4])},0,${k(m[7])},0,0,1,0,${k(m[2])},${k(m[5])},0,${k(m[8])})`;
  }

  // ---- points of interest ----
  // Where to aim at one: the centre of the thing worth reading (its focus nodes, or the whole of
  // it), that box (for framing), and the whole box (for the near plane). Null if it has no size.
  function poiEntry(o) {
    const box = new THREE.Box3().setFromObject(o);
    if (box.isEmpty()) return null;
    const poi = o.userData.poi;
    let fb = null;
    if (poi.focus) {
      fb = new THREE.Box3();
      for (const name of [].concat(poi.focus)) {
        const n = o.getObjectByName(name);
        if (n) fb.expandByObject(n);
        else if (!warnedFocus.has(poi.title + ':' + name)) {
          warnedFocus.add(poi.title + ':' + name);
          console.error('mars-ask look-around: point of interest', poi.title, 'has no focus node', name);
        }
      }
      if (fb.isEmpty()) fb = null;
    }
    const aimBox = fb || box.clone();
    const sz = box.getSize(new THREE.Vector3());
    return { obj: o, pos: aimBox.getCenter(new THREE.Vector3()), centre: box.getCenter(new THREE.Vector3()), box: aimBox, whole: box,
      span: poi.span || 0, h: sz.y, w: Math.max(sz.x, sz.z), size: sz.length() };
  }
  function scan(now) {
    const scene = getScene();
    if (!scene) return;
    lastScan = now;
    const found = [], meshes = [];
    scene.traverseVisible((o) => {
      if (o.userData && o.userData.poi) {
        const p = poiEntry(o);
        if (p) found.push(p);
      }
      if (o.isMesh && !o.isInstancedMesh && o.geometry) {
        if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
        const s = o.geometry.boundingSphere;
        if (s && s.radius * Math.max(o.scale.x, o.scale.y, o.scale.z) < 400) meshes.push(o);
      }
    });
    // A point of interest is always ranged, however big (the datacentre is hundreds of metres
    // across): its meshes are added whatever their size. Only the terrain and the sky, which
    // the size limit above leaves out, are ranged by marching the ground instead.
    const seen = new Set(meshes);
    for (const p of found) p.obj.traverseVisible((o) => { if (o.isMesh && !o.isInstancedMesh && !seen.has(o)) { seen.add(o); meshes.push(o); } });
    pois = found; targets = meshes; tapeDirty = true;
    if (LOOK_MODE === 'b') {
      // The telescope's detents: one per thing worth seeing, in bearing order. Things at the
      // visitor's feet are left out (a telescope cannot look at them).
      const e0 = eye(), cur = detent >= 0 && detents[detent] ? detents[detent].p.obj : null;
      detents = found.filter((p) => p.centre.distanceTo(e0) > 3)
        .map((p) => ({ b: bearingOf(p.centre), d: p.centre.distanceTo(e0), p }))
        .sort((m, n) => (m.b - n.b) || (m.d - n.d));
      if (cur) detent = detents.findIndex((dt) => dt.p.obj === cur);
    }
  }

  // The telescope swings to a detent: its bearing, its elevation, and a field of view composed
  // so the thing fills about three fifths of the round field.
  function goDetent(k) {
    if (!detents.length) return;
    detent = ((k % detents.length) + detents.length) % detents.length;
    const dt = detents[detent], p = dt.p, e0 = eye();
    detentFov = frameFov(p);
    aimed = p.obj.userData.poi.title;
    aimAt(v3.copy(p.pos).sub(e0), true);
    tapeDirty = true;
  }

  // ---- framing a point of interest ----
  // The narrowest field of view (degrees, vertical) in which the thing's box, seen from the eye
  // with the view centred on its aim point, lies inside the optic's field with a margin.
  const fr = new THREE.Vector3(), fu = new THREE.Vector3(), ff = new THREE.Vector3(), fc = new THREE.Vector3();
  function frameFov(p) {
    const e = eye();
    ff.copy(p.pos).sub(e);
    const dist = ff.length();
    if (dist < 1e-3) return FOV_MAX;
    ff.normalize();
    fr.crossVectors(ff, Y);
    if (fr.lengthSq() < 1e-8) fr.set(1, 0, 0);
    fr.normalize();
    fu.crossVectors(fr, ff);
    // half extents on the image plane at unit distance
    let tx = 0, ty = 0;
    if (p.span) { tx = ty = p.span / 2 / dist; }
    else {
      const b = p.box;
      for (let i = 0; i < 8; i++) {
        fc.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).sub(e);
        const z = fc.dot(ff);
        if (z < 0.05) return FOV_MAX;
        tx = Math.max(tx, Math.abs(fc.dot(fr)) / z);
        ty = Math.max(ty, Math.abs(fc.dot(fu)) / z);
      }
    }
    const vw = host.clientWidth || innerWidth, vh = host.clientHeight || innerHeight;
    // does a field whose half height is t (unit distance) hold it?
    const fits = (t) => {
      const X = (vh / 2) * tx / t * MARGIN, Yp = (vh / 2) * ty / t * MARGIN;
      if (OPTIC === 'c' || !L.r) return X <= vw * 0.46 && Yp <= vh * 0.42;
      const R = FIELD * L.r, d = L.d;
      // the box's corner, and the middle of its top edge (the waist between the two lobes)
      const dx = Math.max(0, X - d);
      return dx * dx + Yp * Yp <= R * R && d * d + Yp * Yp <= R * R;
    };
    let lo = Math.tan(FOV_MIN / 2 * D2R), hi = Math.tan(FOV_MAX / 2 * D2R);
    if (fits(lo)) return FOV_MIN;
    if (!fits(hi)) return FOV_MAX;
    for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; }
    return 2 * Math.atan(hi) / D2R;
  }
  // Centre on a point of interest and follow it (if it moves) till a hand moves the view.
  function follow0(p) {
    const e = eye();
    framed = { obj: p.obj, fov: frameFov(p), d: p.pos.distanceTo(e), at: p.obj.getWorldPosition(new THREE.Vector3()) };
    aimed = p.obj.userData.poi.title;
    aimAt(v3.copy(p.pos).sub(e), true);
    return framed;
  }
  // The magnification at which a thing fills the field with a margin (not clamped).
  const fitMagOf = (f) => magForFov(getPose().fov, f.fov);
  // Frame it: centre the thing and fit it.
  function frame(p) {
    const f = follow0(p);
    setMag(Math.min(MAG_MAX, Math.max(MAG_MIN, fitMagOf(f))));
    fitted = true; setOffer(null);
  }
  // Stepped to (Shift and an arrow, a tick on the strip) while raised: centred, the
  // magnification kept unless it is uselessly tight or loose for the thing, then the largest
  // step that holds it (or the smallest, for a thing too big for any).
  function stepTo(p) {
    const f = follow0(p), fit = fitMagOf(f);
    fitted = false;
    if (mag > TIGHT * fit || mag < fit / LOOSE) {
      const s = STEPS.filter((x) => x <= fit * 1.15);
      setMag(s.length ? s[s.length - 1] : STEPS[0]);
    }
  }
  // ---- the magnification ----
  // Set the magnification asked for (eased to by step()); a detent click for each change.
  function setMag(m) {
    m = Math.min(MAG_MAX, Math.max(MAG_MIN, m));
    if (Math.abs(Math.log(m / mag)) < 0.01) return;
    snd.detent(m > mag);
    mag = m; fitted = false;
    showZoom(); wake();
  }
  // One step in or out from the magnification asked for (from between two steps, the next one).
  function zoomStep(dir) {
    if (!raised() || LOOK_MODE !== 'a') return;
    const next = dir > 0 ? STEPS.find((s) => s > mag * 1.02) : [...STEPS].reverse().find((s) => s < mag / 1.02);
    if (next) setMag(next);
    busyUntil = performance.now() + 400;
  }
  function showZoom() {
    const lit = nearestStep(mag);
    for (const b of stepBtns) b.setAttribute('aria-pressed', +b.dataset.mag === lit ? 'true' : 'false');
    zoomOut.disabled = mag <= MAG_MIN * 1.02;
    zoomIn.disabled = mag >= MAG_MAX / 1.02;
  }
  // Corner brackets round the thing Frame it would frame (its focus box, projected), so what the
  // key names can be seen before it is pressed.
  const bc = new THREE.Vector3();
  function drawBrackets() {
    if (!offer || !raised()) { if (bracketPath.getAttribute('d')) bracketPath.setAttribute('d', ''); return; }
    const vw = host.clientWidth || innerWidth, vh = host.clientHeight || innerHeight, b = offer.box;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < 8; i++) {
      bc.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z);
      v4.set(bc.x, bc.y, bc.z, 1).applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
      if (v4.w < 0.05) { bracketPath.setAttribute('d', ''); return; }
      const x = (v4.x / v4.w * 0.5 + 0.5) * vw, y = (0.5 - v4.y / v4.w * 0.5) * vh;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    // kept inside the field (a thing bigger than the field gets brackets near its rim)
    const pad = 8, m = 6;
    const [lx0, ly0, lx1, ly1] = L.r ? [L.cx - L.d - 0.6 * L.r, L.cy - 0.6 * L.r, L.cx + L.d + 0.6 * L.r, L.cy + 0.6 * L.r] : [m, m, vw - m, vh - m];
    x0 = Math.max(lx0, x0 - pad); y0 = Math.max(ly0, y0 - pad); x1 = Math.min(lx1, x1 + pad); y1 = Math.min(ly1, y1 + pad);
    if (x1 - x0 < 4 || y1 - y0 < 4) { bracketPath.setAttribute('d', ''); return; }
    const k = Math.max(6, Math.min(22, 0.22 * Math.min(x1 - x0, y1 - y0)));
    const f = (n) => n.toFixed(1);
    bracketPath.setAttribute('d', [
      `M${f(x0)} ${f(y0 + k)}V${f(y0)}H${f(x0 + k)}`, `M${f(x1 - k)} ${f(y0)}H${f(x1)}V${f(y0 + k)}`,
      `M${f(x1)} ${f(y1 - k)}V${f(y1)}H${f(x1 - k)}`, `M${f(x0 + k)} ${f(y1)}H${f(x0)}V${f(y1 - k)}`].join(''));
  }
  function setOffer(p) {
    offer = p || null;
    frameBtn.disabled = !offer;
    if (offer) frameWord.textContent = 'Frame ' + poiLabel(offer.obj.userData.poi);
    if (!offer) bracketPath.setAttribute('d', '');
  }
  // The point of interest under the crosshair: the one the crosshair rests on (a mesh of it is
  // the first thing the line of sight meets), or failing that the nearest one whose aim point is
  // within a tenth of the field of view (at least half a degree) and not hidden behind something.
  const dirP = new THREE.Vector3();
  function hidden(p, o) {
    dirP.copy(p.pos).sub(o);
    const dist = dirP.length();
    ray.set(o, dirP.normalize()); ray.near = Math.max(0.2, camera.near); ray.far = dist;
    const hit = ray.intersectObjects(targets, false).find((hh) => hh.object.visible);
    if (!hit || hit.distance > 0.8 * dist - 1) return false;
    let n = hit.object;
    while (n && n !== p.obj) n = n.parent;
    return !n;
  }
  function poiUnderCrosshair() {
    camera.getWorldDirection(fwd);
    const o = eye();
    ray.set(o, fwd);
    const seen = pois;
    // what the crosshair actually rests on, if it is part of a point of interest
    ray.near = Math.max(0.2, camera.near); ray.far = 6000;
    const hit = targets.length ? ray.intersectObjects(targets, false).find((hh) => hh.object.visible) : null;
    for (let n = hit && hit.object; n; n = n.parent) {
      if (n.userData && n.userData.poi) { const p = seen.find((x) => x.obj === n); if (p) return p; break; }
    }
    const tol = Math.max(0.5, 0.1 * camera.fov) * D2R;
    const near = seen.map((p) => ({ p, a: fwd.angleTo(fc.copy(p.pos).sub(o)) }))
      .filter((x) => x.a < tol).sort((m, n) => m.a - n.a);
    for (const x of near) if (!hidden(x.p, o)) return x.p;
    return null;
  }
  // A framed thing that moves (the courier, the drones, the creature) is followed.
  function follow() {
    if (!framed || !framed.obj.visible) return;
    framed.obj.getWorldPosition(v3);
    if (v3.distanceToSquared(framed.at) < 1e-4) return;
    framed.at.copy(v3);
    const p = poiEntry(framed.obj);
    if (!p) return;
    const e = eye();
    framed.d = p.pos.distanceTo(e);
    aimAt(v3.copy(p.pos).sub(e), true);
  }
  // A hand on the controls: no longer following a thing. The magnification is left alone.
  function byHand() {
    lastPoi = null;
    framed = null; fitted = false;
  }

  // The range to whatever is in the centre of the view: the scene's meshes, and the ground by
  // marching its height function (the terrain and sky meshes are too big to raycast every time).
  function measure() {
    camera.getWorldDirection(fwd);
    const o = camera.position;
    let best = Infinity;
    ray.set(o, fwd); ray.near = 0.2; ray.far = 6000;
    if (framed && tBino > 0.5) {
      // Framing a thing: the range is to it (through a gap in it, the distance to its middle),
      // not to whatever shows through the spokes of a bicycle.
      const hit = ray.intersectObject(framed.obj, true).find((hh) => hh.object.visible && hh.object.isMesh);
      range = hit ? hit.distance : framed.d;
      return;
    }
    if (targets.length) {
      const hit = ray.intersectObjects(targets, false).find((hh) => hh.object.visible);
      if (hit) best = hit.distance;
    }
    if (fwd.y < 0.2) {
      let prev = 0.3;
      for (let t = 0.3; t < Math.min(best, 5000); t += Math.max(0.08, t * 0.012)) {
        const y = o.y + fwd.y * t, gx = o.x + fwd.x * t, gz = o.z + fwd.z * t;
        if (y < heightAt(gx, gz)) {
          let lo = prev, hi = t;
          for (let i = 0; i < 14; i++) {
            const mid = (lo + hi) / 2;
            if (o.y + fwd.y * mid < heightAt(o.x + fwd.x * mid, o.z + fwd.z * mid)) hi = mid; else lo = mid;
          }
          best = Math.min(best, hi);
          break;
        }
        prev = t;
      }
    }
    range = Number.isFinite(best) ? best : null;
  }
  function showReadout() {
    const b = Math.round(heading()) % 360;
    brgEl.textContent = 'BRG ' + String(b).padStart(3, '0') + '°';
    let r = '----';
    if (range != null) r = range < 10 ? range.toFixed(1) + ' M' : range < 1000 ? Math.round(range) + ' M' : (range / 1000).toFixed(2) + ' KM';
    rngEl.textContent = 'RNG ' + r;
    // the magnification asked for, as the lit key shows it (the telescope: the one in view)
    const m = LOOK_MODE === 'a' ? mag : magForFov(getPose().fov, camera.fov);
    magEl.textContent = fmtMag(m) + '×';
  }

  // ---- the tape ----
  function tapeTicks() {
    // Points of interest merged into ticks no closer than 2 degrees.
    const list = pois.map((p) => ({ b: bearingOf(p.pos), p })).sort((m, n) => m.b - n.b);
    const out = [];
    for (const it of list) {
      const prev = out[out.length - 1];
      if (prev && Math.abs(wrap((it.b - prev.b) * D2R)) / D2R < (raised() ? 0.25 : 2)) prev.items.push(it.p);
      else out.push({ b: it.b, items: [it.p] });
    }
    return out;
  }
  function drawRing(h) {
    // the telescope's bearing ring: the whole circle, a brass mark at each detent
    const W = tapeW, H = tapeH, x = (b) => 10 + (((b % 360) + 360) % 360) / 360 * (W - 20);
    tctx.clearRect(0, 0, W, H);
    tctx.lineWidth = 1; tctx.strokeStyle = 'rgba(184, 122, 42, 0.7)'; tctx.fillStyle = 'rgba(184, 122, 42, 0.95)';
    tctx.font = '400 10px Michroma, "Eurostile", "Arial Narrow", sans-serif'; tctx.textAlign = 'center';
    for (let b = 0; b <= 360; b += 10) {
      const px = Math.round(x(b === 360 ? 359.999 : b)) + 0.5, major = b % 90 === 0;
      tctx.beginPath(); tctx.moveTo(px, H - 2); tctx.lineTo(px, H - (major ? 8 : 4)); tctx.stroke();
      if (major && b < 360) tctx.fillText(String(b).padStart(3, '0'), Math.min(W - 18, Math.max(18, px)), 12);
    }
    detents.forEach((dt, k) => {
      const px = x(dt.b), hot = k === detent || k === tapeHover;
      tctx.fillStyle = k === detent ? '#ffd9a0' : hot ? '#fff1d6' : 'rgba(224, 174, 69, 0.85)';
      tctx.beginPath(); tctx.moveTo(px, H - 15); tctx.lineTo(px + 2.5, H - 11); tctx.lineTo(px, H - 7); tctx.lineTo(px - 2.5, H - 11); tctx.closePath(); tctx.fill();
    });
    const hx = x(h);
    tctx.fillStyle = '#d4551f';
    tctx.beginPath(); tctx.moveTo(hx - 4, 0); tctx.lineTo(hx + 4, 0); tctx.lineTo(hx, 6); tctx.closePath(); tctx.fill();
    tapeDirty = false; lastHeading = h;
  }
  function drawTape(h) {
    if (!tapeW) sizeTape();
    if (LOOK_MODE === 'b') { drawRing(h); return; }
    const W = tapeW, H = tapeH, span = tapeSpan, pxPer = W / span;
    tctx.clearRect(0, 0, W, H);
    const x = (b) => W / 2 + wrap((b - h) * D2R) / D2R * pxPer;
    tctx.lineWidth = 1;
    // the scale
    tctx.strokeStyle = 'rgba(184, 122, 42, 0.75)';
    tctx.fillStyle = 'rgba(184, 122, 42, 0.95)';
    tctx.font = '400 10px Michroma, "Eurostile", "Arial Narrow", sans-serif';
    tctx.textAlign = 'center'; tctx.textBaseline = 'alphabetic';
    const start = Math.ceil((h - span / 2) / 5) * 5;
    for (let b = start; b <= h + span / 2; b += 5) {
      const px = Math.round(x(b)) + 0.5;
      const major = ((b % 15) + 15) % 15 === 0;
      tctx.beginPath(); tctx.moveTo(px, H - 2); tctx.lineTo(px, H - (major ? 9 : 5)); tctx.stroke();
      if (((b % 30) + 30) % 30 === 0 && Math.abs(px - W / 2) > 10 && px > 16 && px < W - 16) {
        tctx.fillText(String(((b % 360) + 360) % 360).padStart(3, '0'), px, 13);
      }
    }
    // the things worth looking at
    let beyondL = false, beyondR = false;
    const ticks = tapeTicks();
    tctx.save();
    tctx.shadowColor = 'rgba(255, 179, 71, 0.9)';
    for (const [i, tk] of ticks.entries()) {
      const off = wrap((tk.b - h) * D2R) / D2R;
      if (off < -span / 2 + 2) { if (off > -150) beyondL = true; continue; }
      if (off > span / 2 - 2) { if (off < 150) beyondR = true; continue; }
      const px = Math.round(x(tk.b)) + 0.5;
      const hot = i === tapeHover;
      tctx.shadowBlur = hot ? 8 : 5;
      tctx.strokeStyle = hot ? '#fff1d6' : 'rgba(255, 217, 160, 0.95)';
      tctx.lineWidth = hot ? 2.5 : 2;
      tctx.beginPath(); tctx.moveTo(px, H - 2); tctx.lineTo(px, H - 13); tctx.stroke();
    }
    tctx.restore();
    // chevrons: more to see beyond the ends
    tctx.fillStyle = 'rgba(255, 217, 160, 0.9)';
    const chev = (px, dir) => { tctx.beginPath(); tctx.moveTo(px, H - 12); tctx.lineTo(px + dir * 5, H - 8); tctx.lineTo(px, H - 4); tctx.closePath(); tctx.fill(); };
    if (beyondL) chev(9, -1);
    if (beyondR) chev(W - 9, 1);
    // the lubber line: where you are looking
    tctx.fillStyle = '#d4551f';
    tctx.beginPath(); tctx.moveTo(W / 2 - 4, 0); tctx.lineTo(W / 2 + 4, 0); tctx.lineTo(W / 2, 6); tctx.closePath(); tctx.fill();
    tctx.fillRect(W / 2 - 0.5, 6, 1, H - 8);
    tapeDirty = false; lastHeading = h;
  }
  function ringAt(clientX) {
    const r = tape.getBoundingClientRect(), px = clientX - r.left;
    let best = -1, bd = 10;
    detents.forEach((dt, k) => { const tx = 10 + dt.b / 360 * (r.width - 20); if (Math.abs(tx - px) < bd) { bd = Math.abs(tx - px); best = k; } });
    return best;
  }
  function tapeAt(clientX) {
    const r = tape.getBoundingClientRect();
    const px = clientX - r.left;
    const h = heading();
    const b = h + (px - r.width / 2) / (r.width / tapeSpan);
    const ticks = tapeTicks();
    let best = -1, bestD = 9;
    ticks.forEach((tk, i) => {
      const off = wrap((tk.b - h) * D2R) / D2R;
      const tx = r.width / 2 + off * (r.width / tapeSpan);
      if (Math.abs(off) < tapeSpan / 2 && Math.abs(tx - px) < bestD) { bestD = Math.abs(tx - px); best = i; }
    });
    return { b, tick: best >= 0 ? ticks[best] : null, index: best };
  }
  tape.addEventListener('pointermove', (e) => {
    if (!enabled) return;
    const index = LOOK_MODE === 'b' ? ringAt(e.clientX) : tapeAt(e.clientX).index;
    if (index !== tapeHover) { tapeHover = index; tapeDirty = true; wake(); }
  });
  tape.addEventListener('pointerleave', () => { if (tapeHover !== -1) { tapeHover = -1; tapeDirty = true; } });
  tape.addEventListener('click', (e) => {
    if (!enabled || isNarrow()) return;
    if (LOOK_MODE === 'b') { const k = ringAt(e.clientX); if (k >= 0) { if (!raised()) setBino(true); goDetent(k); } return; }
    const { b, tick } = tapeAt(e.clientX);
    if (tick) {
      // the nearest of the things under the tick
      const e0 = eye();
      const p = tick.items.slice().sort((m, n) => m.pos.distanceTo(e0) - n.pos.distanceTo(e0))[0];
      lastPoi = p;
      if (raised()) stepTo(p);
      else { aimed = p.obj.userData.poi.title; aimAt(v3.copy(p.pos).sub(e0), true); }
    } else {
      byHand();
      aimAt(v3.set(Math.sin(b * D2R), 0, -Math.cos(b * D2R)), false);
    }
  });
  // The next thing round, in the direction asked: one at a time, in a ring ordered by bearing,
  // and where several share a bearing (within 0.6 degrees) near ones first, so neither the far
  // ones (the ones the binoculars are for) nor a near one in front of them is ever skipped.
  let lastPoi = null;
  function poiRing() {
    const e0 = eye();
    const list = pois.map((p) => ({ p, b: bearingOf(p.pos), d: p.pos.distanceTo(e0) })).sort((m, n) => m.b - n.b);
    const groups = [];
    for (const x of list) {
      const g = groups[groups.length - 1];
      if (g && x.b - g[g.length - 1].b < 0.6) g.push(x); else groups.push([x]);
    }
    if (groups.length > 1) {
      const f = groups[0], l = groups[groups.length - 1];
      if (f[0].b + 360 - l[l.length - 1].b < 0.6) { groups[0] = l.concat(f); groups.pop(); }
    }
    return groups.flatMap((g) => g.sort((m, n) => m.d - n.d));
  }
  function nextPoi(dir) {
    const order = poiRing(), n = order.length;
    if (!n) return;
    let k = lastPoi ? order.findIndex((x) => x.p.obj === lastPoi.obj) : -1;
    if (k >= 0) k = (k + dir + n) % n;
    else {
      // from where the visitor is looking: the first one round in that direction
      const h = heading();
      const offs = order.map((x) => { const off = wrap((x.b - h) * D2R) / D2R * dir; return off <= 0.3 ? off + 360 : off; });
      const bo = Math.min(...offs);
      const first = offs.map((o, i) => (o < bo + 0.6 ? i : -1)).filter((i) => i >= 0);
      k = dir > 0 ? first[0] : first[first.length - 1];
    }
    const best = order[k];
    lastPoi = best.p;
    if (raised()) { stepTo(best.p); return; }
    aimed = best.p.obj.userData.poi.title;
    aimAt(v3.copy(best.p.pos).sub(eye()), true);
  }

  // ---- input: drag the world ----
  function radPerPx() {
    const vh = host.clientHeight || innerHeight;
    return 2 * Math.tan(camera.fov * D2R / 2) / vh;
  }
  const notWorld = '#terminal .screen, button, a, input, textarea, select, label, .lk-tape, #frame .mf-super';
  function onDown(e) {
    if (!enabled || dragging || !e.isPrimary || LOOK_MODE === 'b' || isNarrow()) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.target.closest && e.target.closest(notWorld)) return;
    if (e.defaultPrevented) return;   // a press on one of the terminal's own controls (props/terminal3d/controls.js)
    dragging = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
  }
  function onMove(e) {
    if (!dragging || e.pointerId !== dragging.id) return;
    const dx = e.clientX - dragging.x, dy = e.clientY - dragging.y;
    if (!dragging.moved) {
      if (Math.hypot(dx, dy) < 4) return;
      dragging.moved = true;
      doc.classList.add('lk-dragging');
      byHand();
      undock();
    }
    dragging.x = e.clientX; dragging.y = e.clientY;
    const k = radPerPx();
    tYaw += dx * k;
    tPitch = clampPitch(tPitch + dy * k);
    busyUntil = performance.now() + 300;
    wake();
  }
  function onUp(e) {
    if (!dragging || e.pointerId !== dragging.id) return;
    dragging = null;
    doc.classList.remove('lk-dragging');
  }
  addEventListener('pointerdown', onDown);
  // The terminal's controls are moving (props/terminal3d/controls.js): frames for a moment.
  events.on('look:busy', (e) => { busyUntil = Math.max(busyUntil, performance.now() + ((e && e.ms) || 300)); wake(); });
  addEventListener('pointermove', onMove);
  addEventListener('pointerup', onUp);
  addEventListener('pointercancel', onUp);

  // ---- input: keys ----
  const inChat = (el) => !!(el && terminalRoot.contains(el));
  const typing = (el) => !!(el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)));
  function onKey(e) {
    if (!enabled || isNarrow() || e.metaKey || e.ctrlKey || e.altKey) return;
    const el = document.activeElement;
    // Typing, clicking or tabbing into the chat while turned away returns to the terminal first.
    if (inChat(e.target) || inChat(el)) {
      if (e.key === 'Escape') { if (!docked) { e.preventDefault(); goHome(); } return; }
      if (!docked && (e.key.length === 1 || e.key === 'Enter' || e.key === 'Backspace' || e.key === 'Delete')) goHome(true);
      return;
    }
    if (typing(el)) return;
    if (e.key === 'Escape') { if (!docked) { e.preventDefault(); goHome(); } return; }
    // Through the binoculars: - and + step the magnification, F frames what is offered.
    if (LOOK_MODE === 'a' && raised()) {
      const zk = { '+': 1, '=': 1, '-': -1, '_': -1 }[e.key];
      if (zk) { e.preventDefault(); if (!e.repeat) zoomStep(zk); return; }
      if (e.key === 'f' || e.key === 'F') { e.preventDefault(); if (!e.repeat && offer) frame(offer); return; }
    }
    // A letter typed while turned away is a question being started: home, and into the box.
    const optKey = LOOK_MODE === 'b' ? 't' : 'b';
    if (!docked && e.key.length === 1 && e.key !== ' ' && e.key.toLowerCase() !== optKey) {
      goHome(true);
      focusQuestion();
      return;
    }
    if (e.key.toLowerCase() === optKey) {
      if (e.repeat) return;
      e.preventDefault();
      setBino(!raised());
      return;
    }
    if (LOOK_MODE === 'b') {
      // the telescope steps between its detents; it does not turn freely
      if (!raised() || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
      e.preventDefault();
      if (!e.repeat) goDetent(detent + (e.key === 'ArrowLeft' ? -1 : 1));
      return;
    }
    const dirs = { ArrowLeft: ['yaw', 1], ArrowRight: ['yaw', -1], ArrowUp: ['pitch', 1], ArrowDown: ['pitch', -1] };
    const d = dirs[e.key];
    if (!d) return;
    e.preventDefault();
    if (e.repeat) return;
    if (e.shiftKey && d[0] === 'yaw') { nextPoi(-d[1]); return; }
    byHand();
    const step = (raised() ? KEY_STEP.bino * camera.fov : KEY_STEP.wide) * D2R * d[1];
    if (d[0] === 'yaw') tYaw += step; else tPitch = clampPitch(tPitch + step);
    keys.set(e.key, { axis: d[0], dir: d[1], since: performance.now() });
    undock();
  }
  function onKeyUp(e) { keys.delete(e.key); }
  document.addEventListener('keydown', onKey, true);
  addEventListener('keyup', onKeyUp);
  addEventListener('blur', () => { keys.clear(); holdButton = null; });
  // Focus arriving in the chat (by Tab or a tap) while turned away: back to the terminal.
  terminalRoot.addEventListener('focusin', () => { if (enabled && !docked) goHome(true); });
  terminalRoot.addEventListener('pointerdown', (e) => { if (enabled && !docked && e.target.closest('.screen')) goHome(true); }, true);

  // ---- input: the keycaps ----
  for (const [btn, dir] of [[leftKey, 1], [rightKey, -1]]) {
    btn.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (LOOK_MODE === 'b') return;
      holdButton = { dir, since: performance.now(), held: false };
      wake();
    });
    const release = () => { if (holdButton) holdButton.dir = 0; };
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointerleave', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('click', () => {
      const wasHeld = holdButton && holdButton.held;
      holdButton = null;
      if (wasHeld || !enabled || isNarrow()) return;
      if (LOOK_MODE === 'b') { if (raised()) goDetent(detent + (dir > 0 ? -1 : 1)); return; }
      byHand();
      tYaw += (raised() ? BUTTON_STEP.bino * camera.fov : BUTTON_STEP.wide) * D2R * dir;
      undock();
    });
  }
  binoBtn.addEventListener('click', () => { if (enabled && !isNarrow()) setBino(!raised()); });
  zoomOut.addEventListener('click', () => zoomStep(-1));
  zoomIn.addEventListener('click', () => zoomStep(1));
  for (const b of stepBtns) b.addEventListener('click', () => { if (raised()) { setMag(+b.dataset.mag); busyUntil = performance.now() + 400; } });
  frameBtn.addEventListener('click', () => { if (raised() && offer) frame(offer); });
  // A mouse click on these keys leaves no focus behind: a ring left on 4x after a later key
  // press, with 16x lit, would read as the wrong step. Keyboard users keep their focus.
  for (const b of [zoomOut, zoomIn, frameBtn, ...stepBtns]) b.addEventListener('click', (e) => { if (e.detail > 0) b.blur(); });
  // The wheel and a trackpad pinch (a wheel event with ctrlKey) step through the magnifications:
  // a mouse wheel's notch is one step, a trackpad's scroll or pinch one step per WHEEL_PX of
  // travel, and no faster than one step every WHEEL_MS so a flick's momentum cannot run away.
  const WHEEL_PX = 60, WHEEL_MS = 150;
  function onWheel(e) {
    if (!enabled || !raised() || LOOK_MODE !== 'a' || isNarrow()) return;
    if (e.target.closest && e.target.closest('#terminal, .lk-tape')) return;
    e.preventDefault();
    const now = performance.now();
    if (now - wheelAt > 250) wheelAcc = 0;
    wheelAt = now;
    const px = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
    const notch = e.deltaMode !== 0 || (!e.ctrlKey && Math.abs(px) >= 50 && Number.isInteger(px));
    wheelAcc += e.ctrlKey ? px * 4 : px;
    if (notch) wheelAcc = Math.sign(px) * WHEEL_PX;
    if (Math.abs(wheelAcc) < WHEEL_PX || now - wheelStepAt < WHEEL_MS) return;
    zoomStep(wheelAcc < 0 ? 1 : -1);   // up, or pinching out: closer
    wheelAcc = 0; wheelStepAt = now;
  }
  addEventListener('wheel', onWheel, { passive: false });
  // A window made narrow (the look-around is for wide screens only): straight home.
  narrowMQ.addEventListener('change', () => { if (isNarrow() && !docked) { arrive(); wake(); } });
  homeBtn.addEventListener('click', () => goHome());

  // ---- at rest: the strip and the Binoculars key beside the cabinet ----
  // The cabinet's extent across the page: the vertices of every mesh of the terminal but its
  // plinth, drift, cable and pedestal, projected with the dock's camera (a box would also count
  // the cabinet's back corners, well outside its silhouette).
  const cv = new THREE.Vector3();
  function cabinetRect() {
    let g = getAnchor();
    while (g && g.name !== 'terminal') g = g.parent;
    if (!g) return null;
    g.updateWorldMatrix(true, true);
    const vw = host.clientWidth || innerWidth, vh = host.clientHeight || innerHeight;
    let minX = Infinity, maxX = -Infinity;
    g.traverseVisible((o) => {
      if (!o.isMesh || !o.geometry || /plinth|drift|cable|pedestal|saddle/.test(o.name)) return;
      const P = o.geometry.attributes.position;
      if (!P) return;
      const stride = Math.max(1, Math.floor(P.count / 6000));
      for (let i = 0; i < P.count; i += stride) {
        cv.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld);
        v4.set(cv.x, cv.y, cv.z, 1).applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
        if (v4.w < 0.05) continue;
        const x = (v4.x / v4.w * 0.5 + 0.5) * vw;
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      }
    });
    return Number.isFinite(minX) ? { minX, maxX, vw, vh } : null;
  }
  const TAPE_TOP = 14, TAPE_H = 30, REST_GAP = 10;
  let restCx = null;   // the middle of the open strip of world at rest (pixels), or null
  function placeRest() {
    restDirty = false; restAt = performance.now();
    const c = cabinetRect();
    if (!c) { restCx = null; doc.classList.remove('lk-rest-placed'); doc.classList.add('lk-rest-none'); return; }
    const left = Math.max(0, c.minX), right = Math.max(0, c.vw - c.maxX);
    const strip = Math.max(left, right);
    restCx = strip > 0.12 * c.vw ? (left >= right ? left / 2 : c.vw - right / 2) : null;
    const tw = Math.min(300, strip - 36);
    if (tw < 170) { unplaceRest(); doc.classList.add('lk-rest-none'); return; }
    const cx = left >= right ? left / 2 : c.vw - right / 2;
    const w0 = tape.style.width;
    tape.style.left = cx.toFixed(1) + 'px'; tape.style.width = Math.round(tw) + 'px';
    row.style.left = cx.toFixed(1) + 'px'; row.style.top = (Math.max(TAPE_TOP, parseFloat(getComputedStyle(tape).top) || TAPE_TOP) + TAPE_H + REST_GAP) + 'px'; row.style.bottom = 'auto';
    doc.classList.remove('lk-rest-none'); doc.classList.add('lk-rest-placed');
    if (w0 !== tape.style.width) sizeTape();
  }
  function unplaceRest() {
    const had = tape.style.width;
    for (const el of [tape, row]) for (const k of ['left', 'width', 'top', 'bottom']) el.style[k] = '';
    doc.classList.remove('lk-rest-placed', 'lk-rest-none');
    if (had && enabled) sizeTape();
  }

  // ---- each frame ----
  function step(dt) {
    const now = performance.now();
    if (now - lastScan > SCAN_MS) scan(now);
    if (framed && tBino > 0.5) follow();
    zT = Math.log(LOOK_MODE === 'b' ? (detentFov || opticFov()) : fovForMag(getPose().fov, mag));
    if (!zInit || bino < 0.01) { zCur = zT; zVel = 0; zInit = true; }
    if (docked && !keys.size && !dragging && tBino === 0) return;
    const fine = raised();
    // held keys and keycaps turn continuously after a moment
    for (const k of keys.values()) {
      if (now - k.since < HOLD_DELAY) continue;
      const r = (fine ? KEY_RATE.bino * camera.fov : KEY_RATE.wide) * D2R * dt * k.dir;
      if (k.axis === 'yaw') tYaw += r; else tPitch = clampPitch(tPitch + r);
      busyUntil = now + 300;
    }
    if (holdButton && holdButton.dir && now - holdButton.since > HOLD_DELAY) {
      if (!holdButton.held) byHand();
      holdButton.held = true;
      tYaw += (fine ? KEY_RATE.bino * camera.fov : KEY_RATE.wide) * D2R * dt * holdButton.dir;
      busyUntil = now + 300;
    }
    tPitch = clampPitch(tPitch);
    if (reducedMotion) {
      yaw = tYaw; pitch = tPitch; bino = tBino; vYaw = vPitch = vBino = 0;
    } else {
      const T = returning ? (fastHome ? SMOOTH.homeFast : SMOOTH.home)
        : LOOK_MODE === 'b' ? SMOOTH.slew
        : dragging ? (bino > 0.5 ? SMOOTH.dragBino : SMOOTH.drag)
        : (bino > 0.5 ? SMOOTH.bino : SMOOTH.wide);
      [yaw, vYaw] = damp(yaw, tYaw, vYaw, T, dt);
      [pitch, vPitch] = damp(pitch, tPitch, vPitch, T, dt);
      [bino, vBino] = damp(bino, tBino, vBino, returning && fastHome ? 0.1 : SMOOTH.glass, dt);
      bino = Math.min(1, Math.max(0, bino));
      [zCur, zVel] = damp(zCur, zT, zVel, LOOK_MODE === 'b' ? SMOOTH.zoom : SMOOTH.zoomA, dt);
    }
    if (reducedMotion) zCur = zT;
    // The focus pull: as the binoculars settle, the picture sharpens.
    if (tBino === 1 && bino > 0.8 && !focusPulled) {
      focusPulled = true;
      if (!reducedMotion) {
        host.classList.remove('lk-focus');
        void host.offsetWidth;
        host.classList.add('lk-focus');
        busyUntil = now + 700;
      }
    }
    if (returning && Math.abs(wrap(yaw)) < 2e-4 && Math.abs(pitch) < 2e-4 && bino < 1e-3) arrive();
  }

  function place() {
    const pose = getPose();
    camera.position.copy(pose.position);
    if (docked) {
      camera.quaternion.copy(pose.quaternion);
    } else {
      // Turn about the world's up (the neck), look up or down about the head's own right axis.
      qy.setFromAxisAngle(Y, yaw);
      qx.setFromAxisAngle(X, pitch);
      q.copy(qy).multiply(pose.quaternion).multiply(qx);
      camera.quaternion.copy(q);
    }
    const f = docked ? pose.fov : fov();
    // Through the binoculars the near plane goes out to NEAR_BINO, the same for everything and
    // never moved by what is looked at, so nothing comes and goes as the crosshair slides between
    // a near thing and a far one: lettering 200 m off keeps enough depth precision (ten times
    // the resting near plane) and nothing a visitor can stand beside is cut away.
    const near = docked || bino <= 0.5 ? 0.05 : NEAR_BINO;
    if (camera.fov !== f || camera.near !== near || camera.far !== 6000) {
      camera.fov = f; camera.near = near; camera.far = 6000; camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();
    registerPanel();
    if (enabled && docked && !returning && (restDirty || performance.now() - restAt > 1500)) placeRest();
    // the mask fades in with the binoculars
    const shown = Math.min(1, Math.max(0, (bino - 0.15) / 0.6));
    glass.style.opacity = shown.toFixed(3);
    glass.style.visibility = shown > 0.001 ? 'visible' : 'hidden';
    if (shown > 0.3) {
      const now = performance.now();
      if (now - lastRange > RANGE_MS && (busy() || range === undefined || now - lastRange > 1000)) {
        lastRange = now; measure();
        // Frame it is offered for a thing on or near the crosshair, unless it is already fitted
        if (LOOK_MODE === 'a' && tBino > 0.5) {
          const p = poiUnderCrosshair();
          setOffer(p && !(fitted && framed && framed.obj === p.obj) ? p : null);
        }
      }
      showReadout();
      drawBrackets();
      if (Math.abs(Math.log(camera.fov / (retFov || 1))) > 0.06) buildReticle(camera.fov);
    }
    // A night glass: through the binoculars, the darker the hour the more gain.
    const night = globalThis.__daynight ? Math.min(1, Math.max(0, (globalThis.__daynight.level - 0.6) / 1.4)) : 0;
    const gain = 1 + 0.6 * night * shown;
    if (Math.abs(gain - lastGain) > 0.004) {
      lastGain = gain;
      host.style.filter = gain > 1.004 ? `brightness(${gain.toFixed(3)}) contrast(1.06)` : '';
    }
    if (enabled) {
      const h = heading();
      if (tapeDirty || Math.abs(h - lastHeading) > 0.05) drawTape(h);
    }
  }

  function busy() {
    if (!enabled) return false;
    if (dragging || keys.size || (holdButton && holdButton.dir)) return true;
    if (performance.now() < busyUntil) return true;
    return Math.abs(yaw - tYaw) > 1e-4 || Math.abs(pitch - tPitch) > 1e-4 || Math.abs(bino - tBino) > 1e-3
      || Math.abs(vYaw) > 1e-4 || Math.abs(vPitch) > 1e-4 || Math.abs(zCur - zT) > 1e-3 || returning
      || (LOOK_MODE === 'a' && tBino > 0.5 && bino > 0.99 && Math.abs(Math.log(camera.fov / fovForMag(getPose().fov, mag))) > 2e-3);
  }

  function resize() {
    restDirty = true;
    buildGlass();
    if (enabled) sizeTape();
  }
  host.addEventListener('animationend', () => host.classList.remove('lk-focus'));
  buildGlass();
  setBinoButton();

  return {
    enable() {
      if (enabled || destroyed) return;
      enabled = true;
      doc.classList.add('lk-on');
      sizeTape();
      restDirty = true; wake();
      // Fonts may arrive after the first draw of the tape.
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { tapeDirty = true; wake(); });
    },
    frame(dt) { step(dt); place(); },
    place,
    busy,
    resize,
    state: () => ({ enabled, docked, returning, yaw: yaw / D2R, pitch: pitch / D2R, bino, heading: heading(), range, pois: pois.length, panelShown, fov: camera.fov, aimed, busy: busy(), mode: LOOK_MODE, optic: OPTIC, detent, detents: detents.length,
      framed: framed ? framed.obj.userData.poi.title : null, frameFov: framed ? framed.fov : null,
      mag, magView: bino > 0.5 ? magForFov(getPose().fov, camera.fov) : 1, wideFov: getPose().fov, fitted, fitMag: framed ? fitMagOf(framed) : null,
      offer: offer ? offer.obj.userData.poi.title : null, offerLabel: offer ? poiLabel(offer.obj.userData.poi) : null, near: camera.near, lit: LOOK_MODE === 'a' ? nearestStep(mag) : null }),
    destroy() {
      destroyed = true; enabled = false;
      clearPanel();
      removeEventListener('pointerdown', onDown);
      removeEventListener('pointermove', onMove);
      removeEventListener('pointerup', onUp);
      removeEventListener('pointercancel', onUp);
      document.removeEventListener('keydown', onKey, true);
      removeEventListener('keyup', onKeyUp);
      removeEventListener('wheel', onWheel);
      snd.dispose();
      ui.remove();
      host.style.filter = '';
      doc.classList.remove('lk-on', 'lk-away', 'lk-raised', 'lk-dragging', 'lk-rm', 'lk-rest-placed', 'lk-rest-none');
    },
  };
}
