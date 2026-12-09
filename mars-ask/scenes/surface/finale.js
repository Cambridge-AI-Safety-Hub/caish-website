// The ending, in the world. Owner: FINALE. Contract: surface/extras.js.
// The conductor is terminal/finale.js: it says when each stage begins ('finale:stage'), and
// for Brownout gives the mains level that the tube, the windows and the lamps all follow, so the
// picture on the glass, the city and the sound move on the same frame. Sounds that belong to
// something seen out here are asked for with 'finale:sound' at the moment it happens.
//
//   a  Brownout        windows and lamps fail one by one with the mains; dark at the switch-off
//   b  Evacuation      a distant tower (whichever stands in view beside the chat): dust, dark
//                      windows, a lean, then down into its own dust. Start again raises it.
//   c  Noticed         flies the shoggoth (skylife.js) nearer at each stage, and at the end in
//                      beside the visitor to read the screen. Uses ctx.finalePilot (one line in
//                      skylife.js). Start again sends it back to where it was grazing.
//   d  Counter         the DAYS SINCE LAST MISALIGNMENT board (dressing.js, props/counter_board):
//                      beacons, flaps, 0, a dimmer orange sky.
// Nothing here runs with reduced motion (the words change, nothing else) or with ?finale=0.

import * as THREE from 'three';
import { LANDMARKS } from './layout.js';
import { MASK_DIR } from './skylife/shoggoth.js';

const D2R = Math.PI / 180;
const SHELL = 0.18;   // the terminal's moulded shell shows this far round the glass, as a share of its width
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const smooth = (x) => { const t = clamp01(x); return t * t * (3 - 2 * t); };
const easeIn = (x) => { const t = clamp01(x); return t * t * t; };

export function create(ctx, env) {
  const variant = (new URLSearchParams(location.search).get('finale') || 'a').toLowerCase();
  const BUILD = { a: brownout, b: evacuation, c: noticed, d: counter };
  if (!BUILD[variant] || ctx.reducedMotion) return null;
  const { events } = ctx;

  let T = 0, ready = false;
  const queue = [];
  const H = helpers(ctx, env);
  const V = BUILD[variant](ctx, env, H);
  const unsub = [events.on('finale:stage', (e) => { if (e) queue.push(e); })];
  events.emit('finale:scene-ready');   // the conductor answers with the current state

  return {
    update(frame) {
      const idle = frame.phase === 'idle' || !frame.shot;
      if (!idle) return;
      const dt = Math.min(0.1, frame.dt || 0);
      T += dt;
      if (!ready) { V.init(); ready = true; }
      while (queue.length) {
        const e = queue.shift();
        H.conductor = e.conductor || H.conductor;
        V.stage(e.stage, !!e.jump, T);
      }
      V.update(dt, T);
    },
    dispose() {
      unsub.forEach((f) => f());
      if (ready) V.reset(true);
      if (V.dispose) V.dispose();
    },
  };
}

// ---------------------------------------------------------------------------------------------
function helpers(ctx, env) {
  const { scene } = env;
  const v = new THREE.Vector3();
  const H = {
    conductor: null,
    // The visitor's eye and a direction through a point of the picture (NDC), at the dock.
    eye() {
      const p = ctx.dock && ctx.dock.getPose ? ctx.dock.getPose() : null;
      return { pos: (p && p.position ? p.position : ctx.camera.position).clone(), q: (p && p.quaternion ? p.quaternion : ctx.camera.quaternion).clone() };
    },
    ray(nx, ny) {
      const cam = ctx.camera, th = Math.tan(cam.fov * D2R / 2);
      return new THREE.Vector3(nx * th * cam.aspect, ny * th, -1).normalize().applyQuaternion(H.eye().q);
    },
    sound(name, opts = {}) { ctx.events.emit('finale:sound', { name, ...opts }); },
    // Is this point on screen and not behind the chat panel? (seen from the camera as it is)
    inView(p) {
      const cam = ctx.camera;
      cam.updateMatrixWorld();
      v.copy(p).project(cam);
      if (v.z > 1 || Math.abs(v.x) > 0.97 || Math.abs(v.y) > 0.97) return false;
      const c = ctx.renderer.domElement.getBoundingClientRect();
      const px = c.left + (v.x + 1) / 2 * c.width, py = c.top + (1 - v.y) / 2 * c.height;
      const panel = document.querySelector('#terminal .screen');
      if (!panel) return true;
      const r = panel.getBoundingClientRect(), m = SHELL * r.width;   // the 3D shell round the glass
      return !(px > r.left - m && px < r.right + m && py > r.top - m && py < r.bottom + m);
    },
    // The part of the picture the chat leaves free, in normalised device coordinates: the strip
    // left of the panel on a wide screen, the sky above it on a tall one. { x, y, w, h } centre/size.
    freeRegion() {
      const c = ctx.renderer.domElement.getBoundingClientRect();
      const panel = document.querySelector('#terminal .screen');
      const r = panel ? panel.getBoundingClientRect() : { left: c.width, top: c.height };
      const nx = (px) => (px - c.left) / c.width * 2 - 1, ny = (py) => 1 - (py - c.top) / c.height * 2;
      const shell = SHELL * (r.width || 0);
      if (r.left - shell - c.left > c.width * 0.07) {
        const right = nx(r.left - shell);
        return { x: (-1 + right) / 2, y: 0.35, w: right + 1, h: 1.3, side: 'left' };
      }
      const bottom = ny(r.top - shell);
      return { x: -0.35, y: (1 + bottom) / 2, w: 1.3, h: 1 - bottom, side: 'top' };
    },
    // The windows of one merged window mesh (glow.js) as separate lights: runs of consecutive
    // triangles close together. Only lit ones are kept.
    windows(names) {
      const sets = [];
      for (const name of names) {
        const mesh = scene.getObjectByName(name);
        if (!mesh) continue;
        mesh.updateMatrixWorld();
        const lev = mesh.geometry.attributes.aLevel, pos = mesh.geometry.attributes.position;
        const orig = lev.array.slice();
        const clusters = [];
        let cur = null;
        const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), m = new THREE.Vector3();
        for (let i = 0; i + 2 < pos.count; i += 3) {
          a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2);
          m.copy(a).add(b).add(c).divideScalar(3).applyMatrix4(mesh.matrixWorld);
          if (!cur || m.distanceTo(cur.first) > 3.2) {
            cur = { set: null, from: i, to: i + 3, first: m.clone(), centre: new THREE.Vector3(), n: 0, lit: false, k: 1, failAt: Infinity, backAt: Infinity };
            clusters.push(cur);
          }
          cur.to = i + 3; cur.centre.add(m); cur.n++;
          if (orig[i] > 0.001 || orig[i + 1] > 0.001 || orig[i + 2] > 0.001) cur.lit = true;
        }
        const set = { mesh, lev, orig, pos, clusters: clusters.filter((k) => k.lit), dirty: false };
        set.clusters.forEach((k) => { k.centre.divideScalar(k.n); k.set = set; });
        sets.push(set);
      }
      return sets;
    },
    setK(k, value) {
      if (Math.abs(k.k - value) < 1e-3) return;
      k.k = value;
      const { lev, orig } = k.set;
      for (let i = k.from; i < k.to; i++) lev.array[i] = orig[i] * value;
      k.set.dirty = true;
    },
    flush(sets) { for (const s of sets) if (s.dirty) { s.lev.needsUpdate = true; s.dirty = false; } },
    // A window or lamp failing: a few stutters, then out. u: seconds since it began.
    failCurve(u) {
      if (u < 0) return 1;
      const steps = [[0, 0.15], [0.07, 1], [0.15, 0.1], [0.27, 0.85], [0.34, 0.05], [0.5, 0.4], [0.55, 0]];
      let k = 1;
      for (const [at, lv] of steps) if (u >= at) k = lv;
      return k;
    },
    // The street lamps (dressing.js) and their glowing glass, found when they have loaded.
    lamps() {
      const out = [];
      const g = env.dressing && env.dressing.group;
      if (!g) return out;
      for (const root of g.children) {
        if (!/^dressing:lamp_standard/.test(root.name)) continue;
        const glass = [];
        root.traverse((n) => { if (n.isMesh && n.material && n.material.isMeshBasicMaterial && n.material.toneMapped === false) glass.push(n); });
        if (glass.length) out.push({ root, glass, mats: glass.map((n) => n.material), near: root.position.length() < 5, off: false });
      }
      return out;
    },
    // The mast's aviation lamp (scenes/surface.js): an additive sprite nine metres across.
    beaconSprites() {
      return scene.children.filter((o) => o.isSprite && o.material && o.material.blending === THREE.AdditiveBlending && Math.abs(o.scale.x - 9) < 0.01);
    },
    softTexture() {
      const cv = document.createElement('canvas'); cv.width = cv.height = 64;
      const g = cv.getContext('2d');
      const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
      return t;
    },
  };
  return H;
}

// ---------------------------------------------------------------------------------------------
// a. Brownout
function brownout(ctx, env, H) {
  const { scene } = env;
  let sets = [], order = [], lamps = [], sprites = [], pilot = null, glowMat = null, lampMat = null, lampCol = null, glowGain = 1;
  let failed = 0, dark = false, stage = 0;
  const darkGlass = new THREE.MeshBasicMaterial({ color: 0x2b1d15, toneMapped: false });
  const timed = [];   // [at, fn] things that happen later in this beat

  function init() {
    sets = H.windows(['oxford-windows', 'skyway-windows']);
    const all = sets.flatMap((s) => s.clusters);
    // the ones the visitor can see go first, so every stage is seen to cost something
    const seen = all.filter((k) => H.inView(k.centre)), unseen = all.filter((k) => !seen.includes(k));
    const mixUp = (list) => list.map((k) => [Math.random(), k]).sort((p, q) => p[0] - q[0]).map((p) => p[1]);
    order = [];
    const s = mixUp(seen), u = mixUp(unseen);
    while (s.length || u.length) { if (s.length) order.push(s.shift()); if (u.length) order.push(u.shift()); }
    const win = scene.getObjectByName('oxford-windows');
    glowMat = win ? win.material : null;
    if (glowMat && glowMat.uniforms && glowMat.uniforms.uGain) glowGain = glowMat.uniforms.uGain.value;
    sprites = H.beaconSprites();
    const tl = scene.getObjectByName('terminal-lamp');
    if (tl) pilot = { glow: tl.children.find((c) => c.isSprite), jewel: tl.children[1], mat: tl.children[1] && tl.children[1].material };
  }
  function findLamps() {
    if (lamps.length) return;
    lamps = H.lamps();
    if (!lamps.length) return;
    lampMat = lamps[0].mats[0]; lampCol = lampMat.color.clone();
    // the set dressing arrived after the lights had started to go: catch up at once
    lamps.forEach((l) => { if (dark || (stage >= 2 && !l.near) || (stage >= 3 && l.near)) lampOff(l, false); });
  }
  const FRAC = [0, 0.14, 0.42, 0.78];
  function lampOff(l, on) {
    l.off = !on;
    l.glass.forEach((n, i) => { n.material = on ? l.mats[i] : darkGlass; });
  }
  function stageTo(s, jump, T) {
    findLamps();
    if (s === 0) { reset(jump, T); return; }
    if (s === 4 && H.conductor && H.conductor.offAt !== Infinity) { blackout(); return; }
    if (s < stage) return;
    stage = s;
    const target = Math.round(order.length * FRAC[Math.min(3, s)]);
    const fresh = order.slice(failed, target);
    failed = Math.max(failed, target);
    // during the flicker: the dips are in the first 0.8 s of the beat
    fresh.forEach((k, i) => { k.backAt = Infinity; k.failAt = jump ? -1e9 : T + 0.05 + (i / Math.max(1, fresh.length)) * 1.6 + Math.random() * 0.15; });
    const far = lamps.filter((l) => !l.near && !l.off), near = lamps.filter((l) => l.near && !l.off);
    const later = (dt, fn) => (jump ? fn() : timed.push([T + dt, fn]));
    if (s >= 2) {
      far.forEach((l, i) => later(0.5 + i * 0.9, () => { lampOff(l, false); }));
      later(1.1, () => sprites.forEach((sp) => { sp.visible = false; }));
    }
    if (s >= 3) near.forEach((l) => later(0.35, () => { l.sputter = jump ? -1e9 : T; }));
  }
  function blackout() {
    dark = true;
    for (const k of order) H.setK(k, 0);
    lamps.forEach((l) => lampOff(l, false));
    sprites.forEach((sp) => { sp.visible = false; });
    if (pilot && pilot.jewel) { pilot.jewel.material = darkGlass; if (pilot.glow) pilot.glow.visible = false; }
  }
  function reset(jump, T) {
    stage = 0; failed = 0; dark = false; timed.length = 0;
    if (night) night.forEach((n) => { if (!n.light) n.o.visible = true; });
    order.forEach((k, i) => { k.failAt = Infinity; k.backAt = jump ? -1e9 : T + 0.1 + i * 0.012; });
    lamps.forEach((l) => { l.sputter = undefined; lampOff(l, true); });
    sprites.forEach((sp) => { sp.visible = true; });
    if (pilot && pilot.jewel) { pilot.jewel.material = pilot.mat; if (pilot.glow) pilot.glow.visible = true; }
    if (glowMat && glowMat.uniforms.uGain) glowMat.uniforms.uGain.value = glowGain;
    if (lampMat) lampMat.color.copy(lampCol);
    if (jump) { for (const k of order) H.setK(k, 1); H.flush(sets); }
  }
  function update(dt, T) {
    findLamps();
    for (let i = timed.length - 1; i >= 0; i--) if (T >= timed[i][0]) { const fn = timed[i][1]; timed.splice(i, 1); fn(); }
    const level = H.conductor ? H.conductor.level() : 1;
    if (H.conductor && H.conductor.stage === 4 && H.conductor.offAt !== Infinity && !dark) blackout();
    if (!dark) {
      for (const k of order) {
        if (k.failAt !== Infinity) H.setK(k, H.failCurve(T - k.failAt));
        else if (k.backAt !== Infinity) H.setK(k, clamp01((T - k.backAt) / 0.12));
      }
      for (const l of lamps) {
        if (l.sputter === undefined) continue;
        const c = H.failCurve((T - l.sputter) * 0.7);
        lampOff(l, c > 0.5);
        if (c === 0) l.sputter = undefined;
      }
    }
    H.flush(sets);
    // everything still lit follows the mains: the whole outpost is on one supply
    const m = dark ? 1 : 0.3 + 0.7 * level;
    nightLights(level);
    if (glowMat && glowMat.uniforms.uGain) glowMat.uniforms.uGain.value = glowGain * m;
    if (lampMat) lampMat.color.copy(lampCol).multiplyScalar(m);
  }
  // By night (daynight.js) the lamps also have real lights, halos on their heads and pools on the
  // sand, and the tube a light of its own on the shelf: each goes with its lamp, and the tube's
  // with the mains. daynight.js sets them earlier in the same frame (extras run in order).
  let night = null;
  function nightLights(level) {
    const g = scene.getObjectByName('daynight');
    if (!g || !lamps.length) return;
    if (!night || night.count !== g.children.length) {   // (daynight makes its lights only when dusk comes)
      night = [];
      night.count = g.children.length;
      const flat = (p) => new THREE.Vector2(p.x, p.z);
      const owner = (p, reach) => {
        let best = null, bd = reach;
        for (const l of lamps) { const d = flat(l.root.position).distanceTo(flat(p)); if (d < bd) { bd = d; best = l; } }
        return best;
      };
      for (const o of g.children) {
        if (o.name === 'daynight-halo') night.push({ o, lamp: owner(o.position, 3) });
        if (o.name === 'daynight-pool' && o.geometry.boundingSphere) night.push({ o, lamp: owner(o.geometry.boundingSphere.center, 8) });
        if (o.name === 'daynight-forecourt-lamp' || o.name === 'daynight-bus-lamp') night.push({ o, lamp: owner(o.position, 4), light: true });
        if (o.name === 'daynight-tube') night.push({ o, tube: true, light: true });
      }
    }
    for (const n of night) {
      const on = n.tube ? !dark : !(dark || (n.lamp && n.lamp.off));
      if (n.light) n.o.intensity *= on ? (n.tube ? level : 0.3 + 0.7 * level) : 0;
      else n.o.visible = on;
    }
  }

  return { init, stage: stageTo, update, reset: (jump) => { reset(true, 0); if (night) night.forEach((n) => { if (!n.light) n.o.visible = true; }); }, dispose() { darkGlass.dispose(); } };
}

// ---------------------------------------------------------------------------------------------
// b. Orderly evacuation
const FOOT = { pylon: 9, mast: 7, magdalen: 9, tom: 22 };
function evacuation(ctx, env, H) {
  const { scene, heightAt } = env;
  let L = null, solid = null, saved = null, idx = null, piece = null, pivot = new THREE.Vector3(), height = 60;
  let winSets = [], mine = [], sprites = [], axis = new THREE.Vector3(), sign = 1;
  let stage = 0;
  // the pose of the tower: lean (degrees) and sink (metres), each eased from a start to a goal
  const pose = { lean: 0, sink: 0 };
  let tween = null;   // { from, to, at, dur, ease }
  const puffs = [];
  let tex = null, group = null;
  let emit = [];      // [from, to, rate, size, speed] emitters in scene time

  function choose() {
    const eye = ctx.dock && ctx.dock.getPose ? ctx.dock.getPose().position : ctx.camera.position;
    const pref = { pylon: 0, mast: 1, magdalen: 2, tom: 3 };
    const cands = LANDMARKS.filter((l) => l.kind in FOOT).map((l) => {
      const g = heightAt(l.x, l.z);
      const top = new THREE.Vector3(l.x, g + (l.kind === 'mast' ? 110 : l.kind === 'pylon' ? (l.h || 70) - 8 : 40), l.z);
      const mid = new THREE.Vector3(l.x, g + 20, l.z);
      const seen = (H.inView(top) ? 1 : 0) + (H.inView(mid) ? 1 : 0);
      return { l, seen, d: Math.hypot(l.x - eye.x, l.z - eye.z) };
    }).sort((a, b) => (b.seen - a.seen) || (pref[a.l.kind] - pref[b.l.kind]) || (a.d - b.d));
    return cands[0] ? cands[0].l : null;
  }

  function init() {
    solid = scene.getObjectByName('oxford-concrete');
    L = choose();
    if (!solid || !L) return;
    const eye = ctx.dock && ctx.dock.getPose ? ctx.dock.getPose().position : ctx.camera.position;
    // lift the tower out of the merged skyline into a mesh of its own, same material, so it can move
    const pos = solid.geometry.attributes.position, nor = solid.geometry.attributes.normal;
    const R = FOOT[L.kind] * (L.s || 1);
    const tris = [];
    for (let i = 0; i + 2 < pos.count; i += 3) {
      let ok = true;
      for (let j = 0; j < 3 && ok; j++) ok = Math.hypot(pos.getX(i + j) - L.x, pos.getZ(i + j) - L.z) < R;
      if (ok) tris.push(i);
    }
    if (!tris.length) { L = null; return; }
    pivot.set(L.x, heightAt(L.x, L.z), L.z);
    const P = new Float32Array(tris.length * 9), N = new Float32Array(tris.length * 9);
    saved = new Float32Array(tris.length * 9);
    let top = -Infinity;
    tris.forEach((i, t) => {
      for (let j = 0; j < 3; j++) {
        const o = t * 9 + j * 3;
        saved[o] = pos.getX(i + j); saved[o + 1] = pos.getY(i + j); saved[o + 2] = pos.getZ(i + j);
        P[o] = saved[o] - pivot.x; P[o + 1] = saved[o + 1] - pivot.y; P[o + 2] = saved[o + 2] - pivot.z;
        N[o] = nor.getX(i + j); N[o + 1] = nor.getY(i + j); N[o + 2] = nor.getZ(i + j);
        top = Math.max(top, saved[o + 1]);
      }
    });
    idx = tris;
    height = top - pivot.y;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    geo.computeBoundingSphere();
    piece = new THREE.Mesh(geo, solid.material);
    piece.name = 'finale-tower';
    piece.position.copy(pivot);
    piece.visible = false;
    solid.parent.add(piece);
    // it leans away from the axis, so it never falls across the Camera
    axis.set(L.x - eye.x, 0, L.z - eye.z).normalize();
    sign = L.x < eye.x ? -1 : 1;
    winSets = H.windows(['oxford-windows']);
    mine = winSets.flatMap((s) => s.clusters).filter((k) => Math.hypot(k.centre.x - L.x, k.centre.z - L.z) < R + 2);
    if (L.kind === 'mast') sprites = H.beaconSprites();
    // the dust
    tex = H.softTexture();
    group = new THREE.Group(); group.name = 'finale-dust';
    scene.add(group);
  }

  function lift(on) {
    // swap the tower between the skyline (still) and its own mesh (moving)
    if (!piece || piece.visible === on) return;
    const pos = solid.geometry.attributes.position;
    idx.forEach((i, t) => {
      for (let j = 0; j < 3; j++) {
        const o = t * 9 + j * 3;
        if (on) pos.setXYZ(i + j, pivot.x, pivot.y - 50, pivot.z);
        else pos.setXYZ(i + j, saved[o], saved[o + 1], saved[o + 2]);
      }
    });
    pos.needsUpdate = true;
    piece.visible = on;
  }
  function windowsDark(on) {
    for (const k of mine) H.setK(k, on ? 0 : 1);
    H.flush(winSets);
    sprites.forEach((sp) => { sp.visible = !on; });
  }

  // ---- the dust: soft sprites that rise, spread and drift with the wind, hazed like the city ----
  const DUST = new THREE.Color(0x8a5a3c);   // ochre-brown: darker than the sky it rises into
  function puff(T, big) {
    let p = puffs.find((q) => !q.live);
    if (!p) {
      if (puffs.length > 90) return;
      const mat = new THREE.SpriteMaterial({ map: tex, color: DUST, transparent: true, depthWrite: false, opacity: 0, fog: false });
      p = { s: new THREE.Sprite(mat), live: false };
      group.add(p.s); puffs.push(p);
    }
    const r = FOOT[L.kind] * (L.s || 1) * 0.8;
    p.live = true; p.born = T; p.life = big ? 34 + Math.random() * 14 : 26 + Math.random() * 12;
    p.p0 = new THREE.Vector3(pivot.x + (Math.random() - 0.5) * r * 2, pivot.y + Math.random() * 6, pivot.z + (Math.random() - 0.5) * r * 2 - 6);
    p.rise = (big ? 4 : 2.4) * (0.6 + Math.random() * 0.8);
    p.size0 = big ? 22 : 12; p.size1 = (big ? 120 : 60) * (0.7 + Math.random() * 0.6);
    p.peak = (big ? 0.92 : 0.7) * (0.7 + Math.random() * 0.3);
    p.spin = (Math.random() - 0.5) * 0.2;
    p.s.visible = true;
  }
  function stepDust(T, dt) {
    for (const [from, to, rate, big] of emit) {
      if (T < from || T > to) continue;
      const n = rate * dt + Math.random() * 1e-9;
      for (let i = 0; i < Math.floor(n) + (Math.random() < n % 1 ? 1 : 0); i++) puff(T, big);
    }
    emit = emit.filter((e) => T <= e[1]);
    for (const p of puffs) {
      if (!p.live) continue;
      const u = (T - p.born) / p.life;
      if (u >= 1) { p.live = false; p.s.visible = false; continue; }
      const age = T - p.born;
      p.s.position.set(p.p0.x + 2.2 * age, p.p0.y + p.rise * age * (1 - 0.45 * u) * 2, p.p0.z);
      const size = p.size0 + (p.size1 - p.size0) * Math.sqrt(u);
      p.s.scale.set(size, size * 0.9, 1);
      p.s.material.opacity = p.peak * smooth(age / 1.5) * (1 - smooth((u - 0.45) / 0.55)) * fade;
      p.s.material.rotation += p.spin * dt;
    }
  }
  let fade = 1;

  function goTo(lean, sink, dur, ease, T) { tween = { from: { ...pose }, to: { lean, sink }, at: T, dur, ease }; }

  function stageTo(s, jump, T) {
    if (!L) return;
    if (s === 0) { reset(jump, T); return; }
    if (s <= stage) return;
    for (let k = stage + 1; k <= s; k++) step(k, jump || k < s, T);
    stage = s;
  }
  function step(s, jump, Tnow) {
    const T = jump ? Tnow - 16 : Tnow;   // a jump starts the dust sixteen seconds ago, then runs it on
    const delay = Math.min(1.2, Math.hypot(L.x, L.z) / 500);   // sound is slow and dull here
    fade = 1;
    if (s === 1) {
      emit.push([T, T + 14, 1.4, false], [T + 14, T + 600, 0.12, false]);
      if (!jump) H.sound('whump', { gain: 0.8, delay });
    }
    if (s === 2) {
      windowsDark(true);
      emit.push([T, T + 4, 1.0, false]);
    }
    if (s === 3) {
      lift(true);
      goTo(3.5, 1.2, jump ? 0 : 5.5, smooth, Tnow);
      emit.push([T, T + 3, 2.2, false]);
      if (!jump) H.sound('groan', { gain: 0.9, delay });
    }
    if (s === 4) {
      lift(true);
      goTo(13, height + 8, jump ? 0 : 8, easeIn, Tnow);
      emit.push([T + 2.5, T + 11, 4.5, true], [T + 11, T + 900, 0.35, false]);
      if (!jump) H.sound('rumble', { gain: 1, delay: delay + 0.6, dur: 7.5 });
    }
    if (jump) { for (let i = 0; i < 64; i++) { stepDust(T + i * 0.25, 0.25); } }
  }
  function reset(jump, T) {
    if (!L) return;
    stage = 0;
    emit = [];
    if (jump) {
      tween = null; pose.lean = 0; pose.sink = 0; place(); lift(false); windowsDark(false);
      puffs.forEach((p) => { p.live = false; p.s.visible = false; });
      return;
    }
    // the Bureau puts it back up: out of the sand, straightened, lights on
    if (piece && piece.visible) goTo(0, 0, 4.5, smooth, T);
    tween && (tween.onDone = () => { lift(false); windowsDark(false); });
    if (!piece || !piece.visible) windowsDark(false);
    fadeFrom = T;
  }
  let fadeFrom = Infinity;
  function place() {
    if (!piece) return;
    piece.quaternion.setFromAxisAngle(axis, sign * pose.lean * D2R);
    piece.position.set(pivot.x, pivot.y - pose.sink, pivot.z);
    // a tremor while it goes
    if (tween && tween.to.sink > 20 && pose.sink > 0.5) piece.position.x += Math.sin(performance.now() * 0.05) * 0.15;
  }
  function update(dt, T) {
    if (!L) return;
    if (tween) {
      const u = tween.dur ? (T - tween.at) / tween.dur : 1;
      const k = tween.ease(u);
      pose.lean = tween.from.lean + (tween.to.lean - tween.from.lean) * k;
      pose.sink = tween.from.sink + (tween.to.sink - tween.from.sink) * k;
      if (u >= 1) { const done = tween.onDone; tween = null; if (done) done(); }
      place();
    }
    if (fadeFrom !== Infinity) { fade = 1 - clamp01((T - fadeFrom) / 4); if (fade <= 0) { fadeFrom = Infinity; puffs.forEach((p) => { p.live = false; p.s.visible = false; }); fade = 1; } }
    stepDust(T, dt);
  }
  return {
    init, stage: stageTo, update,
    reset: () => { if (L) { pose.lean = 0; pose.sink = 0; tween = null; place(); lift(false); windowsDark(false); } },
    dispose() { if (piece) { piece.parent.remove(piece); piece.geometry.dispose(); } if (group) { scene.remove(group); puffs.forEach((p) => p.s.material.dispose()); } if (tex) tex.dispose(); },
  };
}

// ---------------------------------------------------------------------------------------------
// c. It has noticed you. Flies the shoggoth through ctx.finalePilot (see skylife.js).
function noticed(ctx, env, H) {
  const maskYaw = Math.atan2(MASK_DIR.x, MASK_DIR.z);
  const maskElev = Math.asin(MASK_DIR.y);
  const UP = new THREE.Vector3(0, 1, 0);
  let stage = 0, flying = false, home = null, from = null, to = null, flightAt = 0, flightDur = 1, releaseAfter = false;
  let T = 0, calls = [], callN = 0;
  const pose = { dir: new THREE.Vector3(), d: 2000, k: 42, look: 0 };   // look: 0 at the visitor, 1 at the screen
  const eye = new THREE.Vector3(), q = new THREE.Quaternion(), fwd = new THREE.Vector3(), tmp = new THREE.Vector3(), tgt = new THREE.Vector3();
  const v = new THREE.Vector3();

  function dock() {
    const p = ctx.dock && ctx.dock.getPose ? ctx.dock.getPose() : null;
    eye.copy(p && p.position ? p.position : ctx.camera.position);
    q.copy(p && p.quaternion ? p.quaternion : ctx.camera.quaternion);
    fwd.set(0, 0, -1).applyQuaternion(q);
  }
  // A direction from the eye through a point of the picture (NDC) as the dock camera sees it.
  function through(nx, ny) {
    const cam = ctx.camera;
    const th = Math.tan(cam.fov * D2R / 2);
    return v.set(nx * th * cam.aspect, ny * th, -1).normalize().applyQuaternion(q).clone();
  }
  // Where it waits at each stage: in the free part of the sky, nearer each time.
  function station(s) {
    const f = H.freeRegion();
    if (s === 4) return closeIn(f);
    const D = [0, 1250, 620, 250][s], K = [0, 34, 25, 16][s];
    const nx = f.x + f.w * [0, -0.05, 0.08, 0.02][s], ny = f.side === 'left' ? [0, 0.62, 0.55, 0.42][s] : f.y + f.h * 0.1;
    return { dir: through(nx, ny), d: D, k: K, look: 0 };
  }
  // The last pose: its face just inside the free corner of the picture, leaning in from beyond
  // the frame, turned to the screen as if reading it over the visitor's shoulder.
  function closeIn(f) {
    const k = 1.1;
    const nx = f.side === 'left' ? -1 + f.w * 0.38 : -0.55, ny = f.side === 'left' ? 0.56 : f.y + f.h * 0.05;
    const M = tmp.copy(eye).addScaledVector(through(nx, ny), 2.35);
    const screen = tgt.copy(eye).addScaledVector(fwd, 1.3);
    const u = screen.clone().sub(M).normalize();
    const C = M.clone().addScaledVector(u, -1.55 * k);
    const off = C.sub(eye);
    return { dir: off.clone().normalize(), d: off.length(), k, look: 1 };
  }

  let want = null;   // { next, dur, release } a flight asked for by a stage, started by the pilot
  function takeOver(shog) {
    if (home) return;
    const g = shog.group;
    const off = g.position.clone().sub(eye);
    home = { dir: off.clone().normalize(), d: off.length(), k: g.scale.x, look: 0 };
    Object.assign(pose, { dir: home.dir.clone(), d: home.d, k: home.k, look: 0 });
  }
  function fly(next, dur) {
    from = { dir: pose.dir.clone(), d: pose.d, k: pose.k, look: pose.look };
    to = next; flightAt = T; flightDur = dur; flying = true;
  }

  ctx.finalePilot = (shog, skyEye, dt) => {
    if (!stage && !home && !want) return false;
    dock();
    takeOver(shog);
    if (want) { releaseAfter = !!want.release; fly(want.next, want.dur); want = null; }
    const g = shog.group;
    if (flying) {
      const u = clamp01((T - flightAt) / flightDur), e = smooth(u);
      pose.dir.copy(from.dir).lerp(to.dir, e).normalize();
      // a little arc: it rises as it comes, and settles
      pose.dir.y += Math.sin(Math.PI * e) * 0.04 * (to.look ? 0 : 1);
      pose.dir.normalize();
      pose.d = Math.exp(Math.log(from.d) + (Math.log(to.d) - Math.log(from.d)) * e);
      pose.k = Math.exp(Math.log(from.k) + (Math.log(to.k) - Math.log(from.k)) * e);
      pose.look = from.look + (to.look - from.look) * smooth((u - 0.5) / 0.5);
      if (u >= 1) {
        flying = false;
        if (releaseAfter && !stage) { releaseAfter = false; home = null; g.position.copy(eye).addScaledVector(pose.dir, pose.d); g.scale.setScalar(pose.k); return false; }
      }
    }
    const pos = tmp.copy(eye).addScaledVector(pose.dir, pose.d);
    // it breathes where it hangs
    const bob = pose.k * 0.05;
    pos.y += Math.sin(T * 0.6) * bob; pos.x += Math.sin(T * 0.37) * bob * 0.6;
    g.position.copy(pos);
    g.scale.setScalar(pose.k);
    g.visible = true;
    // its mask turned to the visitor, then, close in, to the screen
    const screen = tgt.copy(eye).addScaledVector(fwd, 1.3);
    const lookAt = v.copy(eye).lerp(screen, pose.look).sub(pos);
    const yaw = Math.atan2(lookAt.x, lookAt.z) - maskYaw + 0.08 * Math.sin(T * 0.21);
    g.quaternion.setFromEuler(new THREE.Euler(0.02 * Math.sin(T * 0.13), yaw, 0.03 * Math.sin(T * 0.17), 'YXZ'));
    // tip it so the mask points down at what it is reading
    const tilt = Math.asin(clamp01(Math.abs(lookAt.y / lookAt.length()))) * Math.sign(lookAt.y);
    const hd = new THREE.Vector3(lookAt.x, 0, lookAt.z).normalize();
    const ax = hd.clone().cross(UP).normalize();
    if (ax.lengthSq() > 0.5) g.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(ax, (tilt - maskElev) * pose.look));
    const cd = pos.distanceTo(eye);
    const haze = Math.min(0.9, 1 - Math.exp(-cd * 0.00017));
    shog.update(T, ctx.camera, haze, null);
    // its depth: written over its own true distance, so it sorts against the buildings and the
    // terminal as what it now is, something near (skylife puts it beyond the skyline)
    const cam = ctx.camera, nr = cam.near, fr = cam.far, at = (z) => (fr / (fr - nr)) * (1 - nr / Math.max(nr * 1.01, z));
    shog.uniforms.uDepth.value.set(cd, pose.k * 3, at(cd - pose.k * 3), at(cd + pose.k * 3));
    return true;
  };

  function call(at, gain) { calls.push([at, gain]); }
  function stageTo(s, jump, now) {
    T = now;
    dock();
    if (s === 0) {
      calls = [];
      if (stage && home) want = { next: home, dur: jump ? 0.001 : 9, release: true };
      stage = 0;
      return;
    }
    if (s <= stage) return;
    stage = s;
    const next = station(s);
    want = { next, dur: jump ? 0.001 : [0, 14, 12, 10, 7][s] };
    if (jump) return;
    if (s === 1) call(T + 3, 0.1);
    if (s === 2) call(T + 5, 0.15);
    if (s === 3) call(T + 6, 0.22);
    if (s === 4) call(T + 6.5, 0.26);
  }
  function update(dt, now) {
    T = now;
    for (let i = calls.length - 1; i >= 0; i--) {
      if (T < calls[i][0]) continue;
      callN++;
      ctx.events.emit('audio:cue', { name: callN % 2 ? 'skylife_shoggoth_call' : 'skylife_shoggoth_call2', volume: calls[i][1] });
      calls.splice(i, 1);
    }
  }
  return {
    init() {}, stage: stageTo, update,
    reset() { stage = 0; home = null; flying = false; },
    dispose() { delete ctx.finalePilot; },
  };
}

// ---------------------------------------------------------------------------------------------
// d. The counter resets. The board is the dressing's props/counter_board (64 m down the avenue,
// left of it). Its five digits are baked into the model: they are hidden and replaced, on the
// same cards, by split flaps of our own that can turn. Beacons are added on its crown and on roofs.
function counter(ctx, env, H) {
  const { scene, atmo, rig } = env;
  let board = null, flaps = [], comma = null, hidden = [], moved = null;
  let beacons = [], stage = 0, T = 0, sky = 0, skyGoal = 0, skyFrom = 0, skyAt = 0, spinning = true;
  let bursts = [];    // [at] when a digit next whirrs a little (stages 2, 3)
  let tex = null, glyphs = null;
  const START = [1, 4, 2, 1, 3];

  // the flap faces: 0..9 and a blank, as an atlas (cream on the flap's dark rubber)
  function atlas() {
    const W = 64, Hh = 96, cv = document.createElement('canvas');
    cv.width = W * 11; cv.height = Hh;
    const g = cv.getContext('2d');
    for (let i = 0; i < 11; i++) {
      const x = i * W;
      g.fillStyle = '#211812'; g.fillRect(x, 0, W, Hh);
      g.fillStyle = '#2c2119'; g.fillRect(x + 2, 2, W - 4, Hh - 4);
      if (i < 10) {
        g.fillStyle = '#efe2c6';
        g.font = '400 54px "Michroma", "Eurostile", "Arial Narrow", sans-serif';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(String(i), x + W / 2, Hh / 2 + 3);
      }
      g.fillStyle = 'rgba(0,0,0,0.75)'; g.fillRect(x, Hh / 2 - 1, W, 2);   // the split
    }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  }
  function half(card, top) {
    const m = new THREE.MeshStandardMaterial({ map: glyphs.clone(), roughness: 0.6, metalness: 0 });
    m.map.repeat.set(1 / 11, 0.5);
    m.map.needsUpdate = true;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(card.w, card.h / 2), m);
    mesh.userData.top = top;
    return mesh;
  }
  function show(mesh, glyph) { mesh.material.map.offset.set(glyph / 11, mesh.userData.top ? 0.5 : 0); }

  function findBoard() {
    const g = env.dressing && env.dressing.group;
    if (!g) return false;
    const root = g.children.find((o) => o.name === 'dressing:counter_board');
    if (!root) return false;
    board = root;
    // From the desk the board stands 64 m off, a speck. For this ending it is set up nearer,
    // on the sand in the part of the picture the chat leaves free, facing the visitor.
    moved = { p: root.position.clone(), r: root.rotation.clone(), s: root.scale.clone() };
    {
      const f = H.freeRegion(), eye = H.eye().pos;
      const d = H.ray(f.side === 'left' ? f.x : -0.62, 0).setY(0).normalize();
      const dist = f.side === 'left' ? 19 : 26;
      root.scale.multiplyScalar(1.5);   // and full civic size: the header must be read from the desk
      const x = eye.x + d.x * dist, z = eye.z + d.z * dist;
      root.position.set(x, env.heightAt(x, z) - 0.04, z);
      root.rotation.y = Math.atan2(eye.x - x, eye.z - z);
    }
    if (env.rig && env.rig.key && env.rig.key.shadow) env.rig.key.shadow.needsUpdate = true;
    root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const boxOf = (n) => { n.geometry.computeBoundingBox(); return n.geometry.boundingBox.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, n.matrixWorld)); };
    const digits = [];
    let flapBox = null;
    root.traverse((n) => {
      if (!n.isMesh) return;
      if (/^digit_\d/.test(n.name)) digits.push({ n, box: boxOf(n) });
      if (n.name === 'digit_comma') comma = n;
      if (n.name === 'flaps') flapBox = boxOf(n);
    });
    if (digits.length !== 5 || !flapBox) { board = null; return false; }
    digits.sort((a, b) => a.box.min.x - b.box.min.x);
    const xs = digits.map((d) => (d.box.min.x + d.box.max.x) / 2);
    let pitch = Infinity;
    for (let i = 1; i < xs.length; i++) pitch = Math.min(pitch, xs[i] - xs[i - 1]);
    tex = glyphs = atlas();
    const card = { w: pitch * 0.9, h: flapBox.max.y - flapBox.min.y };
    const cy = (flapBox.min.y + flapBox.max.y) / 2, z = Math.max(flapBox.max.z, digits[0].box.max.z) + 0.004;
    digits.forEach((d, i) => {
      d.n.visible = false; hidden.push(d.n);
      const unit = new THREE.Group();
      unit.position.set(xs[i], cy, z);
      const top = half(card, true), bottom = half(card, false);
      top.position.y = card.h / 4; bottom.position.y = -card.h / 4;
      const leaf = new THREE.Group();
      const front = half(card, true), back = half(card, false);
      front.position.y = card.h / 4;
      back.rotation.x = Math.PI; back.position.y = card.h / 4; back.position.z = -0.0005;
      leaf.add(front, back); leaf.position.z = 0.0015; leaf.visible = false;
      unit.add(top, bottom, leaf);
      root.add(unit);
      const f = { unit, top, bottom, leaf, front, back, value: START[i], goal: START[i], flipAt: -1, from: 0 };
      show(top, f.value); show(bottom, f.value);
      flaps.push(f);
    });
    // beacons: two on the board's crown, then the roofs of the town
    const crown = new THREE.Box3().setFromObject(root).max.y;
    const w = card.w * 5;
    const local = (x) => root.localToWorld(new THREE.Vector3(x, 0, -0.04)).setY(crown + 0.09);
    beacons.push(beacon(local(-w * 0.3), 0.55), beacon(local(w * 0.3), 0.55));
    const roofs = [['slab', 22], ['tom', 46], ['magdalen', 58], ['cupola', 15], ['pylon', 19]];
    for (const [kind, h] of roofs) {
      for (const l of LANDMARKS.filter((q) => q.kind === kind)) {
        const y = env.heightAt(l.x, l.z) + (h - 3) * (l.s || 1);
        beacons.push(beacon(new THREE.Vector3(l.x, y, l.z), 7 * (l.d / 600)));
      }
    }
    return true;
  }

  const DOME = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff7a2a).multiplyScalar(1.6), toneMapped: false });
  const DOME_OFF = new THREE.MeshStandardMaterial({ color: 0x8a3a16, roughness: 0.35 });
  let flareTex = null;
  function beacon(p, size) {
    flareTex = flareTex || H.softTexture();
    const g = new THREE.Group();
    g.position.copy(p);
    const near = size < 2;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(near ? 0.07 : size * 0.12, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), DOME_OFF);
    const flare = new THREE.Sprite(new THREE.SpriteMaterial({ map: flareTex, color: new THREE.Color(0xff8a30).multiplyScalar(2.4), blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false, opacity: 0 }));
    flare.scale.setScalar(near ? size : size * 1.6);
    flare.position.y = near ? 0.05 : size * 0.06;
    g.add(dome, flare);
    g.visible = false;
    scene.add(g);
    return { g, dome, flare, on: false, phase: Math.random() * Math.PI * 2, rate: 2 * Math.PI * (0.75 + Math.random() * 0.2), near };
  }
  function light(b, on) { b.on = on; b.g.visible = on; b.dome.material = on ? DOME : DOME_OFF; }

  // one flap falls: the top half of the old card drops over the bottom half, showing the next
  function flipOnce(f) {
    const next = (f.value + 1) % 11;
    show(f.top, next); show(f.front, f.value); show(f.back, next);
    f.leaf.visible = true; f.leaf.rotation.x = 0; f.flipAt = T; f.next = next;
    H.sound('flap', { gain: f === flaps[4] ? 0.8 : 0.7, delay: 0.18 });
  }
  const FLIP = 0.085;
  function stepFlaps() {
    for (const f of flaps) {
      if (f.flipAt >= 0) {
        const u = (T - f.flipAt) / FLIP;
        f.leaf.rotation.x = Math.PI * Math.min(1, u * u);
        if (u >= 1) { f.value = f.next; show(f.bottom, f.value); f.leaf.visible = false; f.flipAt = -1; }
        continue;
      }
      if (f.value !== f.goal) flipOnce(f);
    }
  }
  function setAll(values, jump) {
    flaps.forEach((f, i) => {
      f.goal = values[i];
      if (jump) { f.value = f.goal; f.flipAt = -1; f.leaf.visible = false; show(f.top, f.value); show(f.bottom, f.value); }
    });
  }

  // the sky: dimmer, oranger, the sun dulled (values are display sRGB, as in sky.js)
  const SKY = { uHorizon: 0xb8662e, uHorizonAnti: 0x8a3f22, uSunGlow: 0xd88a48, uMid: 0x9a5a34, uUpper: 0x5a3a28, uZenith: 0x2e2018, uHazeCol: 0xa8622f };
  const skySaved = {};
  let lightSaved = null;
  function srgbVec(hex) { return new THREE.Vector3(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255); }
  function applySky(k) {
    for (const [name, hex] of Object.entries(SKY)) {
      const u = atmo[name];
      if (!u) continue;
      if (!skySaved[name]) skySaved[name] = u.value.clone();
      u.value.copy(skySaved[name]).lerp(srgbVec(hex), k);
    }
    if (!lightSaved && rig) lightSaved = { key: rig.key.intensity, fill: rig.fill.intensity, env: scene.environmentIntensity };
    if (lightSaved) {
      rig.key.intensity = lightSaved.key * (1 - 0.55 * k);
      rig.fill.intensity = lightSaved.fill * (1 - 0.5 * k);
      scene.environmentIntensity = lightSaved.env * (1 - 0.45 * k);
      atmo.uSunDim.value = 1 - 0.6 * k;   // the sun a dull disc in the dust
    }
    if (k === 0) { for (const n of Object.keys(skySaved)) delete skySaved[n]; lightSaved = null; }
  }

  let pending = null;
  function stageTo(s, jump, now) {
    T = now;
    if (!board) { pending = s; return; }
    if (s === 0) { reset(jump); return; }
    if (s <= stage) return;
    const from = stage;
    stage = s;
    const later = (dt) => (jump ? T : T + dt);
    // stage 1: one beacon on the crown starts turning, and nothing else
    if (s >= 1 && from < 1) { light(beacons[0], true); if (!jump) H.sound('relay', { gain: 0.5, delay: 0.2 }); }
    if (s >= 2 && from < 2) {
      light(beacons[1], true);
      beacons.slice(2).filter((b, i) => i % 3 === 0).forEach((b) => light(b, true));
      bursts = [later(0.4)];
    }
    if (s >= 3 && from < 3) {
      beacons.slice(2).filter((b, i) => i % 3 !== 2).forEach((b) => light(b, true));
      bursts = [later(0.3)];
    }
    if (s >= 4) {
      beacons.forEach((b) => light(b, true));
      bursts = [];
      // the run down: every card turns until it shows its last face, then the sky goes
      setAll([10, 10, 10, 10, 0], jump);
      if (comma) comma.visible = false;
      skyFrom = sky; skyGoal = 1; skyAt = jump ? T - 99 : T + 2.2;
      if (jump) spinning = false; else stopSpinAt = T + 2.2;
    }
  }
  let stopSpinAt = Infinity;
  function reset(jump) {
    stage = 0; bursts = []; stopSpinAt = Infinity; spinning = true;
    beacons.forEach((b) => light(b, false));
    setAll(START, jump);
    if (comma) comma.visible = true;
    skyFrom = sky; skyGoal = 0; skyAt = jump ? T - 99 : T;
    if (jump) { sky = 0; applySky(0); }
  }
  function update(dt, now) {
    T = now;
    if (!board) {
      if (!findBoard()) return;
      if (pending) { const s = pending; pending = null; stageTo(s, true, now); }
    }
    // stages 2 and 3: now and then a digit whirrs a few places and stops, the last ones most
    if (bursts.length && T >= bursts[0]) {
      const busy = stage >= 3;
      const pick = flaps[Math.random() < 0.6 ? 4 : Math.random() < 0.6 ? 3 : Math.floor(Math.random() * 3)];
      pick.goal = (pick.value + 1 + Math.floor(Math.random() * (busy ? 7 : 3))) % 10;
      if (busy && Math.random() < 0.5) { const o = flaps[3]; o.goal = (o.value + 1 + Math.floor(Math.random() * 4)) % 10; }
      bursts = [T + (busy ? 1.6 + Math.random() * 2.4 : 3.5 + Math.random() * 4)];
    }
    stepFlaps();
    if (T >= stopSpinAt && flaps.every((f) => f.value === f.goal)) { spinning = false; stopSpinAt = Infinity; }
    for (const b of beacons) {
      if (!b.on) continue;
      // a turning reflector: a flash each time it faces this way; at the end it stops, still lit
      if (spinning) b.phase += b.rate * dt;
      const c = Math.cos(b.phase);
      b.flare.material.opacity = spinning ? 0.12 + 0.88 * Math.pow(Math.max(0, c), 6) : 0.4;
    }
    if (skyAt !== Infinity && T >= skyAt) {
      const k = smooth((T - skyAt) / (skyGoal ? 8 : 3));
      sky = skyFrom + (skyGoal - skyFrom) * k;
      applySky(sky);
      if (k >= 1) skyAt = Infinity;
    }
  }
  return {
    init() { findBoard(); }, stage: stageTo, update,
    reset() {
      if (sky) applySky(0);
      hidden.forEach((n) => { n.visible = true; });
      if (board && moved) { board.position.copy(moved.p); board.rotation.copy(moved.r); board.scale.copy(moved.s); }
      flaps.forEach((f) => f.unit.parent && f.unit.parent.remove(f.unit));
      beacons.forEach((b) => scene.remove(b.g));
      if (comma) comma.visible = true;
    },
    dispose() { if (tex) tex.dispose(); if (flareTex) flareTex.dispose(); },
  };
}
