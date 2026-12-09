// Signs made from generated pictures: flat, front-on, spell-checked textures (made in
// tools/faq-bot/lab/out/wide/signage, cropped into mars-ask/textures/signage/) put on the things
// the Bureau already has. Only what no real geometry already says: the stickers on the
// air-handling unit, the paper at the lost property kiosk, a luggage tag on the cargo, and the
// Route 6 timetable in the bus shelter. Owner: the set dresser (dressing.js calls this).
//
//   const signs = await loadSigns(ctx);          // the textures (a missing one is logged, skipped)
//   attachSigns(signs, (title) => root);         // after the set is placed, before it is shown
//
// Each piece is a child of the object it is stuck to, placed in that object's own frame (three.js
// axes: +Y up, the model's front +Z), so it leans and turns with it. They take the Bureau's
// materials (core/materials.js) with the picture as their colour, so the same light, dust and
// fading reach them as reach the plate beside them. Paper and stickers have an alpha edge; they
// cast no shadow (they are a fraction of a millimetre thick).
//
// The crops (source sheet, box in pixels): stickers.png (112, 94)-(412, 394) INSPECTED and
// (112, 636)-(412, 936) ALIGNMENT: NOMINAL, as discs; tickets.png (470, 72)-(778, 309) NOW SERVING
// 047, (118, 348)-(590, 585) the ROUTE 6 tag, (658, 348)-(1128, 585) the MESA-OPTIMISERS tag, the
// paper keyed off the walnut backdrop; timetable.png whole, at 1024 x 768.

import * as THREE from 'three';
import { RoundedBoxGeometry } from '../../vendor/RoundedBoxGeometry.js';
import { enamel, chrome } from '../../core/materials.js';

const BASE = '/mars-ask/textures/signage/';
const D2R = Math.PI / 180;

// host: the placed object (its title in dressing.js). at: the centre of the piece in the host's
// frame. face: which way it faces in that frame. w: width in metres (the height follows the
// picture). roll: degrees about its own face. finish: vinyl (a sticker), paper, or case (the
// timetable, in an aluminium case).
const PIECES = [
  // the air-handling unit's service side, either side of GREAT FILTER. REPLACED MONTHLY.
  { tex: 'sticker_alignment.png', host: 'great_filter', at: [0.629, 0.62, 0.335], face: '+x', w: 0.15, roll: 4, finish: 'vinyl' },
  { tex: 'sticker_inspected.png', host: 'great_filter', at: [0.629, 0.61, -0.335], face: '+x', w: 0.14, roll: -7, finish: 'vinyl' },
  // the lost property kiosk: a queue ticket and somebody's luggage tag pinned to the left jamb
  { tex: 'ticket_047.png', host: 'lost_property', at: [-0.49, 1.47, 0.504], face: '+z', w: 0.13, roll: 3, finish: 'paper' },
  { tex: 'tag_route6.png', host: 'lost_property', at: [-0.49, 1.25, 0.504], face: '+z', w: 0.17, roll: -8, finish: 'paper' },
  // the cargo off the craft: a customs tag on the back of the top case, facing the terminal
  { tex: 'tag_mesa.png', host: 'crates', at: [-0.26, 0.655, -0.016], face: '-z', w: 0.15, roll: 6, finish: 'paper' },
  // the shelter: the timetable case on the pier's open face, under the route plate and the
  // lost-utility poster, facing along the shelter to its open end, where people arrive on foot
  { tex: 'timetable_route6.jpg', host: 'shelter', at: [-0.925, 0.84, -0.2], face: '+x', w: 0.56, finish: 'case' },
];

const TURN = { '+z': 0, '+x': 90, '-z': 180, '-x': -90 };

// One picture from mars-ask/textures/signage/, or null (logged) if it cannot be had. glTF
// models' own UVs want flipY false.
export function loadTexture(ctx, name, { flipY = true } = {}) {
  const aniso = Math.min(8, ctx.renderer && ctx.renderer.capabilities ? ctx.renderer.capabilities.getMaxAnisotropy() : 1);
  return new THREE.TextureLoader().loadAsync(BASE + name).then((t) => {
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = aniso;
    t.flipY = flipY;
    return t;
  }, (err) => {
    console.error('mars-ask dressing: could not load the texture', name, err);
    return null;
  });
}

export async function loadSigns(ctx) {
  const names = [...new Set(PIECES.map((p) => p.tex))];
  return new Map(await Promise.all(names.map(async (n) => [n, await loadTexture(ctx, n)])));
}

// The posters and the mosaic (models/art/) carry their pictures inside the GLB, and the page's
// Content-Security-Policy (img-src without blob:) stops the loader from decoding an embedded
// image: they would show blank. So their pictures are also kept as files here (art_*.jpg,
// extracted from the GLBs at 1024 px) and put on the art_* surfaces as an enamel, which also
// gives them the same fading and dust as the enamel signs beside them.
export function dressArt(root, map) {
  let n = 0;
  root.traverse((o) => {
    if (!o.isMesh || !o.material || !/^art_/.test(o.material.name || '')) return;
    o.material = enamel(0xffffff, { map, roughness: 0.55, clearcoat: 0.3, age: 0.6, fade: 0.5, chip: 0, rust: 0 });
    n++;
  });
  if (!n) console.error('mars-ask dressing: no art_ surface on', root.name);
}

function materialFor(finish, map) {
  const common = { map, chip: 0, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -10 };   // further off the surface: from 20 m the model's own grey notice showed through as a blob
  if (finish === 'paper') return enamel(0xffffff, { ...common, roughness: 0.86, clearcoat: 0, specularIntensity: 0.25, age: 0.8, fade: 0.6, rust: 0, alphaTest: 0.5 });
  if (finish === 'vinyl') return enamel(0xffffff, { ...common, roughness: 0.55, clearcoat: 0.25, age: 0.7, fade: 0.4, rust: 0, alphaTest: 0.5 });
  return enamel(0xffffff, { ...common, age: 0.5, fade: 0.35, rust: 0.15 });
}

// Puts every piece whose texture and host both arrived. hostOf(title) returns the placed root.
export function attachSigns(textures, hostOf) {
  let n = 0;
  for (const p of PIECES) {
    const map = textures.get(p.tex), host = hostOf(p.host);
    if (!map || !host) continue;   // a missing texture was logged; a missing host is not on this tier, or failed (logged)
    const img = map.image, h = p.w * img.height / img.width;
    const piece = new THREE.Group();
    piece.name = 'sign:' + p.tex.replace(/\.\w+$/, '');
    const face = new THREE.Mesh(new THREE.PlaneGeometry(p.w, h), materialFor(p.finish, map));
    face.receiveShadow = true;
    face.castShadow = false;
    if (p.finish === 'case') {
      // an aluminium case a little larger than the sheet, the sheet behind its glass line
      const box = new THREE.Mesh(new RoundedBoxGeometry(p.w + 0.04, h + 0.04, 0.026, 2, 0.008), chrome({ roughness: 0.35, rust: 0.3 }));
      box.position.z = -0.008;
      box.castShadow = true; box.receiveShadow = true;
      face.position.z = 0.0062;
      piece.add(box);
    }
    piece.add(face);
    piece.position.fromArray(p.at);
    piece.rotation.order = 'YXZ';
    piece.rotation.set(0, TURN[p.face] * D2R, (p.roll || 0) * D2R);
    host.add(piece);
    n++;
  }
  return n;
}
