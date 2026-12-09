// The Bureau's light: one grade of light for every scene. Owner: look lead.
// See art-direction.md "The look: Light". It is always late afternoon in the Bureau: a warm
// tungsten key, low and from the side, a teal fill from the sky, a warm bounce from the ground,
// and soft brown shadows (never black).
//
// const rig = bureauLights(scene, ctx, { target: new THREE.Vector3(0, 1, 0), radius: 6 });
// shadowed(mesh);                 // casts and receives soft shadows (high tier)
// rig.follow(vector3)             // keep the shadow box centred on something that moves

import * as THREE from 'three';
import { palette } from './palette.js';

const TUNGSTEN = 0xffdcb8;
// The sky fill: teal, greyed so that dust and cream lit from above stay warm instead of olive.
const SKY_FILL = 0x7d9c96; // the key's colour (display sRGB): about 3000 K, warmed by the grade

// scene: a THREE.Scene. ctx: the director's ctx (for ctx.quality.shadows). Options:
//   target     Vector3, what the key aims at and the shadow box centres on (default origin)
//   radius     metres: half the size of the area that receives sharp-enough shadows (default 6)
//   azimuth    degrees, where the key comes from, measured from +Z towards -X (default 55:
//              from camera left and a little in front, for a camera looking down -Z)
//   elevation  degrees above the horizon (default 20: low)
//   key        intensity of the key (default 2.4)
//   fill       intensity of the teal sky fill (default 0.55)
//   bounce     intensity of the warm ground bounce (default 0.3)
//   softness   shadow blur radius in shadow-map texels (default 6)
//   shadowStrength 0..1, how dark shadows get before the fill (default 0.82)
//   sky, ground  colours of the fill hemisphere (default a greyed teal, and rust)
export function bureauLights(scene, ctx, opts = {}) {
  const {
    target = new THREE.Vector3(), radius = 6, azimuth = 55, elevation = 20,
    key = 2.4, fill = 0.55, bounce = 0.3, softness = 6, shadowStrength = 0.82,
    sky = SKY_FILL, ground = palette.rust, keyColor = TUNGSTEN,
  } = opts;
  const shadows = !!(ctx && ctx.quality && ctx.quality.shadows);

  const group = new THREE.Group();
  group.name = 'bureau-lights';

  const keyLight = new THREE.DirectionalLight(keyColor, key);
  keyLight.name = 'bureau-key';
  const az = THREE.MathUtils.degToRad(azimuth), el = THREE.MathUtils.degToRad(elevation);
  const dir = new THREE.Vector3(-Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  const distance = radius * 4;
  keyLight.target.position.copy(target);
  keyLight.position.copy(target).addScaledVector(dir, distance);
  if (shadows) {
    keyLight.castShadow = true;
    const s = keyLight.shadow;
    s.mapSize.set(1024, 1024);
    s.camera.left = -radius; s.camera.right = radius; s.camera.top = radius; s.camera.bottom = -radius;
    s.camera.near = 0.5; s.camera.far = distance + radius * 2;
    s.radius = softness;
    s.intensity = shadowStrength;
    // Soft PCF at a low sun is prone to acne stripes. The materials draw back faces into the
    // shadow map (shadowSide BackSide), which removes most of it; these cover the rest.
    const texel = (2 * radius) / 1024;
    s.bias = -0.0006;
    s.normalBias = texel * 2.5;
    s.camera.updateProjectionMatrix();
  }
  group.add(keyLight, keyLight.target);

  // the sky fill: teal from above, a warm bounce from below
  const hemi = new THREE.HemisphereLight(sky, ground, fill);
  hemi.name = 'bureau-fill';
  group.add(hemi);

  // the bounce: a broad, weak warm light from opposite the key and below, so the shadow side of
  // a glossy body holds colour instead of going to walnut-black
  const bounceLight = new THREE.DirectionalLight(palette.tangerine, bounce);
  bounceLight.name = 'bureau-bounce';
  bounceLight.position.copy(target).add(new THREE.Vector3(-dir.x, -0.35, -dir.z).multiplyScalar(distance));
  bounceLight.target.position.copy(target);
  group.add(bounceLight, bounceLight.target);

  scene.add(group);

  const offset = keyLight.position.clone().sub(target);
  return {
    group, key: keyLight, fill: hemi, bounce: bounceLight,
    // Moves the key (and its shadow box) to centre on `v`, keeping the same direction.
    follow(v) {
      keyLight.target.position.copy(v);
      keyLight.position.copy(v).add(offset);
      bounceLight.target.position.copy(v);
    },
    dispose() { scene.remove(group); if (keyLight.shadow.map) keyLight.shadow.map.dispose(); },
  };
}

// Marks a mesh (or every mesh under a group) to cast and receive the key's soft shadow.
// Free on the low tier, where the renderer has no shadow map. Ground and floors: receive only
// (shadowed(ground, { cast: false })), they have nothing to cast on and would self-shadow.
export function shadowed(object, { cast = true, receive = true } = {}) {
  object.traverse((o) => { if (o.isMesh) { o.castShadow = cast; o.receiveShadow = receive; } });
  return object;
}

// Called once by the director: turns the shadow map on for tiers that have shadows.
export function configureShadows(renderer, quality) {
  renderer.shadowMap.enabled = !!quality.shadows;
  renderer.shadowMap.type = THREE.PCFShadowMap; // r187: PCF with a Vogel disc, soft via shadow.radius
}
