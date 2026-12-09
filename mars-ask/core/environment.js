// The reflections of the Bureau: procedural environment maps, prefiltered once with PMREM and
// shared by every scene. Owner: look lead. See art-direction.md "The look: Reflections".
//
// Glossy plastic with nothing to reflect looks like clay. These maps give every physically
// shaded material (MeshStandardMaterial, MeshPhysicalMaterial, and so everything from
// core/materials.js) a room to reflect.
//
//   'studio'  the Bureau interior: a honeycomb ceiling of tungsten discs, a long low warm window
//             on one side (it is always late afternoon), a tangerine floor bounce, a dim teal
//             fill opposite the window, walnut walls. Use it indoors and in space.
//   'dusk'    the Martian plain at the Bureau's hour: an apricot horizon rising to deep teal,
//             a small hot sun low on the horizon, rust ground, a band of concrete skyline.
//             Use it on the surface, so the rover's lacquer reflects the sky it stands under.
//
// Both are built in the same frame of reference as the scenes: +Y up, and the warm key (window
// or sun) sits towards -X, +Z (camera left, towards the viewer) so it matches bureauLights()'s
// default key direction.

import * as THREE from 'three';
import { palette } from './palette.js';

const cache = new WeakMap(); // renderer -> { studio, dusk }

const lin = (hex, k = 1) => new THREE.Color(hex).multiplyScalar(k); // linear, scaled for HDR

// A tungsten emitter colour in linear RGB: warm, but not so warm that concrete turns orange
// (the grade and the palette carry the rest of the warmth).
const TUNGSTEN = new THREE.Color(1.0, 0.78, 0.56);

function buildStudio() {
  const scene = new THREE.Scene();
  const unlit = (color) => new THREE.MeshBasicMaterial({ color, side: THREE.BackSide, toneMapped: false });
  const front = (color) => new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, toneMapped: false });

  // The room: a drum of walnut panelling, a cream-ish ceiling, a tangerine terrazzo floor.
  const room = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 7, 48, 1, true), unlit(lin(palette.walnut, 0.3)));
  room.position.y = 1.5;
  scene.add(room);
  const ceiling = new THREE.Mesh(new THREE.CircleGeometry(9, 48), front(lin(palette.cream, 0.14)));
  ceiling.rotation.x = Math.PI / 2; ceiling.position.y = 5;
  scene.add(ceiling);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(9, 48), front(lin(palette.tangerine, 0.32)));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -2;
  scene.add(floor);
  // A darker ring of floor near the walls, so the bounce reads as a pool of light, not a red floor.
  const floorRim = new THREE.Mesh(new THREE.RingGeometry(5.5, 9, 48), front(lin(palette.walnut, 0.35)));
  floorRim.rotation.x = -Math.PI / 2; floorRim.position.y = -1.99;
  scene.add(floorRim);

  // The honeycomb: tungsten discs on a hexagonal grid, recessed in the ceiling.
  const disc = new THREE.CircleGeometry(0.42, 24);
  const discMat = front(TUNGSTEN.clone().multiplyScalar(3.0));
  const spots = [];
  for (let row = -6; row <= 6; row++) {
    for (let col = -6; col <= 6; col++) {
      const x = (col + (row & 1) * 0.5) * 1.15, z = row * 1.0;
      if (Math.hypot(x, z) < 7.8) spots.push([x, z]);
    }
  }
  const discs = new THREE.InstancedMesh(disc, discMat, spots.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0));
  spots.forEach(([x, z], i) => discs.setMatrixAt(i, m.compose(new THREE.Vector3(x, 4.98, z), q, new THREE.Vector3(1, 1, 1))));
  scene.add(discs);

  // The window: a long, low, warm slot on the key side. The brightest thing in the room.
  const win = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.6), front(TUNGSTEN.clone().multiplyScalar(10.0)));
  win.position.set(-6.6, 0.9, 3.6);
  win.lookAt(0, 0.9, 0);
  scene.add(win);
  // Its mullions: dark bars that make the window's reflection a graphic, readable shape on lacquer.
  const mullionMat = front(lin(palette.walnut, 0.2));
  for (let i = -3; i <= 3; i++) {
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 1.7), mullionMat);
    bar.position.set(i * 1.25, 0, 0.02);
    win.add(bar);
  }
  // Its soft glow on the wall around it.
  const winGlow = new THREE.Mesh(new THREE.PlaneGeometry(12, 3.6), front(TUNGSTEN.clone().multiplyScalar(0.45)));
  winGlow.position.copy(win.position).multiplyScalar(1.01);
  winGlow.lookAt(0, 0.9, 0);
  scene.add(winGlow);

  // The teal fill: a big, dim panel opposite the window, high.
  const fill = new THREE.Mesh(new THREE.PlaneGeometry(10, 3.2), front(lin(palette.teal, 1.1)));
  fill.position.set(6.8, 2.2, -3.2);
  fill.lookAt(0, 1.6, 0);
  scene.add(fill);

  // A desk lamp's hot spot, low and to the front: the small sharp highlight on lacquer.
  const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.35, 20), front(TUNGSTEN.clone().multiplyScalar(14)));
  lamp.position.set(2.5, 1.2, 6.5);
  lamp.lookAt(0, 0.5, 0);
  scene.add(lamp);
  return scene;
}

function buildDusk() {
  const scene = new THREE.Scene();
  // Sky and ground in one shader on a sphere: apricot horizon to deep teal, a hot low sun, rust
  // ground darkening away from the horizon, a low band of concrete skyline on the sun side.
  const sun = new THREE.Vector3(-0.72, 0.07, 0.69).normalize();
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, toneMapped: false, depthWrite: false,
    uniforms: {
      uSun: { value: sun },
      uZenith: { value: lin(palette.tealDeep, 0.7) },
      uUpper: { value: lin(palette.teal, 0.85) },
      uHorizon: { value: lin(palette.dust, 1.9) },
      uGround: { value: lin(palette.rust, 0.55) },
      uGroundFar: { value: lin(palette.dust, 0.9) },
      uSkyline: { value: lin(palette.concreteShade, 0.6) },
      uSunCol: { value: TUNGSTEN.clone().multiplyScalar(40) },
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`
      varying vec3 vDir;
      uniform vec3 uSun, uZenith, uUpper, uHorizon, uGround, uGroundFar, uSkyline, uSunCol;
      void main() {
        vec3 d = normalize(vDir);
        float y = d.y;
        vec3 c;
        if (y >= 0.0) {
          c = mix(uHorizon, uUpper, smoothstep(0.0, 0.35, y));
          c = mix(c, uZenith, smoothstep(0.3, 0.95, y));
          float toSun = max(dot(d, uSun), 0.0);
          c += uHorizon * pow(toSun, 6.0) * 1.2;                 // the glow round the sun
          c += uSunCol * smoothstep(0.9985, 0.9995, toSun);      // the disc
          // a low skyline of concrete pylons and a dome, on the sun side
          float az = atan(d.z, d.x);
          float h = 0.025 + 0.02 * step(0.5, fract(az * 9.0)) + 0.05 * smoothstep(0.06, 0.0, abs(az - 2.2)) + 0.08 * step(abs(az - 2.55), 0.008);
          c = mix(c, uSkyline, step(y, h) * smoothstep(-0.2, 0.6, dot(d, uSun)));
        } else {
          c = mix(uGroundFar, uGround, smoothstep(0.0, 0.25, -y));
        }
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 64, 32), mat));
  return scene;
}

function bake(renderer, build, sigma) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const scene = build();
  const target = pmrem.fromScene(scene, sigma, 0.1, 100, { size: 256 });
  scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  pmrem.dispose();
  return target.texture;
}

// Returns the prefiltered environment texture for `kind` ('studio' or 'dusk'). Built on first
// call for this renderer (a few tens of milliseconds), then shared. Assign it to
// `scene.environment` (and set `scene.environmentIntensity` to taste: 1 is calibrated).
export function getEnvironment(renderer, kind = 'studio') {
  let entry = cache.get(renderer);
  if (!entry) { entry = {}; cache.set(renderer, entry); }
  if (!entry[kind]) {
    if (kind === 'studio') entry[kind] = bake(renderer, buildStudio, 0.02);
    else if (kind === 'dusk') entry[kind] = bake(renderer, buildDusk, 0.03);
    else throw new Error('getEnvironment: unknown kind ' + kind);
  }
  return entry[kind];
}

// Convenience: sets scene.environment (and the intensity) in one line.
export function applyEnvironment(scene, renderer, kind = 'studio', intensity = 1) {
  scene.environment = getEnvironment(renderer, kind);
  scene.environmentIntensity = intensity;
  return scene.environment;
}
