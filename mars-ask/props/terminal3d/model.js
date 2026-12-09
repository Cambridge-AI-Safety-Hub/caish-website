// The Blender terminals (models/terminal.glb "A", models/terminal-b.glb "B"), swapped in for the
// coded terminal behind ?terminal=a or ?terminal=b so the two designs can be compared live.
// Owner: PROPS (terminal). Used by props/terminal3d.js only, and only with the flag set.
//
// What the page needs from the terminal is unchanged: screenAnchor at the centre of a glass
// SCREEN_WIDTH (1 m) wide and h tall, h following the DOM panel's shape. The model is fitted to
// that, not the other way round:
//  - scale: uniform, so the model's crt_screen is exactly 1 m wide (A 1/0.95, B 1/0.80);
//  - place: the model stands on its own plinth at the terminal's origin, and the coded wedge's
//    frame (`body`, which carries the CRT material, screenAnchor and the tube's light) moves to the
//    model's crt_screen: its bottom edge, leaning back the same 7 degrees. The director is told
//    the anchor moved (see refreshDock below);
//  - height: the model's screen is 5:6, the panel is whatever shape the viewport gives it, so the
//    upper unit is stretched along the glass in a band through the middle of the screen (as the
//    coded shell does), the roundels carried rigidly. The visible glass is then exactly 1 x h;
// The model's crt_screen quad is hidden: the coded CRT material is drawn in its rectangle (its
// warm-up, states and the exact ink at rest). crt_glass fades out as the tube comes up, so at
// rest nothing lies over the ink. The model's pilot lamp takes the coded lamp's material and glow.
// The model is dressed in the coded terminal's own materials, by glTF material name (models.js's
// shared set has orange peel on the mustard and the bezel, which sparkles at the dock: the coded
// shell turned it off for that reason). A name not in the table keeps the model's own material.

import * as THREE from 'three';
import { loadModel } from '../models.js';
import { glass, concrete } from '../../core/materials.js';
import { driftGeometry } from './parts.js';

const FILES = { a: 'terminal', b: 'terminal-b' };
const RIGID = new Set(['roundel_L', 'roundel_R']);   // carried along the glass, never stretched
const BAND = [0.25, 0.75];                            // the stretched band, as fractions of the screen height
const GLASS_OPACITY = 0.38;                           // models.js crt_glass

// ?terminal=a | b, anything else (or nothing): null, and nothing in this file runs.
export function terminalVariant() {
  try {
    const v = (new URLSearchParams(location.search).get('terminal') || '').toLowerCase();
    return v in FILES ? v : null;
  } catch { return null; }
}

// The director caches the dock pose and recomputes it on a viewport change. When the model
// arrives the screen anchor has moved, so the pose must be recomputed: the visual viewport's
// resize event does exactly that (core/director.js: dockCache = null, wake) and nothing else of
// consequence (terminal.js re-measures the keyboard, which is idempotent). Recomputing the pose
// also calls surface.aim(), which asks for the kept shadow map to be redrawn with the model in it.
function refreshDock() {
  const vv = window.visualViewport;
  (vv || window).dispatchEvent(new Event('resize'));
}

// opts: { ctx, variant, group, body, hide: [coded objects], screenMat, jewelMat, glowMat, sandMat,
//         spill: the tube's PointLight or null, materials: { glTF material name: coded material }, lean,
//         size: () => [w, h], power: () => number }
export function createModelTerminal(opts) {
  const { ctx, variant, group, body, hide, screenMat, jewelMat, glowMat, sandMat, lean } = opts;
  const codedBody = body.position.clone();
  const codedBulge = screenMat.uniforms.uBulge.value;
  const codedSpillZ = opts.spill ? opts.spill.position.z : 0;
  let model = null, disposed = false, seq = 0, tier = ctx.quality && ctx.quality.name === 'low' ? 'low' : 'high';

  function detach() {
    if (!model) return;
    const m = model;
    model = null;
    group.remove(m.root, m.drift);
    for (const g of m.geometries) g.dispose();
    for (const mat of m.own) mat.dispose();
    m.drift.geometry.dispose();
    for (const o of hide) o.visible = true;
    body.position.copy(codedBody);
    body.updateMatrix();
    screenMat.uniforms.uBulge.value = codedBulge;
    if (opts.spill) opts.spill.position.z = codedSpillZ;
  }

  function install(m) {
    const root = m.root;
    const need = (n) => {
      const node = m.node(n);
      if (!node) throw new Error(`terminal model has no node "${n}"`);
      return node;
    };
    // ---- dress it: the coded terminal's materials, by name ----
    const own = [];   // materials made here, disposed with the model
    let stoneV = null, stone = null;
    const dress = (mat, mesh) => {
      if (!mat) return mat;
      if (mat.name in opts.materials) return opts.materials[mat.name];
      if (mat.name === 'concrete') {
        // the board-by-board tone is baked into vertex colours
        const vc = !!mesh.geometry.getAttribute('color');
        if (vc && !stoneV) own.push(stoneV = concrete(ctx.palette.concrete, { dust: 0.3, tile: 1.2, vertexColors: true }));
        if (!vc && !stone) own.push(stone = concrete(ctx.palette.concrete, { dust: 0.3, tile: 1.2 }));
        return vc ? stoneV : stone;
      }
      return mat;
    };
    m.root.traverse((o) => {
      if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map((x) => dress(x, o)) : dress(o.material, o);
    });

    root.position.set(0, 0, 0); root.rotation.set(0, 0, 0); root.scale.setScalar(1);
    root.updateMatrixWorld(true);

    // ---- the screen's frame, from the node's extras (build.py writes them; README "Contract") ----
    const scr = need('crt_screen');
    const raw = scr.userData.screen_gltf || (m.node('terminal') && m.node('terminal').userData.screen_gltf);
    if (!raw) throw new Error('crt_screen carries no screen_gltf extras');
    const info = typeof raw === 'string' ? JSON.parse(raw) : raw;
    const C = new THREE.Vector3().fromArray(info.centre);
    const U = new THREE.Vector3().fromArray(info.up).normalize();
    const N = new THREE.Vector3().fromArray(info.normal).normalize();
    const W = info.width, H = info.height;
    // The page leans its glass back by `lean` about X; the model must agree, or the panel will not.
    const expectU = new THREE.Vector3(0, Math.cos(lean), -Math.sin(lean));
    if (!(W > 0.3 && H > 0.3) || U.distanceTo(expectU) > 2e-3 || Math.abs(U.dot(N)) > 1e-3) {
      throw new Error(`terminal model's screen is not the page's: ${raw}`);
    }
    // the node's world position must be the centre the extras give
    const sc = scr.getWorldPosition(new THREE.Vector3());
    if (sc.distanceTo(C) > 1e-3) throw new Error('crt_screen node and its extras disagree');
    const S = C.clone().addScaledVector(U, -H / 2);   // the bottom edge's centre, model units
    const a0 = BAND[0] * H, a1 = BAND[1] * H;
    const hw = W / 2, hh = H / 2;

    // The opening's corners: the model's are all but square (about 2 mm), the panel's are rounded
    // (3% of its width). Outside the panel's corner arc, but inside the opening, the CRT material
    // is discarded and the model's dark recess shows through: the same ink-dark as its bezel, so
    // the panel's rounded corner reads as the glass's. (Rounding the bezel's lip instead left a
    // bright sliver at the old corner.)
    const bezel = need('bezel');

    // ---- the deformable meshes: everything that reaches above the band's foot ----
    const X = new THREE.Vector3(1, 0, 0);
    const geometries = [];
    const deform = [];   // { mesh, base, frame: Float32Array [x a b] per vertex, nBase, toLocal, nToLocal }
    const rigid = [];
    const v = new THREE.Vector3(), n = new THREE.Vector3();
    root.traverse((o) => {
      if (!o.isMesh || o === scr) return;
      if (RIGID.has(o.name)) {
        const box = new THREE.Box3().setFromObject(o);
        const c = box.getCenter(new THREE.Vector3()).sub(S);
        rigid.push({ node: o, pos: o.position.clone(), a: c.dot(U), parentInv: new THREE.Matrix4().copy(o.parent.matrixWorld).invert() });
        return;
      }
      const pa = o.geometry.attributes.position;
      let reaches = false;
      for (let i = 0; i < pa.count && !reaches; i++) {
        v.fromBufferAttribute(pa, i).applyMatrix4(o.matrixWorld);
        if (v.sub(S).dot(U) > a0) reaches = true;
      }
      if (!reaches) return;
      const geo = o.geometry.clone();   // the cache's geometry is shared: deform a copy
      geo.userData.terminalCopy = true;
      o.geometry = geo; geometries.push(geo);
      const P = geo.attributes.position, Nn = geo.attributes.normal;
      const count = P.count;
      const base = new Float32Array(count * 3), frame = new Float32Array(count * 3), nBase = Nn ? new Float32Array(count * 3) : null;
      const nm = new THREE.Matrix3().getNormalMatrix(o.matrixWorld);
      for (let i = 0; i < count; i++) {
        v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld);
        base[i * 3] = v.x; base[i * 3 + 1] = v.y; base[i * 3 + 2] = v.z;
        const r = v.clone().sub(S);
        frame[i * 3] = r.dot(X); frame[i * 3 + 1] = r.dot(U); frame[i * 3 + 2] = r.dot(N);
        if (nBase) {
          n.fromBufferAttribute(Nn, i).applyMatrix3(nm).normalize();
          nBase[i * 3] = n.x; nBase[i * 3 + 1] = n.y; nBase[i * 3 + 2] = n.z;
        }
      }
      const toLocal = new THREE.Matrix4().copy(o.matrixWorld).invert();
      const nToLocal = new THREE.Matrix3().getNormalMatrix(toLocal);
      deform.push({ mesh: o, geo, base, frame, nBase, toLocal, nToLocal });
    });
    if (!deform.some((d) => d.mesh === bezel)) throw new Error('the bezel is not above the screen\'s foot');

    // ---- the parts that behave ----
    scr.visible = false;                          // the coded CRT draws this rectangle
    const glassNode = need('crt_glass');
    // no aged dust film on the tube's face (materials.js glass `film`): it would grey the dead
    // screen and the warm-up, and it is drawn whatever the opacity, so the fade could not lift it
    const glassMat = glass(ctx.palette.ink, { opacity: GLASS_OPACITY, film: 0 });
    own.push(glassMat);
    glassNode.material = glassMat;
    glassNode.castShadow = false; glassNode.receiveShadow = false;
    glassNode.renderOrder = 2;
    const lampNode = need('pilot_lamp');
    lampNode.material = jewelMat;                 // the coded lamp's colour logic drives it
    const lampGlow = new THREE.Sprite(glowMat);
    lampGlow.position.copy(lampNode.getWorldPosition(new THREE.Vector3())).add(new THREE.Vector3(0, 0.02, 0.012));
    root.add(lampGlow);

    // sand against the model's plinth, as against the coded one
    const plinthBox = new THREE.Box3().setFromObject(need('plinth'));
    const drift = new THREE.Mesh(new THREE.BufferGeometry(), sandMat);   // shaped in fit()
    drift.name = 'terminal-model-drift';
    drift.renderOrder = 1;
    drift.receiveShadow = true;

    // ---- the swap ----
    detach();
    model = { root, drift, geometries, own, glassMat, glassNode, lampGlow, deform, rigid, S, U, H, W, a0, a1, plinthBox, sizeKey: '' };
    root.name = 'terminal-model';
    for (const o of hide) o.visible = false;
    group.add(root, drift);
    screenMat.uniforms.uBulge.value = 0;          // flat: the model's own glass bulges in front of it
    fit(true);
    setPower(opts.power());
    refreshDock();
  }

  // Scale, place and stretch the model for the current screen size.
  function fit(force) {
    if (!model) return;
    const [w, h] = opts.size();
    // The tube's light: in the glass's own plane, not half a metre in front of it, so the model's
    // glossy crt_glass cannot mirror it as a bright dot in the middle of the warm-up (a light in
    // the plane of a surface adds nothing to it). It still lights the shelf, the lip and the recess.
    if (opts.spill) opts.spill.position.z = 0;
    const key = w.toFixed(5) + 'x' + h.toFixed(5);
    if (!force && key === model.sizeKey) return;
    model.sizeKey = key;
    const { root, deform, rigid, S, U, H, W, a0, a1 } = model;
    const s = w / W;
    root.scale.setScalar(s);
    root.updateMatrix();
    model.lampGlow.scale.setScalar(0.12 / s);
    // the coded wedge's frame onto the model's screen: its bottom edge, model units times s
    body.position.copy(S).multiplyScalar(s);
    body.updateMatrix();

    const dh = h / s - H, k = (a1 - a0 + dh) / (a1 - a0);
    const shift = (a) => (a <= a0 ? 0 : a >= a1 ? dh : (a - a0) * (k - 1));
    const p = new THREE.Vector3(), q = new THREE.Vector3();
    for (const d of deform) {
      const P = d.geo.attributes.position.array, Nn = d.geo.attributes.normal ? d.geo.attributes.normal.array : null;
      const count = d.base.length / 3;
      for (let i = 0; i < count; i++) {
        const a = d.frame[i * 3 + 1];
        p.set(d.base[i * 3], d.base[i * 3 + 1], d.base[i * 3 + 2]).addScaledVector(U, shift(a)).applyMatrix4(d.toLocal);
        P[i * 3] = p.x; P[i * 3 + 1] = p.y; P[i * 3 + 2] = p.z;
        if (Nn) {
          q.set(d.nBase[i * 3], d.nBase[i * 3 + 1], d.nBase[i * 3 + 2]);
          if (a > a0 && a < a1) {
            // a stretch by k along U: normals take 1/k along U
            const nu = q.dot(U);
            q.addScaledVector(U, nu / k - nu).normalize();
          }
          q.applyMatrix3(d.nToLocal).normalize();
          Nn[i * 3] = q.x; Nn[i * 3 + 1] = q.y; Nn[i * 3 + 2] = q.z;
        }
      }
      d.geo.attributes.position.needsUpdate = true;
      if (Nn) d.geo.attributes.normal.needsUpdate = true;
      d.geo.computeBoundingSphere();
      d.geo.computeBoundingBox();
    }
    for (const r of rigid) {
      // U in the parent's frame (transformDirection normalises), times the shift at its centre
      p.copy(U).transformDirection(r.parentInv).multiplyScalar(shift(r.a));
      r.node.position.copy(r.pos).add(p);
    }
    // the sand drift, in the terminal's own frame (the root's scale applied by hand)
    const pb = model.plinthBox;
    const R = s * (pb.max.x - pb.min.x) / 2, top = s * pb.max.y;
    if (model.driftKey !== s) {
      model.drift.geometry.dispose();
      model.drift.geometry = driftGeometry(ctx.palette, top, R);
      model.drift.position.set(s * (pb.max.x + pb.min.x) / 2, 0, s * (pb.max.z + pb.min.z) / 2);
      model.driftKey = s;
    }
  }

  // The tube's power, 0..1: the glass fades out as the tube comes up, so at rest the CRT
  // material's ink is all there is under the DOM panel.
  function setPower(power) {
    if (!model) return;
    const g = 1 - THREE.MathUtils.smoothstep(power, 0.55, 0.95);
    model.glassNode.visible = g > 0.001;
    model.glassMat.opacity = GLASS_OPACITY * g;
    if (model.glassMat.userData.bureau) model.glassMat.userData.bureau.uSheen.value = g;
  }

  function attach(t) {
    const my = ++seq;
    // ownMaterials: the glTF's materials keep their names, so they can be matched to the coded set
    loadModel(FILES[variant], { tier: t, ownMaterials: true }).then((m) => {
      if (disposed || my !== seq || !m) return;
      try { install(m); } catch (err) {
        // the copies made for this model are dropped with it
        m.root.traverse((o) => { if (o.isMesh && o.geometry && o.geometry.userData.terminalCopy) o.geometry.dispose(); });
        console.error('mars-ask terminal: the terminal model could not be fitted; keeping the coded terminal.', err);
        detach();
        refreshDock();
      }
    });
  }
  attach(tier);
  // A has a light version for the low tier (models.js HAS_LOW); B has one file only.
  const off = ctx.events && ctx.events.on ? ctx.events.on('quality:change', ({ tier: next } = {}) => {
    const want = next === 'low' ? 'low' : 'high';
    if (want === tier) return;
    tier = want;
    if (variant === 'a') attach(tier);   // the current model stays until the new one has arrived
  }) : null;

  return {
    setScreenSize() { fit(false); },
    setPower,
    get active() { return !!model; },
    dispose() {
      disposed = true;
      if (off) off();
      if (model) {
        // the model's materials and remaining geometry are the models.js cache's: only unhooked
        const m = model;
        model = null;
        group.remove(m.root, m.drift);
        for (const g of m.geometries) g.dispose();
        for (const mat of m.own) mat.dispose();
        m.drift.geometry.dispose();
      }
    },
  };
}
