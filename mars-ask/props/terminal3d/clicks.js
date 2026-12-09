// The terminal's small mechanical sounds: keys, toggles, the pilot lamp's relay and the OFF
// switch beside it. Synthesised here with WebAudio (no files, no service). Owner: PROPS (terminal).
// Used by terminal3d/controls.js only.
//
// Silent unless the page's Sound switch is on: it follows 'audio:change' { enabled }, and reads
// the switch itself (#sound, aria-pressed) when made, in case sound was turned on before the
// scene had loaded. Its own AudioContext is made at the first sound, which is always inside a
// click or a key press, as browsers require.

export function createClicks(events) {
  let ac = null, out = null, noise = null;
  const button = document.getElementById('sound');
  let enabled = !!(button && button.getAttribute('aria-pressed') === 'true');
  const off = events && events.on ? events.on('audio:change', (e) => { enabled = !!(e && e.enabled); }) : null;

  function ready() {
    if (!enabled) return false;
    if (!ac) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) { enabled = false; return false; }
      ac = new Ctor();
      out = ac.createGain(); out.gain.value = 0.9; out.connect(ac.destination);
      const len = Math.floor(ac.sampleRate * 0.5);
      noise = ac.createBuffer(1, len, ac.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ac.state === 'suspended') ac.resume();
    return true;
  }
  const now = () => ac.currentTime + 0.005;

  // a burst of filtered noise: the contact of plastic on plastic
  function tick(t0, { f = 2500, q = 1.2, peak = 0.1, dur = 0.012, type = 'bandpass' } = {}) {
    const src = ac.createBufferSource(); src.buffer = noise;
    src.playbackRate.value = 0.9 + Math.random() * 0.2;
    const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + 0.0015);
    g.gain.setTargetAtTime(0, t0 + 0.0015, dur / 4);
    src.connect(fl).connect(g).connect(out);
    src.start(t0, Math.random() * 0.3); src.stop(t0 + dur * 2 + 0.03);
  }
  // a short damped tone: the body of the key or the case ringing a little
  function thock(t0, { f = 180, f2 = null, peak = 0.08, dur = 0.03, type = 'sine' } = {}) {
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

  const vary = (x, k = 0.08) => x * (1 + (Math.random() * 2 - 1) * k);

  return {
    // a keycap bottoming out; `soft` for the keys that follow typing (quieter, there are many)
    key(soft = false) {
      if (!ready()) return;
      const t = now(), s = soft ? 0.55 : 1;
      tick(t, { f: vary(2300), q: 1.4, peak: 0.07 * s, dur: 0.01 });
      thock(t, { f: vary(210, 0.12), f2: 150, peak: 0.07 * s, dur: 0.028 });
    },
    // the cap coming back up
    keyUp() {
      if (!ready()) return;
      tick(now(), { f: vary(3400), q: 2, peak: 0.025, dur: 0.008 });
    },
    // a bat-handle toggle thrown: a sharp snap with a little metal in it
    toggle(up) {
      if (!ready()) return;
      const t = now();
      tick(t, { f: up ? 4200 : 3600, q: 3, peak: 0.12, dur: 0.008, type: 'bandpass' });
      thock(t + 0.002, { f: up ? 1250 : 1050, peak: 0.03, dur: 0.02, type: 'triangle' });
      thock(t, { f: 160, f2: 120, peak: 0.05, dur: 0.03 });
    },
    // the lamp test: a relay closing, a faint mains hum while every lamp is lit, a relay opening
    relay(seconds) {
      if (!ready()) return;
      const t = now();
      tick(t, { f: 1800, q: 1, peak: 0.1, dur: 0.012 });
      const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 100;
      const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 420;
      const g = ac.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.025, t + 0.05);
      g.gain.setValueAtTime(0.025, t + seconds - 0.08);
      g.gain.linearRampToValueAtTime(0, t + seconds);
      o.connect(fl).connect(g).connect(out);
      o.start(t); o.stop(t + seconds + 0.05);
      tick(t + seconds, { f: 1500, q: 1, peak: 0.07, dur: 0.012 });
    },
    // the big mushroom button: a dull thump as it gives, then the spring bringing it back
    mushroom() {
      if (!ready()) return;
      const t = now();
      thock(t, { f: 95, f2: 60, peak: 0.16, dur: 0.07 });
      tick(t, { f: 700, q: 0.8, peak: 0.08, dur: 0.03, type: 'lowpass' });
    },
    mushroomBack() {
      if (!ready()) return;
      const t = now();
      thock(t, { f: 310, f2: 250, peak: 0.035, dur: 0.06, type: 'triangle' });
      tick(t + 0.01, { f: 2100, q: 1.5, peak: 0.05, dur: 0.01 });
    },
    dispose() {
      if (off) off();
      if (ac) ac.close();
      ac = null;
    },
  };
}
