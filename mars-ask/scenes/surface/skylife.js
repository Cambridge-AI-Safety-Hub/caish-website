// Things in the sky over the plain. Owner: SKYLIFE. Contract: surface/extras.js.
//
// Two living things, neither of which anybody on the ground has filed a report about:
//   the shoggoth        (skylife/shoggoth.js) a vast, soft, many-eyed animal of the upper air
//                       in a small yellow smiley mask. It grazes back and forth across the far
//                       sky, two kilometres out and four hundred metres up, slowing as it
//                       passes over the Camera. A low, contented call now and then.
//   the demonstration   (skylife/drones.js) four small autonomous drones holding up a bedsheet
//                       that says "No laws 4 LAWS!!". They buzz past lower and nearer, at
//                       irregular intervals, either way.
// Nothing is built until the film's last shot (or the idle scene), and nothing is fetched: the
// creatures are made in code and the sounds are the page's own (audio:loop / audio:cue).
// Both roots carry userData.poi for the look-around.
//
// PACING (skylife/pacing.js, ?life=story, the default): neither is there when the visitor
// arrives. The creature waits out in the haze beyond the left end of its beat and the drones
// are not flying; each comes on as a reward for questions asked, and so does the courier's run
// across the plain (dressing.js loads it; under story pacing this module drives it). ?life=all
// is the old behaviour: everything from arrival. ?asked=N pretends N answers for captures.
// The shoggoth's hand-over to the ending (?finale=c): ctx.finalePilot is asked first every
// frame and, from the ending's first stage, flies it from wherever it waits; the pacing plan
// then leaves the creature to the ending altogether.
//
// For testing, ?sky= brings one on at once, mid-pass and in view:
//   ?sky=shoggoth      the shoggoth entering the sky left of the panel
//   ?sky=drones        the drones passing near (about 100 m), left of the panel
//   ?sky=drones-far    the drones passing far (about 300 m), for binoculars
//   ?sky=both          the two together
//
// ?shog= chooses the shoggoth (all fly the same beat, call the same calls and obey the finale):
//   ?shog=a            the coded one, in its smiley mask (skylife/shoggoth.js; the default)
//   ?shog=b            the filing-cabinet hermit       (skylife/meshcreature.js, a model)
//   ?shog=c            the Bureau dirigible: it flies nose first, turning round out in the haze

import * as THREE from 'three';
import { createShoggoth, MASK_DIR } from './skylife/shoggoth.js';
import { createDemonstration } from './skylife/drones.js';
import { createMeshCreature, kindFor, preloadCreature } from './skylife/meshcreature.js';
import { createPacing, LIFE, SPEED } from './skylife/pacing.js';
import { AIR } from './atmosphere.js';

const D2R = Math.PI / 180;
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// The shoggoth's beat: bearings in degrees left of the axis, as seen from the terminal. At the
// laptop dock the sky shows from about +8 to -5 (left of the panel) and -39 to -44 (right).
const SHOG = {
  left: 26, right: -62,       // where it turns, out of sight and deep in the haze
  slow: [-6, 10],             // over the Camera it slows to a graze
  fast: 0.95, graze: 0.42,    // degrees a second
  rest: [14, 30],             // seconds it idles at each end before turning back
  dist: 2050, elev: 10.2, scale: 42,
};
const SHOG_PARK = { bearing: 4.6, elev: 10.4, t: 14 };          // with reduced motion
const DRONE_PARK = { bearing: -41.5, elev: 8.6, D: 210, t: 2 };
const SHOG_WAIT = 34;         // where the creature waits, unseen, until its first drift (bearing)
// The courier's run (the numbers of dressing.js's RUN): far behind the terminal, left to right.
const COURIER = { z: -95, from: -70, to: 80, seconds: 26 };
const SHELL = 0.18;           // the terminal's shell round the glass, as a share of its width (finale.js)

export function create(ctx, env) {
  const { scene, atmo, heightAt } = env;
  const { events, reducedMotion } = ctx;
  const test = new URLSearchParams(location.search).get('sky');
  const shogCode = (new URLSearchParams(location.search).get('shog') || 'a').toLowerCase();
  const shogKind = kindFor(shogCode) ? shogCode : null;     // null: the coded one
  if (shogKind) preloadCreature(shogKind);
  const rand = Math.random;
  const story = LIFE === 'story';
  const testShog = test === 'shoggoth' || test === 'both';
  const testDrones = !!test && (test.startsWith('drones') || test === 'both');
  // With ?finale=c the ending flies the creature (finale.js): the plan leaves it out.
  const finaleVariant = (new URLSearchParams(location.search).get('finale') || 'a').toLowerCase();
  const reserved = new Set(finaleVariant === 'c' && !reducedMotion ? ['shoggoth'] : []);
  if (testShog) reserved.add('shoggoth');
  if (testDrones) reserved.add('drones');
  const pacing = story ? createPacing(ctx, { reserved }) : null;

  let built = false, tier = null;
  let shog = null, flight = null;
  const eye = new THREE.Vector3();
  const frustum = new THREE.Frustum(), pv = new THREE.Matrix4(), sphere = new THREE.Sphere();

  // ---- the shoggoth's state ----
  //   parked: waiting unseen in the haze (story pacing) until pacing sends it on its first drift
  //   atEnd:  resting at one end of its beat until pacing sends it back (story pacing)
  const S = { b: SHOG_WAIT, dir: -1, rest: 0, T: 0, seen: false, callAt: Infinity, callN: 0, prev: new THREE.Vector3(), hasPrev: false, yaw: null, parked: story && !testShog, atEnd: false };
  if (testShog) { S.b = 4.5; }
  // ---- the drones' state ----
  const F = { active: false, flapping: false, first: true, nextAt: testDrones ? 0 : story ? Infinity : 14 + rand() * 12, s: 0, S: 0, dir: 1, speed: 8, D: 100, C: new THREE.Vector3(), u: new THREE.Vector3(), y: 10, T: 0, soundAt: 0 };
  // ---- the courier (story pacing only) ----
  const C = { root: null, wheels: [], active: false, T: 0 };

  function place(bearing, elev, dist, out) {
    const b = bearing * D2R, e = elev * D2R;
    return out.set(eye.x - Math.sin(b) * Math.cos(e) * dist, eye.y + Math.sin(e) * dist, eye.z - Math.cos(b) * Math.cos(e) * dist);
  }
  function updateEye() {
    const pose = ctx.dock && ctx.dock.getPose ? ctx.dock.getPose() : null;
    eye.copy(pose && pose.position ? pose.position : ctx.camera.position);
  }

  function build() {
    tier = ctx.quality && ctx.quality.name === 'low' ? 'low' : 'high';
    const precompile = (obj) => {
      if (ctx.renderer.compileAsync) ctx.renderer.compileAsync(obj, ctx.camera, scene).catch((err) => console.warn('mars-ask skylife: precompile failed', err));
    };
    shog = shogKind
      ? createMeshCreature({ atmo, kind: shogKind, onReady: (g) => { if (g.parent) precompile(g); } })
      : createShoggoth({ atmo, palette: ctx.palette, tier });
    shog.group.scale.setScalar(SHOG.scale);
    shog.group.userData.poi = { title: 'SHOGGOTH' };
    flight = createDemonstration({ atmo, palette: ctx.palette, tier });
    flight.root.userData.poi = { title: 'DEMONSTRATION' };
    flight.root.visible = false;
    scene.add(shog.group, flight.root);
    built = true;
    if (test) window.__skylife = { shoggoth: shog.group, flight: flight.root }; // capture scripts only
    // Compile now, not when each first comes into view (a hitch mid-pass).
    precompile(shog.group);
    precompile(flight.root);
  }
  function teardown() {
    if (!built) return;
    scene.remove(shog.group, flight.root);
    shog.dispose(); flight.dispose();
    built = false;
  }
  const unsub = [events.on('quality:change', () => { if (built && ctx.quality.name !== tier) { teardown(); build(); } })];

  function inView(pos, r) {
    const cam = ctx.camera;
    pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    frustum.setFromProjectionMatrix(pv);
    sphere.center.copy(pos); sphere.radius = r;
    return frustum.intersectsSphere(sphere);
  }

  // ---- the shoggoth ----
  const ahead = new THREE.Vector3();
  const pos = new THREE.Vector3(), vel = new THREE.Vector3(), trail = new THREE.Vector3(), trailTo = new THREE.Vector3(), toCam = new THREE.Vector3();
  const maskYaw = Math.atan2(MASK_DIR.x, MASK_DIR.z);
  function stepShoggoth(t, dt, still) {
    if (ctx.finalePilot && ctx.finalePilot(shog, eye, dt)) return;   // surface/finale.js (?finale=c) may fly it
    let b, elev, T, fade;
    if (still ? story && !pacing.unlocked('shoggoth') : S.parked) {
      // waiting, unseen, out in the haze beyond the left end of its beat (where the ending's
      // pilot, if it comes for it, finds it: so it flies in from the edge of the picture)
      place(SHOG_WAIT, SHOG.elev, SHOG.dist + 200 * Math.sin(SHOG_WAIT * D2R * 2), pos);
      shog.group.position.copy(pos);
      shog.group.visible = false;
      S.seen = false; S.callAt = Infinity; S.hasPrev = false;
      return;
    }
    if (still) {
      ({ bearing: b, elev, t: T } = SHOG_PARK);
      fade = 0;
    } else {
      S.T += dt;
      T = S.T;
      if (S.rest > 0) {
        S.rest -= dt;
        if (S.rest <= 0) S.dir = -S.dir;
      } else {
        const g = smooth(SHOG.slow[1] + 6, SHOG.slow[1], S.b) * smooth(SHOG.slow[0] - 6, SHOG.slow[0], S.b);
        S.b += S.dir * (SHOG.fast + (SHOG.graze - SHOG.fast) * g) * dt;
        if ((S.dir < 0 && S.b <= SHOG.right) || (S.dir > 0 && S.b >= SHOG.left)) {
          S.b = Math.max(SHOG.right, Math.min(SHOG.left, S.b));
          if (story) { S.rest = Infinity; S.atEnd = true; pacing.ended('shoggoth'); }   // pacing sends it back
          else S.rest = SHOG.rest[0] + rand() * (SHOG.rest[1] - SHOG.rest[0]);
        }
      }
      b = S.b;
      elev = SHOG.elev + 0.45 * Math.sin(T * 0.045) + 0.15 * Math.sin(T * 0.21);
      // out at the ends it goes back into the haze
      fade = smooth(17, SHOG.left, b) + smooth(-50, SHOG.right, b);
    }
    const dist = SHOG.dist + 200 * Math.sin(b * D2R * 2);
    place(b, elev, dist, pos);
    const g = shog.group;
    g.position.copy(pos);
    // it keeps its mask turned to the visitor, as anyone would, and rocks a little as it goes
    toCam.copy(eye).sub(pos);
    let yaw = Math.atan2(toCam.x, toCam.z) - maskYaw + (still ? 0.12 : 0.22 * Math.sin(T * 0.07));
    if (shog.facing === 'travel') {
      // the dirigible flies nose first (its front is its nose), turned a touch towards the
      // visitor; it comes about slowly, which happens out in the haze at the ends of its beat
      const br = b * D2R, sgn = still ? -1 : S.dir;
      toCam.y = 0; toCam.normalize();
      ahead.set(-Math.cos(br) * sgn, 0, Math.sin(br) * sgn).addScaledVector(toCam, 0.35);
      const want = Math.atan2(ahead.x, ahead.z) - maskYaw + (still ? 0 : 0.04 * Math.sin(T * 0.07));
      if (S.yaw === null || still) S.yaw = want;
      else S.yaw += Math.atan2(Math.sin(want - S.yaw), Math.cos(want - S.yaw)) * Math.min(1, dt * 0.2);
      yaw = S.yaw;
    }
    g.rotation.set(0.03 * Math.sin(T * 0.13), yaw, still ? 0 : 0.05 * S.dir * (S.rest > 0 ? 0 : 1) + 0.025 * Math.sin(T * 0.17), 'YXZ');
    // the tentacles trail away from the way it is going
    if (!still && S.hasPrev && dt > 0) {
      vel.copy(pos).sub(S.prev).divideScalar(dt);
      const sp = Math.min(1, vel.length() / 25);
      vel.normalize().multiplyScalar(-0.3 * sp);
      const c = Math.cos(yaw), s = Math.sin(yaw);
      trail.lerp(trailTo.set(vel.x * c - vel.z * s, 0.0, vel.x * s + vel.z * c), Math.min(1, dt * 0.5));
    }
    S.prev.copy(pos); S.hasPrev = true;
    const haze = Math.min(1, 1 - Math.exp(-dist * 0.00017) + fade);
    g.visible = haze < 0.985;
    shog.update(T, ctx.camera, haze, trail);

    // the call: once on coming into view, then every 40 to 90 seconds while it is in view
    if (still) return;
    const seen = g.visible && haze < 0.6 && inView(pos, SHOG.scale * 1.6);
    if (seen && !S.seen) S.callAt = Math.min(S.callAt, t + 1.5 + rand() * 2);
    if (!seen) S.callAt = Infinity;
    S.seen = seen;
    if (seen && t >= S.callAt) {
      S.callN++;
      // from where it is (core/audio.js pans it and dulls it with distance; full volume at 2 km)
      events.emit('audio:cue-at', { name: S.callN % 2 ? 'skylife_shoggoth_call' : 'skylife_shoggoth_call2', x: pos.x, y: pos.y, z: pos.z, volume: 0.15 * (1 - haze * 0.5), ref: SHOG.dist / 1.15, rolloff: 1 });
      S.callAt = t + 40 + rand() * 50;
    }
  }

  // ---- the drones ----
  const fpos = new THREE.Vector3();
  // kind: 'near' / 'far' (?sky= tests: mid-pass, in view at once), 'first' (story pacing: their
  // first pass, far off, coming in over the left edge of the picture and crossing the open sky
  // left to right), or none (an ordinary pass, either way, from beyond the picture's edges).
  function startPass(kind) {
    const r = rand();
    const test = kind === 'near' || kind === 'far';
    const near = kind === 'near' || (!kind && r < 0.45), far = kind === 'far' || kind === 'first' || (!kind && r > 0.78);
    F.D = near ? 85 + rand() * 40 : far ? 260 + rand() * 50 : 150 + rand() * 70;
    const strip = openStrip();
    const b0 = test ? 1.5 : kind === 'first' ? strip.centre : story ? strip.centre + (rand() - 0.5) * strip.width * 0.8 : -26 + rand() * 30;
    // high enough that the sheet clears the Camera's dome (about 8 degrees up)
    const elev = 8.4 + Math.atan(6 / F.D) / D2R + (test ? 0.3 : rand() * Math.min(2.2, F.D / 110));
    F.dir = test || kind === 'first' ? 1 : (rand() < 0.5 ? -1 : 1);
    F.speed = near ? 7 + rand() * 2 : 8 + rand() * 3;
    const yawJ = test || kind === 'first' ? 0 : (rand() - 0.5) * (story ? 14 : 24);
    place(b0, 0, F.D, F.C);
    F.y = eye.y + Math.tan(elev * D2R) * F.D;
    const b = (b0 + yawJ) * D2R;
    F.u.set(Math.cos(b), 0, -Math.sin(b));   // the visitor's left to right
    F.S = F.D * Math.tan(62 * D2R);
    // the first pass starts some 18 degrees beyond the picture's left edge: heard a few seconds
    // before it is seen
    const enter = Math.min(60, strip.left - b0 + 18);
    F.s = test ? -F.dir * (far ? 22 : 13) : kind === 'first' ? -F.D * Math.tan(enter * D2R) : -F.dir * F.S;
    F.active = true;
    F.T = 0;
    flight.root.visible = true;
    flight.root.rotation.set(0, Math.atan2(-F.u.z, F.u.x), 0);
  }
  function endPass(t) {
    F.active = false;
    flight.root.visible = false;
    if (story) { F.nextAt = Infinity; pacing.ended('drones'); }   // pacing sends them again
    else F.nextAt = t + 35 + rand() * 60;
    events.emit('audio:stop', { name: 'skylife_drones' });
    if (F.flapping) events.emit('audio:stop', { name: 'skylife_banner' });
    F.flapping = false;
  }
  function stepDrones(t, dt, still) {
    if (still && story && !pacing.unlocked('drones')) { flight.root.visible = false; return; }
    if (still) {
      if (!flight.root.visible) {
        place(DRONE_PARK.bearing, DRONE_PARK.elev, DRONE_PARK.D, fpos);
        flight.root.position.copy(fpos);
        toCam.copy(eye).sub(fpos);
        flight.root.rotation.set(0, Math.atan2(toCam.x, toCam.z), 0);
        flight.root.visible = true;
        flight.update(DRONE_PARK.t, { dir: 1, distance: DRONE_PARK.D, speed: 6 });
      }
      return;
    }
    if (!F.active) {
      if (t >= F.nextAt) { startPass(F.first && test ? ({ drones: 'near', both: 'near', 'drones-far': 'far' })[test] || null : F.wantFirst ? 'first' : null); F.first = false; F.wantFirst = false; }
      else return;
    }
    F.T += dt;
    F.s += F.dir * F.speed * dt;
    if (Math.abs(F.s) > F.S + 1) { endPass(t); return; }
    fpos.copy(F.C).addScaledVector(F.u, F.s);
    // never closer than nine metres to the dunes below
    fpos.y = Math.max(F.y, heightAt(fpos.x, fpos.z) + 9);
    flight.root.position.copy(fpos);
    const distance = fpos.distanceTo(eye);
    // as they pass the visitor they dip, all together, a beat apart: a bow
    const flourish = smooth(-14, 0, -Math.abs(F.s)) * smooth(0, 1, 1 - Math.abs(F.s) / 14);
    flight.update(F.T, { dir: F.dir, distance, speed: F.speed, flourish });
    // Their sound, from where they are, every frame (core/audio.js: 'audio:place' pans it to the
    // view and dulls it with distance). The buzz: about 0.13 at 300 m (a distant buzz over the
    // wind bed's 0.098), 0.26 at 100 m and nearer, never more. The sheet's flap only within 200 m.
    // (Until 9 December this was 0.1 * 90 / distance, centred: 0.03 at the 280 m first pass,
    // some 15 dB under the wind, which is why nobody heard them.)
    events.emit('audio:place', { name: 'skylife_drones', x: fpos.x, y: fpos.y, z: fpos.z, volume: 0.26, ref: 100, rolloff: 0.65 });
    if (distance < 200) { events.emit('audio:place', { name: 'skylife_banner', x: fpos.x, y: fpos.y, z: fpos.z, volume: 0.07, ref: 60, rolloff: 1.2 }); F.flapping = true; }
    else if (F.flapping && distance > 215) { events.emit('audio:stop', { name: 'skylife_banner' }); F.flapping = false; }
  }

  // ---- the courier (dressing.js loads it and, under ?life=all, runs it every 75 s). Under story
  // pacing this module runs it instead, when pacing says: this update comes after the dressing's
  // in the same frame, so what is set here is what is drawn.
  function findCourier() {
    if (C.root) return C.root;
    // (every frame until found: the dressing's own timer would show it in the meantime)
    const g = env.dressing && env.dressing.group;
    const root = g && g.children.find((o) => o.name === 'dressing:courier');
    if (!root) return null;
    C.root = root;
    root.traverse((n) => { if (/^wheel_\d+$/.test(n.name)) C.wheels.push(n); });
    return root;
  }
  function stepCourier(t, dt) {
    const root = findCourier();
    if (!root) return;
    if (!C.active) { root.visible = false; return; }
    C.T += dt;
    const u = C.T / COURIER.seconds;
    if (u >= 1) { C.active = false; root.visible = false; pacing.ended('courier'); return; }
    const x = COURIER.from + (COURIER.to - COURIER.from) * u;
    root.visible = true;
    root.position.set(x, heightAt(x, COURIER.z), COURIER.z);
    for (const w of C.wheels) w.rotation.x = -(x - COURIER.from) / 0.3;
  }

  // ---- the open part of the picture: bearings (degrees, + left) of its left edge and of the
  // chat panel's shell, at the dock. On a wide screen the strip left of the panel; on a tall one
  // (the panel below the sky) the whole width.
  const dq = new THREE.Quaternion(), dv = new THREE.Vector3();
  let stripCache = null, stripAt = -1;
  function openStrip() {
    const nowMs = performance.now();
    if (stripCache && nowMs - stripAt < 2000) return stripCache;
    const cam = ctx.camera;
    const pose = ctx.dock && ctx.dock.getPose ? ctx.dock.getPose() : null;
    dq.copy(pose && pose.quaternion ? pose.quaternion : cam.quaternion);
    const fov = pose && pose.fov ? pose.fov : cam.fov;
    const th = Math.tan(fov * D2R / 2), aspect = cam.aspect || 1.6;
    const bearingAt = (nx) => { dv.set(nx * th * aspect, 0, -1).normalize().applyQuaternion(dq); return Math.atan2(-dv.x, -dv.z) / D2R; };
    let right = 1;
    const c = ctx.renderer.domElement.getBoundingClientRect();
    const panel = document.querySelector('#terminal .screen');
    if (panel && c.width) {
      const r = panel.getBoundingClientRect();
      const edge = r.left - SHELL * r.width;
      if (edge - c.left > c.width * 0.07) right = (edge - c.left) / c.width * 2 - 1;
    }
    const L = bearingAt(-1), R = bearingAt(right);
    stripCache = { left: L, right: R, centre: (L + R) / 2, width: L - R, ndcRight: right };
    stripAt = nowMs;
    return stripCache;
  }

  // ---- what pacing can start. Each returns true if it started (or there is nothing to show).
  const devilsOn = AIR === 'a';
  function devil() { if (!devilsOn) return false; events.emit('skylife:devil', { strip: openStrip() }); return true; }
  const starters = {
    shoggoth() {
      if (S.parked) { S.parked = false; S.b = SHOG_WAIT; S.dir = -1; S.rest = 0; S.T = 0; return true; }
      if (S.atEnd) { S.atEnd = false; S.dir = -S.dir; S.rest = 0; return true; }
      return false;
    },
    drones(first) {
      if (F.active) return false;
      F.nextAt = -Infinity; F.wantFirst = !!first;
      return true;
    },
    // the quiet thing: the courier, or a devil where there is no courier (the low tier); a
    // devil, or the courier where there are no devils (?air=b, c)
    courier() {
      if (C.root) { C.active = true; C.T = 0; return true; }
      if (devil()) setTimeout(() => pacing.ended('courier'), 0);   // over at once: its return is another devil
      return true;
    },
    devil() {
      if (!devil() && C.root) { C.active = true; C.T = 0; }
      return true;
    },
  };

  // capture scripts and the console: what pacing has done, and where each thing is in the frame
  const ndc = new THREE.Vector3(), look = new THREE.Vector3();
  function where(obj) {
    if (!obj) return null;
    obj.getWorldPosition(ndc).project(ctx.camera);
    return { visible: !!obj.visible, x: +ndc.x.toFixed(3), y: +ndc.y.toFixed(3), behind: ndc.z > 1 };
  }
  window.__life = {
    state() {
      const devilMesh = scene.getObjectByName('dust-devils');
      return {
        ...(pacing ? pacing.state() : { life: LIFE }),
        strip: openStrip(),
        shoggoth: built ? { ...where(shog.group), parked: S.parked, atEnd: S.atEnd, bearing: +S.b.toFixed(1) } : null,
        drones: built ? { ...where(flight.root), active: F.active, D: Math.round(F.D) } : null,
        courier: C.root ? { ...where(C.root), active: C.active } : null,
        devils: devilMesh && devilMesh.userData.live ? devilMesh.userData.live() : null,
      };
    },
  };

  return {
    update(frame) {
      if (!built) {
        const lastShot = frame.shot && frame.shot.name === 'dock';
        if (frame.phase !== 'idle' && !lastShot) return;
        build();
        F.nextAt += frame.t;      // the timers count from the visitor's arrival
      }
      updateEye();
      // where the visitor is looking, for the positioned sounds (core/audio.js): the camera as it
      // is, so a turn of the head or the binoculars moves them
      ctx.camera.getWorldDirection(look);
      events.emit('audio:listener', { x: ctx.camera.position.x, y: ctx.camera.position.y, z: ctx.camera.position.z, fx: look.x, fz: look.z });
      const still = !!reducedMotion;
      const dt = Math.min(frame.dt || 0, 0.1) * (story ? SPEED : 1);   // (?life-speed: a time-lapse, tests only)
      // (with reduced motion nothing moves: pacing only decides what is there, from the answers)
      if (pacing && frame.phase === 'idle') pacing.update(still ? 0 : dt, still ? {} : starters);
      stepShoggoth(frame.t, dt, still);
      stepDrones(frame.t, dt, still);
      if (story && !still && frame.phase === 'idle') stepCourier(frame.t, dt);
    },
    dispose() {
      if (pacing) pacing.dispose();
      if (window.__life) delete window.__life;
      unsub.forEach((f) => f && f());
      if (built) {
        events.emit('audio:stop', { name: 'skylife_drones' });
        events.emit('audio:stop', { name: 'skylife_banner' });
      }
      teardown();
    },
  };
}
