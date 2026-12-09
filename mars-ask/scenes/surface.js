// SURFACE: the landing, the push past the craft and under the skyway to the terminal, and the
// calm dusk scene that stays behind the chat. Owner: SURFACE.
// Interface: tools/faq-bot/intro-design.md. Look: tools/faq-bot/art-direction.md, shots 4 to 6.
//
// Everything is composed on one axis (x = 0, looking down -Z): the craft lands on it, the
// skyway spans it, the terminal stands on it, and the Radcliffe Camera rises at its end with
// the sun low behind. Two set-ups, cut on the axis:
//   touchdown  a locked-off wide: the skyway's piers and deck frame the skyline like a
//              proscenium. The dust clears on it empty; the craft comes down through it on its
//              jets from above the frame, braking, sinks onto its springs, rebounds once and
//              settles; the jets die, the ring of dust rolls out and hangs; a beat of stillness.
//   egress and walk, one shot: held still a moment after the cut over the craft's nose (the
//              NO TREACHEROUS TURN sign at frame right), then a push past the craft, a held
//              beat on the skyline, and the long push under the skyway, decelerating into the
//              terminal as its tube warms up. The last metres turn the camera square to the
//              screen (on a laptop the terminal is yawed so the Camera lands in the space the
//              chat leaves free).
// The camera is written only in touchdown, egress and walk. Every pose is derived from
// frame.t, so a first call in mid-shot is correct. No bob, no shake.

import * as THREE from 'three';
import { createRover } from '../props/rover.js';
import { createTerminal3D } from '../props/terminal3d.js';
import { createDressing } from './surface/dressing.js';
import { createExtras } from './surface/extras.js';
import { heightAt as groundHeightAt } from './surface/layout.js';
import { smoothstep, clamp01, lerp } from '../core/ease.js';
import { STORY, HAZE, INTRO_LENGTH, barsAt, storyAt, storyShotAt } from '../core/timeline.js';
import { concrete } from '../core/materials.js';
import { bureauLights, shadowed } from '../core/lights.js';
import { createAtmosphere, createSky, hazed, srgb } from './surface/sky.js';
import { createTerrain } from './surface/terrain.js';
import { createStoneMaterial } from './surface/stone.js';
import { createLandmarks } from './surface/landmarks.js';
import { createBridge, bridgeShadowBoxes } from './surface/bridge.js';
import { createGlowMaterial } from './surface/glow.js';
import { createRocks } from './surface/rocks.js';
import { createDescentDust, createMotes } from './surface/dust.js';
import { ROVER, BRIDGE, KEY, sunDirection, keyDirection } from './surface/layout.js';

const D2R = Math.PI / 180;
const NEAR = 0.05, FAR = 6000;    // the same as the director's dock camera, so nothing pops
// Staged in story time (core/timeline.js STORY): every cut shows the same moments the same way.
const shotOf = (name) => STORY.find((s) => s.name === name);
const CUT = shotOf('touchdown').start;          // the dust cut from orbit (film 25.4 s)
const LAND_AT = 3.6;              // seconds into touchdown: the wheels meet the sand (film 29.0 s)
const DROP = 15;                  // metres above the ground at the cut (out of frame, above the skyway)
const V_TOUCH = 1.4;              // m/s still coming down at contact: the springs take the rest
const PUSH_START = shotOf('egress').start;      // the cut to the push (film 32.0 s)
const PUSH_END = shotOf('dock').start - 0.2;    // the push has arrived; the last frames are held
const POWER_FROM = PUSH_START + 7.6;            // the tube starts to warm up (film 39.6 s)
const POWER_LEN = 2.2;                          // a line, a bloom, the raster: done by film 41.8 s

// The push's speed, in three movements: off the craft's nose and over it (from rest, so the
// NO TREACHEROUS TURN sign at frame right can be read), then a held beat on the skyline (the
// camera all but stops, the "OXFORD, MARS" super on screen, the terminal small and dark on the
// axis below the Camera), then the long push in, decelerating into the screen.
// Integrated once into a table, so position is a pure function of time.
const HOLD = [0.34, 0.57];        // the beat, as fractions of the push (film 35.3 to 37.6 s)
const PUSH = (() => {
  const n = 240, v = [], s = [0], drift = 0.06;
  for (let i = 0; i <= n; i++) {
    const p = i / n;
    let x;
    // held still for a moment after the cut, then easing off the nose
    if (p < HOLD[0]) { x = p / HOLD[0]; v.push(0.62 * smoothstep((x - 0.08) / 0.42) * (1 - smoothstep((x - 0.42) / 0.58)) + drift * smoothstep((x - 0.6) / 0.4)); }
    else if (p < HOLD[1]) v.push(drift);
    // the push in gathers over two seconds (no lurch off the hold) and slows all the way into the glass
    else { x = (p - HOLD[1]) / (1 - HOLD[1]); v.push(drift * (1 - smoothstep(x / 0.35)) + smoothstep(x / 0.5) * Math.pow(1 - x, 1.2)); }
  }
  for (let i = 1; i <= n; i++) s.push(s[i - 1] + (v[i] + v[i - 1]) / 2);
  return s.map((x) => x / s[n]);
})();
function pushProgress(p) {
  const x = clamp01(p) * (PUSH.length - 1), i = Math.min(PUSH.length - 2, Math.floor(x));
  return lerp(PUSH[i], PUSH[i + 1], x - i);
}

// A round, soft sprite for the mast's aviation lamp (halation without the bloom pass).
function lampTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.12, 'rgba(255,255,255,0.9)');
  grd.addColorStop(0.35, 'rgba(255,255,255,0.22)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export async function createSurface(ctx) {
  const { camera, palette, events, renderer, reducedMotion } = ctx;
  const quality = ctx.quality;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(palette.dust);

  // ---- atmosphere ----
  const atmo = createAtmosphere(palette);
  atmo.uSunDir.value.set(...sunDirection());
  atmo.uKeyDir.value.set(...keyDirection());
  scene.add(createSky(atmo));

  // ---- light: the low key from behind and left of the axis, the teal sky fill, the bounce ----
  const keyTarget = new THREE.Vector3(0, 2.5, 5.5);
  const rig = bureauLights(scene, ctx, {
    target: keyTarget, radius: 10, azimuth: 180 - KEY.bearing, elevation: KEY.elevation,
    key: 2.6, fill: 0.85, bounce: 0.18, softness: 5, shadowStrength: 0.78, keyColor: 0xffd9b0, ground: palette.rustShade,
  });
  // The shadow box: wide across the light, shallow up it, deep along it (the low sun reaches
  // from the terminal to the craft).
  {
    const kd = new THREE.Vector3(...keyDirection());
    rig.key.position.copy(keyTarget).addScaledVector(kd, 45);
    const sc = rig.key.shadow.camera;
    sc.left = -11; sc.right = 11; sc.top = 9; sc.bottom = -5; sc.near = 20; sc.far = 75;
    sc.updateProjectionMatrix();
  }
  // Reflections: the Bureau's dusk sky, turned so its sun sits behind the skyline with ours.
  scene.environment = ctx.look.environment('dusk');
  scene.environmentRotation.set(0, -111.8 * D2R, 0);
  scene.environmentIntensity = 0.7;

  // ---- the plain ----
  const terrain = createTerrain(atmo, palette, quality);
  scene.add(terrain.mesh);
  const rockMat = createStoneMaterial(atmo, { colour: palette.rustShade, lit: palette.rust, detail: 0.6, rim: 0.6 });
  const rocks = createRocks(rockMat, quality, palette);
  scene.add(rocks.mesh);
  // The first two shadow spheres are the craft's (set each frame), the rest the nearest rocks.
  // The next two are the terminal's (its wedge and its pedestal, set when its size changes): a
  // traced box gave it a long ruled slab of a shadow, spheres give the soft blot a dusk sun casts.
  let rockSpheres = [[ROVER.x, -99, ROVER.z, 1], [ROVER.x, -99, ROVER.z, 1], [0, -99, 0, 1], [0, -99, 0, 1],
    ...rocks.shadowSpheres.slice(0, quality.name === 'high' ? 20 : 10)];
  terrain.setSpheres(rockSpheres);

  // ---- Oxford, in concrete ----
  const glowMat = createGlowMaterial(atmo, { colour: palette.phosphor, dark: 0x2b1d15 });
  const farConcrete = hazed(concrete(palette.concrete, { tile: 9, wear: 0.5, bump: 0.5 }), atmo);
  const oxford = createLandmarks(farConcrete, glowMat);
  scene.add(oxford.group);
  // The sun is set on the Camera's needle, as seen from the visitor: the needle crosses the
  // pale disc, the one point where the axis is drawn in the sky.
  const sunElevation = Math.atan2(oxford.anchor.y - 2.2, -oxford.anchor.z) / D2R - 0.25;
  atmo.uSunDir.value.set(...sunDirection(sunElevation));
  const nearConcrete = hazed(concrete(palette.concrete, { tile: 1.6, dust: 0.35 }), atmo);
  const bridge = createBridge(nearConcrete, glowMat);
  shadowed(bridge);
  scene.add(bridge);
  bridgeShadowBoxes().forEach((b, i) => terrain.setBox(i, b.min, b.max));
  const lampCol = srgb(palette.phosphorHot);
  terrain.setPool(0, 0, 0, BRIDGE.z, 5.5, lampCol, 0.085);   // the soffit's discs on the sand

  // The mast's aviation lamp: a slow beat, the only thing on the skyline that moves.
  const lampMat = new THREE.SpriteMaterial({ map: lampTexture(), color: new THREE.Color(palette.tangerine).multiplyScalar(2.2), blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false });
  const lamps = oxford.lamps.map((p) => {
    const s = new THREE.Sprite(lampMat);
    s.position.copy(p);
    s.scale.setScalar(9);
    scene.add(s);
    return s;
  });

  // ---- set dressing: the Bureau's signs, street furniture and vehicles (surface/dressing.js) ----
  // rig (the lights) is made further down: a newly placed object asks for the kept shadow map
  // to be drawn again.
  const dressing = createDressing(ctx, { onPlaced: () => { if (typeof rig !== 'undefined' && rig) rig.key.shadow.needsUpdate = true; } });
  scene.add(dressing.group);
  dressing.loadFilmSet();
  const dressRest = () => dressing.loadRest();

  // ---- props ----
  const terminal3d = createTerminal3D(ctx);
  terminal3d.object3d.position.set(0, 0, 0);
  // On a landscape screen the chat panel covers the middle of the picture, where the axis and
  // the Camera are. The terminal turns a little to face left of the axis, so at the dock the
  // camera looks a little right of it and the Camera stands in the free space left of the panel.
  // The panel is centred at 58% of the width and at most 40 rem wide (terminal/terminal.css).
  // On portrait screens the panel spans the width: no turn, the skyline stands above it.
  // Called by the director before it fits the dock pose (core/director.js).
  let yaw = 0;
  function aim(aspect) {
    let deg = 0;
    if (aspect > 0.95) {
      const tanH = Math.tan(17.5 * D2R) * aspect;                // half the horizontal field at the dock
      const w = aspect * 850;                                      // a typical laptop viewport
      const left = Math.max(0.03, 0.58 - Math.min(320, w / 2 - 12) / w);  // the panel's left edge, 0..1
      const edge = Math.atan((0.5 - left) * 2 * tanH) / D2R;       // degrees left of centre
      deg = Math.min(edge + 9.0, Math.atan(tanH) / D2R - 4.0) * smoothstep((aspect - 0.95) / 0.3);
    }
    yaw = -deg * D2R;
    terminal3d.object3d.rotation.order = 'YXZ';
    terminal3d.object3d.rotation.y = yaw;
    // The dock camera looks square at the glass, so the terminal's lean sets where the horizon
    // falls behind the chat. On a laptop the wedge's 7 degree lean would put the horizon high and
    // crop the Camera's lantern and the sun: the whole terminal stands 4 degrees more upright, so
    // the Camera stands whole in the sky left of the panel. On a tall screen the panel covers
    // everything below about a fifth of the height: the terminal leans back a few degrees more,
    // so the horizon, with the Camera and the sun on it, rises into the strip of sky above it.
    terminal3d.object3d.rotation.x = 4.2 * D2R * smoothstep((aspect - 0.95) / 0.3)
      - 6.5 * D2R * smoothstep((0.85 - aspect) / 0.25);
    if (rig.key.shadow) rig.key.shadow.needsUpdate = true;
  }
  terminal3d.object3d.renderOrder = -1; // drawn first: at the dock it hides most of the frame
  scene.add(terminal3d.object3d);

  const rover = createRover(ctx);
  rover.object3d.position.set(ROVER.x, 0, ROVER.z);
  rover.object3d.rotation.y = Math.PI;  // nose to the camera: lamps on, the skyline behind it
  scene.add(rover.object3d);
  // The push starts just behind the craft's whip aerial, which would stand in the middle of the
  // one-point frame. It is struck after the cut (the cut hides it).
  const aerial = rover.object3d.getObjectByName('rover-aerial');
  const roverBox = new THREE.Box3().setFromObject(rover.object3d);
  // The top of the body, not of the aerial: thin parts are left out.
  let roverTop = 0;
  rover.object3d.updateWorldMatrix(true, true);
  rover.object3d.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh) return;
    const b = new THREE.Box3().setFromObject(o);
    if (b.isEmpty() || (b.max.x - b.min.x < 0.2 && b.max.z - b.min.z < 0.2)) return;
    roverTop = Math.max(roverTop, b.max.y);
  });
  if (!roverTop) roverTop = roverBox.max.y;

  // ---- dust ----
  const dust = createDescentDust(atmo, palette, quality, new THREE.Vector3(ROVER.x, 0, ROVER.z));
  const motes = createMotes(atmo, palette, quality);
  // Moving sand, the air, things in the sky: each is its own module (surface/extras.js).
  const extras = createExtras(ctx, { scene, atmo, terrain, rig, dressing, heightAt: groundHeightAt });
  scene.add(dust.object3d, motes.object3d);

  const unsub = [
    events.on('quality:change', () => {
      const k = ctx.quality.particles;
      dust.setDensity(k); motes.setDensity(k); rocks.setDensity(0.5);
      rockSpheres = [rockSpheres[0], rockSpheres[1], rockSpheres[2], rockSpheres[3], ...rocks.shadowSpheres.slice(0, 10)];
      terrain.setSpheres(rockSpheres);
    }),
  ];

  // ---- the terminal's state follows the film, then the chat ----
  let chat = 'ready', errorUntil = -1, lastState = null;
  unsub.push(
    events.on('terminal:thinking', () => { chat = 'thinking'; }),
    events.on('terminal:answer', () => { chat = 'ready'; }),
    events.on('terminal:typing-done', () => { chat = 'ready'; }),
    events.on('terminal:gate', () => { chat = 'ready'; dressRest(); }),
    events.on('terminal:ready', () => { chat = 'ready'; dressRest(); }),
    events.on('terminal:restart', () => { chat = 'ready'; }),
    events.on('terminal:limit', () => { chat = 'ready'; }),
    events.on('terminal:error', () => { chat = 'ready'; errorUntil = (ctx.frame ? ctx.frame.t : 0) + 2; }),
  );
  function terminalState(s, t, ft) {
    if (s && (s.name === 'touchdown' || s.name === 'egress' || s.name === 'walk')) return t < POWER_FROM ? 'dormant' : 'waking';
    if (ft < errorUntil) return 'error';
    return chat;
  }

  // ---- camera ----
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), look = new THREE.Vector3();
  const m4 = new THREE.Matrix4(), qa = new THREE.Quaternion();
  const UP = new THREE.Vector3(0, 1, 0);
  const bufSize = new THREE.Vector2();

  function setLens(fov) {
    if (camera.fov !== fov || camera.near !== NEAR || camera.far !== FAR) {
      camera.fov = fov; camera.near = NEAR; camera.far = FAR; camera.updateProjectionMatrix();
    }
  }
  function lookFrom(pos, target) {
    camera.position.copy(pos);
    m4.lookAt(pos, target, UP);
    camera.quaternion.setFromRotationMatrix(m4);
  }
  // A vertical field of view of at least `v` degrees that also shows at least `h` degrees
  // either side of the axis (tall phone screens).
  function lensFor(v, h, aspect) {
    return Math.max(v, 2 * Math.atan(Math.tan(h * D2R) / aspect) / D2R);
  }

  // The craft's height, suspension and jets as functions of time into touchdown.
  // It comes down on its jets fast from above the frame and brakes hard, but still meets the
  // sand at V_TOUCH: the body carries on down on its springs at that speed (so there is no
  // jolt in its motion), bottoms out, rebounds once and settles a few centimetres low, at
  // about 1.3 Hz, the rate of a heavy vehicle. The jets spool down over 0.7 s.
  const SPRING = 0.18;                 // metres of travel at susp = 1 (props/rover.js)
  const REST = 0.3, W = 2 * Math.PI * 1.3, DAMP = 2.6;
  const KICK = (V_TOUCH / SPRING - 1) / W;    // so the body's speed is continuous at contact
  function roverAt(tau) {
    const u = clamp01(tau / LAND_AT);
    const lin = V_TOUCH * LAND_AT;
    const h = (DROP - lin) * Math.pow(1 - u, 2.4) + lin * (1 - u);
    const x = tau - LAND_AT;
    const susp = x <= 0 ? 0 : REST * (1 - Math.exp(-x / REST)) + KICK * Math.exp(-DAMP * x) * Math.sin(W * x);
    const thrust = tau < LAND_AT ? 1 : 1 - smoothstep((tau - LAND_AT) / 0.7);
    return { h, susp: clamp01(susp), thrust };
  }
  // The clock the touchdown dust runs on (surface/dust.js is written for contact at 9.3 s on its
  // own clock). Real time through the blast and the ring; from 0.6 s after contact it eases to
  // half speed, so the ring has rolled out at full speed and then hangs in the thin air.
  function dustClock(t) {
    const x = t - (CUT + LAND_AT);
    const y = (x - 0.6) / 1.2;
    const S = y <= 0 ? 0 : y < 1 ? y * y * y - y * y * y * y / 2 : y - 0.5;
    return 9.3 + x - 0.5 * 1.2 * S;
  }

  // The landing set-up: on the axis, eye a little above the craft's roof, level.
  const TD_POS = new THREE.Vector3(0, 1.95, 28.5);
  // The push starts over the craft's nose, high enough to pass over everything on its roof.
  const PUSH_Y = Math.max(2.9, roverTop + 0.6);
  const P0 = new THREE.Vector3(0, PUSH_Y, ROVER.z + 5.4);

  const terminalBox = new THREE.Box3();
  const snd = { t: -1, range: 0, closing: 0, susp: 0, suspV: 0 };   // the previous frame, for the sound
  let lastSH = -1, lastRoverH = null, lastYaw = null;
  let wasIdle = null;

  return {
    name: 'surface',
    scene,
    terminal3d,
    aim,
    update(frame) {
      const filmShot = frame.shot;                // the set-up this cut is showing
      renderer.getDrawingBufferSize(bufSize);
      const idle = frame.phase === 'idle' || !filmShot;
      const t = idle ? frame.t : storyAt(frame.t);  // story time (the same moment in every cut)
      const shot = idle ? null : storyShotAt(t);
      const aspect = bufSize.x / Math.max(1, bufSize.y);

      // The shadow map is redrawn only while something moves (the landing); behind the chat it
      // is drawn once and kept.
      if (idle !== wasIdle) { rig.key.shadow.autoUpdate = !idle; rig.key.shadow.needsUpdate = true; wasIdle = idle; }
      // The terminal may have been ready before this scene existed (a return visit, Skip), so
      // the rest of the set dressing is also asked for on the first idle frame.
      if (idle) { dressRest(); dressing.update(); }
      extras.update(frame);

      // The craft (also right for a first call at idle: landed and still).
      // Time since the cut: the springs and the dust run on past the end of the landing shot.
      const tau = idle ? 99 : Math.max(0, t - CUT);
      const rs = roverAt(tau);
      if (rs.h !== lastRoverH) { rover.object3d.position.y = rs.h; lastRoverH = rs.h; }
      rover.setSuspension(rs.susp);
      // (struck for the push, whose camera passes close behind it: the cut to it hides that)
      if (aerial) aerial.visible = !idle && !['egress', 'walk', 'dock'].includes(filmShot.name);
      const firing = idle ? 0 : rs.thrust;
      rover.setThrust(firing, 'descent');
      rover.update(frame.dt);
      terrain.setPool(1, ROVER.x, 0, ROVER.z, 3.2, lampCol, firing * 0.5 * smoothstep(1 - rs.h / 12));
      // The craft's shadow: two soft spheres along its length (a long soft ellipse at this sun).
      const rr = (roverBox.max.x - roverBox.min.x) * 0.36, hl = (roverBox.max.z - roverBox.min.z) * 0.2;
      rockSpheres[0][1] = rockSpheres[1][1] = rs.h + roverTop * 0.55;
      rockSpheres[0][3] = rockSpheres[1][3] = rr;
      rockSpheres[0][2] = ROVER.z - hl; rockSpheres[1][2] = ROVER.z + hl;
      terrain.setSpheres(rockSpheres);
      if (ctx.debug) { ctx.debug.roverH = rs.h; ctx.debug.susp = rs.susp; ctx.debug.thrust = firing; }

      // The terminal: its state, and its shadow box (it grows on tall phone screens).
      const want = terminalState(shot, t, frame.t);
      if (want !== lastState) { terminal3d.setState(want); lastState = want; }
      if (want === 'waking' && terminal3d.setPower) terminal3d.setPower((t - POWER_FROM) / POWER_LEN);
      terminal3d.update(frame.dt);
      const sh = ctx.dock.getPose().screenHeight || 1.3;
      if (sh !== lastSH || yaw !== lastYaw) {
        terminalBox.setFromObject(terminal3d.object3d);
        const cx = (terminalBox.min.x + terminalBox.max.x) / 2, cz = (terminalBox.min.z + terminalBox.max.z) / 2;
        const top = terminalBox.max.y, wedge = Math.max(0.5, (top - 0.7) / 2);
        rockSpheres[2] = [cx, 0.7 + wedge, cz, Math.min(wedge, (terminalBox.max.x - terminalBox.min.x) * 0.42)];
        rockSpheres[3] = [cx, 0.42, cz, 0.36];
        lastSH = sh; lastYaw = yaw;
        rig.key.shadow.needsUpdate = true;
      }
      terrain.setPool(2, 0, 0, 0.9, 1.6, lampCol, want === 'dormant' ? 0 : 0.03);

      // Entry dust thickest at the cut, thinning slowly into the scene behind the director's haze.
      atmo.uDust.value = idle ? 0 : Math.max(frame.haze * 0.9, 0.8 * (1 - smoothstep((t - CUT) / (HAZE.gone - CUT + 0.9))));
      // The sun sinks imperceptibly while the visitor reads (about half a degree in ten minutes).
      if (!reducedMotion) {
        const sink = idle ? Math.min(0.6, Math.max(0, t - INTRO_LENGTH) * 0.001) : 0;
        atmo.uSunDir.value.set(...sunDirection(sunElevation - sink));
      }
      // The aviation lamp: a soft slow beat (steady with reduced motion).
      const beat = reducedMotion ? 1 : Math.pow(Math.max(0, Math.sin((frame.t % 2.6) / 2.6 * Math.PI * 2)), 6);
      for (const l of lamps) l.material.opacity = 0.15 + 0.85 * beat;

      dust.update(idle ? t : dustClock(t), bufSize.y);
      motes.update(reducedMotion ? 30 : frame.t, bufSize.y, idle || filmShot.name === 'dock' ? ctx.dock.getPose().position : camera.position);

      // ---- what the picture is doing, for the sound (core/audio.js FILM_MIX) ----
      if (!idle) {
        const range = camera.position.distanceTo(v1.set(ROVER.x, rs.h + 1.0, ROVER.z));
        const dt = frame.dt;
        // (only within one set-up: a cut moves the camera, not the craft)
        if (dt > 1e-4 && snd.t >= 0 && Math.abs(t - snd.t - dt) < 1e-3 && snd.setup === filmShot.name && Math.abs(range - snd.range) < 2) {
          snd.closing = -(range - snd.range) / dt;
          snd.suspV = (rs.susp - snd.susp) / dt;
        }
        else if (snd.setup !== filmShot.name || Math.abs(range - snd.range) >= 2) snd.closing = 0;
        snd.t = t; snd.range = range; snd.susp = rs.susp; snd.setup = filmShot.name;
        const power = want === 'dormant' ? -1 : want === 'waking' ? clamp01((t - POWER_FROM) / POWER_LEN) : 1;
        events.emit('film:frame', {
          t, ft: frame.t, scene: 'surface', shot: shot.name, card: 0, stars: 0, planet: 0, visible: true,
          range, closing: snd.closing, accel: 0, thrust: firing, mode: 'descent', heat: 0, dive: 0,
          haze: frame.haze, dust: atmo.uDust.value, contact: tau >= LAND_AT, sinceContact: tau - LAND_AT,
          suspV: snd.suspV, power, bars: barsAt(frame.t),   // (barsAt takes film time)
        });
      }

      if (idle || filmShot.name === 'dock') return; // the director holds the camera

      // Cutaways (the long cut): other set-ups while the story runs on under them.
      if (filmShot.name === 'wheels') {
        // Low on the sunlit side, from just behind the front wheel (clear of the bollards and
        // planter in front of the craft), a long lens on the tyre as it meets the sand.
        setLens(lensFor(14, 8, aspect));
        lookFrom(v1.set(-4.3, 0.3, 10.4), look.set(-1.0, 0.3, 12.2));
        return;
      }
      if (filmShot.name === 'signs') {
        // A slow lateral track at eye height past the warning sign, the craft settled beyond.
        const k = smoothstep(filmShot.t / filmShot.duration);
        v1.set(lerp(0.3, 2.5, k), 1.5, 13.6);
        setLens(lensFor(24, 14, aspect));
        look.set(v1.x + Math.sin(13 * D2R) * 10, 1.75, v1.z - Math.cos(13 * D2R) * 10);
        lookFrom(v1, look);
        return;
      }
      if (filmShot.name === 'skyline') {
        // The long lens on the Radcliffe Camera, the sun on its needle, creeping in. Taken from
        // beyond the terminal, so nothing near (the lamp standard over the terminal) is in shot.
        const k = smoothstep(filmShot.t / filmShot.duration);
        setLens(lensFor(lerp(7.0, 6.2, k), 4, aspect));
        lookFrom(v1.set(0, 2.0, -6), look.copy(oxford.anchor).add(v2.set(0, -22, 0)));
        return;
      }

      if (filmShot.name === 'touchdown') {
        // Locked off. The craft comes down through the skyway's frame, in front of the sun.
        setLens(lensFor(36, 19, aspect));
        look.set(0, TD_POS.y + TD_POS.z * Math.tan(2.6 * D2R), 0);
        lookFrom(TD_POS, look);
        return;
      }

      // egress and walk: one push. p over the whole move, s the distance travelled (0..1).
      const pose = ctx.dock.getPose();
      const p = clamp01((t - PUSH_START) / (PUSH_END - PUSH_START));
      const s = pushProgress(p);
      const zEnd = pose.position.z;
      const z = lerp(P0.z, zEnd, s);
      // Stay over the craft until it is behind us, then come down to the screen.
      const past = clamp01((ROVER.z - 1.4 - z) / (ROVER.z - 1.4 - zEnd));
      // and not before the beat on the skyline is over, so the terminal stays below the Camera.
      // (a product of two eased ramps, not their minimum, so the height never kinks)
      const y = lerp(P0.y, pose.position.y, smoothstep(past) * smoothstep((s - 0.5) / 0.45));
      const x = lerp(0, pose.position.x, smoothstep((s - 0.55) / 0.45));
      v1.set(x, y, z);
      camera.position.copy(v1);
      // Looking straight down the axis, pitched a little to the craft at first, then square to
      // the screen for the last metres.
      const pitch = lerp(-8.5, -1.0, smoothstep(p / 0.5)) * D2R;
      look.set(v1.x, v1.y + Math.tan(pitch) * 10, v1.z - 10);
      m4.lookAt(v1, look, UP);
      qa.setFromRotationMatrix(m4);
      // The turn square to the glass is paced by the clock, not by the distance travelled, so it
      // starts as the push gathers and spreads over its last four seconds.
      camera.quaternion.slerpQuaternions(qa, pose.quaternion, smoothstep((p - 0.6) / 0.38));
      setLens(lerp(lensFor(ctx.dock.fov, 16, aspect), ctx.dock.fov, smoothstep((s - 0.35) / 0.65)));
      if (p >= 1) { camera.position.copy(pose.position); camera.quaternion.copy(pose.quaternion); setLens(ctx.dock.fov); }
    },
    dispose() {
      unsub.forEach((f) => f());
      scene.remove(rover.object3d, terminal3d.object3d);
      rig.dispose();
      scene.traverse((o) => { if (o.isMesh || o.isPoints || o.isSprite) { o.geometry?.dispose(); o.material?.dispose?.(); } });
      lampMat.map.dispose();
      extras.dispose();
      rover.dispose();
      terminal3d.dispose();
    },
  };
}
