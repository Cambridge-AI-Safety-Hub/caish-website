// SPACE: the title card's black, the fly-past, the approach to Mars, the descent. Owner: SPACE.
// Drives the camera during the shots black, flyby, approach and descent (timeline.js).
//
// The staging, shot by shot (art-direction.md, shots 1 to 4):
// - black: true black under the title card. Nothing else is on screen until the card clears.
//   Then the stars come up, and Mars is the warm point dead centre.
// - flyby: a locked-off camera on the axis to Mars. The craft drifts in from the right, close and
//   big, turning slowly on its own axis like a station in a 1968 film, so the warm key and the
//   teal rim slide across its lacquer: front three-quarter, broadside, then its tail. When its
//   nose finds Mars, the jets light and it pulls away to sit on the centre line below the planet.
// - approach: the same axis. Mars grows dead centre, the craft a small silhouette below it, and
//   the British Isles resolve on the lit face. The growth begins in the fly-past as the craft
//   burns away and slows into a long arrival on the island (distanceAt).
// - descent: from rest, the camera tips down after the craft towards the south-east of the
//   island, the dive builds, the air thickens and warms, and the director's dust closes over the
//   cut to the surface.
// Every move eases in and out, and consecutive moves meet at matching speeds: the camera, the
// lens, the craft and the distance to Mars have no change of speed at a shot boundary.
//
// Two frames share the same axes:
// - the convoy frame (the THREE scene, metres): the camera sits at the origin, the craft near it;
// - the planet frame (radii of Mars, centre at the origin): the planet is ray-traced in a
//   full-screen pass from the camera's position in this frame (planet.js), so its scale never
//   meets the craft's in a depth buffer.
// Every pose is a pure function of the film time, so ?t= and Skip land on the right picture.
// Shot boundaries come from ctx.shots and the title's times from SUPERS, so a retimed
// timeline.js moves this scene with it.

import * as THREE from 'three';
import { createRover } from '../props/rover.js';
import { SUPERS, HAZE, STORY, STORY_CARD_END, storyAt, storyShotAt } from '../core/timeline.js';
import { superOpacity } from '../core/frame.js';
import { smoothstep, clamp01, lerp } from '../core/ease.js';
import { buildIslandMask } from './space/mask.js';
import { createPlanet } from './space/planet.js';
import { createStars, createStreak, createHeatGlow, createWarmWash } from './space/fx.js';

const DEG = Math.PI / 180;
const K = 3.5 * DEG;        // planet arc per local degree: the isles span a third of the disc
const D0 = 420;             // distance (radii) through the fly-past: Mars is a warm point
const D1 = 4.0;             // end of the approach: the disc fills about 60% of the picture's height
const H_END = 0.011;        // altitude (radii, about 37 km) as the dust closes in
const STARS = 2600;
const ROVER_REF = 3.4;      // the craft's design length (m) the distances below are tuned for

export async function createSpace(ctx) {
  const { camera, palette, events } = ctx;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(palette.void);

  // ---- times: shots from the director's table, the card from the supers ----
  // Staged in story time (core/timeline.js STORY): the same moment looks the same in every cut.
  const shotOf = (name) => STORY.find((s) => s.name === name);
  const T = { black: shotOf('black'), flyby: shotOf('flyby'), approach: shotOf('approach'), descent: shotOf('descent') };
  const card = SUPERS.find((s) => s.id === 'title');          // the card as this cut shows it (film time)
  const cardOut = STORY_CARD_END;                             // nothing but the card until it clears

  // ---- the landing site, the isles' frame, the sun ----
  const n = new THREE.Vector3(0, 0.4, 1).normalize();                       // Oxford
  const east = new THREE.Vector3(0, 1, 0).cross(n).normalize();
  const north = n.clone().cross(east).normalize();
  const mask = buildIslandMask(1024);
  mask.k = K;
  const fromLocal = (lx, ly) => n.clone().addScaledVector(east, Math.tan(lx * K)).addScaledVector(north, Math.tan(ly * K)).normalize();
  // The approach looks at the middle of the isles: Mars dead centre, the isles a little below it.
  const a = fromLocal(mask.centroid[0] + 0.1, mask.centroid[1] + 0.4);
  // The sun: 68 degrees from the landing normal, from the upper left (the same side as the
  // craft's key light), so the terminator is a crescent on the lower right of the disc.
  const sun = n.clone().multiplyScalar(Math.cos(68 * DEG))
    .addScaledVector(east.clone().multiplyScalar(-0.7).addScaledVector(north, 0.71).normalize(), Math.sin(68 * DEG)).normalize();

  // The dive aims a little south-east of Oxford: the Thames valley and the south-east fill the frame.
  const look = fromLocal(0.5, -0.35);
  const dive = n.clone().lerp(look, 0.7).normalize();          // where the dive's track ends

  // ---- the axis of the whole sequence ----
  const Y = new THREE.Vector3(0, 1, 0);
  const F = a.clone().negate();                                 // the convoy flies at Mars
  const Rt = new THREE.Vector3().crossVectors(F, Y).normalize();
  const Up = new THREE.Vector3().crossVectors(Rt, F).normalize();
  // The galaxy's band crosses the approach frame at 24 degrees, passing a little above Mars.
  const inPlane = Rt.clone().multiplyScalar(Math.cos(24 * DEG)).addScaledVector(Up, Math.sin(24 * DEG));
  const bandN = new THREE.Vector3().crossVectors(F, inPlane).normalize();
  bandN.multiplyScalar(Math.cos(9 * DEG)).addScaledVector(F, -Math.sin(9 * DEG)).normalize();

  const planet = createPlanet({ palette, mask, landing: { n, east, north, sun }, quality: ctx.quality, bandNormal: bandN });
  scene.add(planet.mesh);
  // Five bright stars placed in the approach frame (picture coordinates), like a star chart.
  const placed = [[-0.62, 0.42], [0.74, -0.3], [-0.38, -0.62], [0.5, 0.56], [-0.86, -0.12], [0.86, 0.2]].map(([x, y]) =>
    F.clone().addScaledVector(Rt, x * 0.268 * 2.39).addScaledVector(Up, y * 0.268).normalize());
  const stars = createStars(palette, STARS, { bandNormal: bandN, avoid: F, placed });
  stars.setCount(STARS * ctx.quality.particles);
  scene.add(stars.object);

  // ---- light: a warm key low from the left, a teal rim from behind on the right ----
  // Fixed in the world, so the craft's own turn slides the highlights along its lacquer.
  const key = new THREE.DirectionalLight(new THREE.Color(palette.phosphorHot).lerp(new THREE.Color(palette.cream), 0.5), 2.9);
  key.position.copy(Rt).multiplyScalar(-0.85).addScaledVector(Up, 0.38).addScaledVector(F, -0.28).multiplyScalar(100);
  const rim = new THREE.DirectionalLight(new THREE.Color(palette.teal).lerp(new THREE.Color(0x9fe0d8), 0.6), 9.0);
  rim.position.copy(Rt).multiplyScalar(0.35).addScaledVector(Up, 0.75).addScaledVector(F, 0.6).multiplyScalar(100);
  // A low walnut fill so the shadow side is brown, never black.
  const fill = new THREE.HemisphereLight(new THREE.Color(palette.walnut).multiplyScalar(1.6), new THREE.Color(palette.walnut), 0.35);
  // Light thrown back by Mars onto the craft, growing as the planet fills the sky.
  const marsLight = new THREE.HemisphereLight(0x000000, palette.rust, 0);
  scene.add(key, rim, fill, marsLight);
  key.target.position.set(0, 0, 0); rim.target.position.set(0, 0, 0);
  scene.add(key.target, rim.target);

  const rover = createRover(ctx);
  scene.add(rover.object3d);
  // Distances scale with the craft, so a longer or shorter rebuild keeps the framing.
  const box = new THREE.Box3().setFromObject(rover.object3d);
  const sizeV = box.getSize(new THREE.Vector3());
  const ell = Math.max(0.6, Math.min(2.5, (Math.max(sizeV.x, sizeV.z) || ROVER_REF) / ROVER_REF));
  const centre = box.getCenter(new THREE.Vector3());          // the craft's visual centre (local)

  const streak = createStreak(palette);
  const heat = createHeatGlow(palette);
  const wash = createWarmWash(palette);
  scene.add(streak.object, heat.object, wash.object);

  const offQuality = events.on('quality:change', () => {
    stars.setCount(STARS * ctx.quality.particles);
    planet.setQuality(ctx.quality);
  });

  // ---- scratch ----
  const m4 = new THREE.Matrix4(), q0 = new THREE.Quaternion(), qo = new THREE.Quaternion();
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), zero = new THREE.Vector3();
  const qCam = new THREE.Quaternion(), qA = new THREE.Quaternion(), qB = new THREE.Quaternion();
  const camPos = new THREE.Vector3(), roverPos = new THREE.Vector3(), cp = new THREE.Vector3();
  const qCruise = new THREE.Quaternion(), qEntry = new THREE.Quaternion(), qSpin = new THREE.Quaternion();
  const roverQ = new THREE.Quaternion();
  const size = new THREE.Vector2();

  // Craft attitude in cruise: nose (-Z) along F, deck up.
  m4.makeBasis(Rt, Up, F.clone().negate());
  qCruise.setFromRotationMatrix(m4);

  // ---- the picture: the letterbox hides part of the canvas ----
  // Framings below are in picture coordinates (-1..1 across the visible 2.39:1 picture), and
  // lenses are chosen by the picture's vertical field, so the composition is the same on every
  // screen. `vis` is the picture's share of the canvas height.
  let vis = 1, picAspect = 1, aspect = 1;
  function measure() {
    ctx.renderer.getDrawingBufferSize(size);
    if (!size.x || !size.y) size.set(16, 9);
    aspect = size.x / size.y;
    const fr = ctx.look && ctx.look.frame;
    if (fr) {
      const r = fr.rect();
      const full = r.height + 2 * r.bar;
      vis = full > 0 ? Math.min(1, Math.max(0.3, r.height / full)) : 1;
    } else {
      vis = Math.min(1, Math.max(0.6, aspect / 2.39));
    }
    picAspect = aspect / vis;
  }
  // The camera's vertical fov for a picture field of `v` degrees, widened on narrow screens so
  // the picture is never narrower than `hMin` degrees.
  function lens(v, hMin) {
    const tv = Math.max(Math.tan(v * DEG / 2), Math.tan(hMin * DEG / 2) / picAspect);
    return { fov: 2 * Math.atan(tv / vis) / DEG, tv };
  }
  // Camera orientation looking along `dir` with that direction landing at picture point `ndc`.
  function orient(dir, ndc, fovV, out) {
    m4.lookAt(zero, dir, Up);
    q0.setFromRotationMatrix(m4);
    const tv = Math.tan(fovV * DEG / 2), th = tv * aspect;
    tmp.set(ndc[0] * th, ndc[1] * vis * tv, -1).normalize();
    qo.setFromUnitVectors(tmp, tmp2.set(0, 0, -1));
    return out.copy(q0).multiply(qo);
  }
  // A point at picture point `ndc`, `depth` metres in front of a camera at pos with orientation q.
  function onScreen(pos, q, ndc, depth, fovV, out) {
    const tv = Math.tan(fovV * DEG / 2), th = tv * aspect;
    return out.set(ndc[0] * th * depth, ndc[1] * vis * tv * depth, -depth).applyQuaternion(q).add(pos);
  }

  // Framings by picture shape. On a phone held upright the craft sits lower and further away.
  function layout() {
    const tall = picAspect < 1.2;
    return {
      fly: lens(27, tall ? 58 : 50),       // the fly-past: a longish lens, close
      chase: lens(30, tall ? 56 : 48),
      dive: lens(40, tall ? 62 : 56),
      near: (tall ? 6.2 : 6.4) * ell,      // the craft's distance as it turns: close, big in frame
      enterX: 1.5,                         // where it drifts in from (in picture half-widths from centre)
      chaseRover: [0, tall ? -0.62 : -0.6],
      chaseDepth: (tall ? 20 : 16) * ell,
      farDepth: (tall ? 44 : 38) * ell,
      descentRover: [0, tall ? -0.66 : -0.62],
      descentDepth: 24 * ell,
    };
  }

  const nearV = new THREE.Vector3(), glowAt = new THREE.Vector3(), back = new THREE.Vector3(), deck = new THREE.Vector3();
  const chaseV = new THREE.Vector3();
  // the previous frame's craft and planet, for speeds (the sound follows them)
  const snd = { t: -1, range: 0, D: D0, speed: 0, closing: 0, accel: 0, dive: 0, pos: new THREE.Vector3() };

  // Seconds into a shot, on the clock the staging below was written for (DESIGN). If the
  // shot list is retimed, the staging stretches with it.
  const DESIGN = { flyby: 8.4, approach: 8.4, descent: 4.4 };
  const secs = (name, t) => {
    const s = T[name];
    return (t - s.start) * DESIGN[name] / (s.end - s.start);
  };

  // The distance to Mars (radii) from the fly-past to the end of the approach: one move in
  // log-distance, starting from rest as the craft burns away (5.6 s into the fly-past, while
  // Mars is still a point, so the pace there is free) and front-loaded, so the disc grows at a
  // steady, unhurried rate once it has a face (it doubles about every second from 3% of the
  // picture's height), then settles over the last three seconds into a long, slowing arrival on
  // the island, which the descent leaves from rest.
  const GROW_FROM = 5.6;                       // seconds into the fly-past (DESIGN clock)
  function distanceAt(t) {
    const t0 = T.flyby.start + GROW_FROM * (T.flyby.end - T.flyby.start) / DESIGN.flyby;
    const x = (t - t0) / (T.approach.end - t0);
    return Math.exp(lerp(Math.log(D0), Math.log(D1), 1 - Math.pow(1 - smoothstep(x), 1.8)));
  }

  function update(frame) {
    if (!frame.shot) return; // never on screen at idle
    const t = storyAt(frame.t);
    const shot = storyShotAt(t);
    if (!shot) return; // never on screen at idle
    measure();
    const L = layout();
    const chaseFov = L.chase.fov;

    let fov = chaseFov, D = D0, thrust = 0, mode = 'cruise', heatAmt = 0, warm = 0, streakOn = 0, streakLen = 5 * ell;
    // After the card: the stars, the band and the warm point come up together, unhurried.
    const after = smoothstep((t - (cardOut - 0.05)) / 1.4);
    let haloAmt = after;
    let starOp = after * (1 - 0.4 * smoothstep((t - T.approach.start - 1.5) / 4.0));
    camPos.set(0, 0, 0);
    rover.object3d.visible = shot.name !== 'black';

    if (shot.name === 'black' || shot.name === 'flyby') {
      // A locked-off camera on the axis to Mars. For a second only the stars and the warm point;
      // then the craft glides in from the right, close to the lens, turning slowly on its own
      // axis so the key and the rim slide along its lacquer, through broadside to its tail. When
      // its nose finds Mars the jets light and it draws away onto the centre line below the planet.
      const s = shot.name === 'black' ? 0 : secs('flyby', t);
      D = distanceAt(t);
      const away = smoothstep((s - 5.0) / 3.4);                       // to the chase spot
      fov = lerp(L.fly.fov, chaseFov, away);
      orient(F, [0, 0], fov, qCam);
      const xin = clamp01((s - 0.3) / 5.6);
      const drift = 1 - (1 - xin) * (1 - xin);                        // in, decelerating gently
      const halfW = L.fly.tv * picAspect;                             // picture half-width per metre of depth
      const x0 = L.enterX * halfW * L.near;
      const xNear = -0.07 * halfW * L.near;                           // so it is centred as it turns broadside
      const nearPos = nearV.copy(Rt).multiplyScalar(lerp(x0, xNear, drift))
        .addScaledVector(Up, lerp(0.08, -0.04, drift) * L.near)
        .addScaledVector(F, L.near * lerp(1.12, 1.0, drift));
      const chaseQ = orient(F, [0, 0], chaseFov, qB);
      const chasePos = onScreen(zero, chaseQ, L.chaseRover, L.chaseDepth, chaseFov, chaseV);
      roverPos.copy(nearPos).lerp(chasePos, away);
      // The turn: from showing us its nose three-quarter on, through broadside, to its tail.
      const turn = smoothstep((s - 0.5) / 5.9);
      const yaw = lerp(150, 0, turn) * DEG;
      const bank = Math.sin(turn * Math.PI) * 7 * DEG;
      qSpin.setFromAxisAngle(tmp.set(0, 1, 0), yaw);
      roverQ.copy(qCruise).multiply(qSpin).multiply(qo.setFromAxisAngle(tmp.set(0, 0, 1), bank));
      // The main burn as its nose finds Mars, settling to the cruise the approach keeps.
      thrust = 0.8 * smoothstep((s - 4.7) / 1.2) + 0.2 * Math.sin(Math.PI * clamp01((s - 4.7) / 2.4));
      streakOn = 0.35 * smoothstep((s - 5.1) / 1.8);
      streakLen = lerp(2, 5, away) * ell;
    } else if (shot.name === 'approach') {
      const p = smoothstep(secs('approach', t) / DESIGN.approach);
      D = distanceAt(t);
      orient(F, [0, 0], chaseFov, qCam);
      // The craft keeps pulling ahead, a silhouette on the centre line below the planet.
      const depth = lerp(L.chaseDepth, L.farDepth, p);
      onScreen(zero, qCam, [0, lerp(L.chaseRover[1], L.chaseRover[1] - 0.1, p)], depth, chaseFov, roverPos);
      roverQ.copy(qCruise);
      thrust = 0.8;
      streakOn = 0.35;
    } else { // descent
      const sd = secs('descent', t), u = sd / DESIGN.descent;
      fov = lerp(chaseFov, L.dive.fov, smoothstep(u));
      // Leaves from rest (the approach has stopped on the island) and builds all the way down.
      const alt = Math.exp(lerp(Math.log(D1 - 1), Math.log(H_END), Math.pow(u, 1.7)));
      // From above the isles to above the Thames valley, staying a little north so we look south
      // and down. The track ends most of the way to the point we look at, so the last seconds
      // stay a steep dive and do not swing round towards the horizon.
      const w = smoothstep(u / 0.8);
      cp.copy(a).lerp(dive, w).normalize().addScaledVector(north, 0.35 * alt * w).normalize();
      D = 1 + alt;
      // Orientation: from the approach framing to looking down at the landing site, dead centre.
      orient(F, [0, 0], chaseFov, qA);
      tmp.copy(look).sub(tmp2.copy(cp).multiplyScalar(D)).normalize();
      // Keep the frame's up pointing north, so the island stays the right way up as we tip.
      const upN = north.clone().addScaledVector(tmp, -tmp.dot(north)).normalize();
      m4.lookAt(zero, tmp, upN);
      qB.setFromRotationMatrix(m4);
      qCam.copy(qA).slerp(qB, smoothstep((u - 0.05) / 0.6));
      // The craft: from its place below Mars to just ahead of and below the camera, on the axis.
      // It drops lower first, so it never sits over the isles, then leads the dive.
      const k = smoothstep(u / 0.5);
      const dip = 0.08 * 0.5 * (1 - Math.cos(2 * Math.PI * clamp01(u / 0.7)));
      const ndc = [0, lerp(L.chaseRover[1] - 0.1, L.descentRover[1], smoothstep((u - 0.3) / 0.6)) - dip];
      onScreen(camPos, qCam, ndc, lerp(L.farDepth, L.descentDepth, k), fov, roverPos);
      // Entry attitude: deck up away from Mars, nose south along the ground track.
      const upv = cp.clone().normalize();
      const tail = north.clone().addScaledVector(upv, -upv.dot(north)).normalize(); // craft +Z points north
      m4.makeBasis(new THREE.Vector3().crossVectors(upv, tail).normalize(), upv, tail);
      qEntry.setFromRotationMatrix(m4);
      roverQ.copy(qCruise).slerp(qEntry, smoothstep((u - 0.2) / 0.6));
      // The cruise jets die as it turns belly-down; the descent jets light under the dust.
      thrust = 0.8 * (1 - smoothstep(u / 0.4));
      const burn = HAZE.rise + 0.2;
      if (t > burn) { mode = 'descent'; thrust = 0.9 * smoothstep((t - burn) / 0.6); }
      heatAmt = smoothstep((t - (HAZE.rise - 0.2)) / 1.0);
      warm = smoothstep((t - (T.descent.end - 0.8)) / 0.8) * 0.55;
      streakOn = 0.35 * (1 - smoothstep(u / 0.35));
    }
    // ---- what the picture is doing, for the sound (core/audio.js FILM_MIX) ----
    const range = roverPos.distanceTo(camPos);
    const dt = frame.dt;
    // speeds only between two frames of continuous story (a cut or a jump starts afresh)
    if (dt > 1e-4 && snd.t >= 0 && Math.abs(t - snd.t - dt) < 1e-3) {
      const speed = tmp2.copy(roverPos).sub(snd.pos).length() / dt;
      snd.closing = -(range - snd.range) / dt;
      snd.accel = (speed - snd.speed) / dt;
      snd.speed = speed;
      snd.dive = -(Math.log(D) - Math.log(snd.D)) / dt;
    } else if (Math.abs(t - snd.t - dt) >= 1e-3) { snd.closing = 0; snd.accel = 0; snd.speed = 0; snd.dive = 0; }
    snd.t = t; snd.range = range; snd.D = D; snd.pos.copy(roverPos);
    events.emit('film:frame', {
      t, ft: frame.t, scene: 'space', shot: shot.name, card: card ? superOpacity(frame.t, card) : 0, stars: after,
      planet: Math.min(1, 2 * Math.asin(Math.min(1, 1 / D)) / (fov * DEG)),
      // the craft's presence: it glides in from beyond the frame's edge over its first second
      visible: shot.name === 'black' ? 0 : shot.name === 'flyby' ? smoothstep((secs('flyby', t) - 0.3) / 1.3) : 1,
      // (in the dive the craft and the camera fall together: what changes is the camera's
      // swing, not the craft's motion, so there is no Doppler and no acceleration to hear)
      range, closing: shot.name === 'descent' ? 0 : snd.closing, accel: shot.name === 'descent' ? 0 : snd.accel, thrust, mode, heat: heatAmt, dive: snd.dive, haze: frame.haze,
      dust: 0, contact: false, power: -1, bars: 0,
    });
    if (ctx.debug) {
      ctx.debug.rover = roverPos.toArray();
      ctx.debug.D = D;
      ctx.debug.thrust = thrust;
    }

    // ---- camera (ours in these shots) ----
    camera.position.copy(camPos);
    camera.quaternion.copy(qCam);
    if (camera.fov !== fov || camera.near !== 0.1 || camera.far !== 5000) {
      camera.fov = fov; camera.near = 0.1; camera.far = 5000;
      camera.updateProjectionMatrix();
    }

    // ---- planet ----
    if (shot.name !== 'descent') cp.copy(a);
    planet.uniforms.uCam.value.copy(cp).multiplyScalar(D);
    planet.uniforms.uPix.value = 2 * Math.tan(fov * DEG / 2) / size.y;
    planet.uniforms.uHalo.value = haloAmt;
    planet.uniforms.uWarm.value = warm;
    planet.uniforms.uBandOn.value = starOp;
    planet.uniforms.uShow.value = after;
    planet.mesh.visible = after > 0;
    stars.material.uniforms.uOpacity.value = starOp;
    stars.material.uniforms.uDpr.value = ctx.renderer.getPixelRatio();
    const rho = Math.asin(Math.min(1, 1 / D));
    marsLight.intensity = 1.8 * (1 - Math.cos(rho));
    marsLight.position.copy(cp).normalize(); // sky = away from Mars, ground = Mars

    // ---- craft: placed by its visual centre ----
    rover.object3d.quaternion.copy(roverQ);
    rover.object3d.position.copy(roverPos).sub(tmp.copy(centre).applyQuaternion(roverQ));
    rover.setThrust(thrust, mode);
    rover.update(frame.dt);
    back.set(0, 0, 1).applyQuaternion(roverQ);
    deck.set(0, 1, 0).applyQuaternion(roverQ);
    glowAt.copy(roverPos).addScaledVector(back, 0.5 * sizeV.z).addScaledVector(deck, 0.1 * sizeV.y);
    streak.set(glowAt, back, streakLen, 0.3 * ell, streakOn * (rover.object3d.visible ? 1 : 0), camPos);
    heat.set(tmp.copy(roverPos).addScaledVector(deck, -0.6 * ell), (5.5 + 3 * heatAmt) * ell, heatAmt);
    wash.set(warm);
  }

  return {
    name: 'space',
    scene,
    update,
    dispose() {
      offQuality();
      planet.dispose(); stars.dispose(); streak.dispose(); heat.dispose(); wash.dispose();
      mask.texture.dispose();
      rover.dispose();
    },
  };
}
