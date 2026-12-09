// Set dressing: the Bureau's street furniture and vehicles, placed on the plain as a place the
// Bureau built and uses. What each object says, and why, is in tools/faq-bot/world-bible.md.
//
//   const dressing = createDressing(ctx, { onPlaced });
//   scene.add(dressing.group);
//   dressing.loadFilmSet();   // starts loading the WHOLE set (the name is kept for surface.js)
//   dressing.loadRest();      // the same promise: nothing new starts here
//
// ---- THE SITE PLAN ---------------------------------------------------------------------------
// The plan, its reasons and its checks: tools/faq-bot/siteplan/ (PLAN.md; capture.py and plan.py
// draw the plan from the running page and test every sight line, footprint and road; run them
// after any change here). Plan coordinates (layout.js): the avenue is x = 0 and runs down -Z to
// the Radcliffe Camera, 430 m off. The craft lands at z 11, the skyway spans the avenue at z 5.6
// (piers at x +-5.5, blocks from |x| 16 to 27), the terminal stands on the avenue at z 0, and the
// visitor stands at about (-1.2, 2.3) (EYE below). Bearings are the compass strip's, clockwise
// from the avenue. From the standing point the cabinet hides bearings 12 to 46 whichever way the
// head turns; at rest the world shows only in the strip from 350 to 10.
//
// How the place works: arrivals walk from the pad through the skyway's arches to the forecourt.
// The avenue runs north to town; Route 6 comes in along a bus street that leaves the forecourt's
// north-west corner at bearing 302, and stops on its north-east kerb (buses keep left). Every
// object stands where the people who built the place would have put it, for the people who use
// it, and faces the people it addresses.
//
//   LANDING GROUND (behind, z 8 to 16). The road signs for arrivals (the FILM set, fixed: another
//     person times the film to them), the blast wall of sandbags at the pad's edge, the cargo
//     unloaded behind the craft, the bollards where the footway starts, the tanker on its service
//     road and the merge sign where that road meets the pad apron.
//   THE GATEWAY (the skyway). Notices for arrivals on the arch and on the piers' arrivals faces
//     (FILM); the call box and the pneumatic post against the piers' town faces, under the deck;
//     the Bureau's poster wall (four posters under the frieze) on the left block's inner wall,
//     where the side-arch footway passes; the three plaques on the right block's inner wall.
//   THE TERMINAL FORECOURT. The terminal and what it needs: its lamp behind it, the arm over the
//     machine; its OFF switch on a post just behind its left shoulder, in the open strip beside the
//     cabinet; a bin; THE LOOP painted where the user stands. On the forecourt's west edge the
//     fingerpost, turned so its blades point at the places they name.
//   THE BUS STOP (bearings 306 to 349, 20 to 25 m). The omnibus at the kerb, nose to the forecourt,
//     the stop's lamp, the shelter at its door (open end to the forecourt), the departures board,
//     the lost property kiosk and the automat on the walk from the forecourt, the bicycle rack.
//   THE GARDEN (town side of the right block). The lion, the lawn bed, the mosaic wall.
//   THE AVENUE. Its first lamps at 25 m, the counter board at the town boundary (62 m), the OUTER /
//     INNER fingerpost at the ring road (95 m, the courier's road), the square at 150 m with the
//     statue, the empty plinth and the nested optimisers.
//   OPEN GROUND. Chesterton's fence alone on the plain (120 m, bearing 9: its joke), and the
//     Schelling point, the assembly point behind the landing ground (207 m from the fingerpost).
//   BEHIND. Y's unfinished datacentre (?dc=a, the default: the Hall 1 campus; ?dc=b the Block;
//     ?dc=0 none). Its hoarding, the site's front edge, runs 275 to 310 m behind the terminal, the
//     hall's front 330 m, the whole turned 40 degrees from square so the hall recedes to the left
//     in perspective and its far end goes behind the left pier. It is placed for the view a
//     visitor gets on turning round (heading about 198, looking a little down, so the frame's top
//     is about 14.5 degrees up): the rooftop Y (top 14.7 degrees) stands in that frame left of
//     centre, the cranes rise out of it. At the horizon three near things hide the far ground:
//     the craft (to bearing 179), the back of the slow-takeoff sign (194.5 to 200.5) and the left
//     pier (from 216). So, left to right: the planning notice (moved onto the panels left of the
//     bill, 189 to 192), the hoarding's slogan (201 to 209) with the Bureau's plate bolted on the
//     bill at its end (moved off the panels, 209 to 212). The hoarding's own small Y mark falls behind the
//     sign. Each of the four (the Y, the slogan, the notice, the plate) is a point of interest.
//
// Real things are not perfectly aligned: every object gets a small deterministic offset, a
// degree or two of yaw and, if it stands on a post, a degree or two of lean. Each sits at the
// lowest ground under its footprint, so nothing floats on a slope.
//
// Loading: the whole set (less on the low tier) loads at once when the surface scene is built,
// four files at a time, with the sign textures (dressing-signs.js) alongside, and is added to the
// scene in ONE frame when every file has arrived (or failed: a missing file is simply absent,
// and logged). The datacentre is part of the set like everything else. Then 'dressing:ready' is
// emitted on ctx.events. The director holds the cut or the reveal for it (core/director.js), so
// nothing ever pops in. Every placed root carries userData.poi = { title } (the internal name,
// never shown), which the look-around's bearing strip scans for; the datacentre carries four on
// its parts instead (its own centre is sky).

import * as THREE from 'three';
import { loadModel } from '../../props/models.js';
import { heightAt, BRIDGE } from './layout.js';
import { chrome } from '../../core/materials.js';
import { loadSigns, attachSigns, loadTexture, dressArt } from './dressing-signs.js';
import { SKY_GLSL } from './sky.js';

// ?dc=a (default) the Hall 1 campus, ?dc=b the Block, ?dc=0 no datacentre.
const DC_PARAM = (() => { try { return new URLSearchParams(location.search).get('dc'); } catch { return null; } })();
// ?statue=c (default) the full figure with the portrait projected on its face, d the same as a
// bust, a and b the earlier figure and bust, 0 none. The portrait's projected shading assumes the
// sun behind the viewer: the statue faces the desk whatever the variant.
const STATUE_PARAM = (() => { try { return new URLSearchParams(location.search).get('statue'); } catch { return null; } })();
const STATUE_CHOICES = { a: 'statue_buck', b: 'statue_buck_b', c: 'statue_buck_c', d: 'statue_buck_c_bust', 0: null };
const STATUE_MODEL = STATUE_PARAM in STATUE_CHOICES ? STATUE_CHOICES[STATUE_PARAM] : 'statue_buck_c';
// The portrait (material bronze_portrait) is a picture inside the GLB, which the page's CSP stops
// the loader decoding (see dressArt in dressing-signs.js): the same picture, kept as a file, is put
// back on the GLB's own material.
const STATUE_PORTRAIT = { statue_buck_c: 'portrait_statue_buck_c.jpg', statue_buck_c_bust: 'portrait_statue_buck_c_bust.jpg' };
const DC_CHOICES = { a: 'datacenter_y', b: 'datacenter_y_b', 0: null };
const DC_MODEL = DC_PARAM in DC_CHOICES ? DC_CHOICES[DC_PARAM] : 'datacenter_y';
// Where it stands: plan metres and the turn in degrees (180 would face the visitor square on).
const DC_PLACE = { x: -143.3, z: 300, face: 140 };
// Metres above the ground under the hoarding's bill (the hoarding's panels go 1 m and its posts
// 2 m below the model's origin).
const DC_LIFT = 1.2;
// Two of its parts are moved, in the model's own frame, to where a visitor can see them past the
// craft and the slow-takeoff sign (see BEHIND above). The Bureau's plate goes off the hoarding's
// panels (model x -118, behind the craft) onto the bill, at the end of COMPUTE WITHOUT LIMITS,
// 4 to 8 m up, just proud of it (a dune 150 m out hides the bottom 2 m of anything out there).
// The planning notice goes from its legs right of the bill (x 64, behind the left pier) to the
// panels left of the bill (x -72), fixed flat to them and standing above them.
const DC_MOVES = [
  [['bureau_plate', 'bureau_plate_band', 'bureau_plate_bolts', 'bureau_plate_text', 'bureau_plate_text_ink'], [155, 3.7, 0.62]],
  [['notice_board', 'notice_board_lacquer_tangerine', 'notice_text'], [-136, 0, -1.05]],
];
// Its points of interest: [node, title, span]. The model's own centre is sky. span: the size in
// metres the binoculars frame, for the marker (an invisible 1 m box) in the rooftop Y.
// A node name, or a point in the model's frame (a small invisible marker is put there): the
// rooftop Y's own box centres between its arms, on sky, so its marker sits in the bowl.
const DC_POIS = [
  [DC_MODEL === 'datacenter_y_b' ? 'block_y_walls' : [-150, 82, -21.3], 'datacenter_y', 40],
  ['hoarding_text', 'datacenter_y:hoarding'],
  ['notice_board', 'datacenter_y:notice'],
  ['bureau_plate', 'datacenter_y:plate'],
];

// Where the visitor stands at the terminal: things meant to be read from there turn to face it.
// The off-centre composition (core/fit.js desk b, the default) puts the eye at x -1.26, z 2.45 on
// a 1440x900 window and x -1.13, z 2.21 on 1280x800 (measured, tools/faq-bot/siteplan): between.
const EYE = { x: -1.2, z: 2.33 };
const PIER_BACK = BRIDGE.z + 1.24 + 0.01;   // the piers' arrivals-side face (bridge.js: 2.2 deep plus bevels)
const BLOCK_INNER = 16;                     // the blocks' inner walls, x = +-16 (bridge.js HALF)
// The poster GLBs (models/art/poster_*): a 1.2 x 1.8 m sheet in a teal frame on two posts. On a
// wall the posts and footings are left off and the frame's foot (0.71 m up the model) is hung at
// WALL_POSTER_FOOT; the frame's back is 0.06 m behind the model's origin.
const WALL_POSTER_FOOT = 0.95;
// The statue's floodlight: candela (the sun's key is 2.4 lux; at 13 m this gives about twice
// that, so the bronze reads against the bright sky behind it) and the height of its mast in metres.
const STATUE_FLOOD = { intensity: 950, mast: 4.5 };
const POSTER_Y = WALL_POSTER_FOOT - 0.71;

// n: model, x/z: plan position, face: 'eye' or a turn in degrees (anticlockwise from above; the
// model's front is +Z). kind: 'post' leans 1 to 2 degrees, 'solid' a fraction, 'flat' and 'wall'
// none. y: height above the ground (wall: absolute height). low: also on the low tier.
// fixed: the film is timed to it, so no offset (another person relies on these).
// focus: the nodes the binoculars frame (core/lookaround.js). poi: false keeps a thing off the
// bearing strip and out of the binoculars' stepping: the landing ground's signs, the sandbags'
// stencils, the Corrigibility Office's sign and poster all face arrivals, so from the terminal only
// their backs (or the pier hiding them) can be seen.
const SET = [
  // ---- the landing ground: the film passes these ----
  { n: 'props/no_treacherous_turn', x: 3.3, z: 9.0, face: -20, kind: 'post', fixed: true, low: true, film: true, focus: ['roundel_back', 'plate'], poi: false },
  { n: 'props/slow_takeoff_zone', x: -3.3, z: 10.2, face: 20, kind: 'post', fixed: true, low: true, film: true, focus: ['roundel_back'], poi: false },
  { n: 'props/pdoom_board', x: -3.6, z: 4.9, face: 20, kind: 'post', fixed: true, low: true, film: true, focus: ['board', 'hood'], poi: false },
  { n: 'props/butlerian_board', x: 3.6, z: 4.5, face: -20, kind: 'post', fixed: true, low: true, film: true, focus: ['case', 'roof'], poi: false },
  // the blast wall at the pad's edge on the gateway side, its stencil to arrivals
  { n: 'props/sandbags', x: -4.5, z: 8.7, face: 8, kind: 'solid', poi: false },
  // the cargo unloaded behind the craft, clear of it: the customs tag on the top case's back to
  // the terminal, the stencils to arrivals (bearing 162 from the terminal, clear of the road
  // sign in front and of the line to the assembly point beyond)
  { n: 'props/crates', x: 3.0, z: 15.6, face: 'eye', turnFrom: 180, kind: 'solid' },
  { n: 'props/ai_box', x: -5.6, z: 12.2, face: 30, kind: 'solid' },
  // where the footway starts behind the pad, 1.5 m clear of the craft
  { n: 'props/bollards_and_planter', x: -3.4, z: 14.6, face: 10, kind: 'solid' },
  { n: 'props/merge_sign', x: 5.2, z: 14.5, face: -12, kind: 'post', focus: ['triangle', 'plate'], poi: false },
  // the tanker on its service road, 1.5 m clear of the merge sign at the junction
  { n: 'tanker', x: 10.6, z: 13.6, face: -118, kind: 'vehicle' },

  // ---- the gateway ----
  { n: 'props/corrigibility_office', x: -5.5, z: PIER_BACK, face: 0, kind: 'wall', y: 2.7, low: true, poi: false },
  { n: 'props/call_box', x: 5.6, z: 3.55, face: 'eye', kind: 'post', low: true, focus: ['hood', 'header_frame'] },
  { n: 'props/pneumatic_post', x: -15.2, z: 8.3, face: 'eye', kind: 'solid' },   // against the left block's wall, past the last poster: it stood in the line of sight to the poster wall
  // The air-handling unit is the left block's plant: against its town-side wall, by the inner
  // corner, its service side (+X: the plate and the two stickers) turned to the terminal.
  { n: 'props/great_filter', x: -18.0, z: 0.45, face: 'eye', turnFrom: -90, kind: 'solid' },
  { n: 'props/plaques', x: BLOCK_INNER - 0.01, z: 2.8, face: -90, kind: 'wall', y: 2.1, low: true, hide: ['plaque_mesa', 'plaque_quiet'], centre: 'plaque_blue' },   // Justin, 9 Dec 2026: only ON THIS SITE NOTHING HAPPENED AS PLANNED, where the middle plaque was
  // The Corrigibility Office's poster on the right pier, facing arrivals as its sign does on the
  // left pier: a pair the walk passes between.
  { n: 'art/poster_working', x: BRIDGE.inner + 0.9, z: PIER_BACK + 0.062, face: 0, kind: 'wall', y: POSTER_Y, onWall: true, art: 'art_poster_working.jpg', poi: false },
  // The poster wall: the left block's inner wall, where everyone walking through the skyway's
  // side arch passes, the part the visitor sees past the left pier (z 1.1 to 7.5; the pneumatic
  // post hides z 4.8 to 6.5). The Bureau's four public-information posters, at 0.8 of their size,
  // three in the first stretch and one in the second, and the concrete frieze (at 0.55 of its
  // size, 6.9 m) as a band above them, under the skyway.
  // Justin's ratings, 9 Dec 2026: loop, takeoff, mesa, sandbag and working all 5. Oversight and red team deleted.
  { n: 'art/poster_loop', x: -BLOCK_INNER + 0.05, z: 1.6, face: 90, kind: 'wall', y: WALL_POSTER_FOOT + 0.25 - 0.71 * 0.68, scale: 0.68, onWall: true, art: 'art_poster_loop.jpg' },
  { n: 'art/poster_mesa', x: -BLOCK_INNER + 0.05, z: 2.48, face: 90, kind: 'wall', y: WALL_POSTER_FOOT + 0.25 - 0.71 * 0.68, scale: 0.68, onWall: true, art: 'art_poster_mesa.jpg' },
  { n: 'art/poster_takeoff', x: -BLOCK_INNER + 0.05, z: 3.36, face: 90, kind: 'wall', y: WALL_POSTER_FOOT + 0.25 - 0.71 * 0.68, scale: 0.68, onWall: true, art: 'art_poster_takeoff.jpg' },
  { n: 'art/poster_sandbag', x: -BLOCK_INNER + 0.05, z: 5.12, face: 90, kind: 'wall', y: WALL_POSTER_FOOT + 0.25 - 0.71 * 0.68, scale: 0.68, onWall: true, art: 'art_poster_sandbag.jpg' },
  { n: 'art/frieze', x: -BLOCK_INNER + 0.04, z: 4.7, face: 90, kind: 'wall', y: 4.5, scale: 0.55 },

  // ---- the terminal forecourt ----
  // The lamp: its post behind the terminal's right shoulder, where the machine's own shell
  // hides it from the visitor (bearing 31 from the standing point), its arm angled over the
  // machine (the arm runs along the model's +X: a -130 degree turn points it at the terminal).
  // Off the axis, so in the film's axial shots the post never cuts through the Camera, and
  // clear of every sightline the binoculars or the telescope use.
  { n: 'props/lamp_standard', x: 1.5, z: -1.75, face: -130, kind: 'post', low: true, light: true },
  // The OFF switch on its post just behind the machine's left shoulder (bearing 4 from the
  // standing point, 4 m): in the open strip left of the cabinet in the off-centre composition
  // (the cabinet starts at bearing 10.7 on 1280x800, 12 on 1440x900), below the horizon, so it
  // hides neither the Radcliffe Camera nor Chesterton's fence above it.
  { n: 'props/off_switch', x: -0.98, z: -1.54, face: 'eye', kind: 'post', low: true, focus: ['case', 'plate'] },
  // the bin, within reach of the visitor, as a bin by a public terminal is
  { n: 'props/paperclip_amnesty', x: -1.7, z: 0.55, face: 'eye', kind: 'solid', low: true, focus: ['text_paperclip', 'text_amnesty', 'text_no', 'text_asked', 'slot_bezel'] },
  // The fingerpost on the forecourt's west edge, where the footway through the skyway's side
  // arch comes in and the bus street leaves. Turned (70) so its blades point where they say:
  // OXFORD 0.4 KM down the avenue to town (bearing 10), BODLEIAN ARCHIVE (WEIGHTS) back through
  // the gateway at Y's datacentre (208; the datacentre is at 205), SCHELLING POINT 200 M out to
  // the assembly point behind the landing ground (180; it stands at 190, 207 m), MOTOR POOL (45).
  // The visitor, east of it, reads the blades broadside (5 to 23 degrees).
  { n: 'props/signpost', x: -7.0, z: 0.0, face: 70, kind: 'post', low: true, focus: ['blade_0', 'blade_1', 'blade_2', 'blade_3', 'blade_4'] },
  // (painted under the visitor's own feet: not a point of interest, the binoculars cannot look at it)
  { n: 'props/the_loop', x: -0.45, z: 2.45, face: 0, kind: 'flat', low: true, poi: false },

  // ---- the bus stop ----
  // Route 6 runs in from town up a street that leaves the forecourt's north-west corner at
  // bearing 302 (from x -6, z -4). Buses keep left, so a bus coming in to the forecourt stands on
  // the street's north-east side, its door (on its left) at the kerb, and waits nose to the
  // forecourt. The shelter is on that pavement at the bus's door, parallel to the street, its
  // open end towards the forecourt (so its route plate and lost-utility poster face people
  // arriving on foot), its bench facing the street. The departures board stands on the pavement
  // behind the shelter where people come up to the stop; between the street and the avenue the
  // stop's little plaza holds the lost property kiosk and the automat on the walk from the
  // forecourt, and the bicycle rack on the avenue's pavement at the plaza's corner. One double
  // lamp on the kerb ahead of the bus. Seen from the terminal the stop reads left to right:
  // omnibus, lamp, shelter, departures board, kiosk, automat, bicycle (bearings 306 to 349).
  { n: 'omnibus', x: -19.49, z: -14.49, face: -122, kind: 'vehicle' },
  { n: 'props/lamp_standard_double', x: -13.38, z: -13.32, face: -32, kind: 'post', light: true },
  { n: 'props/shelter', x: -14.65, z: -16.95, face: -32, kind: 'solid' },
  { n: 'props/departures_board', x: -12.6, z: -19.6, face: 'eye', kind: 'post', focus: ['housing', 'hood'] },
  { n: 'props/lost_property', x: -9.3, z: -16.95, face: 'eye', kind: 'solid', focus: ['head_block', 'hatch_frame', 'jamb', 'jamb001'] },
  { n: 'props/automat', x: -8.91, z: -20.3, face: 'eye', kind: 'solid' },
  { n: 'props/bicycle', x: -6.9, z: -19.6, face: 'eye', kind: 'solid' },

  // ---- the avenue to town ----
  // The avenue's lamps begin 25 m out, a pair on the verges 6 m from the kerbs, outside the strip
  // of world beside the chat (the left one at bearing 344, the right one behind the cabinet), so
  // they frame neither the statue nor the Camera. The counter board stands on the left verge at
  // the town boundary, 62 m out, welcoming traffic.
  { n: 'props/lamp_standard_double', x: -9.0, z: -25.0, face: 2, kind: 'post', light: true },
  { n: 'props/lamp_standard_double', x: 9.0, z: -25.0, face: -2, kind: 'post', light: true },
  { n: 'props/counter_board', x: -8.0, z: -62.0, face: 'eye', kind: 'solid', low: true, focus: ['housing'] },
  // The ring road crosses the avenue 95 m out (the courier's road): the OUTER / INNER fingerpost
  // on its south verge west of the junction, its blades along the ring road, OUTER pointing west
  // round the outside of town and INNER back to the avenue (bearing 346 from the terminal).
  { n: 'props/alignment_fingerpost', x: -24.5, z: -90.7, face: 180, kind: 'post', low: true, focus: ['blade_0', 'blade_1'] },
  // The square: the statue (below), and to its left as seen from the terminal the empty plinth
  // to the unknown red-teamer (bearing 349) and the nested optimisers (347): the town's
  // monuments in one square, the hero, the nobody and the shells inside shells (347).
  { n: 'props/red_teamer_plinth', x: -29.0, z: -144.0, face: 'eye', kind: 'solid', focus: ['plate', 'cap'] },
  { n: 'lab/nested_optimisers', x: -36.0, z: -146.0, face: 'eye', kind: 'solid' },
  // The assembly point: a Schelling point stands where everyone would go without being told, out
  // in open ground clear of every building, 207 m from the forecourt fingerpost as its blade
  // says, behind the landing ground, on a rise where the terminal can see it over the dunes
  // (bearing 192 from the terminal, between the craft and the slow-takeoff sign's post).
  { n: 'props/schelling_point', x: -43.0, z: 204.3, face: 'eye', kind: 'post', low: true, focus: ['sign', 'plate'] },

  // The square on the approach: a monument on a tall plinth (about 9 m in all), facing the
  // gateway it was put up to greet. Left of the avenue at bearing 352 and 150 m from the
  // standing point: inside the strip of world left of the chat on a laptop (bearings 351 to 5),
  // between the strip's left edge and All Saints' pylon (353.4), its inscription clear of the
  // counter board (64 m out, bearings 353 to 354.6). Never in front of the Camera (356.5 to 3.8).
  // The sun stands behind it, so a floodlight on the square lights its front (STATUE_FLOOD).
  // Model contract: origin on the ground at the plinth's centre, front +Z.
  ...(STATUE_MODEL ? [{ n: STATUE_MODEL, x: -21.8, z: -146.2, face: 'eye', kind: 'monument', low: true, statue: true, portrait: STATUE_PORTRAIT[STATUE_MODEL] }] : []),

  // ---- the garden on the town side of the right block ----
  // A small civic garden between the forecourt and the right block: the lion lying along the
  // block, head to the avenue (bearing 80), the lawn bed in front of it (69), and behind them,
  // closing the garden on its far side and facing the forecourt, the mosaic wall of the Bureau's
  // founding (47 to 62). (The forecourt's east side, bearings 12 to 46, is behind the cabinet
  // from the standing point: nothing is put there to be seen.)
  { n: 'lab/lion_terminal', x: 21.0, z: -1.6, face: -90, kind: 'solid' },
  { n: 'props/goodharts_lawn', x: 19.5, z: -5.5, face: 'eye', kind: 'flat', focus: ['plate', 'stake'] },
  { n: 'art/mural', x: 22.0, z: -14.0, face: 'eye', kind: 'solid', art: 'art_mural.jpg' },

  // ---- behind the visitor: Y's datacentre (?dc) ----
  // See BEHIND in the site plan above. The film never looks this way (every surface shot looks
  // down -Z). Model contract: real-world scale, origin on the ground at the centre of the hall's
  // FRONT edge, front +Z, the campus extending back along -Z; turned here so its front faces the
  // visitor (and the low sun) and it extends away from them.
  ...(DC_MODEL ? [{ n: DC_MODEL, x: DC_PLACE.x, z: DC_PLACE.z, face: DC_PLACE.face, kind: 'monument', low: true, datacentre: true }] : []),

  // ---- the open plain ----
  // Alone on purpose (the joke is that it guards nothing), out on the plain right of the avenue,
  // 120 m off at bearing 9: in the strip beside the chat, right of the Camera, on the horizon
  // above the OFF switch, never behind it.
  { n: 'props/chestertons_fence', x: 17.51, z: -116.07, face: 'eye', kind: 'solid', low: true, focus: ['plate', 'rails'] },
];

// A small deterministic random per object, so the world is the same on every visit.
function seeded(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return () => {
    h ^= h << 13; h >>>= 0; h ^= h >>> 17; h ^= h << 5; h >>>= 0;
    return h / 4294967296;
  };
}

const D2R = Math.PI / 180;
const turnTowards = (x, z, tx, tz) => Math.atan2(tx - x, tz - z) / D2R;

// Puts a loaded model on the plan: offset, turn, lean, and the height of the ground under it.
function settle(root, item, index) {
  // parts of a model left out, and one part moved to the model's middle (the plaques)
  if (item.hide) for (const name of item.hide) { const part = root.getObjectByName(name); if (part) part.visible = false; }
  if (item.centre) { const part = root.getObjectByName(item.centre); if (part) part.position.x = 0; }
  const r = seeded(item.n + ':' + index);
  const s = () => r() * 2 - 1;
  const still = item.fixed || item.kind === 'wall' || item.kind === 'monument';
  const x = item.x + (still ? 0 : 0.12 * s());
  const z = item.z + (still ? 0 : 0.12 * s());
  const base = item.face === 'eye' ? turnTowards(x, z, EYE.x, EYE.z) + (item.turnFrom || 0) : item.face;
  const turn = base + (still ? 0 : (item.kind === 'vehicle' ? 1.5 : 2.5) * s());
  // A degree or two of lean on posts, a fraction on solid things: never on walls, decals, vehicles.
  const leanMax = { post: item.fixed ? 0.9 : 1.8, solid: 0.5 }[item.kind] || 0;
  const leanAmt = leanMax ? leanMax * (0.45 + 0.55 * r()) : 0;
  const leanDir = r() * Math.PI * 2;

  root.rotation.order = 'YXZ';
  root.rotation.set(Math.cos(leanDir) * leanAmt * D2R, turn * D2R, Math.sin(leanDir) * leanAmt * D2R);
  if (item.scale) root.scale.setScalar(item.scale);

  if (item.kind === 'wall') {
    root.position.set(x, item.y, z);
  } else if (item.datacentre) {
    // A kilometre across: the lowest ground under its corners would bury the hoarding. It stands
    // on the ground under the hoarding's bill (model 0, 48), the thing that must read, raised by
    // DC_LIFT so the hoarding clears the dune between; its footings reach 4 m down, so elsewhere
    // it settles into the sand or stands on them.
    const t = turn * D2R;
    root.position.set(x, heightAt(x + 48 * Math.sin(t), z + 48 * Math.cos(t)) + DC_LIFT, z);
  } else {
    // The footprint's corners, turned: stand on the lowest ground under it (posts sink into the
    // sand), decals ride just above the highest so they are never buried.
    root.position.set(0, 0, 0);
    root.updateMatrixWorld(true);
    // The box is taken with the turn and lean applied, so its corners are already plan offsets.
    const box = new THREE.Box3().setFromObject(root);
    let lo = Infinity, hi = -Infinity;
    for (const [px, pz] of [[box.min.x, box.min.z], [box.max.x, box.min.z], [box.min.x, box.max.z], [box.max.x, box.max.z], [0, 0]]) {
      const h = heightAt(x + px, z + pz);
      lo = Math.min(lo, h); hi = Math.max(hi, h);
    }
    const y = item.kind === 'flat' ? hi + 0.012 : lo - (item.kind === 'post' ? 0.04 : 0.015);
    root.position.set(x, y + (item.y || 0), z);
  }
  // A point of interest for the look-around's bearing strip. The lamps carry nothing to read.
  const title = item.n.replace(/^(props|art|lab)\//, '');
  if (!item.light && item.poi !== false) root.userData.poi = item.focus ? { title, focus: item.focus } : { title };
  root.name = 'dressing:' + title;
}

// A poster for a wall: its stand (two posts and their footings) is taken off.
function unstand(model) {
  const gone = [];
  model.root.traverse((o) => { if (/^(posts|footing_\d+)$/.test(o.name)) gone.push(o); });
  if (!gone.length) console.error('mars-ask dressing: a wall poster without its stand nodes', model.root.name);
  for (const o of gone) o.removeFromParent();
}

// The datacentre: its plate and notice moved where they can be seen, and its points of interest
// on its parts.
function dressDatacentre(model) {
  delete model.root.userData.poi;
  for (const [names, [dx, dy, dz]] of DC_MOVES) {
    for (const name of names) {
      const o = model.node(name);
      if (!o) { console.error('mars-ask dressing: the datacentre has no', name); continue; }
      o.position.x += dx; o.position.y += dy; o.position.z += dz;
    }
  }
  for (const [name, title, span] of DC_POIS) {
    if (Array.isArray(name)) {
      const mark = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ visible: false }));
      mark.position.fromArray(name);
      mark.name = 'poi:' + title;
      mark.userData.poi = span ? { title, span } : { title };
      model.root.add(mark);
      continue;
    }
    const o = model.node(name);
    if (o) o.userData.poi = { title };
    else console.error('mars-ask dressing: the datacentre has no', name, 'for the binoculars');
  }
  hazeDatacentre(model);
  model.root.updateMatrixWorld(true);
  lampHalos(model);
}

// The datacentre's lamps at dusk and at night: the dust in the air catches each lit lamp as a soft
// glow (the floodlight towers' widest, the cranes' aviation lamps next, the Y's sockets and the
// airlock lamps small, the radiator rows' header strips as a dotted line). By day they are off.
// Each lamp_ node is one merged mesh of many lamps: its vertices are grouped into lamps by a grid.
const DC_HALOS = { lamp_flood: [60, 2.0], lamp_crane_aviation: [28, 6], lamp_roof_mast: [24, 6], lamp_mast: [30, 6],
  lamp_reactor: [40, 6], lamp_y_sign: [9, 1.6], lamp_status: [22, 3], lamp_doors: [9, 2], lamp_cabin: [14, 3],
  lamp_printer: [18, 3], lamp_pad: [26, 4], lamp_radiator: [12, 14], lamp_racks: [5, 2] };   // [halo size m, grouping cell m]
let dcDisc = null;
function lampHalos(model) {
  if (!dcDisc) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.12, 'rgba(255,255,255,0.55)');
    grd.addColorStop(0.4, 'rgba(255,255,255,0.1)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
    dcDisc = new THREE.CanvasTexture(c);
    dcDisc.colorSpace = THREE.SRGBColorSpace;
  }
  const inv = new THREE.Matrix4().copy(model.root.matrixWorld).invert();
  const m = new THREE.Matrix4(), v = new THREE.Vector3();
  const byKind = new Map();
  for (const node of model.lamps) {
    const kind = Object.keys(DC_HALOS).find((k) => node.name === k || node.name.startsWith(k + '_'));
    if (!kind) continue;
    const cell = DC_HALOS[kind][1];
    const cells = byKind.get(kind) || new Map();
    m.multiplyMatrices(inv, node.matrixWorld);
    const pos = node.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m);
      const key = Math.round(v.x / cell) + ':' + Math.round(v.y / cell) + ':' + Math.round(v.z / cell);
      const c = cells.get(key) || [0, 0, 0, 0];
      c[0] += v.x; c[1] += v.y; c[2] += v.z; c[3]++;
      cells.set(key, c);
    }
    byKind.set(kind, cells);
  }
  if (!byKind.size) { console.error('mars-ask dressing: the datacentre has no lamps for its halos'); return; }
  for (const [kind, cells] of byKind) {
    const arr = new Float32Array(cells.size * 3);
    let i = 0;
    for (const c of cells.values()) { arr[i++] = c[0] / c[3]; arr[i++] = c[1] / c[3]; arr[i++] = c[2] / c[3]; }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const mat = new THREE.PointsMaterial({ map: dcDisc, size: DC_HALOS[kind][0], sizeAttenuation: true, color: new THREE.Color(0xffc98a).multiplyScalar(1.3),
      transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false });
    const pts = new THREE.Points(geo, mat);
    pts.name = 'dc-halos:' + kind;
    pts.frustumCulled = false;
    pts.onBeforeRender = () => {
      const dn = globalThis.__daynight;
      const lvl = dn ? dn.level : 0;
      mat.opacity = Math.min(1, Math.max(0, (lvl - 0.35) / 1.1)) * (kind === 'lamp_radiator' ? 0.45 : 0.85);
    };
    model.root.add(pts);
  }
}

// The datacentre stands 300 m to 1.3 km off: it takes the same dusty air as the terrain and the
// skyline (sky.js applyFog), so its far end melts into the horizon and its near face is lifted
// towards the sky's colour. Its own surfaces (the dc_ materials, with their textures and baked
// light) get it directly; the kit's shared materials it still uses (lettering, the plate, timber)
// get it on a copy, so the rest of the set is untouched. Lamps (phosphor) cut through the haze.
// The sky's uniforms are the atmosphere's own objects, found at the first compile, so a dusk or a
// night (daynight.js) changes the datacentre's air with everything else's.
// On top of the page's haze (thin at a few hundred metres, as it must be round the desk), the
// datacentre takes the dust that a kilometre of Martian air holds: about a fifth of the way to
// the sky at the hoarding, a quarter at the hall, half at the far end, most of it at the reactors, more
// in the low air than over the tops.
const DC_AIR = `{
  vec3 dcV = vDcWorld - cameraPosition;
  float dcD = length(dcV);
  float dcLow = exp(-max(vDcWorld.y, 0.0) / 60.0);
  float dcF = 1.0 - exp(-pow(dcD / 900.0, 1.45) * (0.75 + 0.5 * dcLow));
  float dcH = max(hazeAmount(vDcWorld), dcF * (uFog / 0.0009));
  vec3 dcDir = normalize(dcV);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, skyColor(normalize(vec3(dcDir.x, 0.012, dcDir.z)), 0.0), clamp(dcH, 0.0, 0.92));
}`;
function hazeDatacentre(model) {
  let atmo = null;
  const findAtmo = () => {
    if (atmo) return atmo;
    let top = model.root;
    while (top.parent) top = top.parent;
    const sky = top.getObjectByName('sky');
    atmo = sky && sky.material && sky.material.uniforms && sky.material.uniforms.uFog ? sky.material.uniforms : null;
    if (!atmo) console.error('mars-ask dressing: no sky to haze the datacentre with; it is left clear');
    return atmo;
  };
  const copies = new Map();
  const hazed = (m) => {
    if (!m || m.isMeshBasicMaterial || !m.isMeshStandardMaterial) return m;
    if (copies.has(m)) return copies.get(m);
    const kitMat = !!(m.userData && m.userData.bureau);
    const h = kitMat ? m.clone() : m;
    const inner = kitMat ? m.onBeforeCompile : null;
    const key = kitMat ? m.customProgramCacheKey() : 'dc';
    if (kitMat) h.userData = m.userData;
    h.fog = false;
    h.customProgramCacheKey = () => key + ':dc-haze';
    h.onBeforeCompile = (shader, renderer) => {
      if (inner) inner.call(h, shader, renderer);
      const a = findAtmo();
      if (!a) return;
      Object.assign(shader.uniforms, a);
      shader.vertexShader = 'varying vec3 vDcWorld;\n' + shader.vertexShader.replace('#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvDcWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = 'varying vec3 vDcWorld;\n' + shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + SKY_GLSL)
        .replace('#include <dithering_fragment>', DC_AIR + '\n#include <dithering_fragment>');
    };
    h.needsUpdate = true;
    copies.set(m, h);
    return h;
  };
  model.root.traverse((o) => {
    if (!o.isMesh) return;
    o.material = Array.isArray(o.material) ? o.material.map(hazed) : hazed(o.material);
  });
}

// The plinth's raised letters come in the granite's own dark finish and cannot be read through
// the binoculars at 150 m: they are gilded, as such letters are.
function gildLettering(model) {
  const gilt = chrome({ color: 0xc9a04e, roughness: 0.32, rust: 0.25, rustColor: 0x5b4a2a });
  const parts = model.nodes('lettering_');
  if (!parts.length) console.error('mars-ask dressing: the statue has no lettering_ nodes');
  for (const p of parts) p.traverse((o) => { if (o.isMesh) o.material = gilt; });
}

// Puts the portrait back on the statue's own bronze_portrait material (kept, not remapped).
function portrait(model, map) {
  if (!map) return;
  let n = 0;
  model.root.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (m && m.name === 'bronze_portrait') { m.map = map; m.needsUpdate = true; n++; }
    }
  });
  if (!n) console.error('mars-ask dressing: the statue has no bronze_portrait surface');
}

// The statue's floodlight: on a short mast in the square, 13 m in front of the plinth towards the
// gateway, aimed at the figure's chest. Warm white, no shadow, reaching only the square. By day
// it lights the face the low sun cannot reach; at night the monument is floodlit, as they are.
function statueFlood(item) {
  const dx = EYE.x - item.x, dz = EYE.z - item.z, d = Math.hypot(dx, dz);
  const g = heightAt(item.x, item.z);
  const light = new THREE.SpotLight(0xffe4c4, STATUE_FLOOD.intensity, 45, 0.5, 0.5, 2);
  light.name = 'dressing:statue-flood';
  light.position.set(item.x + dx / d * 13, g + STATUE_FLOOD.mast, item.z + dz / d * 13);
  light.target.position.set(item.x, g + 5.6, item.z);
  light.castShadow = false;
  const holder = new THREE.Group();
  holder.name = 'dressing:lights';
  holder.add(light, light.target);
  return holder;
}

// The fourth place on the poster wall is empty: a poster hung there once. What is left is the
// rectangle of wall it kept clean (paler and less dusty than the wall round it), a darker line
// of grime along where its edges were, and four pin holes (Justin, 9 Dec 2026).
function missingPoster() {
  // the same height on the wall as the sheets beside it (measured against them: 9 cm taller at the top than first drawn)
  const W = 1.2 * 0.68, H = 1.8 * 0.68 + 0.09, z = 4.24, y = WALL_POSTER_FOOT + 0.25 + H / 2, x = -BLOCK_INNER + 0.012;
  const g = new THREE.Group();
  g.name = 'dressing:missing_poster';
  const flat = (w, h, color, opacity) => new THREE.Mesh(new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, toneMapped: false }));
  const grime = flat(W + 0.05, H + 0.05, 0x3a2416, 0.22);          // the dirt that gathered along its edges
  const clean = flat(W, H, 0xf2d9b8, 0.2); clean.position.z = 0.002;   // the wall it protected
  g.add(grime, clean);
  for (const [px, py] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
    const pin = new THREE.Mesh(new THREE.CircleGeometry(0.012, 10), new THREE.MeshBasicMaterial({ color: 0x1c120b, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
    pin.position.set(px * (W / 2 - 0.05), py * (H / 2 - 0.05), 0.004);
    g.add(pin);
  }
  // its picture light is still on the wall, like the others'
  const bar = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, W + 0.02, 4, 10), new THREE.MeshStandardMaterial({ color: 0x9a3a22, roughness: 0.45, metalness: 0.1 }));
  bar.rotation.z = Math.PI / 2;
  bar.position.set(0, H / 2 + 0.055, 0.05);
  g.add(bar);
  g.position.set(x, y, z);
  g.rotation.y = Math.PI / 2;   // facing into the forecourt, like the posters
  return g;
}

export function createDressing(ctx, { onPlaced } = {}) {
  let tier = ctx.quality && ctx.quality.name === 'low' ? 'low' : 'high';
  const group = new THREE.Group();
  group.name = 'dressing';
  let started = null, revealed = false, disposed = false;

  // The statue's floodlight. Made now, not when the statue arrives, so the number of lights in
  // the scene never changes after the first draw (a change would recompile every material).
  const statue = SET.find((it) => it.statue);
  if (statue) group.add(statueFlood(statue));
  group.add(missingPoster());

  // The low tier (phones, weak graphics) keeps the film's signs and the forecourt, and a few
  // things further off to find with the binoculars. Its loss of the vehicles and the bus stop is
  // most of the download.
  const wanted = (item) => tier !== 'low' || item.low;
  // A tier drop before the set is shown trims what is still to load. After it is shown nothing
  // is taken away (that would be a pop); the frame watch only runs during the space shots anyway.
  const offTier = ctx.events ? ctx.events.on('quality:change', ({ tier: t }) => { if (!revealed && t === 'low') tier = 'low'; }) : null;

  async function fetchAll() {
    const list = SET.map((item, i) => ({ item, i })).filter(({ item }) => wanted(item));
    const signs = loadSigns(ctx);   // the sign textures, alongside the models
    const artNames = [...new Set(list.flatMap(({ item }) => [item.art, item.portrait]).filter(Boolean))];
    const arts = Promise.all(artNames.map(async (n) => [n, await loadTexture(ctx, n, { flipY: false })])).then((e) => new Map(e));
    const got = new Array(list.length).fill(null);
    let next = 0;
    // Four at a time, the film's signs first: the craft and the terminal (loaded by props/)
    // still get their share of a slow connection.
    async function worker() {
      while (next < list.length) {
        const k = next++;
        const item = list[k].item;
        if (!wanted(item)) continue;
        try {
          got[k] = await loadModel(item.n, { tier: item.kind === 'vehicle' || item.kind === 'monument' ? tier : 'high' });
        } catch (err) {
          console.error('mars-ask dressing: could not load', item.n, err);
        }
      }
    }
    await Promise.all([worker(), worker(), worker(), worker()]);
    const textures = await signs, artMaps = await arts;
    if (disposed) return 0;
    let count = 0;
    const placed = new Map();
    list.forEach(({ item, i }, k) => {
      const model = got[k];
      if (!model || !wanted(item)) return;
      if (item.onWall) unstand(model);
      if (item.art && artMaps.get(item.art)) dressArt(model.root, artMaps.get(item.art));
      settle(model.root, item, i);
      if (item.datacentre) dressDatacentre(model);
      if (item.statue) gildLettering(model);
      if (item.portrait) portrait(model, artMaps.get(item.portrait));
      group.add(model.root);
      placed.set(model.root.name.replace(/^dressing:/, ''), model.root);
      count++;
    });
    // A host that is not on this tier, or that failed to load (already logged), is skipped.
    attachSigns(textures, (title) => placed.get(title) || null);
    revealed = true;
    if (onPlaced) onPlaced();
    if (ctx.events) ctx.events.emit('dressing:ready', { count, tier });
    if (tier !== 'low') sendCourier();
    return count;
  }

  function start() {
    if (!started) started = fetchAll();
    return started;
  }

  // The courier: the one thing in the world that moves. Every so often it crosses the plain far
  // behind the terminal, left to right, in a hurry, and is gone. It casts no shadow (behind the
  // chat the shadow map is drawn once and kept) and it stays put under reduced motion. It drives
  // in from beyond the edge of the plain, so arriving later than the set is not a pop.
  const RUN = { z: -95, from: -70, to: 80, seconds: 26, every: 75, first: 9 };
  let courier = null, courierWheels = [], born = 0;
  async function sendCourier() {
    const model = await loadModel('courier', { tier, shadows: false });
    if (!model || disposed) return;
    courier = model.root;
    courierWheels = model.nodes('wheel_').filter((n) => /^wheel_\d+$/.test(n.name));
    courier.rotation.y = -Math.PI / 2; // the model faces -Z: turn it to drive towards +X
    courier.visible = false;
    courier.name = 'dressing:courier';
    courier.userData.poi = { title: 'courier' };
    group.add(courier);
    born = performance.now() / 1000;
  }
  function update() {
    if (!courier || ctx.reducedMotion) return;
    const t = (performance.now() / 1000 - born - RUN.first) % RUN.every;
    const on = t >= 0 && t < RUN.seconds;
    courier.visible = on;
    if (!on) return;
    const x = RUN.from + (RUN.to - RUN.from) * (t / RUN.seconds);
    courier.position.set(x, heightAt(x, RUN.z), RUN.z);
    const spin = -(x - RUN.from) / 0.3;
    for (const w of courierWheels) w.rotation.x = spin;
  }

  return {
    group,
    update,
    // Both start the same single load of the whole set and return its promise.
    loadFilmSet: start,
    loadRest: start,
    get ready() { return revealed; },
    dispose() {
      disposed = true;
      if (offTier) offTier();
    },
  };
}
