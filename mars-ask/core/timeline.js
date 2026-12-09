// The shot list. Times are real seconds from the first frame. Owner: integrator.
// A builder who needs a shot longer or shorter says so in their report: do not edit here.
// "owner" is the scene module whose update() drives the camera during that shot.
//
// The cut of 8 December 2026 (second pass), written in real seconds for a 43-second film. It
// replaces a 14-second cut that was slowed uniformly. Some things take their time (the card,
// the fly-past, the approach and the island resolving, the hold on the skyline, the tube
// warming up); others keep their snap (the cut through the dust, the touchdown).
//
//   black      0.0   4.2   the title card fades up on true black, sits, fades down
//   flyby      4.2  12.6   the stars come up; M-6 glides in close, turns through broadside, burns away
//   approach  12.6  21.0   Mars grows dead centre; DESTINATION: MARS; the island resolves; SECTOR: SOUTH-EAST
//   descent   21.0  25.4   a beat on the island, then the camera tips down and the dive builds into dust
//   touchdown 25.4  32.0   the dust clears on the skyway's proscenium; M-6 comes down on its jets,
//                          settles on its springs, the engines die, the dust hangs; stillness
//   egress    32.0  34.8   cut over the craft's nose (NO TREACHEROUS TURN at frame right); the push eases off
//   walk      34.8  42.0   the hold on the skyline (OXFORD, MARS), the long push in, the CRT warms up
//   dock      42.0  43.0   still: the chat fades in over the 3D screen
// That is the story, and the standard cut. ?cut=brisk (26 s) and ?cut=long (51 s) re-edit it
// (EDITS below); every function here takes film time and looks up the story through the cut.

// THE STORY AND THE CUTS. STORY is the film as one continuous action (the standard cut, in real
// seconds): every scene stages its camera, the craft, the dust and the tube from story time, so
// any frame of the story looks the same in every cut. A cut (?cut=standard | brisk | long) is a
// list of shots, each showing a stretch of story at normal speed through one set-up: a cut can
// trim the head or tail of a shot, cut on the action from one moment to a later one, or insert a
// cutaway from another set-up while the story runs on under it ('wheels', 'signs', 'skyline').
// Nothing is ever slowed or sped up: only where the cuts fall changes.
export const STORY = [
  { name: 'black',     start: 0.0,  end: 4.2,  owner: 'space' },
  { name: 'flyby',     start: 4.2,  end: 12.6, owner: 'space' },
  { name: 'approach',  start: 12.6, end: 21.0, owner: 'space' },
  { name: 'descent',   start: 21.0, end: 25.4, owner: 'space' },
  { name: 'touchdown', start: 25.4, end: 32.0, owner: 'surface' },
  { name: 'egress',    start: 32.0, end: 34.8, owner: 'surface' },
  { name: 'walk',      start: 34.8, end: 42.0, owner: 'surface' },
  { name: 'dock',      start: 42.0, end: 43.0, owner: 'surface' }, // camera held by the director
];
const OWNER = { black: 'space', flyby: 'space', approach: 'space', descent: 'space' };

const HEAD = 3.0;   // extra seconds of black at the head of the standard cut, for the second card
// [set-up, story from, story to], laid end to end in film time.
const EDITS = {
  // The black opens three seconds early (story time below zero is more black), so that the two
  // title cards can follow one another unhurried (Justin, 9 Dec 2026).
  standard: STORY.map((s) => [s.name, s.name === 'black' ? s.start - HEAD : s.start, s.end]),
  // About 26 s. The card is shorter; the fly-past is cut in as the craft is already gliding in
  // and cut away on its burn, straight to Mars with a face (an axial cut on the action); the
  // landing ends on the settle; the push is cut in on the hold on the skyline.
  brisk: [
    ['black', 1.8, 4.2], ['flyby', 5.4, 9.4], ['approach', 16.4, 21.0], ['descent', 21.0, 25.4],
    ['touchdown', 25.4, 29.6], ['walk', 36.4, 42.0], ['dock', 42.0, 42.8],
  ],
  // About 51 s. A longer card with a second one (EST. 2024); the whole flight; the landing with a
  // low insert on the wheels meeting the sand; a slow track across the signs; a long-lens look at
  // the Radcliffe Camera and the sun during the beat on the skyline.
  long: [
    ['black', -1.8, 4.2], ['flyby', 4.2, 12.6], ['approach', 12.6, 21.0], ['descent', 21.0, 25.4],
    ['touchdown', 25.4, 28.5], ['wheels', 28.5, 30.3], ['touchdown', 30.3, 32.6], ['signs', 31.0, 35.0],
    ['egress', 32.6, 34.8], ['walk', 34.8, 36.0], ['skyline', 35.6, 38.6], ['walk', 36.6, 42.0], ['dock', 42.0, 43.0],
  ],
};
export const CUT_NAME = (() => {
  const asked = new URLSearchParams(globalThis.location ? location.search : '').get('cut');
  return asked in EDITS ? asked : 'standard';
})();
function lay(edit) {
  let t = 0;
  return edit.map(([name, a, b]) => {
    const s = { name, start: t, end: t + (b - a), from: a, owner: OWNER[name] || 'surface' };
    t = s.end;
    return s;
  });
}
// The film's shot list for the chosen cut (film seconds), as the director plays it.
export const SHOTS = lay(EDITS[CUT_NAME]);

export const INTRO_LENGTH = SHOTS[SHOTS.length - 1].end;

// Story time at film time t (beyond the end, story runs on from the dock).
export function storyAt(t) {
  const s = shotAt(t);
  return s.from + (t - s.start);
}
// The story's shot at story time u: { name, t, p, duration }, as the scenes stage it.
export function storyShotAt(u) {
  let s = STORY[STORY.length - 1];
  for (const x of STORY) if (u < x.end) { s = x; break; }
  return { name: s.name, t: u - s.start, p: (u - s.start) / (s.end - s.start), duration: s.end - s.start };
}

// How fast the film's clock runs against the wall clock. The shot list is in real seconds, so
// this is 1. ?pace=0.5 (slower) or ?pace=2 (faster) remain for comparison and review.
export const PACE = (() => {
  const asked = Number(new URLSearchParams(globalThis.location ? location.search : '').get('pace'));
  return asked > 0.2 && asked <= 2 ? asked : 1;
})();

// The dust that hides the cut from orbit to the ground, and clears slowly on the landing ground.
// 0 = clear, 1 = solid haze colour. The cut (descent to touchdown) must fall inside [solid, clear).
const CUT = STORY.find((s) => s.name === 'touchdown').start;
export const HAZE = { rise: CUT - 1.3, solid: CUT - 0.1, clear: CUT + 0.15, gone: CUT + 1.75 };
// Where the director may hold the film in solid dust while the set dressing loads (story 25.3 s:
// haze is 1, the cut to the ground is 0.1 s later), in film seconds for the chosen cut.
// core/director.js's HOLD_AT should be this value.
export const DUST_HOLD = (() => {
  const s = SHOTS.find((x) => x.name === 'descent');
  return s.start + (HAZE.solid - s.from);
})();
export function hazeAt(ft) {
  const t = storyAt(ft);
  if (t < HAZE.rise) return 0;
  if (t < HAZE.solid) return smooth((t - HAZE.rise) / (HAZE.solid - HAZE.rise));
  if (t < HAZE.clear) return 1;
  if (t < HAZE.gone) return 1 - smooth((t - HAZE.clear) / (HAZE.gone - HAZE.clear));
  return 0;
}

// The film's vignette, grain and gate weave (core/pass.js params.film): full through the film,
// gone by the dock, so the 3D screen is exactly the screen colour when the DOM panel fades in
// over it. The grade itself and the halation stay on at idle.
const DOCK = STORY.find((s) => s.name === 'dock').start;
export function overlayAt(ft) {
  const t = storyAt(ft);
  return 1 - smooth((t - (DOCK - 1.2)) / 1.15);
}

// The supers: short lines of tracked capitals in the letterbox bars and the centre of the
// picture, set in Michroma by core/frame.js (frame.drive(t, SUPERS) each frame). The copy is the
// art direction's. Each fades up, sits long enough to be read twice, and fades down.
const TITLE = { id: 'title', where: 'centre', mark: 'roundel', text: 'CAMBRIDGE AI SAFETY HUB', sub: 'BUREAU OF MENTORED RESEARCH' };
const DEST = { id: 'destination', where: 'bottom', align: 'centre', text: 'DESTINATION: MARS' };
const SECTOR = { id: 'sector', where: 'bottom', align: 'centre', text: 'SECTOR: SOUTH-EAST' };
const OXFORD = { id: 'oxford', where: 'bottom', align: 'centre', text: 'OXFORD, MARS' };
const SUPERS_BY_CUT = {
  standard: [
    // Two cards, one after the other: who, then what (Justin, 9 Dec 2026). All later times are
    // three seconds on from where they were, with the extra black at the head (HEAD).
    { id: 'title', where: 'centre', mark: 'roundel', text: 'CAMBRIDGE AI SAFETY HUB', start: 0.5, end: 3.6, fadeIn: 1.1, fadeOut: 0.8 },
    { id: 'title2', where: 'centre', text: 'BUREAU OF MENTORED RESEARCH', start: 3.9, end: 6.9, fadeIn: 0.9, fadeOut: 0.9 },
    // As the disc first shows a face, before the island can be made out.
    { ...DEST, start: 12.9 + HEAD, end: 16.0 + HEAD, fadeIn: 0.8, fadeOut: 0.8 },
    // As the island becomes unmistakable, through the slow arrival on it and the tip into the dive.
    { ...SECTOR, start: 16.7 + HEAD, end: 21.6 + HEAD, fadeIn: 0.8, fadeOut: 0.9 },
    // On the beat the push holds on the skyline (scenes/surface.js, HOLD).
    { ...OXFORD, start: 34.6 + HEAD, end: 38.2 + HEAD, fadeIn: 0.9, fadeOut: 0.9 },
  ],
  brisk: [
    { ...TITLE, start: 0.1, end: 2.25, fadeIn: 0.5, fadeOut: 0.55 },
    { ...DEST, start: 6.6, end: 8.7, fadeIn: 0.5, fadeOut: 0.6 },
    { ...SECTOR, start: 9.0, end: 12.0, fadeIn: 0.5, fadeOut: 0.7 },
    { ...OXFORD, start: 19.75, end: 22.0, fadeIn: 0.5, fadeOut: 0.7 },
  ],
  long: [
    { ...TITLE, start: 0.6, end: 4.2, fadeIn: 1.2, fadeOut: 1.0 },
    { id: 'est', where: 'centre', text: 'EST. 2024', start: 4.5, end: 6.0, fadeIn: 0.6, fadeOut: 0.6 },
    { ...DEST, start: 14.7, end: 17.8, fadeIn: 0.8, fadeOut: 0.8 },
    { ...SECTOR, start: 18.5, end: 23.4, fadeIn: 0.8, fadeOut: 0.9 },
    { ...OXFORD, start: 41.6, end: 45.0, fadeIn: 0.9, fadeOut: 0.9 },
  ],
};
export const SUPERS = SUPERS_BY_CUT[CUT_NAME];
// The card's end in story time (the stars come up after it).
export const STORY_CARD_END = 4.0;

// The letterbox: 0 = closed (2.39:1), 1 = retracted. The bars open as the terminal arrives,
// the film ends and the room begins. Fully open just before the dock.
export function barsAt(ft) {
  const t = storyAt(ft);
  return smooth((t - (DOCK - 1.9)) / 1.75);
}

// How far the grade lifts the blacks (0 = true black). Space is the one place true black is
// allowed, and only in the first seconds: the lift arrives with the stars, after the card.
export function liftAt(ft) {
  const t = storyAt(ft);
  return smooth((t - 3.9) / 1.8);
}

export function shotAt(t) {
  for (const s of SHOTS) if (t < s.end) return s;
  return SHOTS[SHOTS.length - 1];
}

function smooth(x) {
  x = Math.min(1, Math.max(0, x));
  return x * x * (3 - 2 * x);
}
