// Stars, the rover's exhaust streak, its entry glow and the warm frame at the end of the
// descent. Owner: SPACE.

import * as THREE from 'three';
import { rand } from '../../core/ease.js';

// The star field, at infinity (never moves with the camera's position), no twinkle. Designed,
// not sprinkled: like the printed star charts of the period, a few dozen bright stars of
// deliberate sizes (a handful with a fine four-point glint), most of the faint ones gathered
// into the band of the galaxy (whose glow planet.js paints), and only a thin scatter elsewhere.
// Colours from the palette: mostly cream, some phosphor-warm, a few with a teal cast.
// The array is ordered bright, band, scatter, so cutting the count (low tier) keeps the design.
export function createStars(palette, count, { bandNormal, avoid, placed = [] } = {}) {
  const r = rand(7);
  const N = bandNormal ? bandNormal.clone().normalize() : new THREE.Vector3(0, 0, 1);
  // two axes in the band's plane
  const A = new THREE.Vector3(1, 0, 0);
  if (Math.abs(A.dot(N)) > 0.9) A.set(0, 1, 0);
  A.addScaledVector(N, -A.dot(N)).normalize();
  const B = new THREE.Vector3().crossVectors(N, A);
  const dir = [], mag = [], tint = [], kind = [];
  const gauss = () => { let u = 0; for (let i = 0; i < 4; i++) u += r(); return (u - 2) / 0.577; };
  const unit = () => { let x, y, z, l; do { x = r() * 2 - 1; y = r() * 2 - 1; z = r() * 2 - 1; l = x * x + y * y + z * z; } while (l > 1 || l < 1e-4); l = Math.sqrt(l); return [x / l, y / l, z / l]; };
  const away = (v) => !avoid || (v[0] * avoid.x + v[1] * avoid.y + v[2] * avoid.z) < Math.cos(0.05);
  const push = (v, m, tn, k) => { dir.push(...v); mag.push(m); tint.push(tn); kind.push(k); };
  // 1. the bright stars: deliberate sizes, a few with glints. The first are placed by hand
  // (directions from the scene), so the approach is composed, not left to chance.
  placed.forEach((v, i) => push([v.x, v.y, v.z], [0.95, 0.8, 0.72, 0.66, 0.6, 0.56][i % 6], [0.5, 0.9, 0.05, 0.5, 0.95, 0.5][i % 6], 1));
  const bright = Math.min(40, Math.round(count * 0.02));
  for (let i = 0; i < bright; i++) {
    let v; do v = unit(); while (!away(v));
    const m = 0.55 + 0.45 * Math.pow(r(), 1.6);
    const tn = r();
    push(v, m, tn, i < 3 ? 1 : 0);
  }
  // 2. the band: faint stars clumped along a great circle
  const inBand = Math.round(count * 0.7);
  let made = 0;
  while (made < inBand) {
    const a = r() * Math.PI * 2;
    const off = gauss() * 0.11;
    const v = new THREE.Vector3().addScaledVector(A, Math.cos(a)).addScaledVector(B, Math.sin(a)).addScaledVector(N, off).normalize();
    // clumps: accept more where a slow wave along the band is high
    const clump = 0.45 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(a * 7.0 + Math.sin(a * 3.0) * 2.0), 2.0);
    if (r() > clump) continue;
    const arr = [v.x, v.y, v.z];
    if (!away(arr)) continue;
    push(arr, Math.pow(r(), 3.5) * 0.45, r(), 0);
    made++;
  }
  // 3. a thin scatter everywhere else
  while (kind.length < count) {
    const v = unit();
    if (!away(v)) continue;
    push(v, Math.pow(r(), 4.0) * 0.35, r(), 0);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(dir, 3));
  geo.setAttribute('mag', new THREE.Float32BufferAttribute(mag, 1));
  geo.setAttribute('tint', new THREE.Float32BufferAttribute(tint, 1));
  geo.setAttribute('kind', new THREE.Float32BufferAttribute(kind, 1));
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uOpacity: { value: 0 }, uDpr: { value: 1 },
      uCream: { value: new THREE.Color(palette.cream) },
      uWarm: { value: new THREE.Color(palette.phosphorHot) },
      uCool: { value: new THREE.Color(palette.teal).lerp(new THREE.Color(palette.cream), 0.55) },
    },
    vertexShader: /* glsl */ `
      attribute float mag; attribute float tint; attribute float kind;
      uniform float uDpr; uniform vec3 uCream, uWarm, uCool;
      varying vec3 vCol; varying float vKind; varying float vCore;
      void main() {
        vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 0.0);
        clip.z = clip.w * 0.99999;
        gl_Position = clip;
        float core = 1.0 + 2.4 * mag;                  // the disc's diameter, CSS px
        vCore = core / (kind > 0.5 ? 15.0 : core + 1.5); // the disc as a fraction of the sprite
        gl_PointSize = (kind > 0.5 ? 15.0 : core + 1.5) * uDpr;
        vec3 hue = tint < 0.14 ? uCool : (tint > 0.8 ? uWarm : uCream);
        vCol = hue * (0.12 + 2.1 * mag * mag);
        vKind = kind;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying vec3 vCol; varying float vKind; varying float vCore;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r = length(c);
        float a = 1.0 - smoothstep(vCore * 0.5 - 0.12 * vCore, vCore * 0.5 + 0.08, r);
        if (vKind > 0.5) {
          // a fine four-point glint: two hairlines that taper to nothing
          vec2 q = abs(c);
          float line = exp(-q.y * 90.0) * (1.0 - smoothstep(0.0, 0.5, q.x)) + exp(-q.x * 90.0) * (1.0 - smoothstep(0.0, 0.5, q.y));
          a = max(a, line * 0.7) + exp(-r * r * 200.0) * 0.45;
        }
        gl_FragColor = vec4(vCol * a * uOpacity, 1.0);
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geo, material);
  points.frustumCulled = false;
  points.renderOrder = -3;
  return {
    object: points,
    material,
    setCount(n) { geo.setDrawRange(0, Math.max(300, Math.min(count, Math.round(n)))); },
    dispose() { geo.dispose(); material.dispose(); },
  };
}

function glowTexture(stops) {
  const s = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = s;
  const g = cv.getContext('2d');
  const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  for (const [o, c] of stops) grad.addColorStop(o, c);
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// The exhaust streak: a thin additive ribbon behind the rover along its path, turned to face
// the camera around its own axis. Its length sells the speed of the pass.
export function createStreak(palette) {
  const material = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(palette.tangerine) }, uCore: { value: new THREE.Color(palette.phosphorHot) }, uOpacity: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform vec3 uColor, uCore; uniform float uOpacity;
      void main() {
        float along = pow(1.0 - vUv.x, 2.2);
        float across = exp(-pow((vUv.y - 0.5) * 4.2, 2.0));
        float core = exp(-pow((vUv.y - 0.5) * 12.0, 2.0)) * pow(1.0 - vUv.x, 6.0);
        vec3 c = uColor * across * along + uCore * core * 0.8;
        gl_FragColor = vec4(c * uOpacity, 1.0);
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
  });
  // Unit ribbon along +X from 0 to 1, width 1.
  const geo = new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0);
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  const x = new THREE.Vector3(), y = new THREE.Vector3(), z = new THREE.Vector3(), m = new THREE.Matrix4();
  return {
    object: mesh,
    // from: the jet's position, back: unit vector pointing away from the direction of travel.
    set(from, back, length, width, opacity, cameraPos) {
      mesh.visible = opacity > 0.001;
      if (!mesh.visible) return;
      x.copy(back);
      z.subVectors(cameraPos, from);
      z.addScaledVector(x, -z.dot(x)).normalize();
      y.crossVectors(z, x).normalize();
      m.makeBasis(x, y, z);
      mesh.quaternion.setFromRotationMatrix(m);
      mesh.position.copy(from);
      mesh.scale.set(length, width, 1);
      material.uniforms.uOpacity.value = opacity;
    },
    dispose() { geo.dispose(); material.dispose(); },
  };
}

// The entry glow: hot plasma under the rover's belly as it dives into the air.
export function createHeatGlow(palette) {
  const tex = glowTexture([[0, 'rgba(255,217,160,1)'], [0.18, 'rgba(255,179,71,0.85)'], [0.45, 'rgba(212,85,31,0.4)'], [1, 'rgba(212,85,31,0)']]);
  const material = new THREE.SpriteMaterial({ map: tex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false, opacity: 0 });
  const sprite = new THREE.Sprite(material);
  sprite.visible = false;
  return {
    object: sprite,
    set(position, size, amount) {
      sprite.visible = amount > 0.001;
      sprite.position.copy(position);
      sprite.scale.setScalar(size);
      material.opacity = amount;
    },
    dispose() { tex.dispose(); material.dispose(); },
  };
}

// A full-frame wash in the entry-dust colour, so the end of the descent warms into the
// director's haze rather than meeting it from a different colour.
export function createWarmWash(palette) {
  const material = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(palette.dust) }, uAmount: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform vec3 uColor; uniform float uAmount;
      void main() {
        float edge = smoothstep(0.2, 0.75, length(vUv - 0.5));
        gl_FragColor = vec4(uColor, uAmount * (0.6 + 0.4 * edge));
        #include <colorspace_fragment>
      }`,
    transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 20;
  return {
    object: mesh,
    set(amount) { mesh.visible = amount > 0.001; material.uniforms.uAmount.value = amount; },
    dispose() { mesh.geometry.dispose(); material.dispose(); },
  };
}
