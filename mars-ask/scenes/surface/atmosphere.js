// The air: dust devils on the far plain, and the dark tracks they leave. Owner: SURFACE.
// Contract: scenes/surface/extras.js. create(ctx, env) -> { update(frame), dispose() }.
//
// Three versions, chosen by the address (for comparison; a is the default):
//   ?air=a  dust devils and their tracks (described below), under the blue Martian sunset
//   ?air=b  a dust front: every 100 s a billowing wall of dust stands up on the skyline, rolls
//           towards the visitor, swallows the low sun (the light browns, the blue goes out of
//           the sky, the Camera veils), then thins and clears before it reaches the terminal
//   ?air=c  twilight ice cirrus: thin strands of water-ice cloud very high up, drifting, pearly
//           near the sun; the air below is still and clear
// The blue aureole round the sun (sky.js) and the old devil tracks on the plain are in all three.
//
// Mars's own weather. On a still afternoon the plain heats, and tall pale vortices stand up and
// wander downwind, hundreds of metres high, roping and leaning, and as they go they lift the
// bright surface dust and leave dark trails scribbled across the ground (seen from orbit, whole
// plains are written over with them). Here: a few at a time, far out either side of the axis,
// never in front of the Radcliffe Camera; each lives a minute or two, grows, wanders, frays and
// is gone. The plain is already scribbled with the tracks of earlier ones, and the live ones
// draw fresh dark lines that fade over many minutes. Nobody is about; the plain is busy.
//
// The build-up (?life=story, the default; skylife/pacing.js): the visitor arrives in nearly
// still air. No devil is standing; the first stands up about 40 s after arrival, far off, and
// one more joins every 50 s or so until all five are about (some four minutes in). The old
// tracks are on the plain from the start. Pacing may also ask for one devil out of turn
// ('skylife:devil', one of the visit's quiet surprises): it stands up in the open part of the
// picture, beside the Camera. ?life=all is the old way: all five under way at arrival, one of
// them grown and turning just left of the Camera.
//
// Cost: one instanced draw (a few open cylinders shaped and textured in the shader, ~2,500
// triangles) and one small texture (the tracks) that is redrawn on the CPU about once a second.
// The column is drawn as a translucent sheath: thin enough that nothing behind it is lost, and
// it stays behind the chat (the far plain), so the text is untouched.

import * as THREE from 'three';
import { SKY_GLSL, srgb } from './sky.js';
import { NOISE_GLSL } from './noise.js';
import { rand } from '../../core/ease.js';
import { LIFE, SPEED } from './skylife/pacing.js';

export const AIR = (() => {
  try { const v = (new URLSearchParams(location.search).get('air') || '').toLowerCase(); return v === 'b' || v === 'c' ? v : 'a'; } catch { return 'a'; }
})();

const TRACK = { x0: -600, z0: -900, size: 1200, res: 768 };   // the plain the tracks cover (1.6 m a texel)
const D2R = Math.PI / 180;

// Where devils may be born: bearings (degrees, + is left of the axis looking down -Z) and
// distances. The wind carries them towards the visitor and a little left. The left family stands
// up just beside the Camera (at the dock on a laptop the strip left of the chat shows the Camera
// and a few degrees either side of it) and wanders away from it; the right family is born far
// right (the strip right of the chat) and fades before it nears the axis.
const FAMILIES = [
  { b0: 5.5, b1: 13, d0: 470, d1: 850 },
  { b0: -44, b1: -32, d0: 300, d1: 700 },
];
// The build-up (story): seconds after arrival before the first devil may stand up, and between
// each further one. The order the slots wake in: far right first, then beside the Camera.
const BUILD = { first: 40, every: 50, order: [3, 0, 4, 1, 2] };

export function create(ctx, env) {
  const { scene, atmo, terrain, heightAt } = env;
  const reduced = !!ctx.reducedMotion;
  const low = ctx.quality && ctx.quality.name === 'low';
  const COUNT = AIR !== 'a' ? 0 : low ? 2 : 5;
  const W = new THREE.Vector2().copy(atmo.uWindDir.value).normalize();
  const r = rand(1962);

  // ---- the tracks: an R8 map over the far plain
  const tracks = new Uint8Array(TRACK.res * TRACK.res);
  const tTex = new THREE.DataTexture(tracks, TRACK.res, TRACK.res, THREE.RedFormat, THREE.UnsignedByteType);
  tTex.magFilter = THREE.LinearFilter; tTex.minFilter = THREE.LinearFilter;
  tTex.generateMipmaps = false;
  tTex.colorSpace = THREE.NoColorSpace;
  const texel = TRACK.size / TRACK.res;
  function draw(x, z, radius, k) {
    const ci = (x - TRACK.x0) / texel, cj = (z - TRACK.z0) / texel;
    const rr = Math.max(0.8, radius / texel), n = Math.ceil(rr);
    for (let dj = -n; dj <= n; dj++) for (let di = -n; di <= n; di++) {
      const i = Math.round(ci) + di, j = Math.round(cj) + dj;
      if (i < 0 || j < 0 || i >= TRACK.res || j >= TRACK.res) continue;
      const d = Math.hypot(i - ci, j - cj) / rr;
      if (d > 1) continue;
      const v = k * 255 * (1 - d * d);
      const o = j * TRACK.res + i;
      if (v > tracks[o]) tracks[o] = v;
    }
  }
  // A devil's path: carried by the wind (each feels its own local gust, a few degrees off the
  // general wind), wandering across it.
  function pathAt(d, age) {
    const s = age * d.speed;
    const wob = Math.sin(age * d.w1 + d.p1) * d.a1 + Math.sin(age * d.w2 + d.p2) * d.a2;
    const c = Math.cos(d.veer), sn = Math.sin(d.veer);
    const dx = W.x * c - W.y * sn, dz = W.x * sn + W.y * c;
    return [d.x + dx * s - dz * wob, d.z + dz * s + dx * wob];
  }
  function spawn(d, t, family) {
    const f = FAMILIES[family];
    const b = (f.b0 + (f.b1 - f.b0) * r()) * D2R, dist = f.d0 + (f.d1 - f.d0) * r();
    d.family = family;
    d.x = -Math.sin(b) * dist; d.z = -Math.cos(b) * dist;
    d.born = t; d.life = 70 + 70 * r();
    d.speed = 3.0 + 2.5 * r();
    // the left family mostly comes towards the visitor and lingers beside the Camera
    d.veer = family === 0 ? -0.3 - 0.25 * r() : (r() - 0.5) * 0.5;
    d.height = 110 + 130 * r();
    d.radius = 6 + 7 * r();
    d.lean = 0.12 + 0.12 * r();
    d.w1 = 0.05 + 0.06 * r(); d.w2 = 0.17 + 0.1 * r(); d.p1 = r() * 6.28; d.p2 = r() * 6.28;
    d.a1 = (family === 0 ? 12 : 25) + 20 * r(); d.a2 = 5 + 7 * r();
    d.seed = r() * 100;
    // a devil must die before it enters the Camera's sector (bearing within 9 degrees of the axis)
    for (let a = 0; a < d.life; a += 2) {
      const [x, z] = pathAt(d, a);
      const bear = Math.atan2(-x, -z) / D2R;
      if (Math.abs(bear) < 4.5 || z > -160) { d.life = Math.max(24, a - 4); break; }
    }
  }
  // Past devils: the plain is already written over.
  {
    const old = { };
    for (let k = 0; k < (low ? 30 : 46); k++) {
      spawn(old, 0, k % 2);
      // older tracks wander anywhere, some right across the avenue, fainter with age
      old.x = (r() - 0.5) * 1000; old.z = 120 - r() * 900; old.life = 60 + 120 * r();
      old.radius = 3 + 7 * r();
      const fade = 0.2 + 0.55 * r();
      for (let a = 0; a < old.life; a += 1.2) {
        const [x, z] = pathAt(old, a);
        draw(x, z, old.radius * (0.8 + 0.4 * Math.sin(a * 0.3)), fade * Math.min(1, a / 8, (old.life - a) / 8) * (0.7 + 0.3 * Math.sin(a * 0.9 + k)));
      }
    }
    tTex.needsUpdate = true;
  }
  const U = terrain.uniforms;
  U.uTrackMap.value = tTex;
  U.uTrackBox.value.set(TRACK.x0, TRACK.z0, 1 / TRACK.size, 1 / TRACK.size);

  // ---- the devils
  const story = LIFE === 'story' && !reduced;
  const devils = Array.from({ length: COUNT }, (_, i) => {
    const d = {};
    spawn(d, 0, i % 5 < 3 ? 0 : 1);
    d.born = -d.life * (0.15 + 0.7 * ((i * 0.37) % 1));   // already under way when the scene opens
    if (story) d.born = Infinity;                          // (story: asleep until the air stirs)
    return d;
  });
  // in story, the order in which the slots wake (those this tier has)
  const wakeOrder = BUILD.order.filter((i) => i < COUNT).concat(Array.from({ length: COUNT }, (_, i) => i).filter((i) => !BUILD.order.includes(i)));
  let since = 0, extra = null;   // seconds since the air was first shown; a devil asked for out of turn
  const allowed = (i) => {
    const k = wakeOrder.indexOf(i);
    return since >= BUILD.first + BUILD.every * k;
  };
  // One devil out of turn, in the open part of the picture (strip: bearings from skylife.js).
  const off = ctx.events ? ctx.events.on('skylife:devil', (e) => { extra = e && e.strip ? e.strip : {}; }) : null;
  function standUp(t, strip) {
    // a sleeping slot if there is one, else the one with least life left
    let best = -1, left = Infinity;
    for (let i = 0; i < COUNT; i++) {
      const d = devils[i], age = t - d.born;
      const rest = !(age > 0 && age < d.life) ? -1 : d.life - age;
      if (rest < left) { left = rest; best = i; }
    }
    if (best < 0) return;
    const d = devils[best];
    spawn(d, t + 1, 0);
    // in the strip left of the panel but clear of the Camera's sector, 480 to 620 m out
    const lo = Math.max(6, strip.right !== undefined ? strip.right + 2 : 6), hi = Math.max(lo + 1, Math.min(13, strip.left !== undefined ? strip.left - 2 : 13));
    const b = (lo + (hi - lo) * r()) * D2R, dist = 480 + 140 * r();
    d.x = -Math.sin(b) * dist; d.z = -Math.cos(b) * dist;
    d.veer = -0.4 - 0.2 * r(); d.life = Math.max(d.life, 90);
    for (let a = 0; a < d.life; a += 2) {   // and dies before it reaches the Camera's sector
      const [x, z] = pathAt(d, a);
      if (Math.abs(Math.atan2(-x, -z) / D2R) < 4.5 || z > -160) { d.life = Math.max(30, a - 4); break; }
    }
    d.extra = true;
  }
  // The first stands just left of the Camera when the visitor arrives, grown and turning.
  if (COUNT && !story) {
    const d = devils[0], b = 7.6 * D2R, dist = 640;
    d.x = -Math.sin(b) * dist; d.z = -Math.cos(b) * dist; d.veer = -0.5; d.a1 = 10; d.speed = 2.6;
    d.life = 150; d.born = -14;
    // back-date its start a little so it is at 7.6 degrees about now
    const [x0, z0] = pathAt(d, 14); d.x += d.x - x0; d.z += d.z - z0;
  }
  const geo = new THREE.CylinderGeometry(1, 1, 1, low ? 14 : 22, low ? 14 : 22, true).translate(0, 0.5, 0);
  const inst = new Float32Array(COUNT * 4), shape = new Float32Array(COUNT * 4);
  const iGeo = new THREE.InstancedBufferGeometry().copy(geo);
  iGeo.instanceCount = COUNT;
  const aInst = new THREE.InstancedBufferAttribute(inst, 4), aShape = new THREE.InstancedBufferAttribute(shape, 4);
  iGeo.setAttribute('aInst', aInst);     // x, ground y, z, strength 0..1
  iGeo.setAttribute('aShape', aShape);   // height, radius, lean, seed
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    side: THREE.FrontSide,
    uniforms: {
      ...atmo,
      uDevilCol: { value: srgb(0xe8c49a) },
      uDevilShade: { value: srgb(0x9a5a3a) },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aInst, aShape;
      uniform float uTime;
      uniform vec2 uWindDir;
      varying vec3 vWorld, vN;
      varying float vY, vAng, vStrength, vSeed, vR;
      void main() {
        float y = position.y;                       // 0 at the ground, 1 at the top
        float H = aShape.x, R = aShape.y, lean = aShape.z, seed = aShape.w;
        float t = uTime;
        // the profile: a skirt of dust at the foot, a narrow waist, then a slow flare upwards
        float prof = 0.55 + 1.6 * pow(y, 1.4) + 2.2 * exp(-y * 30.0);
        prof *= 1.0 + 0.12 * sin(y * 17.0 - t * 1.3 + seed) + 0.06 * sin(y * 41.0 + t * 2.1);
        float rad = R * prof * mix(0.6, 1.0, aInst.w);
        // the column leans downwind and snakes
        vec2 off = uWindDir * lean * H * y * y
                 + vec2(sin(y * 4.0 + t * 0.35 + seed), cos(y * 3.3 + t * 0.28 + seed * 1.7)) * R * 1.6 * y;
        vec3 p = vec3(aInst.x + position.x * rad + off.x, aInst.y + y * H * mix(0.5, 1.0, aInst.w), aInst.z + position.z * rad + off.y);
        vWorld = p;
        vN = normalize(vec3(position.x, 0.0, position.z));
        vY = y; vAng = atan(position.z, position.x); vStrength = aInst.w; vSeed = seed; vR = rad;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vWorld, vN;
      varying float vY, vAng, vStrength, vSeed, vR;
      uniform vec3 uDevilCol, uDevilShade;
      ${SKY_GLSL}
      ${NOISE_GLSL}
      void main() {
        vec3 V = normalize(vWorld - cameraPosition);
        float facing = abs(dot(normalize(vN), vec3(V.x, 0.0, V.z)));
        // a translucent sheath: thickest seen through its middle, its edges soft
        float body = pow(facing, 0.8);
        // the rope: dust in spiral bands, wound up the column and turning
        float t = uTime;
        float spin = vAng * 2.0 + vY * 26.0 - t * 2.4 + vSeed;
        float bands = vnoise(vec2(spin * 1.6, vY * 9.0 - t * 0.6)) * 0.5 + vnoise(vec2(spin * 4.3, vY * 40.0 - t * 1.4)) * 0.3
                    + vnoise(vec2(spin * 9.0, vY * 90.0 - t * 2.6)) * 0.2;
        float rope = smoothstep(0.3, 0.8, bands);
        // denser at the foot (the skirt), fraying at the top
        float foot = exp(-vY * 14.0) * (0.75 + 0.25 * sin(vAng * 3.0 - t * 1.7 + vSeed));
        float a = (0.42 + 0.4 * rope) * body * mix(1.25, 0.75, vY) + foot * 0.55 * (0.5 + 0.5 * rope);
        a *= smoothstep(0.0, 0.015, vY) * (1.0 - smoothstep(0.4, 1.0, vY)) * vStrength;
        a *= 0.6;
        // backlit by the low sun: the dust glows where you look towards it, darker away
        float toward = pow(max(dot(V, uSunDir), 0.0), 3.0);
        float lit = clamp(dot(normalize(vN), uKeyDir) * 0.6 + 0.5, 0.0, 1.0);
        vec3 col = mix(uDevilShade, uDevilCol, lit * 0.8 + 0.2 * rope) + uSunGlow * toward * 0.35;
        // the haze it stands in, and fainter the further it is
        float hz = hazeAmount(vWorld);
        col = mix(col, skyColor(normalize(vec3(V.x, max(V.y, 0.012), V.z)), 0.0), hz * 0.85);
        a *= 1.0 - hz * 0.55;
        if (a < 0.004) discard;
        gl_FragColor = vec4(col, a);
      }`,
  });
  const mesh = new THREE.Mesh(iGeo, mat);
  mesh.name = 'dust-devils';
  // capture scripts (skylife.js's window.__life): the devils standing now, as world positions
  mesh.userData.live = () => devils.map((d, i) => ({ i, strength: +inst[i * 4 + 3].toFixed(2), x: Math.round(inst[i * 4]), z: Math.round(inst[i * 4 + 2]), bearing: +(Math.atan2(-inst[i * 4], -inst[i * 4 + 2]) / D2R).toFixed(1), extra: !!d.extra })).filter((d) => d.strength > 0.01);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  if (COUNT) scene.add(mesh);

  // ---- air=b: the dust front. An arc of billowing wall centred on the skyline, its radius
  // shrinking as it comes; drawn translucent so the sun and the Camera go behind it.
  let front = null, frontMat = null, frontGeo = null;
  const keyBase = env.rig && env.rig.key ? env.rig.key.intensity : 0;
  if (AIR === 'b') {
    frontGeo = new THREE.CylinderGeometry(1, 1, 1, low ? 48 : 96, low ? 6 : 10, true, Math.PI - 1.5, 3.0).translate(0, 0.5, 0);
    frontMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
      uniforms: { ...atmo, uR: { value: 1500 }, uH: { value: 190 }, uOpacity: { value: 0 },
        uBody: { value: srgb(0x7a4a30) }, uLitRim: { value: srgb(0xf0c08a) } },
      vertexShader: /* glsl */ `
        uniform float uR, uH, uTime;
        varying vec3 vWorld; varying float vY, vAng;
        void main() {
          float ang = atan(position.z, position.x);
          // the face bulges and recedes in great lobes
          float lobe = sin(ang * 7.0 + uTime * 0.05) * 0.03 + sin(ang * 17.0 - uTime * 0.08) * 0.012;
          vec3 p = vec3(position.x * uR * (1.0 + lobe), position.y * uH, position.z * uR * (1.0 + lobe));
          vWorld = p; vY = position.y; vAng = ang;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        uniform vec3 uBody, uLitRim;
        varying vec3 vWorld; varying float vY, vAng;
        ${SKY_GLSL}
        ${NOISE_GLSL}
        void main() {
          float t = uTime;
          // a cauliflower crown: big rounded heads, smaller rounded ones on them (a ridge of
          // round lobes, not spikes), rolling slowly
          float a1 = vAng * 7.0 + t * 0.012, a2 = vAng * 19.0 - t * 0.02;
          float l1 = sqrt(max(0.0, 1.0 - pow(fract(a1) * 2.0 - 1.0, 2.0))) * (0.6 + 0.4 * vnoise(vec2(floor(a1), 1.0)));
          float l2 = sqrt(max(0.0, 1.0 - pow(fract(a2) * 2.0 - 1.0, 2.0))) * (0.5 + 0.5 * vnoise(vec2(floor(a2), 7.0)));
          float edge = 0.42 + 0.2 * vnoise(vec2(vAng * 2.5, t * 0.01)) + 0.16 * l1 + 0.06 * l2;
          float bill = vnoise(vec2(vAng * 30.0, vY * 7.0 - t * 0.1)) * 0.6 + vnoise(vec2(vAng * 80.0, vY * 18.0 - t * 0.25)) * 0.4;
          float dens = smoothstep(edge + 0.03, edge - 0.22, vY - 0.04 * bill);
          // backlit by the sun behind it: a dark brown body, the thin crown burning bright
          float rim = smoothstep(edge - 0.18, edge, vY) * dens;
          vec3 V = normalize(vWorld - cameraPosition);
          float toward = pow(max(dot(V, uSunDir), 0.0), 6.0);
          vec3 col = mix(uBody * (0.75 + 0.4 * bill), uLitRim, rim * (0.35 + 0.65 * toward));
          col = mix(col, skyColor(normalize(vec3(V.x, max(V.y, 0.012), V.z)), 0.0), 0.3);
          float a = dens * uOpacity * (0.82 + 0.18 * bill);
          if (a < 0.004) discard;
          gl_FragColor = vec4(col, a);
        }`,
    });
    front = new THREE.Mesh(frontGeo, frontMat);
    front.name = 'dust-front';
    front.frustumCulled = false;
    front.renderOrder = 1;
    scene.add(front);
  }
  if (AIR === 'c') { atmo.uCirrus.value = 1; atmo.uHazeBanks.value = 0.25; }
  else atmo.uCirrus.value = 0;

  let lastDraw = -1, rover = null, landed = 0, clockA = null;
  return {
    update(frame) {
      // reduced motion: a still moment (for air=b, one with the front gone)
      // (story: the devils' own clock, so that ?life-speed can time-lapse them for captures)
      if (story) clockA = clockA === null ? frame.t : clockA + Math.min(0.1, Math.max(0, frame.dt || 0)) * SPEED;
      const t = reduced ? (AIR === 'b' ? 100 : 60) : story ? clockA : frame.t;
      if (front) {
        // 100 s: 0 to 32 s it stands up far out and comes in, 32 to 46 s it thins, then clear
        const tc = ((t - 30) % 100 + 100) % 100;
        const R = Math.max(270, 1700 - 44 * tc);
        const op = Math.min(1, tc / 6) * (1 - Math.min(1, Math.max(0, (tc - 30) / 16)));
        frontMat.uniforms.uR.value = R;
        frontMat.uniforms.uOpacity.value = op * 0.92;
        front.visible = op > 0.002;
        // the sun goes behind it once its crown stands higher than the sun (about 1,200 m out)
        const hide = op * Math.min(1, Math.max(0, (1500 - R) / 600));
        atmo.uSunDim.value = 1 - 0.7 * hide;
        atmo.uFront.value = hide * 0.85;
        if (env.rig && env.rig.key) env.rig.key.intensity = keyBase * (1 - 0.65 * hide);
      }
      // faded in once the craft is down and the landing's dust is settling (read from the craft,
      // not from film times); always there behind the chat
      if (!rover) rover = scene.getObjectByName('rover');
      if (frame.phase === 'idle') landed = 99;
      else if (rover && rover.position.y < 0.05) landed += Math.max(0, frame.dt);
      else landed = 0;
      const show = Math.min(1, Math.max(0, (landed - 0.8) / 2.5));
      if (show > 0 && frame.phase === 'idle') since += Math.min(0.1, Math.max(0, frame.dt || 0)) * SPEED;
      if (story && extra && COUNT) { standUp(t, extra); extra = null; }
      mesh.visible = show > 0 && COUNT > 0;
      if (!mesh.visible) return;
      let drew = false;
      for (let i = 0; i < COUNT; i++) {
        const d = devils[i];
        // story: a sleeping slot wakes when the build-up reaches it, a little later each time
        if (story && d.born === Infinity && allowed(i)) spawn(d, t + 2 + 8 * r(), i % 5 < 3 ? 0 : 1);
        let age = t - d.born;
        if (age > d.life && !reduced) {
          if (story && (d.extra || !allowed(i))) { d.extra = false; d.born = Infinity; }   // back to sleep
          else spawn(d, t + 4 + 10 * r(), d.family);
          age = t - d.born;
        }
        const live = age > 0 && age < d.life;
        const grow = live ? Math.min(1, age / 12) * Math.min(1, (d.life - age) / 14) : 0;
        const [x, z] = pathAt(d, Math.max(0, age));
        inst[i * 4] = x; inst[i * 4 + 1] = heightAt(x, z) - 1; inst[i * 4 + 2] = z; inst[i * 4 + 3] = grow * show;
        shape[i * 4] = d.height; shape[i * 4 + 1] = d.radius; shape[i * 4 + 2] = d.lean; shape[i * 4 + 3] = d.seed;
        // fresh track, once a second
        if (live && grow > 0.3 && t - lastDraw > 1 && !reduced) { draw(x, z, d.radius * 0.75, 0.85 * grow); drew = true; }
      }
      aInst.needsUpdate = true; aShape.needsUpdate = true;
      if (drew) { lastDraw = t; tTex.needsUpdate = true; }
    },
    dispose() {
      if (off) off();
      scene.remove(mesh);
      if (front) { scene.remove(front); frontGeo.dispose(); frontMat.dispose(); }
      atmo.uSunDim.value = 1; atmo.uFront.value = 0; atmo.uCirrus.value = 0;
      geo.dispose(); iGeo.dispose(); mat.dispose(); tTex.dispose();
    },
  };
}
