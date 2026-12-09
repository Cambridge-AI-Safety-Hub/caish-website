// Loads the Blender-built models (/mars-ask/models/*.glb) and dresses them in the Bureau's
// shared materials, so a modelled object and a coded one take the same light and grade.
// The models are built by the scripts in tools/faq-bot/models/. Each surface in a model carries
// a material NAME (lacquer_mustard, chrome, glass_teal ...): the table below turns a name into
// one of the materials from core/materials.js. A name that is not in the table keeps the
// material the model came with.
//
// Wear: every finish here shows its years through core/materials.js's age controls, worked out
// in world space, so no model needs UVs and each object ages by its own zone (set by the
// surface's sand module). The exceptions are decided here, by name: the sign lettering
// (bezel_ink) takes little and never chips, so every notice stays legible; the CRT's glass and
// screen take none.
//
//   const craft = await loadModel('craft', { tier: 'high' });
//   scene.add(craft.root);
//   craft.node('wheel_fl')            // a named part, or null
//   craft.nodes('wheel_')             // every part whose name starts with this
//   craft.glow(1.4)                   // brightness of every lamp surface
//
// loadModel never throws for a missing or broken file: it resolves to null and logs why, and the
// caller keeps whatever it was showing before.

import * as THREE from 'three';
import { GLTFLoader } from '../vendor/GLTFLoader.js';
import { plastic, lacquer, enamel, chrome, rubber, glass, concrete, phosphor } from '../core/materials.js';
import { palette } from '../core/palette.js';
import { shadowed } from '../core/lights.js';

// Thin layers that lie on or just over another surface (lettering and marks on a plate, glass over
// a dial) are drawn a few depth steps nearer the eye, so that from a distance they do not fight
// the surface under them and break up into shards (seen on the bus shelter's clock, 9 Dec 2026).
function lifted(material, factor, units, { noDepthWrite = false } = {}) {
  material.polygonOffset = true; material.polygonOffsetFactor = factor; material.polygonOffsetUnits = units;
  if (noDepthWrite) material.depthWrite = false;
  return material;
}

const BASE = '/mars-ask/models/';
const loader = new GLTFLoader();
const pending = new Map(); // url -> Promise<gltf scene | null>
let kit = null;

function materials() {
  if (kit) return kit;
  const lamp = phosphor(0xffd9a0, { intensity: 1.4 });
  kit = {
    lacquer_mustard: plastic(palette.mustard),
    lacquer_tangerine: lacquer(palette.tangerine),
    enamel_cream: enamel(palette.cream),
    enamel_teal: enamel(palette.teal, { fade: 0.9 }),
    chrome: chrome(),
    rubber: rubber(),
    rubber_cable: rubber(palette.walnut),
    glass_teal: lifted(glass(palette.teal), -3, -6, { noDepthWrite: true }),
    crt_glass: glass(palette.ink, { opacity: 0.38, film: 0 }),
    interior_dark: enamel(palette.walnut, { age: 0.25, chip: 0, rust: 0 }),
    // the lettering and the dark faces of signs: a little dust, never a chip or a streak
    bezel_ink: lifted(enamel(palette.ink, { age: 0.35, chip: 0, rust: 0, fade: 0.3 }), -1.5, -3),
    jet_nozzle: chrome({ roughness: 0.35, rust: 0.2 }),
    keycap_tangerine: plastic(palette.tangerine, { coat: 0.5, age: 0.5, chip: 0 }),
    keycap_cream: plastic(palette.cream, { coat: 0.5, age: 0.5, chip: 0 }),
    vinyl_tangerine: enamel(palette.tangerine, { fade: 1.2, chip: 0.4, rust: 0 }),
    concrete: concrete(),
    // The datacentre's (models/datacenter_y): red-oxide primer that never got its top coat, and
    // sintered or loose regolith (it carries a tone per printed course in COLOR_0, as concrete does).
    steel_primer: enamel(0x8c3b26, { roughness: 0.62, clearcoat: 0, fade: 0.6, chip: 0.3, rust: 0.8 }),
    regolith: enamel(0xb58a70, { roughness: 0.93, clearcoat: 0, specularIntensity: 0.3, fade: 0, chip: 0, rust: 0 }),
    // The street furniture's extra finishes.
    enamel_red: enamel(0xb5321f, { fade: 1 }),
    enamel_blue: enamel(0x2b4a78, { fade: 0.9 }),
    brass: chrome({ roughness: 0.3, color: 0xb08a3c, rust: 0.5, rustColor: 0x4f6a52 }), // verdigris
    timber: enamel(0x6b4a2f, { roughness: 0.8, fade: 1.3, chip: 0, rust: 0.3, rustColor: 0x4a3a30 }),
    hessian: enamel(0xb39a6b, { roughness: 0.95, fade: 0.8, chip: 0, rust: 0 }),
    foliage: enamel(0x3f5a3a, { roughness: 0.9, fade: 1.2, chip: 0, rust: 0 }),
    wicker: enamel(0xb08d57, { roughness: 0.85, fade: 1.0, chip: 0, rust: 0 }),
    lamp_glow: lamp,
    pilot_lamp: phosphor(palette.phosphor, { intensity: 1.6 }),
    crt_screen: new THREE.MeshBasicMaterial({ color: palette.ink }),
  };
  return kit;
}

function fetchScene(url) {
  if (!pending.has(url)) {
    pending.set(url, loader.loadAsync(url).then(
      (gltf) => gltf.scene,
      (err) => {
        console.warn(`mars-ask models: could not load ${url}: ${err && err.message ? err.message : err}`);
        pending.delete(url);
        return null;
      },
    ));
  }
  return pending.get(url);
}

// Start downloading a model without waiting for it.
// The big models have a lighter "-low" file for weak devices. Small props have one file only.
const HAS_LOW = new Set(['craft', 'terminal', 'omnibus', 'courier', 'tanker', 'datacenter_y', 'datacenter_y_b', 'statue_buck_c', 'statue_buck_c_bust']);
const urlFor = (name, tier) => BASE + name + (tier === 'low' && HAS_LOW.has(name) ? '-low' : '') + '.glb';

export function preloadModel(name, { tier = 'high' } = {}) {
  fetchScene(urlFor(name, tier));
}

export async function loadModel(name, { tier = 'high', ownMaterials = false, shadows = true } = {}) {
  const scene = await fetchScene(urlFor(name, tier));
  if (!scene) return null;
  const root = scene.clone(true);
  const byName = new Map();
  const lamps = [];
  const mats = materials();
  root.traverse((node) => {
    if (node.name) byName.set(node.name, node);
    if (!node.isMesh) return;
    const swap = (m) => {
      if (!m) return m;
      if (m.name === 'lamp_glow' || m.name === 'pilot_lamp') lamps.push(node);
      if (ownMaterials || !(m.name in mats)) return m;
      // Concrete keeps the model's baked board-by-board tone variation (regolith its courses).
      if ((m.name === 'concrete' || m.name === 'regolith') && node.geometry.getAttribute('color')) {
        const c = mats[m.name].clone();
        c.vertexColors = true;
        return c;
      }
      return mats[m.name];
    };
    node.material = Array.isArray(node.material) ? node.material.map(swap) : swap(node.material);
    if (shadows) shadowed(node);
  });

  return {
    root,
    node: (n) => byName.get(n) || null,
    nodes: (prefix) => [...byName.entries()].filter(([n]) => n.startsWith(prefix)).map(([, node]) => node),
    lamps,
    // Lamp surfaces share one material per kind, so this dims or brightens them together.
    glow(level) {
      mats.lamp_glow.color.set(0xffd9a0).multiplyScalar(level);
      return this;
    },
  };
}
