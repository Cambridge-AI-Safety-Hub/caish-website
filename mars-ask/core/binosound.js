// The binoculars' sounds: raising them, lowering them, and the detent of each zoom step.
// Synthesised here with WebAudio (no files, no service), in the manner of the terminal's own
// clicks (props/terminal3d/clicks.js). Owner: integrator. Used by core/lookaround.js only.
//
// A 1960s optical instrument, heard from inside the hood: quiet and dry, no reverb.
//   raise   a soft leather-and-metal lift (the strap and the case rustle, the eyecups meet the
//           brow with a small metal tick), then a short focus whirr (the knurled wheel's teeth)
//   lower   the reverse and shorter: the eyecups leave, the strap settles
//   detent  one small click of the magnification ring
//
// Silent unless the page's Sound switch is on: it follows 'audio:change' { enabled }, and reads
// the switch itself (#sound, aria-pressed) when made. Its AudioContext is made at the first
// sound, which is always inside a click or a key press, as browsers require.
//
// For checking without ears, a context can be handed in (an OfflineAudioContext) with
// { context, enabled: true }; the sounds are then scheduled on it from its time 0.

export function createBinoSound(events, opts = {}) {
  let ac = opts.context || null, out = null, noise = null;
  const button = typeof document !== 'undefined' ? document.getElementById('sound') : null;
  let enabled = opts.enabled != null ? !!opts.enabled : !!(button && button.getAttribute('aria-pressed') === 'true');
  const off = events && events.on ? events.on('audio:change', (e) => { enabled = !!(e && e.enabled); }) : null;

  function ready() {
    if (!enabled) return false;
    if (!ac) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) { enabled = false; return false; }
      ac = new Ctor();
    }
    if (!out) {
      out = ac.createGain(); out.gain.value = 1.6; out.connect(ac.destination);
      const len = Math.floor(ac.sampleRate * 0.6);
      noise = ac.createBuffer(1, len, ac.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (!opts.context && ac.state === 'suspended') ac.resume();
    return true;
  }
  const now = () => ac.currentTime + 0.005;
  const vary = (x, k = 0.08) => x * (1 + (Math.random() * 2 - 1) * k);

  // a burst of filtered noise: a contact (metal on metal, a tooth of a wheel)
  function tick(t0, { f = 2500, q = 1.2, peak = 0.05, dur = 0.008, type = 'bandpass' } = {}) {
    const src = ac.createBufferSource(); src.buffer = noise;
    src.playbackRate.value = 0.9 + Math.random() * 0.2;
    const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + 0.0012);
    g.gain.setTargetAtTime(0, t0 + 0.0012, dur / 4);
    src.connect(fl).connect(g).connect(out);
    src.start(t0, Math.random() * 0.4); src.stop(t0 + dur * 2 + 0.03);
  }
  // a short damped tone: a small brass part ringing for a moment
  function ring(t0, { f = 1400, f2 = null, peak = 0.01, dur = 0.02, type = 'triangle' } = {}) {
    const o = ac.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f, t0);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + 0.002);
    g.gain.setTargetAtTime(0, t0 + 0.002, dur / 4);
    o.connect(g).connect(out);
    o.start(t0); o.stop(t0 + dur * 2 + 0.03);
  }
  // leather and canvas moving: soft noise, low, swelling and falling away
  function rustle(t0, { f = 900, q = 0.7, peak = 0.04, dur = 0.2, rise = 0.4 } = {}) {
    const src = ac.createBufferSource(); src.buffer = noise;
    src.playbackRate.value = 0.7 + Math.random() * 0.2;
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q;
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400; lp.Q.value = 0.5;
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + dur * rise);
    g.gain.linearRampToValueAtTime(peak * 0.35, t0 + dur * (rise + (1 - rise) * 0.5));
    g.gain.linearRampToValueAtTime(0, t0 + dur);
    src.connect(bp).connect(lp).connect(g).connect(out);
    src.start(t0, Math.random() * 0.15); src.stop(t0 + dur + 0.02);
  }
  // the focus wheel turned under a finger: a run of tiny teeth, slowing, over a faint drag
  function whirr(t0, { dur = 0.2, rate0 = 75, rate1 = 40, peak = 0.02 } = {}) {
    let t = t0;
    while (t < t0 + dur) {
      const u = (t - t0) / dur;
      const env = Math.sin(Math.PI * Math.min(1, u * 1.15)) ** 0.7;
      tick(t, { f: vary(2900, 0.12), q: 3, peak: peak * (0.6 + 0.4 * env) * vary(1, 0.2), dur: 0.004 });
      t += 1 / (rate0 + (rate1 - rate0) * u);
    }
    rustle(t0, { f: 1700, q: 1.2, peak: peak * 0.45, dur, rise: 0.3 });
  }

  return {
    raise() {
      if (!ready()) return;
      const t = now();
      rustle(t, { f: vary(850), peak: 0.045, dur: 0.24 });
      rustle(t + 0.03, { f: vary(1700), q: 1, peak: 0.018, dur: 0.17 });
      tick(t + 0.19, { f: vary(3600), q: 4, peak: 0.045, dur: 0.006 });   // the eyecups meet
      ring(t + 0.19, { f: vary(1450, 0.04), peak: 0.009, dur: 0.03 });
      ring(t + 0.19, { f: 240, f2: 180, peak: 0.016, dur: 0.03, type: 'sine' });
      whirr(t + 0.27, { dur: 0.2 });
    },
    lower() {
      if (!ready()) return;
      const t = now();
      tick(t, { f: vary(3200), q: 4, peak: 0.035, dur: 0.006 });          // the eyecups leave
      ring(t, { f: vary(1250, 0.04), peak: 0.007, dur: 0.025 });
      rustle(t + 0.02, { f: vary(800), peak: 0.04, dur: 0.15, rise: 0.25 });
    },
    detent(up = true) {
      if (!ready()) return;
      const t = now();
      tick(t, { f: vary(up ? 3300 : 3000, 0.05), q: 5, peak: 0.04, dur: 0.005 });
      ring(t, { f: up ? 1950 : 1800, peak: 0.007, dur: 0.012 });
      ring(t, { f: 280, f2: 210, peak: 0.012, dur: 0.02, type: 'sine' });
    },
    dispose() {
      if (off) off();
      if (ac && !opts.context && ac.close) ac.close();
      ac = null; out = null;
    },
  };
}
