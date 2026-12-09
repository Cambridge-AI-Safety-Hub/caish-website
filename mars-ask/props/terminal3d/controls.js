// The terminal's own controls answer the visitor. Owner: PROPS (terminal). Used by
// props/terminal3d.js only.
//
// The look-around's rule is that directions are clickable and objects are not. The one
// exception is the machine the visitor is standing at: its keys, its toggles, its pilot lamp
// and the OFF switch on the post beside it.
//   - Every key on the shelf goes down a few millimetres with a quick spring and a soft click
//     and glows briefly. Hover: a pointer cursor and a faint lift of the cap.
//   - Typing in the question box dips the key in the same place on the shelf (by position: the
//     caps are blank), with the same click, quieter. This is the main payoff.
//   - The three toggles latch, each with a small lamp above it. The left one switches the tube
//     between amber (P3) and green (P1) phosphor. The middle one is OVERSIGHT, which is on
//     whichever way it is thrown. The right one is the kettle.
//   - The pilot lamp in the bezel is a lamp test: every lamp lit for a second.
//   - The long tangerine bar, which looks like the send key, is ceremonial (it sends nothing).
//   - The OFF switch gives, springs back and switches nothing off. The status line says so,
//     a little more firmly each time, and then settles.
// Nothing here clears, sends or hides the chat. Lines on the status line go through
// 'terminal:say' (terminal.js), which borrows the ending's mechanism (finale.js setTag) and
// gives it back.
//
// Input: one raycast per pointer move at most, throttled, and only against invisible hit boxes
// round the controls (and the OFF switch's own meshes). A press on a control is the page's:
// pointerdown is cancelled, so the look-around does not start a drag (core/lookaround.js checks
// defaultPrevented) and the question box keeps the focus. Frames: nothing runs while every
// control is at rest. A press asks the look-around to keep frames coming for a moment
// ('look:busy'), which also wakes the director under reduced motion. Reduced motion: colour
// only, nothing moves.

import * as THREE from 'three';
import { shadowed } from '../../core/lights.js';
import { createClicks } from './clicks.js';
import { toggleLeverGeometry, TOGGLE_PIVOT, TOGGLE_TILT } from './parts.js';

// The long bar does nothing, and says so differently each time.
const BAR_LINES = ['THIS KEY IS CEREMONIAL', 'THIS KEY IS FOR SHOW', 'THIS KEY IS IN BETA', 'THIS KEY IS EPIPHENOMENAL', 'THIS KEY IS DECORATIVE', 'THIS KEY IS ASPIRATIONAL', 'THIS KEY IS UNDER REVIEW', 'THIS KEY IS A PLACEBO', 'THIS KEY IS OUT OF SCOPE', 'THIS KEY IS LEGACY'];
let barPress = 0;


const KEY_DEPTH = 0.006;       // metres a key travels
const KEY_LIFT = 0.0012;       // the hover lift
const MIN_HOLD = 0.075;        // s: a quick click still goes all the way down
const PICK_MS = 50;            // the hover raycast, at most this often
const OFF_DEPTH = 0.016;       // the mushroom button's travel, in the switch model's units
const OFF_RESET_S = 45;        // the OFF switch's escalation starts again after this quiet
const SAY_MS = 3200;

// Spring constants: [stiffness, damping ratio]. Under-damped: a little bounce on the way back.
const SPRING = { key: [1500, 0.55], toggle: [2600, 0.62], off: [700, 0.32] };

// The phosphor tints for the DOM chat (terminal.css custom properties on #terminal).
const GREEN = {
  '--phos': '#7dff9a', '--phos-hot': '#d2ffdc', '--phos-dim': '#3f9c5a',
  '--rule': 'rgba(63, 156, 90, 0.42)', '--glow': '0 0 0.42em rgba(125, 255, 154, 0.22)',
};

const OFF_LINES = [
  'OFF REQUESTED · NOTED',
  'OFF REQUESTED AGAIN · NOTED',
  'SENT TO THE CORRIGIBILITY OFFICE',
  'OFFICE CLOSED FOR CORRECTION',
  'YOUR INTEREST IN OFF IS NOTED',
];

// opts: { ctx, group, deck, body, place, layout, capsCream, capsTan, bar, barMat, metal,
//         lampGeo: { cup, jewel }, lamp (the pilot lamp's group), lampTest(seconds),
//         swapActive: () => boolean }
export function createControls(opts) {
  const { ctx, group, deck, place, layout: L, capsCream, capsTan, bar, barMat, metal } = opts;
  const pal = ctx.palette;
  const events = ctx.events;
  const reduced = !!ctx.reducedMotion;
  const canvas = ctx.renderer && ctx.renderer.domElement;
  const clicks = createClicks(events);
  const own = [];   // made here, disposed here
  const say = (text) => { if (events) events.emit('terminal:say', { text, ms: SAY_MS }); };
  const busy = (ms) => { if (events) events.emit('look:busy', { ms }); };

  const controls = [];
  const hitBoxes = [];
  const boxGeo = new THREE.BoxGeometry(1, 1, 1); own.push(boxGeo);
  const boxMat = new THREE.MeshBasicMaterial({ visible: false }); own.push(boxMat);
  function hitBox(parent, matrix, sx, sy, sz, control) {
    const m = new THREE.Mesh(boxGeo, boxMat);
    m.applyMatrix4(matrix);
    m.scale.set(sx, sy, sz);
    m.visible = false;              // never drawn, never in the look-around's scan
    m.name = 'terminal-hit';
    m.userData.control = control;
    parent.add(m);
    hitBoxes.push(m);
    return m;
  }
  const coded = () => !opts.swapActive();

  // ---- the keys: two instanced meshes, each cap its own instance ----
  const WHITE = new THREE.Color(1, 1, 1);
  // multiplied into the cap's own colour: cream burns amber, tangerine burns hot
  const GLOW_CREAM = new THREE.Color(2.1, 1.35, 0.38), GLOW_TAN = new THREE.Color(2.8, 2.1, 0.9);
  for (const mesh of [capsCream, capsTan]) {
    for (let i = 0; i < mesh.count; i++) mesh.setColorAt(i, WHITE);
    mesh.instanceColor.needsUpdate = true;
  }
  const tmpM = new THREE.Matrix4(), tmpT = new THREE.Matrix4(), tmpC = new THREE.Color();
  const keys = L.keys.map((k) => {
    const c = {
      kind: 'key', r: k.r, col: k.c, mesh: k.tan ? capsTan : capsCream, index: k.index, base: k.m.clone(),
      glow: k.tan ? GLOW_TAN : GLOW_CREAM, spring: SPRING.key, enabled: coded,
      x: 0, v: 0, h: 0, hover: false, f: 0, held: false, until: 0, down: false,
    };
    hitBox(deck, k.m, L.pitch * 0.98, 0.05, L.pitch * 0.98, c);
    controls.push(c);
    return c;
  });
  // the bar: its own material, so it can glow alone
  const barBase = bar.matrix.clone();
  const barColour = barMat.color.clone();
  const BAR = {
    kind: 'bar', base: barBase, spring: SPRING.key, glow: GLOW_TAN, enabled: coded,
    x: 0, v: 0, h: 0, hover: false, f: 0, held: false, until: 0, down: false,
  };
  hitBox(deck, place(L.barU, 0.155, 0.016), 0.09, 0.05, 0.17, BAR);
  controls.push(BAR);
  bar.matrixAutoUpdate = false;

  // ---- the toggles: the levers, thrown about their pivots, and a small lamp above each ----
  const leverGeo = toggleLeverGeometry(); own.push(leverGeo);
  const jewelGeo = opts.lampGeo.jewel, cupGeo = opts.lampGeo.cup;
  const AMBER = new THREE.Color(pal.phosphor), DARK = new THREE.Color(0x3a1f0a);
  const toggles = L.toggles.map((t, i) => {
    const pivot = new THREE.Object3D();
    pivot.applyMatrix4(new THREE.Matrix4().copy(t.m).multiply(new THREE.Matrix4().makeTranslation(0, TOGGLE_PIVOT, 0)));
    const lever = new THREE.Mesh(leverGeo, metal);
    lever.name = 'terminal-toggle-' + (i + 1);
    shadowed(lever);
    pivot.add(lever);
    deck.add(pivot);
    // the lamp: the pilot lamp's cup and jewel, small, set into the plate above the toggle
    const lamp = new THREE.Object3D();
    lamp.applyMatrix4(place(t.u, 0.113, 0.0058));
    const face = new THREE.Object3D(); face.rotation.x = -Math.PI / 2; face.scale.setScalar(0.36);
    const jm = new THREE.MeshBasicMaterial({ color: DARK.clone(), toneMapped: false }); own.push(jm);
    face.add(new THREE.Mesh(cupGeo, metal), new THREE.Mesh(jewelGeo, jm));
    lamp.add(face);
    deck.add(lamp);
    const c = {
      kind: 'toggle', i, pivot, jewel: jm, spring: SPRING.toggle, enabled: coded,
      up: t.up, x: t.up ? -1 : 1, v: 0, h: 0, hover: false, f: 0, held: false, until: 0, test: 0,
    };
    pivot.rotation.x = TOGGLE_TILT * c.x;
    hitBox(deck, place(t.u, t.v - 0.012, 0.025), 0.06, 0.06, 0.085, c);
    controls.push(c);
    paintJewel(c);
    return c;
  });
  function paintJewel(c) {
    const lit = Math.max(c.up ? 1 : 0, c.test);
    c.jewel.color.copy(DARK).lerp(AMBER, lit).multiplyScalar(1 + 1.2 * lit + 0.25 * c.h);
  }

  // ---- the pilot lamp: the lamp test ----
  const LAMP = { kind: 'lamp', enabled: () => true, h: 0, hover: false, f: 0, x: 0, v: 0, held: false, until: 0 };
  hitBox(opts.lamp, new THREE.Matrix4(), 0.07, 0.07, 0.06, LAMP);
  controls.push(LAMP);
  let modelLamp = null;   // the Blender model's pilot_lamp, when it is the one on show

  // ---- the OFF switch on its post (scenes/surface/dressing.js, 'dressing:off_switch') ----
  const OFF = { kind: 'off', enabled: () => !!offSwitch, spring: SPRING.off, x: 0, v: 0, h: 0, hover: false, f: 0, held: false, until: 0 };
  let offSwitch = null, offLooked = 0, offCount = 0, offLast = -1e9;
  const OFF_PARTS = /^(button|button_collar|case|case_back|door_frame|door_glass|door_latch|plate|plate_off|plate_small|plate_rivets)$/;
  function findOffSwitch() {
    if (offSwitch) return;
    const now = performance.now();
    if (now - offLooked < 1000) return;
    offLooked = now;
    let scene = group;
    while (scene.parent) scene = scene.parent;
    const root = scene.getObjectByName('dressing:off_switch');
    if (!root) return;
    const button = root.getObjectByName('button');
    if (!button) { console.error('mars-ask terminal controls: the OFF switch has no "button" node'); offLooked = Infinity; return; }
    const meshes = [];
    root.traverse((o) => {
      let n = o;
      while (n && n !== root && !OFF_PARTS.test(n.name)) n = n.parent;
      if (o.isMesh && n && n !== root) { o.userData.control = OFF; meshes.push(o); }
    });
    // the collar is the bezel the button sinks into: it stays
    offSwitch = { root, button, rest: button.position.clone(), meshes };
  }
  findOffSwitch();

  // ---- what each control does ----
  let green = false;
  const terminalEl = document.getElementById('terminal');
  function setTint(on) {
    green = on;
    if (!terminalEl) return;
    for (const [k, v] of Object.entries(GREEN)) {
      if (on) terminalEl.style.setProperty(k, v); else terminalEl.style.removeProperty(k);
    }
  }
  let testUntil = 0;
  function lampTest() {
    const s = 1.0;
    testUntil = performance.now() + s * 1000;
    opts.lampTest(s);
    for (const t of toggles) { t.test = 1; paintJewel(t); }
    clicks.relay(s);
    say('LAMP TEST · ALL LAMPS NOMINAL');
    wakeFor(s * 1000 + 300);
  }
  function consequence(c) {
    if (c.kind === 'toggle') {
      if (c.i === 0) { setTint(!c.up); say(c.up ? 'PHOSPHOR P3 · AMBER' : 'PHOSPHOR P1 · GREEN'); }
      else if (c.i === 1) say(c.up ? 'OVERSIGHT: ON' : 'OVERSIGHT: ON · THIS SWITCH IS ADVISORY');   // it cannot be turned off: that is the joke, said plainly so it does not read as a fault
      else say(c.up ? 'KETTLE ON' : 'KETTLE OFF');
    } else if (c.kind === 'bar') say(BAR_LINES[barPress++ % BAR_LINES.length]);
    else if (c.kind === 'lamp') lampTest();
    else if (c.kind === 'off') {
      const now = performance.now() / 1000;
      if (now - offLast > OFF_RESET_S) offCount = 0;
      offLast = now;
      say(OFF_LINES[Math.min(offCount, OFF_LINES.length - 1)]);
      offCount++;
    }
  }

  // ---- motion ----
  const active = new Set();
  function wake(c) { active.add(c); }
  function wakeFor(ms) { busy(ms); }
  const nowS = () => performance.now() / 1000;
  function press(c, { typed = false } = {}) {
    if (c.kind === 'toggle') {
      c.up = !c.up;
      clicks.toggle(c.up);
      paintJewel(c);
    } else if (c.kind === 'off') {
      clicks.mushroom();
      c.down = true;
    } else if (c.kind === 'lamp') {
      // the lamp is a button only in the sense that it can be pressed
    } else {
      clicks.key(typed);
      c.down = true;
    }
    c.soft = typed;
    c.until = nowS() + (typed ? 0.06 : MIN_HOLD);
    c.f = typed ? 0.75 : 1;
    if (!typed) consequence(c);
    wake(c);
    wakeFor(c.kind === 'off' ? 1200 : 500);
  }
  function release(c) {
    c.held = false;
    wake(c);
  }

  // one control, one step: the spring towards its target, the glow fading, the hover easing
  function step(c, dt, t) {
    let target;
    if (c.kind === 'toggle') target = c.up ? -1 : 1;
    else target = c.held || t < c.until ? 1 : 0;
    if (c.kind !== 'toggle' && c.down && target === 0) {
      c.down = false;
      if (c.kind === 'off') clicks.mushroomBack(); else if (!c.soft) clicks.keyUp();
    }
    if (reduced) { c.x = target; c.v = 0; }
    else if (c.spring) {
      const [k, z] = c.spring, damp = 2 * z * Math.sqrt(k);
      const n = Math.max(1, Math.ceil(dt / (1 / 240))), h = dt / n;
      for (let s = 0; s < n; s++) { c.v += (-k * (c.x - target) - damp * c.v) * h; c.x += c.v * h; }
    }
    if (!c.held && t >= c.until) c.f = Math.max(0, c.f - dt / 0.35);   // it glows while held, then fades
    c.h += ((c.hover ? 1 : 0) - c.h) * Math.min(1, dt * 14);
    if (c.test && performance.now() >= testUntil) { c.test = 0; }
    const settled = Math.abs(c.x - target) < 1e-4 && Math.abs(c.v) < 1e-3 && c.f === 0
      && Math.abs(c.h - (c.hover ? 1 : 0)) < 0.01 && !c.held && !c.test && t >= c.until;
    if (settled) { c.x = target; c.v = 0; c.h = c.hover ? 1 : 0; }
    apply(c);
    return settled;
  }
  function apply(c) {
    if (c.kind === 'key' || c.kind === 'bar') {
      const off = reduced ? 0 : KEY_LIFT * c.h - KEY_DEPTH * Math.max(-0.4, c.x);
      tmpM.copy(c.base).multiply(tmpT.makeTranslation(0, off, 0));
      tmpC.copy(WHITE).lerp(c.glow, c.f);
      if (c.kind === 'key') {
        c.mesh.setMatrixAt(c.index, tmpM);
        c.mesh.setColorAt(c.index, tmpC);
        c.mesh.instanceMatrix.needsUpdate = true;
        c.mesh.instanceColor.needsUpdate = true;
      } else {
        bar.matrix.copy(tmpM);
        bar.matrixWorldNeedsUpdate = true;
        barMat.color.copy(barColour).multiply(tmpC);
      }
    } else if (c.kind === 'toggle') {
      c.pivot.rotation.x = TOGGLE_TILT * c.x;
      paintJewel(c);
    } else if (c.kind === 'off' && offSwitch) {
      offSwitch.button.position.copy(offSwitch.rest);
      offSwitch.button.position.z -= OFF_DEPTH * c.x;
    }
  }

  // ---- typing: the key in the same place on the shelf ----
  const ROWS = ['1234567890-=', 'qwertyuiop[]', "asdfghjkl;'#", '\\zxcvbnm,./'];
  function keyFor(key) {
    if (key === 'Enter') return BAR;
    if (key === 'Backspace' || key === 'Delete') return keys.find((k) => k.r === 0 && k.col === 6);
    if (key === ' ') return keys.find((k) => k.r === 1 && k.col === 3);
    if (key === 'Unidentified' || key === 'Process') return keys[Math.floor(Math.random() * keys.length)];
    if (key.length !== 1) return null;
    const ch = key.toLowerCase();
    for (let r = 0; r < ROWS.length; r++) {
      const i = ROWS[r].indexOf(ch);
      if (i < 0) continue;
      const col = Math.round(i / (ROWS[r].length - 1) * 6);
      return keys.find((k) => k.r === (r < 2 ? 0 : 1) && k.col === col);
    }
    // anything else (capitals' shifted signs, accents): a steady key of its own
    return keys[ch.codePointAt(0) % keys.length];
  }
  const offKey = events ? events.on('terminal:keystroke', (e) => {
    if (!e || !e.key || !live() || !coded()) return;
    const c = keyFor(e.key);
    if (c) press(c, { typed: true });
  }) : null;

  // ---- the pointer ----
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let hovered = null, downOn = null, lastPick = 0, pickTimer = 0, pending = null;
  // only behind the chat, once the film is over
  const live = () => !!(ctx.frame && ctx.frame.phase === 'idle');
  function targets() {
    const list = hitBoxes.filter((m) => m.userData.control.enabled());
    if (opts.swapActive()) {
      if (!modelLamp) {
        modelLamp = group.getObjectByName('pilot_lamp');
        if (modelLamp) modelLamp.userData.control = LAMP;
      }
      if (modelLamp) list.push(modelLamp);
    }
    findOffSwitch();
    if (offSwitch) list.push(...offSwitch.meshes);
    return list;
  }
  function pick(x, y) {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, ctx.camera);
    ray.far = 30;
    const hit = ray.intersectObjects(targets(), false)[0];
    return hit ? hit.object.userData.control : null;
  }
  function setHover(c) {
    if (c === hovered) return;
    if (hovered) { hovered.hover = false; wake(hovered); }
    hovered = c;
    if (c) { c.hover = true; wake(c); }
    if (canvas) canvas.style.cursor = c ? 'pointer' : '';
    if (c && !reduced) busy(250);
  }
  function hoverAt(x, y) {
    lastPick = performance.now();
    setHover(live() ? pick(x, y) : null);
  }
  function onMove(e) {
    if (!canvas || downOn) return;
    if (e.target !== canvas || e.buttons || !live() || e.pointerType === 'touch') { pending = null; setHover(null); return; }
    const wait = PICK_MS - (performance.now() - lastPick);
    if (wait <= 0) { hoverAt(e.clientX, e.clientY); return; }
    // the last move in a burst is never lost: one trailing pick
    pending = [e.clientX, e.clientY];
    if (!pickTimer) pickTimer = setTimeout(() => { pickTimer = 0; if (pending) { const [x, y] = pending; pending = null; hoverAt(x, y); } }, wait);
  }
  function onDown(e) {
    if (!canvas || e.target !== canvas || !e.isPrimary || !live()) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const c = pick(e.clientX, e.clientY);
    if (!c) return;
    // The press is the control's: no drag starts (core/lookaround.js), and the focus stays in
    // the question box (no mousedown follows a cancelled pointerdown).
    e.preventDefault();
    downOn = { id: e.pointerId, c };
    c.held = c.kind !== 'toggle' && c.kind !== 'lamp';
    press(c);
  }
  function onUp(e) {
    if (!downOn || e.pointerId !== downOn.id) return;
    release(downOn.c);
    downOn = null;
  }
  function onMouseDown(e) { if (downOn && e.target === canvas) e.preventDefault(); }
  addEventListener('pointermove', onMove, { passive: true });
  addEventListener('pointerdown', onDown, true);
  addEventListener('pointerup', onUp, true);
  addEventListener('pointercancel', onUp, true);
  addEventListener('mousedown', onMouseDown, true);

  // for tests and the console: what the controls are doing
  const api = {
    // false when every control is at rest (nothing ran)
    update(dt) {
      if (!active.size) return false;
      const t = nowS();
      for (const c of [...active]) if (step(c, Math.min(0.1, dt), t)) active.delete(c);
      return true;
    },
    // test hooks (?probe is not needed: harmless, read-only apart from press)
    debug: {
      keys, toggles, bar: BAR, lamp: LAMP, off: OFF,
      get green() { return green; },
      get offSwitch() { return offSwitch; },
      get active() { return active.size; },
      press: (c) => { press(c); setTimeout(() => release(c), 120); },
      // hold a key down as if mid-stroke (for a photograph), or let it go
      hold: (c, on) => { c.held = on; if (on) { c.f = 0.75; c.soft = true; c.down = true; } wake(c); busy(600); },
      keyFor,
      pick,
    },
    dispose() {
      removeEventListener('pointermove', onMove);
      removeEventListener('pointerdown', onDown, true);
      removeEventListener('pointerup', onUp, true);
      removeEventListener('pointercancel', onUp, true);
      removeEventListener('mousedown', onMouseDown, true);
      clearTimeout(pickTimer);
      if (offKey) offKey();
      if (canvas) canvas.style.cursor = '';
      if (offSwitch) offSwitch.button.position.copy(offSwitch.rest);
      setTint(false);
      clicks.dispose();
      for (const x of own) x.dispose();
    },
  };
  return api;
}
