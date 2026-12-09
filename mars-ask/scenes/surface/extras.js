// Extension point of the surface scene. Each module below adds something to the world without
// the scene file having to know about it: moving sand, the air, things in the sky.
//
// A module exports create(ctx, env) and returns { update(frame), dispose() }.
//   ctx    the page's shared context (renderer, camera, palette, quality, events, reducedMotion)
//   env    what the surface scene has already built:
//            scene      the THREE.Scene
//            atmo       the shared atmosphere uniforms (sun, haze: see sky.js)
//            terrain    the ground (terrain.js)
//            rig        the lights (core/lights.js): rig.key is the sun
//            dressing   the set dressing (dressing.js): dressing.group holds the placed objects
//            heightAt   ground height at (x, z), from layout.js
//   frame  { t, dt, phase, shot, haze }: phase is 'intro' or 'idle', shot is the film's current
//          shot or null, dt is seconds since the last frame (already slowed by the film's pace)
// A module that throws while being created is logged and left out: the page carries on.

import { create as createSand } from './sand.js';
import { create as createAtmosphereFx } from './atmosphere.js';
import { create as createSkyLife } from './skylife.js';
import { create as createDayNight } from './daynight.js';   // ?time=day|dusk|night|auto
import { create as createFinale } from './finale.js';       // ?finale=a|b|c|d|0 (FINALE)

const MODULES = [['sand', createSand], ['atmosphere', createAtmosphereFx], ['skylife', createSkyLife], ['daynight', createDayNight], ['finale', createFinale]];

export function createExtras(ctx, env) {
  const live = [];
  for (const [name, make] of MODULES) {
    try {
      const made = make(ctx, env);
      if (made) live.push([name, made]);
    } catch (err) {
      console.error(`mars-ask: the "${name}" extra could not start`, err);
    }
  }
  return {
    update(frame) {
      for (let i = live.length - 1; i >= 0; i--) {
        try {
          live[i][1].update(frame);
        } catch (err) {
          console.error(`mars-ask: the "${live[i][0]}" extra failed and was switched off`, err);
          live.splice(i, 1);
        }
      }
    },
    dispose() {
      for (const [, made] of live) { try { made.dispose(); } catch { /* already gone */ } }
    },
  };
}
