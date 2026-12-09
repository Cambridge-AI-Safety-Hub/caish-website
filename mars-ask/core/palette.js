// The colours of the Bureau. Every scene, prop and the terminal take their colours from here.
// Values are display sRGB hex (as a designer would pick them). three.js converts them to linear
// when they go into a THREE.Color, so `new THREE.Color(palette.mustard)` is right.
// Source: tools/faq-bot/art-direction.md ("Palette"). Owner: look lead.
//
// A short palette: tangerine, mustard, cream, walnut, with teal as the one cool note.
// Never pure black on the surface or the terminal: the "black" of this world is walnut, the
// deepest tone is ink. Space is the one place true black is allowed, and only in the first seconds.

const BUREAU = {
  tangerine: 0xd4551f,   // lacquer accents, the stripe, keycaps: the one loud colour
  mustard: 0xe0ae45,     // moulded plastic bodies (rover shell, terminal shell)
  cream: 0xefe2c6,       // secondary panels, enamel, type on dark
  walnut: 0x3a2317,      // shadows, cabinet sides: the "black" of this world
  ink: 0x17100b,         // CRT glass, the deepest tone
  teal: 0x2e6e6a,        // the cool note: upper sky, glass tint, one detail per object at most
  concrete: 0xa89b8a,    // Oxford: warm grey, lighter where lit, walnut in shadow
  rust: 0xb4532f,        // Martian ground mid-tone
  dust: 0xd9a066,        // Martian haze and horizon
  phosphor: 0xffb347,    // CRT text and glow
  phosphorDim: 0xb87a2a, // secondary lines on the CRT
  phosphorHot: 0xffd9a0, // the hottest phosphor: a fresh glyph, the CRT warming up
  chrome: 0xe9e4da,      // the tint of the mirror metal (used by materials.chrome(), thinly)

  // Derived tones. Not new colours: shades of the ones above, for where a shader needs a pair.
  rustShade: 0x7e3a22,   // rust in shadow (the ground's dark side)
  concreteShade: 0x5e5348, // concrete in shadow, on its way to walnut
  tealDeep: 0x173836,    // the zenith overhead at dusk
  void: 0x000000,        // space, in the first seconds only
};

// The first version's names, mapped to the nearest Bureau colour so nothing breaks before its
// owner restyles it. New code should use the names above. Remove an alias when nothing reads it.
const LEGACY = {
  starlight: BUREAU.cream,
  regolith: BUREAU.dust,          // the bright highland that forms the island
  basalt: BUREAU.walnut,          // the dark lowland "sea"
  terminatorGlow: BUREAU.dust,
  ground: BUREAU.rustShade,
  groundLit: BUREAU.rust,
  sky: BUREAU.dust,
  sunsetBlue: BUREAU.teal,
  sun: BUREAU.cream,
  ruin: BUREAU.walnut,
  haze: BUREAU.dust,
  paper: BUREAU.cream,
  screen: BUREAU.ink,             // the CRT glass when on = terminal.css --screen
  screenFlash: BUREAU.phosphorHot,
  brick: BUREAU.tangerine,
  brickLight: BUREAU.phosphor,
  quiet: BUREAU.phosphorDim,
};

export const palette = Object.freeze({ ...LEGACY, ...BUREAU });

// The same colours as CSS strings ('#d4551f'), for DOM code.
export const css = Object.freeze(Object.fromEntries(
  Object.entries(palette).map(([k, v]) => [k, '#' + v.toString(16).padStart(6, '0')]),
));
