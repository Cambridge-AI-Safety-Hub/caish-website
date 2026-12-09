// Puts the camera where the 3D terminal screen lands exactly behind the DOM chat panel.
// The camera fits the layout, never the other way round: the panel is laid out by CSS
// (crisp text, normal scrolling, works without WebGL) and the 3D screen is fitted to it.
// Owner: integrator.

import * as THREE from 'three';

export const DOCK_FOV = 35;        // degrees, vertical, on landscape screens. The walk ends at the dock's field of view.

// The dock's vertical field of view for a viewport shape. On a phone held upright 35 degrees is a
// long lens across (about 17 degrees wide), which makes the Oxford skyline too big for the strip
// of sky above the chat. Tall screens open up to 45 degrees, so the whole Radcliffe Camera, its
// lantern and the sun stand above the panel.
export function dockFov(aspect) {
  const k = Math.min(1, Math.max(0, (0.9 - aspect) / 0.4));
  return DOCK_FOV + 10 * k * k * (3 - 2 * k);
}
export const SCREEN_WIDTH = 1.0;   // metres. The 3D screen is always this wide; its height follows the panel.

// ---- the resting composition at the desk: ?desk=a|b|c (a, today's, is the default) ----
// The camera always looks square at the glass (dockPose below), so the panel's box in CSS and the
// terminal's turn and lean are the whole composition. b and c move and shrink the panel
// (terminal/terminal.css, the block keyed on html[data-desk]) and set the turn and lean here:
//   b "Off-centre": the panel at 70% of the width, 36rem wide; the camera stands to the left of
//     the terminal, so its left flank shows, and the Radcliffe Camera stands in the open left side.
//   c "Step back": the panel centred, higher and 31rem wide (33rem and 16 px type on wide
//     windows), so the camera stands further back and lower; the Camera stands left of the cabinet.
// Only on landscape windows big enough to hold them: DESK_MEDIA must match the media queries of
// that CSS block. Elsewhere the desk is a.
const DESK_PARAM = new URLSearchParams(globalThis.location ? location.search : '').get('desk');
export const DESK = /^[abc]$/.test(DESK_PARAM || '') ? DESK_PARAM : 'b';   // b (off-centre) chosen by Justin, 9 Dec 2026
export const DESK_MEDIA = {
  b: '(min-width: 1000px) and (min-aspect-ratio: 5/4) and (min-height: 600px)',
  c: '(min-width: 1000px) and (min-aspect-ratio: 5/4) and (min-height: 700px)',
};
// domeAt: where the Radcliffe Camera (on the avenue's axis) lands across the frame, 0..1 from the
// left. upright: degrees the whole terminal stands more upright than its wedge's 7 degree lean
// (the camera's pitch, so where the horizon falls). (a's are in aim(), scenes/surface.js.)
const DESK_AIM = { b: { domeAt: 0.2, upright: 4.2 }, c: { domeAt: 0.165, upright: 1.5 } };
// The terminal's turn (rotation.y) and lean (rotation.x), radians, for this window, or null for a.
export function deskAim(aspect) {
  if (DESK === 'a' || !globalThis.matchMedia || !matchMedia(DESK_MEDIA[DESK]).matches) return null;
  const d = DESK_AIM[DESK];
  const tanH = Math.tan(THREE.MathUtils.degToRad(dockFov(aspect)) / 2) * aspect;
  return { yaw: -Math.atan((0.5 - d.domeAt) * 2 * tanH), tilt: THREE.MathUtils.degToRad(d.upright) };
}

// anchor: an Object3D at the centre of the screen surface, its +Z pointing out of the screen.
// rect:   the panel's getBoundingClientRect(). viewport: { width, height } in CSS pixels.
// Returns { position, quaternion, screenHeight, fov } for a camera with that vertical fov (degrees).
export function dockPose(anchor, rect, viewport, fov = DOCK_FOV) {
  anchor.updateWorldMatrix(true, false);
  const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scale = new THREE.Vector3();
  anchor.matrixWorld.decompose(pos, quat, scale);

  const pxPerMetre = rect.width / SCREEN_WIDTH;
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(fov) / 2);
  const distance = viewport.height / (2 * tanHalf * pxPerMetre);

  // How far the panel's centre sits from the viewport's centre, in metres on the screen plane.
  const dx = (rect.left + rect.width / 2 - viewport.width / 2) / pxPerMetre;
  const dy = (rect.top + rect.height / 2 - viewport.height / 2) / pxPerMetre;

  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(quat);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(quat);
  const out = new THREE.Vector3(0, 0, 1).applyQuaternion(quat);

  const position = pos.clone()
    .addScaledVector(out, distance)
    .addScaledVector(right, -dx)
    .addScaledVector(up, dy);

  return { position, quaternion: quat.clone(), screenHeight: SCREEN_WIDTH * (rect.height / rect.width), fov };
}
