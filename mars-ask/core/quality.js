// Picks a quality tier before the first frame and lowers it if frames run slow.
// Owner: integrator. Scenes read ctx.quality and listen for "quality:change".

export const TIERS = {
  high: { name: 'high', maxDpr: 1.75, shadows: true,  particles: 1.0,  terrainSegments: 256, antialias: true },
  low:  { name: 'low',  maxDpr: 1.0,  shadows: false, particles: 0.35, terrainSegments: 96,  antialias: false },
};

export function initialTier(gl) {
  const small = Math.min(screen.width, screen.height) < 500;
  const coarse = matchMedia('(pointer: coarse)').matches;
  let renderer = '';
  try {
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    if (info) renderer = String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL));
  } catch { /* the name is only a hint */ }
  const software = /swiftshader|llvmpipe|software|basic render/i.test(renderer);
  const weak = (navigator.hardwareConcurrency || 4) <= 4 && coarse;
  // ?tier=high or ?tier=low forces a tier (for judging the look on software GL, or a phone's
  // look on a laptop). A forced tier is never dropped by the frame-time watch.
  const forced = forcedTier();
  if (forced) return { tier: forced, renderer, forced: true };
  return { tier: (small && coarse) || software || weak ? 'low' : 'high', renderer, forced: false };
}

export function forcedTier() {
  const t = new URLSearchParams(location.search).get('tier');
  return t === 'high' || t === 'low' ? t : null;
}

// Watches frame times. Calls onSlow() once when the median of the last 40 frames is over budget.
export function frameWatch(budgetMs, onSlow) {
  const times = [];
  let fired = false;
  return (dtMs) => {
    if (fired) return;
    times.push(dtMs);
    if (times.length > 40) times.shift();
    if (times.length === 40) {
      const sorted = [...times].sort((a, b) => a - b);
      if (sorted[20] > budgetMs) { fired = true; onSlow(sorted[20]); }
    }
  };
}
