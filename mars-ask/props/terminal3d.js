// The terminal: a public enquiry terminal of the Bureau, standing in the sand outside Oxford.
// A single moulded wedge of mustard plastic, leaning back a little, holds a big bulging CRT in a
// recessed dark bezel. Below the screen a sloped shelf carries chunky keycaps, three toggles and
// an engraved property plate. The wedge sits on a tangerine tulip pedestal with a cream saddle,
// on a round concrete plinth half drifted over with sand, a thick cable running into the ground.
// It is floor-standing and big on purpose: the chat is read on its screen.
//
// Owner: PROPS. Interface: intro-design.md, "Props" (unchanged). Metres, +Y up, the screen faces
// +Z, origin on the ground at the pedestal's axis. screenAnchor sits at the centre of the glass's
// rim plane with +Z out of the screen. It moves inside setScreenSize, never later, so the
// director's dock pose and the DOM panel always agree. The visible glass is exactly the 1 x h
// rectangle round screenAnchor: the bezel rises from its edge at a slope the dock camera cannot
// see past, and the glass bulges only towards the viewer, so the panel covers it exactly.
// With ?terminal=a or ?terminal=b the Blender model replaces all of it but the CRT once it has
// loaded (terminal3d/model.js), for comparing the designs; without the flag it is never loaded.

import * as THREE from 'three';
import { plastic, lacquer, enamel, chrome, rubber, concrete, glass } from '../core/materials.js';
import { shadowed } from '../core/lights.js';
import { buildShellGeometry, setShellHeight, shellDims, FACE_Z, TAPER, halfWidth, LEAN } from './terminal3d/shell.js';
import { createScreenMaterial, screenGeometry } from './terminal3d/screen.js';
import {
  merge, bezelGeometry, setBezelSize, lampGeometries, glowTexture, shelfLayout, toggleBaseGeometry,
  plateTexture, roundelGeometry, pedestalGeometry, capGeometry, plinthGeometry, driftGeometry, cableGeometry,
} from './terminal3d/parts.js';
import { createModelTerminal, terminalVariant } from './terminal3d/model.js';
import { createControls } from './terminal3d/controls.js';

const PLINTH_TOP = 0.24;
const PEDESTAL_TOP = 0.66;
const CAP_H = 0.045;
const DIMS = shellDims(LEAN);
// The glass's bottom edge: the shell's base sits exactly on the pedestal's cream saddle.
const SCREEN_BOTTOM = PEDESTAL_TOP + CAP_H - DIMS.baseY;   // about 1.1 m
// The glass's bottom edge, forward of the axis so the wedge's weight sits over the pedestal.
const SCREEN_Z = -(DIMS.backZ + DIMS.frontZ) / 2;
// The glass's corner radius in metres (the screen is always 1 m wide, so this is also the
// fraction of the DOM panel's width that its border-radius should be: 3%).
export const SCREEN_CORNER = 0.03;

const shared = { n: 0, parts: null };
function takeShared(ctx) {
  shared.n++;
  if (shared.parts) return shared.parts;
  const low = ctx.quality && ctx.quality.name === 'low';
  const seg = low ? 48 : 96;
  shared.parts = {
    pedestal: pedestalGeometry(PLINTH_TOP, PEDESTAL_TOP, seg),
    cap: capGeometry(PEDESTAL_TOP, seg),
    ring: new THREE.TorusGeometry(0.222, 0.0065, 8, seg).rotateX(Math.PI / 2).translate(0, PEDESTAL_TOP + 0.002, 0),
    plinth: plinthGeometry(PLINTH_TOP, seg),
    cable: cableGeometry(PLINTH_TOP, low ? 24 : 48),
    roundel: roundelGeometry(0.085),
    lamp: lampGeometries(),
    glass: screenGeometry(low ? 16 : 28),
  };
  return shared.parts;
}
function giveShared() {
  if (--shared.n > 0 || !shared.parts) return;
  const p = shared.parts;
  for (const k of Object.keys(p)) {
    if (k === 'lamp') { p.lamp.cup.dispose(); p.lamp.jewel.dispose(); } else p[k].dispose();
  }
  shared.parts = null;
}

export function createTerminal3D(ctx) {
  const pal = ctx.palette;
  const reduced = !!ctx.reducedMotion;
  const high = !(ctx.quality && ctx.quality.name === 'low');
  const geo = takeShared(ctx);
  const disposables = [];
  const keep = (x) => { disposables.push(x); return x; };

  // ---- materials: the shared Bureau set ----
  // a touch cooler than the swatch: under the dusk key it lands on mustard, not orange
  const mustard = keep(plastic(new THREE.Color(pal.mustard).multiply(new THREE.Color(0.93, 1.0, 1.22)), { dust: 0.2, peel: 0 }));
  const bezelMat = keep(plastic(0x241812, { roughness: 0.55, coat: 0.55, coatRoughness: 0.2, peel: 0 }));
  // No orange peel on the shell: its bump is computed per pixel and sparkles on a surface this
  // big seen from a few metres. The coat stays a clean, soft mirror.
  const tangerine = keep(lacquer(pal.tangerine, { dust: 0.25 }));
  const capMat = keep(enamel(pal.cream, { dust: 0.35 }));
  const keyCream = keep(enamel(pal.cream, { dust: 0.18 }));
  const keyTan = keep(lacquer(pal.tangerine, { dust: 0.15 }));
  const barMat = keep(lacquer(pal.tangerine, { dust: 0.15 }));   // its own: it glows alone when pressed
  const metal = keep(chrome({ dust: 0.15 }));
  const tray = keep(rubber(0x22170f, { dust: 0.25 }));
  const cableMat = keep(rubber(0x2a1d16, { dust: 0.5 }));
  const stone = keep(concrete(pal.concrete, { dust: 0.3, tile: 1.2 }));
  const sandMat = keep(new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, roughness: 1, metalness: 0 }));
  sandMat.depthWrite = true;

  const group = new THREE.Group();
  group.name = 'terminal';

  // ---- the ground: plinth, sand, pedestal, cable ----
  const plinth = new THREE.Mesh(geo.plinth, stone); plinth.name = 'terminal-plinth';
  const pedestal = new THREE.Mesh(geo.pedestal, tangerine); pedestal.name = 'terminal-pedestal';
  const cap = new THREE.Mesh(geo.cap, capMat); cap.name = 'terminal-saddle';
  const ring = new THREE.Mesh(geo.ring, metal);
  const cable = new THREE.Mesh(geo.cable, cableMat); cable.name = 'terminal-cable';
  const drift = new THREE.Mesh(keep(driftGeometry(pal, PLINTH_TOP, 0.87)), sandMat); drift.name = 'terminal-drift';
  drift.renderOrder = 1;
  group.add(plinth, drift, pedestal, cap, ring, cable);

  // ---- the wedge: everything in the screen's own leaning frame ----
  const body = new THREE.Group();
  body.name = 'terminal-body';
  body.position.set(0, SCREEN_BOTTOM, SCREEN_Z);
  body.rotation.x = -LEAN;
  group.add(body);

  // the shell is meshed per instance: its band is stretched to this terminal's screen
  const shellGeo = keep(buildShellGeometry(LEAN, high ? 0.015 : 0.024));
  const shell = new THREE.Mesh(shellGeo, mustard); shell.name = 'terminal-shell';
  const bezelGeo = keep(bezelGeometry(SCREEN_CORNER));
  const bezel = new THREE.Mesh(bezelGeo, bezelMat); bezel.name = 'terminal-bezel';
  bezel.frustumCulled = false;

  const screenMat = keep(createScreenMaterial(ctx));
  screenMat.uniforms.uCorner.value = SCREEN_CORNER;
  const screen = new THREE.Mesh(geo.glass, screenMat);
  screen.name = 'terminal-screen';
  screen.frustumCulled = false; // sized in its vertex shader

  // the Bureau's roundel, moulded proud of both flanks
  const roundels = [];
  for (const s of [-1, 1]) {
    const r = new THREE.Mesh(geo.roundel, mustard);
    const z = -0.3;
    r.position.set(s * (halfWidth(z) - 0.0005), -0.1, z);
    r.rotation.y = s * (Math.PI / 2 + Math.atan(TAPER));
    roundels.push(r);
  }

  // the pilot lamp: a chrome cup with an amber jewel, set into the bezel's top right corner
  const lamp = new THREE.Group(); lamp.name = 'terminal-lamp';
  const cup = new THREE.Mesh(geo.lamp.cup, metal);
  const jewelMat = keep(new THREE.MeshBasicMaterial({ color: 0x3a1f0a, toneMapped: false }));
  const jewel = new THREE.Mesh(geo.lamp.jewel, jewelMat);
  const domeMat = keep(glass(pal.cream, { opacity: 0.08 }));
  const dome = new THREE.Mesh(geo.lamp.jewel, domeMat); dome.scale.setScalar(1.04);
  const glowMat = keep(new THREE.SpriteMaterial({
    map: glowTexture(), color: pal.phosphor, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false,
  }));
  const glow = new THREE.Sprite(glowMat); glow.scale.setScalar(0.12); glow.position.z = 0.016;
  lamp.add(cup, jewel, dome, glow);

  // the tube's light on the shelf and the shell's lip (high tier: one more light is not free)
  const spill = high ? new THREE.PointLight(pal.phosphor, 0, 1.8, 2) : null;

  const screenAnchor = new THREE.Object3D();
  screenAnchor.name = 'screenAnchor';
  body.add(shell, bezel, screen, lamp, screenAnchor, ...roundels);
  if (spill) body.add(spill);

  // ---- the shelf, in world-aligned axes from the glass's bottom edge ----
  const deck = new THREE.Group(); deck.name = 'terminal-shelf';
  deck.position.copy(body.position);
  group.add(deck);
  const sh = DIMS.shelf;
  // where the shelf meets the front face (the crease): solve z' = FACE_Z along the shelf line
  const zp = (Z, Y) => Y * DIMS.sin + Z * DIMS.cos;
  const vCrease = (FACE_Z - zp(sh.a[0], sh.a[1])) / (sh.dir[0] * DIMS.cos + sh.dir[1] * DIMS.sin);
  const Xv = new THREE.Vector3(1, 0, 0), Nv = new THREE.Vector3(0, sh.normal[1], sh.normal[0]), Dv = new THREE.Vector3(0, sh.dir[1], sh.dir[0]);
  const place = (u, v, lift) => {
    const vv = vCrease + v;
    return new THREE.Matrix4().makeBasis(Xv, Nv, Dv).setPosition(
      u, sh.a[1] + sh.dir[1] * vv + sh.normal[1] * lift, sh.a[0] + sh.dir[0] * vv + sh.normal[0] * lift);
  };
  const L = shelfLayout(place);
  const inst = (g, mat, list) => {
    const m = new THREE.InstancedMesh(g, mat, list.length);
    list.forEach((x, i) => m.setMatrixAt(i, x));
    m.computeBoundingSphere();
    return m;
  };
  const capsCream = inst(keep(L.capGeo), keyCream, L.cream);
  const capsTan = inst(L.capGeo, keyTan, [...L.tangerine]);
  const bar = new THREE.Mesh(keep(L.barGeo), barMat); bar.applyMatrix4(L.bar);
  const well = new THREE.Mesh(keep(L.wellGeo), tray); well.applyMatrix4(L.well);
  const tplate = new THREE.Mesh(keep(L.plateGeo), capMat); tplate.applyMatrix4(L.togglePlate);
  // the plate and its rivets
  const plateTex = plateTexture();
  keep(plateTex.texture);
  const plateW = 0.25, plateD = plateW / plateTex.aspect;
  const plateMat = keep(enamel(0xffffff, { dust: 0.12 }));
  plateMat.map = plateTex.texture;
  const plate = new THREE.Mesh(keep(new THREE.PlaneGeometry(plateW, plateD).rotateX(-Math.PI / 2)), plateMat);
  plate.applyMatrix4(place(0.43, 0.15, 0.0025));
  const metalBits = [];
  // the toggles' nuts and collars (their levers are controls.js's, so they can be thrown)
  for (const t of L.toggles) metalBits.push(toggleBaseGeometry().applyMatrix4(t.m));
  for (const [du, dv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    metalBits.push(new THREE.SphereGeometry(0.0055, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2)
      .applyMatrix4(place(0.43 + du * (plateW / 2 - 0.012), 0.15 + dv * (plateD / 2 - 0.012), 0.002)));
  }
  const bits = new THREE.Mesh(keep(merge(metalBits)), metal);
  deck.add(well, capsCream, capsTan, bar, tplate, plate, bits);

  for (const m of [plinth, pedestal, cap, ring, cable, shell, bezel, cup, well, capsCream, capsTan, bar, tplate, bits, ...roundels]) shadowed(m);
  shadowed(plinth, { cast: true, receive: true });
  drift.receiveShadow = true;
  screen.castShadow = false; screen.receiveShadow = false;

  // ---- the Blender model, behind ?terminal=a|b only (terminal3d/model.js); null otherwise ----
  let swap = null;

  // ---- size: everything moves here and now, nothing waits for update() ----
  let w = 0, h = 0;
  function setScreenSize(width, height) {
    if (Math.abs(width - w) < 1e-5 && Math.abs(height - h) < 1e-5) return;
    w = width; h = height;
    setShellHeight(shellGeo, h);
    setBezelSize(bezelGeo, w, h);
    screenMat.uniforms.uSize.value.set(w, h);
    screenAnchor.position.set(0, h / 2, 0);
    lamp.position.set(w / 2 - 0.068, h + 0.031, 0.022);
    if (spill) spill.position.set(0, h * 0.35, 0.5);
    screenAnchor.updateMatrix();
    if (swap) swap.setScreenSize();
  }
  setScreenSize(1.0, 1.0);

  // ---- states ----
  // power: the CRT's warm-up, 0..1. lamp: 0 off .. 1 on .. above 1 brighter.
  const AMBER = new THREE.Color(pal.phosphor), HOT = new THREE.Color(pal.phosphorHot), RED = new THREE.Color(pal.tangerine);
  const OFF = new THREE.Color(0x3a1f0a);
  const LAMP_GAIN = 2.2;
  let state = 'dormant', since = 0, power = 0, powerFrom = 0, flash = 0, time = 0, driven = null;
  let testUntil = 0;   // the lamp test (controls.js): the pilot lamp fully lit until then

  function lampColour(k, tint) {
    // k 0 = off, 1 = on, up to 1.6 = brightest
    const on = Math.min(1, k);
    jewelMat.color.copy(OFF).lerp(tint, on).multiplyScalar(1 + (LAMP_GAIN - 1) * on + Math.max(0, k - 1) * 1.6);
    glowMat.color.copy(tint);
    glowMat.opacity = on * (high ? 0.42 : 0.6) + Math.max(0, k - 1) * 0.5;
  }
  function render(k, tint) {
    screenMat.uniforms.uPower.value = power;
    screenMat.uniforms.uTime.value = time;
    if (swap) swap.setPower(power);
    lampColour(Math.min(1.6, time < testUntil ? Math.max(k, 1.5) : k + flash), tint);
    if (spill) {
      // brightest as the field blooms, then the faint amber of a lit screen
      const bloom = Math.sin(Math.PI * Math.min(1, Math.max(0, (power - 0.15) / 0.75)));
      spill.intensity = power <= 0 ? 0 : 0.9 * bloom + 0.12 * Math.min(1, power * 3);
    }
  }
  function setState(next) {
    if (next === state) return;
    const prev = state;
    state = next; since = 0;
    if (next === 'dormant') { power = 0; flash = 0; }
    if (next === 'waking') powerFrom = power;
    if (next !== 'waking') driven = null;
    if (next === 'ready' || next === 'thinking' || next === 'error') power = 1; // on, at once
    if (next === 'ready' && prev === 'thinking' && !reduced) flash = 0.6;     // the answer has arrived
    tick(0);
  }
  function tick(dt) {
    since += dt; time += dt;
    flash = Math.max(0, flash - dt * 1.1);
    let k = 0, tint = AMBER;
    if (state === 'dormant') k = 0;
    else if (state === 'waking') {
      const p = driven !== null ? driven : Math.min(1, since / 1.2);
      power = powerFrom + (1 - powerFrom) * p;
      // the pilot lamp fires first, with a small overshoot, before the tube shows anything
      k = Math.min(1, p / 0.05) * (1 + 0.5 * Math.exp(-Math.max(0, p - 0.05) * 30));
    } else if (state === 'ready') k = 1;
    else if (state === 'thinking') {
      // breathing at about 1 Hz while the Bureau reads its files
      k = reduced ? 1.3 : 0.45 + 0.95 * (0.5 - 0.5 * Math.cos(2 * Math.PI * since * 0.95));
      tint = HOT;
    } else if (state === 'error') {
      k = 1.4; tint = RED;
      if (since >= 2) { state = 'ready'; since = 0; }
    }
    render(k, tint);
  }
  tick(0);

  // With ?terminal=a or b the model replaces the coded shell, pedestal, plinth, keys and lamp as
  // soon as it arrives. The coded CRT (screen, screenAnchor, the tube's light) stays, moved onto
  // the model's crt_screen. Without the flag nothing here runs.
  const variant = terminalVariant();
  if (variant) {
    swap = createModelTerminal({
      ctx, variant, group, body, lean: LEAN,
      hide: [plinth, drift, pedestal, cap, ring, cable, shell, bezel, lamp, deck, ...roundels],
      screenMat, jewelMat, glowMat, sandMat, spill,
      materials: {
        lacquer_mustard: mustard, bezel_ink: bezelMat, lacquer_tangerine: tangerine, enamel_cream: capMat,
        keycap_cream: keyCream, keycap_tangerine: keyTan, chrome: metal, rubber_cable: cableMat,
      },
      size: () => [w, h], power: () => power,
    });
  }

  // ---- the controls: keys, toggles, the pilot lamp and the OFF switch answer the visitor ----
  const controls = createControls({
    ctx, group, deck, place, layout: L, capsCream, capsTan, bar, barMat, metal,
    lampGeo: geo.lamp, lamp,
    lampTest(seconds) { testUntil = time + seconds; },
    swapActive: () => !!(swap && swap.active),
  });
  group.userData.controls = controls.debug;   // for tests and the console

  return {
    object3d: group,
    screenAnchor,
    setScreenSize,
    // 'dormant' | 'waking' | 'ready' | 'thinking' | 'error'
    setState,
    // While waking: how far the power-on has got (0..1), when the caller derives it from film
    // time (so a jump into the middle of the film shows the right picture). null: by the clock.
    setPower(p) { driven = p === null ? null : Math.min(1, Math.max(0, p)); if (state === 'waking') tick(0); },
    update(dt) { tick(Math.min(0.1, dt || 0)); controls.update(dt || 0); },
    controls: controls.debug,
    dispose() {
      controls.dispose();
      if (swap) swap.dispose();
      for (const d of disposables) d.dispose();
      giveShared();
    },
  };
}
