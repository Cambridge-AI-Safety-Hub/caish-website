// The CRT: a gently bulging face of smoked glass that comes on like a tube. Owner: PROPS.
//
// uPower 0..1 is the warm-up, which the film drives from its own clock:
//   0.00  dead glass: dark, faintly teal, holding a reflection of the dusk sky
//   0.06  the electron gun fires: a hot point at the centre stretches into a line
//   0.20  the line blooms: it thickens into a soft amber glow and fades as it spreads
//   0.40  the raster: the field opens to full height, its scan lines visible, a bright band of
//         the vertical hold rolling once down the face
//   0.80  it settles, the edges first, onto the dark of a lit tube with nothing on it
//   1.00  exactly uOn, which the caller sets so that after the grade it lands on terminal.css
//         --screen. No pale or cream fill ever covers the face: the brightest moment is a line.
// The geometry is a unit grid: the vertex shader sizes it (uSize, metres) and bulges it, so a new
// screen size is two numbers, not new geometry.

import * as THREE from 'three';

const VERT = /* glsl */`
  uniform vec2 uSize; uniform float uBulge;
  varying vec2 vP; varying vec3 vN; varying vec3 vW;
  void main() {
    vec2 s = uv * 2.0 - 1.0;
    float fx = 1.0 - s.x * s.x, fy = 1.0 - s.y * s.y;
    vec3 p = vec3(s * uSize * 0.5, uBulge * fx * fy);
    p.y += uSize.y * 0.5;
    // the bulge's slope, for the reflection
    float dx = uBulge * (-4.0 * s.x / uSize.x) * fy, dy = uBulge * fx * (-4.0 * s.y / uSize.y);
    vN = normalize(mat3(modelMatrix) * normalize(vec3(-dx, -dy, 1.0)));
    vec4 w = modelMatrix * vec4(p, 1.0);
    vW = w.xyz; vP = s * uSize * 0.5;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const FRAG = /* glsl */`
  uniform vec2 uSize; uniform float uPower; uniform float uCorner; uniform float uTime;
  uniform vec3 uOn; uniform vec3 uDead; uniform vec3 uSkyTop; uniform vec3 uSkyLow; uniform vec3 uGround;
  uniform vec3 uHot; uniform vec3 uAmber; uniform vec3 uDim;
  varying vec2 vP; varying vec3 vN; varying vec3 vW;

  float band(float x, float a, float b) { return smoothstep(a, b, x); }

  void main() {
    // rounded corners, the same radius as the bezel's inner edge
    vec2 q = abs(vP) - (uSize * 0.5 - uCorner);
    if (length(max(q, 0.0)) > uCorner) discard;
    vec2 u = vP / (uSize * 0.5);                       // -1..1 across the face
    float edge = min(uSize.x * 0.5 - abs(vP.x), uSize.y * 0.5 - abs(vP.y)); // metres to the bezel
    float p = uPower;

    // ---- the dead glass: smoked, a little teal, reflecting the sky behind the viewer ----
    vec3 V = normalize(vW - cameraPosition);
    vec3 N = normalize(vN);
    vec3 R = reflect(V, N);
    float e = R.y;
    vec3 env = e > 0.0 ? mix(uSkyLow, uSkyTop, pow(clamp(e, 0.0, 1.0), 0.55))
                       : mix(uSkyLow * 0.55, uGround, smoothstep(0.0, 0.18, -e));
    float fres = 0.045 + 0.955 * pow(1.0 - clamp(dot(-V, N), 0.0, 1.0), 5.0);
    float ao = smoothstep(0.0, 0.09, edge);           // the bezel shades the glass near it
    // the curved window reflection across the upper third, as on every CRT
    float arc = u.y - 0.55 + 0.22 * u.x * u.x;
    float sheen = exp(-arc * arc * 90.0) * smoothstep(1.0, 0.4, abs(u.x)) * 0.5
                + exp(-pow(u.y - 0.78 + 0.16 * u.x * u.x, 2.0) * 900.0) * smoothstep(0.95, 0.5, abs(u.x)) * 0.35;
    // (kept dark: under the grade's lifted blacks a brighter base reflection read as grey plastic)
    vec3 dead = uDead * mix(0.55, 1.0, ao) + env * (fres * 0.9 + 0.035) * ao + env * sheen * 0.34 * ao;

    // ---- the tube coming on ----
    // the line: a point that stretches across, hot, then blooms vertically and cools
    float lineOn = band(p, 0.055, 0.075) * (1.0 - band(p, 0.2, 0.42));
    float reach = band(p, 0.06, 0.17);                 // half-width of the line, 0..1
    float thick = mix(0.0018, 0.05, band(p, 0.16, 0.4)) * uSize.y / 1.0;
    float across = 1.0 - smoothstep(reach - 0.06, reach, abs(u.x));
    float line = lineOn * across * exp(-pow(vP.y / max(thick, 0.0015), 2.0));
    float core = lineOn * across * exp(-pow(vP.y / 0.0016, 2.0)) * (1.0 - band(p, 0.14, 0.3));

    // the field opening from the line to the full face, a little under-scanned at first
    float open = band(p, 0.2, 0.46);
    float fieldY = 1.0 - smoothstep(open - 0.035, open, abs(u.y));
    float scanX = mix(0.86, 1.0, band(p, 0.3, 0.75));
    float fieldX = 1.0 - smoothstep(scanX - 0.03, scanX, abs(u.x));
    float field = fieldY * fieldX * band(p, 0.18, 0.34) * (1.0 - band(p, 0.55, 0.94));
    // it settles from the edges in: the corners go dark first
    float settle = 1.0 - band(p, 0.6, 0.95) * smoothstep(0.15, 0.95, length(u * vec2(0.9, 1.0)));
    field *= settle;

    // the raster's scan lines, faded out where they would alias
    float pitch = 0.011;
    float sl = 0.5 + 0.5 * cos(6.2831853 * vP.y / pitch);
    float aa = 1.0 - smoothstep(0.25, 0.6, fwidth(vP.y) / pitch);
    float raster = mix(1.0, mix(0.12, 1.0, sl * sl), aa * band(p, 0.3, 0.42));
    // the vertical hold catching: one bright band rolling down the face
    float rollY = mix(1.25, -1.25, band(p, 0.42, 0.82));
    float roll = exp(-pow((u.y - rollY) * 4.5, 2.0)) * band(p, 0.4, 0.46) * (1.0 - band(p, 0.74, 0.84));

    vec3 glow = uAmber * field * 0.17 * raster + uHot * roll * field * raster * 0.42
              + uHot * line * 1.2 + uHot * core * 2.6;
    // a faint flicker in the first moments
    glow *= 1.0 + 0.08 * sin(uTime * 113.0) * (1.0 - band(p, 0.3, 0.5));

    // the dead glass hands over to the lit tube's black as the gun warms
    float lit = band(p, 0.05, 0.62);
    vec3 col = mix(dead, uOn, lit) + glow * (1.0 - band(p, 0.9, 1.0));
    if (p >= 1.0) col = uOn;                           // exact: this is the DOM panel's colour
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

export function createScreenMaterial(ctx) {
  const pal = ctx.palette;
  const ungrade = ctx.look ? ctx.look.ungrade : (h) => h;
  const c = (h) => new THREE.Color(h);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uSize: { value: new THREE.Vector2(1, 1) },
      uBulge: { value: 0.028 },
      uCorner: { value: 0.03 },
      uPower: { value: 0 },
      uTime: { value: 0 },
      // ready: the grade inverted, so the glass lands on palette.screen = terminal.css --screen
      uOn: { value: c(ungrade(pal.screen)) },
      uDead: { value: c(0x0e1514) },
      uSkyTop: { value: c(pal.tealDeep).lerp(c(pal.teal), 0.35) },
      uSkyLow: { value: c(pal.dust).multiplyScalar(0.55) },
      uGround: { value: c(pal.rustShade).multiplyScalar(0.35) },
      uHot: { value: c(pal.phosphorHot) },
      uAmber: { value: c(pal.phosphor) },
      uDim: { value: c(pal.phosphorDim) },
    },
    vertexShader: VERT, fragmentShader: FRAG, toneMapped: false, fog: false,
  });
  return mat;
}

// The glass mesh: a unit grid, sized and bulged in the vertex shader.
export function screenGeometry(segments = 24) {
  return new THREE.PlaneGeometry(1, 1, segments, segments);
}
