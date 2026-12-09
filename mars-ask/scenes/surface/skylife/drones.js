// The demonstration: four small autonomous drones lobbying for themselves. Owner: SKYLIFE.
//
// The Bureau's product language gone feral: moulded lozenge shells with a tangerine belt, twin
// ducted fans on chrome outriggers, a dark visor at the nose and an amber pilot lamp on top,
// but scuffed, dusty and patched (a replacement duct in the wrong colour, a whole shell from
// another batch, a strip of tape, a bent whip aerial). They fly in a loose line, each one bobbing
// a beat after the one before (they are pleased with themselves), holding up a bedsheet on
// four lines. The sheet sags between them and ripples along its length.
//
// Local frame of the flight: x along the banner (the lettering reads +x), y up, z towards the
// side the lettering faces. dir = +1 flies towards +x, -1 towards -x.

import * as THREE from 'three';
import { plastic, lacquer, enamel, chrome, phosphor } from '../../../core/materials.js';
import { hazed } from '../sky.js';
import { LIGHT_GLSL, lightUniforms, srgb, glowTexture } from './shade.js';
import { bannerTexture } from './lettering.js';

export const BANNER = { length: 16, height: 2.5, tether: 1.7, drones: 4 };

const TIERS = {
  high: { lathe: 22, duct: [20, 6], banner: [96, 12], tex: [2048, 320] },
  low: { lathe: 10, duct: [12, 4], banner: [48, 6], tex: [1024, 160] },
};

// The shell in two mouldings, like the craft: a mustard dome over a cream pan, meeting at the
// tangerine belt.
function shellGeometry(segs, part) {
  const prof = part === 'top'
    ? [[0.372, 0.0], [0.36, 0.06], [0.32, 0.12], [0.25, 0.18], [0.16, 0.225], [0.07, 0.245], [0, 0.25]]
    : [[0, -0.15], [0.12, -0.145], [0.24, -0.12], [0.32, -0.08], [0.36, -0.035], [0.372, 0.0]];
  const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), segs);
  g.scale(1.4, 1, 1);
  return g;
}
const DRONE_SCALE = 2.0;

function rotorTexture() {
  const S = 128, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.translate(S / 2, S / 2);
  for (const a0 of [0, Math.PI]) {
    const grd = g.createConicGradient ? g.createConicGradient(a0, 0, 0) : null;
    g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, S / 2, a0, a0 + 1.1); g.closePath();
    g.fillStyle = 'rgba(40,28,20,0.7)';
    if (grd) { grd.addColorStop(0, 'rgba(40,28,20,0.85)'); grd.addColorStop(0.17, 'rgba(40,28,20,0)'); grd.addColorStop(1, 'rgba(40,28,20,0)'); g.fillStyle = grd; }
    g.fill();
  }
  g.fillStyle = 'rgba(30,20,14,0.9)'; g.beginPath(); g.arc(0, 0, S * 0.07, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function bannerMaterial(atmo, tex, segs) {
  const u = {
    ...lightUniforms(atmo),
    tBanner: { value: tex },
    uA: { value: Array.from({ length: BANNER.drones }, () => new THREE.Vector3()) },
    uLen: { value: BANNER.length }, uH: { value: BANNER.height },
    uTime: { value: 0 }, uDir: { value: 1 }, uFlap: { value: 1 }, uSag: { value: 0.75 },
  };
  const m = new THREE.ShaderMaterial({
    uniforms: u, side: THREE.DoubleSide, toneMapped: false, fog: false,
    vertexShader: /* glsl */ `
      uniform vec3 uA[${BANNER.drones}];
      uniform float uLen, uH, uTime, uDir, uFlap, uSag;
      varying vec2 vUv;
      varying vec3 vWorld;
      void main() {
        float u = uv.x, v = 1.0 - uv.y;               // v = 0 along the top edge
        float fu = u * ${(BANNER.drones - 1).toFixed(1)};
        int i = int(min(floor(fu), ${(BANNER.drones - 2).toFixed(1)}));
        float f = fu - float(i);
        vec3 top = mix(uA[i], uA[i + 1], f);
        top.y -= uSag * sin(3.14159 * f);              // the hem sags between the lines
        float x = u * uLen;
        float trail = uDir > 0.0 ? 1.0 - u : u;        // the free end flutters most
        float ph = 6.2832 * x / 4.6 + uDir * uTime * 4.6;
        float amp = (0.14 + 0.5 * v) * (0.55 + 0.9 * trail) * uFlap;
        vec3 p = top + vec3(0.0, -v * uH, 0.0);
        p.z += amp * sin(ph) + 0.12 * v * sin(ph * 0.47 + 1.3 + uTime * 1.9);
        p.y += 0.07 * v * sin(ph * 1.3 + 0.7) * uFlap;
        p.x += -uDir * v * v * uH * 0.16 * uFlap;     // the bottom hem streams back
        p.y += v * v * 0.25 * uFlap;                   // and lifts a little in the wind
        vUv = vec2(u, uv.y);
        vec4 w = modelMatrix * vec4(p, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      ${LIGHT_GLSL}
      uniform sampler2D tBanner;
      varying vec2 vUv;
      varying vec3 vWorld;
      void main() {
        vec3 N = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
        vec3 V = normalize(cameraPosition - vWorld);
        if (dot(N, V) < 0.0) N = -N;
        // the paint shows through the sheet, so from behind it reads the right way round as well
        vec2 uv = vUv;
        if (!gl_FrontFacing) uv.x = 1.0 - uv.x;
        vec3 alb = texture2D(tBanner, uv).rgb;
        float lum = dot(alb, vec3(0.3, 0.55, 0.15));
        float paint = smoothstep(0.72, 0.4, lum);
        vec3 col = slLight(alb, N, V, 0.0, 12.0, 0.04, 0.12);
        // the low sun through the cotton: the sheet glows, the paint does not
        vec3 L = normalize(uKeyDir);
        float through = max(dot(-V, L), 0.0);
        col += uSkyThrough * vec3(1.0, 0.92, 0.78) * (1.0 - paint) * (0.12 + 0.5 * pow(through, 2.0)) * (0.5 + 0.5 * abs(dot(N, L)));
        col = applyFog(col, vWorld);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  return m;
}

export function createDemonstration({ atmo, palette, tier = 'high' }) {
  const T = TIERS[tier] || TIERS.high;
  const root = new THREE.Group();
  root.name = 'demonstration';

  // ---- materials (the Bureau's, in this sky's haze) ----
  const H = (m) => hazed(m, atmo);
  const mat = {
    mustard: H(plastic(palette.mustard, { dust: 0.3 })),
    mustardGrubby: H(plastic(palette.mustard, { dust: 0.6 })),
    cream: H(plastic(palette.cream, { dust: 0.3 })),
    creamGrubby: H(plastic(palette.cream, { dust: 0.65 })),
    stripe: H(lacquer(palette.tangerine, { dust: 0.2 })),
    chrome: H(chrome({ roughness: 0.2 })),
    visor: H(enamel(palette.ink, { roughness: 0.15 })),
    tape: H(enamel(0xb8ad96, { roughness: 0.85 })),
    lamp: phosphor(palette.phosphor, { intensity: 2.2 }),
  };
  const rotorTex = rotorTexture();
  const rotorMat = new THREE.MeshBasicMaterial({ map: rotorTex, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false });
  const glowTex = glowTexture();
  const lampSprite = new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color(palette.phosphor).multiplyScalar(2.0), blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false });

  // ---- shared geometry ----
  const geo = {
    shell: shellGeometry(T.lathe, 'top'),
    pan: shellGeometry(T.lathe, 'pan'),
    belt: new THREE.TorusGeometry(0.374, 0.022, 4, T.lathe + 4).rotateX(Math.PI / 2).scale(1.4, 1, 1),
    visor: new THREE.SphereGeometry(0.1, 12, 8).scale(0.55, 0.62, 1.25),
    lamp: new THREE.SphereGeometry(0.045, 8, 5),
    lampCap: new THREE.CylinderGeometry(0.06, 0.07, 0.035, 10),
    arm: new THREE.CylinderGeometry(0.022, 0.022, 1.7, 6).rotateZ(Math.PI / 2),
    duct: new THREE.TorusGeometry(0.25, 0.032, T.duct[1], T.duct[0]).rotateX(Math.PI / 2).scale(1, 1.6, 1),
    hub: new THREE.SphereGeometry(0.045, 8, 4),
    fin: new THREE.BoxGeometry(0.1, 0.085, 0.014).translate(-0.05, 0.042, 0),
    rotor: new THREE.CircleGeometry(0.235, 16).rotateX(-Math.PI / 2),
    tape: new THREE.BoxGeometry(0.34, 0.012, 0.07),
    whip: new THREE.CylinderGeometry(0.008, 0.008, 0.5, 4),
  };

  // The four of them, each scruffy in its own way.
  const LOOKS = [
    { shell: 'mustard', ducts: ['cream', 'cream'], whip: true },
    { shell: 'mustard', ducts: ['stripe', 'cream'], list: 0.07 },           // a replacement duct
    { shell: 'cream', pan: 'mustard', ducts: ['cream', 'cream'] },          // a shell from another batch
    { shell: 'mustardGrubby', ducts: ['creamGrubby', 'creamGrubby'], tape: true, fast: true },
  ];
  const drones = LOOKS.map((look, i) => {
    const d = new THREE.Group();
    d.name = 'drone-' + i;
    const body = new THREE.Group();     // pitched and rolled; the group itself is yawed
    d.add(body);
    body.scale.setScalar(DRONE_SCALE);
    body.add(new THREE.Mesh(geo.shell, mat[look.shell]));
    body.add(new THREE.Mesh(geo.pan, mat[look.pan || 'cream']));
    body.add(new THREE.Mesh(geo.belt, mat.stripe));
    const visor = new THREE.Mesh(geo.visor, mat.visor);
    visor.position.set(0.45, -0.02, 0);
    body.add(visor);
    const cap = new THREE.Mesh(geo.lampCap, mat.chrome);
    cap.position.set(-0.06, 0.25, 0);
    body.add(cap);
    const lamp = new THREE.Mesh(geo.lamp, mat.lamp);
    lamp.position.set(-0.06, 0.285, 0);
    body.add(lamp);
    const fin = new THREE.Mesh(geo.fin, mat.stripe);
    fin.position.set(-0.22, 0.2, 0);
    fin.rotation.z = 0.35;
    body.add(fin);
    const arm = new THREE.Mesh(geo.arm, mat.chrome);
    arm.position.y = 0.02;
    body.add(arm);
    const rotors = [];
    // tandem ducted fans fore and aft, as on the Bureau's first flying jeeps
    for (const [k, side] of [[0, 1], [1, -1]]) {
      const duct = new THREE.Mesh(geo.duct, mat[look.ducts[k]]);
      duct.position.set(side * 0.86, 0.04, 0);
      body.add(duct);
      const hub = new THREE.Mesh(geo.hub, mat.chrome);
      hub.position.set(side * 0.86, 0.04, 0);
      body.add(hub);
      const rotor = new THREE.Mesh(geo.rotor, rotorMat);
      rotor.position.set(side * 0.86, 0.055, 0);
      rotor.renderOrder = 2;
      body.add(rotor);
      rotors.push(rotor);
    }
    if (look.tape) {
      for (const a of [0.6, -0.6]) {
        const tp = new THREE.Mesh(geo.tape, mat.tape);
        tp.position.set(-0.12, 0.215, 0.08);
        tp.rotation.set(0.15, a, -0.08);
        body.add(tp);
      }
    }
    if (look.whip) {
      const whip = new THREE.Mesh(geo.whip, mat.chrome);
      whip.position.set(-0.3, 0.38, 0.05);
      whip.rotation.set(0.25, 0, 0.75);    // bent
      body.add(whip);
    }
    const glow = new THREE.Sprite(lampSprite.clone());
    glow.position.copy(lamp.position);
    glow.scale.setScalar(0.9);
    body.add(glow);
    for (const m of body.children) if (m.isMesh) { m.castShadow = false; m.receiveShadow = false; }
    root.add(d);
    return { d, body, rotors, glow, look, i, x: (i / (BANNER.drones - 1) - 0.5) * BANNER.length };
  });

  // ---- the banner and its lines ----
  const tex = bannerTexture({ width: T.tex[0], height: T.tex[1], palette });
  const bannerGeo = new THREE.PlaneGeometry(1, 1, T.banner[0], T.banner[1]);
  bannerGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -1, 0), BANNER.length * 0.75);
  const bannerMat = bannerMaterial(atmo, tex);
  const banner = new THREE.Mesh(bannerGeo, bannerMat);
  banner.name = 'banner';
  banner.castShadow = false;
  root.add(banner);
  const linePos = new Float32Array(BANNER.drones * 2 * 3);
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
  lineGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), BANNER.length);
  const lines = new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ color: new THREE.Color(0x4a3426), fog: false }));
  root.add(lines);

  const uA = bannerMat.uniforms.uA.value;
  const tris = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;
  let triangles = tris(bannerGeo);
  root.traverse((o) => { if (o.isMesh && o !== banner) triangles += tris(o.geometry); });

  return {
    root,
    triangles,
    // t: seconds (frozen with reduced motion). dir: +1 or -1. flourish 0..1: a dip they make
    // as they pass the visitor. distance: metres to the camera (sizes the lamps' glow).
    update(t, { dir = 1, flourish = 0, distance = 150, speed = 8 } = {}) {
      const flap = Math.min(1.3, 0.5 + speed / 12);
      for (const k of drones) {
        const { d, body, rotors, glow, look, i } = k;
        // loose formation: each drifts a little, and they bob in a wave down the line
        const wave = Math.sin(t * 2.1 - i * 0.95 * dir);
        const dip = -0.7 * flourish * Math.sin(Math.min(1, Math.max(0, flourish * 1.2 - i * 0.07)) * Math.PI);
        d.position.set(k.x + 0.35 * Math.sin(t * 0.63 + i * 1.9), 0.26 * wave + 0.18 * Math.sin(t * 1.37 + i * 2.3) + dip, 0.25 * Math.sin(t * 0.47 + i));
        d.rotation.set(0, dir > 0 ? 0 : Math.PI, 0);
        body.rotation.set((look.list || 0) + 0.06 * Math.sin(t * 1.7 + i), 0, -0.16 - 0.05 * Math.cos(t * 2.1 - i * 0.95 * dir));
        for (const r of rotors) r.rotation.y = t * (look.fast ? 41 : 37) + i;
        // the pilot lamp: a slow pulse, each on its own beat; the grubby one double time
        const beat = Math.pow(Math.max(0, Math.sin(t * (look.fast ? 6.2 : 3.1) + i * 1.7)), 4);
        glow.material.opacity = 0.35 + 0.65 * beat;
        glow.scale.setScalar(Math.max(0.7, distance * 0.0038));
        // the line hangs a little back from the drone
        const ax = d.position.x - dir * 0.35, ay = d.position.y - 0.22 * DRONE_SCALE - BANNER.tether, az = d.position.z * 0.5;
        uA[i].set(ax, ay, az);
        linePos.set([d.position.x, d.position.y - 0.15 * DRONE_SCALE, d.position.z, ax, ay, az], i * 6);
      }
      lineGeo.attributes.position.needsUpdate = true;
      const bu = bannerMat.uniforms;
      bu.uTime.value = t; bu.uDir.value = dir; bu.uFlap.value = flap;
    },
    dispose() {
      Object.values(geo).forEach((g) => g.dispose());
      Object.values(mat).forEach((m) => m.dispose());
      bannerGeo.dispose(); bannerMat.dispose(); tex.dispose();
      rotorMat.dispose(); rotorTex.dispose(); glowTex.dispose(); lampSprite.dispose();
      drones.forEach((k) => k.glow.material.dispose());
      lineGeo.dispose(); lines.material.dispose();
    },
  };
}
