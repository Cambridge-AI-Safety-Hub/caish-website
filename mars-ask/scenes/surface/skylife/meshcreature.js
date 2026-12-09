// The other shoggoths: the same animal of the upper air, in two other shapes. Owner: SKYLIFE.
//
//   ?shog=b   the filing-cabinet hermit: a glossy teal bean-bag of a thing carrying a mustard
//             three-drawer cabinet on its back (models/lab/shoggoth_filing.glb)
//   ?shog=c   the Bureau dirigible: a cream and teal airship that is alive, with a skirt of
//             tentacles where the gondola should be (models/lab/shoggoth_dirigible.glb)
//
// Both are single rigid meshes from image-to-3D (Hunyuan3D-2mini), coloured per vertex. They are
// made to feel alive on the GPU, without rebuilding the mesh:
//   bob and roll   an inner pivot rises and falls and rolls slowly (the caller owns the root)
//   breathing      the soft parts swell and settle about the body's centre (the cabinet does not)
//   sway           everything below the body's centre bends with a travelling wave, weighted by
//                  how far below it is and phased by position, so the tentacles ripple one after
//                  another; and they trail behind the way it is going (the caller's `trail`)
//   the dirigible  noses up and down over a minute or so, as a ship riding a slow air does
// The hermit's drawers are fused into the cabinet (the mesh is one piece), so none slides.
//
// It is lit and hazed exactly as the coded shoggoth is (shade.js's slLight, the sky's colour for
// the haze, and its own depth band beyond the skyline), and it takes the same contract: group,
// uniforms.uDepth, update(t, camera, haze, trail), dispose(). Its front is turned to MASK_DIR,
// where the coded one wears its mask, so whatever turns the mask to the visitor (skylife.js,
// finale.js) turns this one's face too.
// Units as the coded one: about 1 is the body's radius; the caller scales the group.

import * as THREE from 'three';
import { loadModel, preloadModel } from '../../../props/models.js';
import { NOISE_GLSL, LIGHT_GLSL, lightUniforms } from './shade.js';
import { MASK_DIR } from './shoggoth.js';

// In the mesh's own units (both are about 4 high, origin at the centre of the bounding box).
//   centre   the body's centre (the origin of the creature)
//   size     the scale from mesh units to creature units
//   front    the side turned to MASK_DIR
//   face     where its eyes are: placed where the coded one's mask sits, so that the finale's
//            last pose (finale.js, ?finale=c), framed for the mask, frames this face
//   sway     [where the bend starts, below the centre; length to full bend; amplitude at full bend;
//            waves per unit], all in mesh units
//   rigid    [y from, y to]: above this the body does not breathe (the cabinet, the fins)
//   hard     the vertices that are lacquer, not flesh: no light through them
export const KINDS = {
  b: {
    name: 'lab/shoggoth_filing', title: 'filing-cabinet hermit',
    centre: [0, -0.15, 0], size: 1.0, front: [-1, 0, 1.1], face: [-0.6, 0.25, 0.85],
    sway: [-0.1, 1.9, 0.16, 2.6], trailGain: 1.3, rigid: [0.45, 0.95],
    breath: 0.03, bob: 0.07, roll: 0.06, pitch: 0,
    hard: (p, c) => p.y > 0.55 && c.r > 0.3 && c.b < c.r * 0.72,
    facing: 'visitor',
  },
  c: {
    name: 'lab/shoggoth_dirigible', title: 'Bureau dirigible',
    centre: [0, 0.55, 0], size: 0.56, front: [-1, 0, 0], face: [-3.5, 0.5, 0],
    sway: [-1.1, 1.9, 0.3, 1.8], trailGain: 1.6, rigid: [9, 10],
    breath: 0.018, bob: 0.05, roll: 0.035, pitch: 0.07,
    hard: (p) => p.y > -0.9,
    facing: 'travel',
  },
};

export function kindFor(code) { return KINDS[code] || null; }
export function preloadCreature(code) { const k = KINDS[code]; if (k) preloadModel(k.name); }

const VERT = /* glsl */ `
uniform float uTime, uBreath;
uniform vec3 uTrailM;
uniform vec4 uSway;
uniform vec2 uRigid;
attribute vec3 aCol;
attribute float aHard;
varying vec3 vCol, vN, vWorld, vObj;
varying float vHard, vBend;
void main() {
  vec3 p = position;
  // how far below the body's centre: 0 at the bend's start, 1 at full bend
  float below = clamp((uSway.x - p.y) / uSway.y, 0.0, 1.0);
  float w = pow(below, 1.6);
  // breathing: the soft body swells about its centre; the cabinet (or the fins) does not
  float soft = 1.0 - smoothstep(uRigid.x, uRigid.y, p.y);
  float br = uBreath * (0.65 * sin(uTime * 0.85) + 0.35 * sin(uTime * 0.31 + 1.3)) * soft * (1.0 - 0.6 * w);
  p *= vec3(1.0 + br, 1.0 + br * 0.7, 1.0 + br);
  // the travelling wave: it runs down from the body, each part a little behind its neighbour
  float ph = dot(position.xz, vec2(1.7, 2.3));
  float k = uSway.w;
  vec2 d = vec2(sin(uTime * 0.9 + ph - position.y * k),
                cos(uTime * 0.7 + ph * 1.3 - position.y * k * 0.8));
  p.xz += d * uSway.z * w;
  p.y += 0.25 * uSway.z * w * sin(uTime * 0.6 + ph * 0.7);
  // and it all trails behind the way it is going
  p += uTrailM * w * w;
  vBend = w;
  vObj = position;
  vCol = pow(max(aCol, vec3(0.0)), vec3(1.0 / 2.2));
  vHard = aHard;
  vN = normalize(mat3(modelMatrix) * normal);
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

// The coded shoggoth's own depth band and haze (skylife/shoggoth.js), unchanged.
const FRAG = /* glsl */ `
${NOISE_GLSL}
${LIGHT_GLSL}
uniform vec4 uDepth;
uniform float uHaze;
void slDepth(vec3 world, float nudge) {
  float d = length(world - cameraPosition) - nudge;
  gl_FragDepth = mix(uDepth.z, uDepth.w, clamp((d - uDepth.x + uDepth.y) / (2.0 * uDepth.y), 0.0, 1.0));
}
varying vec3 vCol, vN, vWorld, vObj;
varying float vHard, vBend;
void main() {
  slDepth(vWorld, 0.0);
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(cameraPosition - vWorld);
  // the colours were projected from a front-lit picture: a little of that light is taken back out
  vec3 alb = vCol * (0.92 + 0.12 * sl_noise(vObj * 23.0));
  float flesh = 1.0 - vHard;
  float thin = mix(0.08, 0.6 * smoothstep(-0.2, 0.6, 1.0 - dot(N, V)), flesh);
  vec3 col = slLight(alb, N, V, thin, mix(60.0, 34.0, flesh), mix(0.45, 0.32, flesh), mix(0.6, 0.85, flesh));
  vec3 vd = normalize(vWorld - cameraPosition);
  col = mix(col, skyColor(normalize(vec3(vd.x, max(vd.y, 0.004), vd.z)), 0.0), uHaze);
  gl_FragColor = vec4(col, 1.0);
}`;

export function createMeshCreature({ atmo, kind, onReady }) {
  const K = KINDS[kind];
  if (!K) throw new Error(`mars-ask skylife: no creature "${kind}"`);
  const S = K.size;
  const u = {
    ...lightUniforms(atmo),
    uTime: { value: 0 }, uHaze: { value: 0.3 }, uBreath: { value: K.breath },
    uTrailM: { value: new THREE.Vector3() },
    uSway: { value: new THREE.Vector4(K.sway[0] * S, K.sway[1] * S, K.sway[2] * S, K.sway[3] / S) },
    uRigid: { value: new THREE.Vector2((K.rigid[0] - K.centre[1]) * S, (K.rigid[1] - K.centre[1]) * S) },
    uDepth: { value: new THREE.Vector4(2000, 250, 0.99, 0.999) },
  };
  const group = new THREE.Group();
  group.name = 'shoggoth';
  const pivot = new THREE.Group();
  group.add(pivot);
  // the mesh's front turned to MASK_DIR
  const yaw0 = Math.atan2(MASK_DIR.x, MASK_DIR.z) - Math.atan2(K.front[0], K.front[2]);
  let mesh = null, geo = null, mat = null, disposed = false, triangles = 0;

  loadModel(K.name, { ownMaterials: true, shadows: false }).then((m) => {
    if (disposed) return;
    if (!m) { console.warn(`mars-ask skylife: the ${K.title} (?shog=${kind}) did not load; no shoggoth in the sky`); return; }
    let src = null;
    m.root.traverse((o) => { if (o.isMesh && !src) src = o; });
    if (!src) { console.warn(`mars-ask skylife: ${K.name}.glb has no mesh`); return; }
    src.updateWorldMatrix(true, false);
    geo = src.geometry.clone().applyMatrix4(src.matrixWorld);
    const col = geo.getAttribute('color'), pos = geo.getAttribute('position');
    if (!col) throw new Error(`mars-ask skylife: ${K.name}.glb has no vertex colours`);
    const hard = new Float32Array(pos.count), p = new THREE.Vector3(), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i);
      c.setRGB(col.getX(i), col.getY(i), col.getZ(i));
      hard[i] = K.hard(p, c) ? 1 : 0;
    }
    geo.setAttribute('aCol', col);
    geo.setAttribute('aHard', new THREE.BufferAttribute(hard, 1));
    geo.deleteAttribute('color');
    geo.translate(-K.centre[0], -K.centre[1], -K.centre[2]).scale(S, S, S);
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    geo.boundingSphere.radius *= 1.2;     // the sway and the trail reach past the rest pose
    triangles = (geo.index ? geo.index.count : pos.count) / 3;
    mat = new THREE.ShaderMaterial({ uniforms: u, vertexShader: VERT, fragmentShader: FRAG, toneMapped: false, fog: false, side: THREE.DoubleSide });
    mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'shoggoth_' + kind;
    mesh.castShadow = false; mesh.receiveShadow = false;
    mesh.rotation.set(0, yaw0, 0, 'YXZ');
    // the face where the mask would be (about 1.3 out along MASK_DIR)
    const face = new THREE.Vector3(...K.face).sub(new THREE.Vector3(...K.centre)).multiplyScalar(S).applyEuler(mesh.rotation);
    mesh.position.copy(MASK_DIR).multiplyScalar(1.3).sub(face);
    pivot.add(mesh);
    if (onReady) onReady(group);
  });

  const qInv = new THREE.Quaternion();
  return {
    group,
    uniforms: u,
    kind,
    facing: K.facing,
    get triangles() { return triangles; },
    // t: seconds (frozen under reduced motion). trail: drag in the group's space (the way it is
    // not going), as for the coded shoggoth; null keeps the last.
    update(t, camera, haze, trail) {
      u.uTime.value = t;
      u.uHaze.value = haze;
      // bob and roll, out of step with each other
      pivot.position.set(0, K.bob * (Math.sin(t * 0.47) + 0.35 * Math.sin(t * 1.13 + 0.8)), 0);
      pivot.rotation.set(K.roll * 0.6 * Math.sin(t * 0.23 + 1.1), 0, K.roll * Math.sin(t * 0.31), 'YXZ');
      if (mesh) {
        // the dirigible noses up, and down, and up
        const pitch = K.pitch ? -K.pitch * (0.55 + 0.45 * Math.sin(t * 0.083) + 0.25 * Math.sin(t * 0.21 + 2.0)) : 0;
        mesh.rotation.set(0, yaw0, pitch, 'YXZ');
        if (trail) {
          qInv.copy(pivot.quaternion).multiply(mesh.quaternion).invert();
          u.uTrailM.value.copy(trail).applyQuaternion(qInv).multiplyScalar(K.trailGain);
        }
      }
      group.updateMatrixWorld();
      // the depth band: beyond the farthest building, short of the sky dome (as the coded one)
      const nr = camera.near, fr = camera.far, at = (z) => (fr / (fr - nr)) * (1 - nr / z);
      const cd = camera.position.distanceTo(group.position);
      u.uDepth.value.set(cd, group.scale.x * 5.0, at(1200), at(Math.min(4000, fr * 0.66)));
    },
    dispose() {
      disposed = true;
      if (mesh) { pivot.remove(mesh); geo.dispose(); mat.dispose(); mesh = null; }
    },
  };
}
