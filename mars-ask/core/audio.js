// Sound for /mars-ask. Off until the visitor turns it on: browsers do not allow a page to make
// noise on its own, and nobody arriving for an answer wants to be surprised by a rocket.
//
//   const audio = createAudio({ events });
//   audio.enabled                      // true once the visitor has switched sound on
//   audio.setEnabled(true | false)     // call from a click or key press (the browser needs one)
//   audio.cue('key_clunk')             // play a one-shot
//   audio.loop('mars_wind', 0.25)      // start (or re-level) a loop at this volume
//   audio.stop('mars_wind')            // fade a loop out
//   audio.scene('terminal')            // switch the bed of loops for where the visitor is
//   audio.filmStart() / filmStop()     // the film's sound follows the picture between these
//
// THE FILM'S SOUND IS DRIVEN BY THE PICTURE. Every frame the scene on screen emits
// 'film:frame' with the numbers that drive its image (scenes/space.js, scenes/surface.js): the
// craft's range from the camera, closing speed, acceleration, thrust and jet mode, the entry
// heat, the dust, the craft's height and springs, the tube's power, the letterbox. FILM_MIX
// below turns those into the gain and playback rate of a few steady loops, set every frame
// (engine tone rising with thrust and acceleration, the craft's hum following its range with a
// Doppler shift on its closing speed, wind and roar with the dust), and FILM_EVENTS fires
// one-shots when the picture crosses a threshold between two frames (the card comes up, the
// wheels touch, the springs bottom out, the jets cut, the tube powers on, the bars open). No
// timers: a different pace, a jump with ?t= or a re-cut cannot drift.
//
// The files are in /mars-ask/audio/ and are made by tools/faq-bot/audio/generate.py, which
// holds the sound design as text prompts. Every file peaks at the same level, so the numbers
// below are the whole mix. Nothing is downloaded until sound is switched on.
//
// For checking without ears: ?audiolog=1 records every film frame's inputs and the loops'
// commanded and actual gains and rates, and every cue, in window.__marsAudioLog.

const BASE = '/mars-ask/audio/';
const STORE = 'mars-ask-sound';

// One-shots: volume from 0 to 1.
const SHOTS = {
  title_drone: 0.45,
  touchdown_thud: 0.8,
  spring_settle: 0.45,
  engine_cut: 0.5,
  crt_on: 0.6,
  letterbox_open: 0.3,
  footsteps_sand: 0.35,
  key_clunk: 0.3,
  toggle_click: 0.3,
  answer_chime: 0.28,
  error_buzz: 0.3,
  flag_sent: 0.4,
};

// The desert's ambience at the resting view, as a share of what it was: the owner, 9 Dec 2026,
// "a little less loud, maybe 70% of what it currently is", so that the shoggoth and the drones
// stand out. Only the resting bed's wind: not the film's mix, the terminal's hum or the sky.
const AMBIENCE = 0.63;   // 0.7, then another 10% down the same day
// The bed each part of the page plays (the film's loops are driven by FILM_MIX instead).
const BEDS = {
  terminal: { mars_wind: 0.14 * AMBIENCE, terminal_hum: 0.1 },   // wind 0.14 -> 0.098
};
const FADE = 0.6;   // seconds
const GLIDE = 0.05; // seconds: how quickly a driven loop follows the picture (a time constant)

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

// The film's loops, as functions of the latest frame s. Each returns [gain, playbackRate].
// Units: range in metres, closing speed in m/s (positive = coming towards the camera),
// accel in m/s^2 along its path, thrust 0..1, heat/haze/dust 0..1, dive in e-folds of
// distance per second, power 0..1 (-1 dormant).
const C_SOUND = 18; // a slow "speed of sound" for the Doppler shift, so it can be heard at these speeds
const FILM_MIX = {
  // The space ambience: comes up with the stars, swells as Mars fills the frame, gone in the dust.
  approach_pad: (s) => s.scene === 'space' ? [0.26 * s.stars * (0.55 + 0.45 * s.planet) * (1 - s.haze), 1] : [0, 1],
  // The craft's own turbine hum: loud when it is close, its pitch shifted by its closing speed.
  craft_hum: (s) => {
    if (s.scene !== 'space' || !s.visible) return [0, 1];
    const prox = Math.pow(clamp(7 / s.range), 1.3);
    const doppler = clamp(1 / (1 - clamp(s.closing / C_SOUND, -0.4, 0.4)), 0.75, 1.3);
    return [0.55 * prox * Number(s.visible) * (1 - s.haze), doppler * (1 + 0.08 * s.thrust)];
  },
  // The cruise burn: with thrust, pitched up while the craft is accelerating, quieter with range.
  craft_engine: (s) => {
    if (s.scene !== 'space' || s.mode !== 'cruise') return [0, 1];
    const near = Math.pow(clamp(10 / s.range), 0.8);
    const doppler = clamp(1 / (1 - clamp(s.closing / (1.6 * C_SOUND), -0.4, 0.4)), 0.8, 1.25);  // a heavier, slower shift
    return [0.7 * s.thrust * near, (0.8 + 0.3 * s.thrust + 0.12 * clamp(s.accel / 2, -1, 1)) * doppler];
  },
  // The dive: entry heat, the rate the ground is coming up, then the dust.
  entry_roar: (s) => s.scene === 'space'
    ? [clamp(0.65 * s.heat + 0.25 * clamp(s.dive / 1.5) + 0.35 * s.haze), 0.75 + 0.35 * s.heat + 0.1 * clamp(s.dive / 1.5)]
    : [0.55 * s.haze, 0.75],
  // The landing jets (descent mode): with thrust, and with the craft's range on the ground.
  retro_jets: (s) => {
    if (s.mode !== 'descent') return [0, 1];
    const near = s.scene === 'surface' ? Math.pow(clamp(14 / s.range), 0.7) : 1;
    return [0.8 * s.thrust * near, 0.85 + 0.2 * s.thrust];
  },
  // Wind and blown sand: the dust of the cut, then the plain's own air.
  mars_wind: (s) => s.scene === 'space' ? [0.45 * s.haze, 1] : [0.16 + 0.3 * clamp(Math.max(s.dust, s.haze)), 1],
  // The terminal's hum comes up with its tube.
  terminal_hum: (s) => s.scene === 'surface' && s.power > 0 ? [0.1 * s.power, 1] : [0, 1],
};

// One-shots fired when the picture crosses a threshold between two consecutive frames.
const FILM_EVENTS = [
  ['title_drone', (a, b) => a.card < 0.02 && b.card >= 0.02],
  ['touchdown_thud', (a, b) => !a.contact && b.contact],
  // the springs at full compression: the body stops sinking for the first time after contact
  ['spring_settle', (a, b) => b.contact && a.contact && a.suspV > 0 && b.suspV <= 0 && b.sinceContact < 0.6],
  ['engine_cut', (a, b) => b.contact && a.thrust >= 0.5 && b.thrust < 0.5],
  ['crt_on', (a, b) => a.power <= 0 && b.power > 0],
  ['letterbox_open', (a, b) => a.bars < 0.01 && b.bars >= 0.01],
];

export function createAudio({ events } = {}) {
  let ctx = null;
  let master = null;
  let enabled = false;
  let bed = null;
  const buffers = new Map(); // name -> Promise<AudioBuffer>
  const playing = new Map(); // loop name -> { source, gain, rate }
  const wanted = new Map(); // loops asked for by other modules: name -> volume (restarted when sound comes on)
  const logging = new URLSearchParams(globalThis.location ? location.search : '').get('audiolog') === '1';
  const log = logging ? (globalThis.__marsAudioLog = { frames: [], cues: [] }) : null;

  let remembered = false;
  // Sound is ON by default (Justin, 9 Dec 2026): only a visitor who switched it off stays silent.
  // A browser will not let a page make sound before the visitor's first click or key press, so
  // it starts at that moment (see the end of this function).
  remembered = true;
  try { remembered = localStorage.getItem(STORE) !== 'off'; } catch { /* private mode */ }

  function load(name) {
    if (!buffers.has(name)) {
      buffers.set(name, fetch(BASE + name + '.mp3')
        .then((res) => {
          if (!res.ok) throw new Error(`sound ${name}: HTTP ${res.status}`);
          return res.arrayBuffer();
        })
        .then((data) => ctx.decodeAudioData(data))
        .catch((err) => {
          console.warn('mars-ask audio:', err.message);
          buffers.delete(name);
          return null;
        }));
    }
    return buffers.get(name);
  }

  function cue(name, volume) {
    if (!enabled) return;
    load(name).then((buffer) => {
      if (!buffer || !enabled) return;
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      gain.gain.value = volume ?? SHOTS[name] ?? 0.4;
      source.buffer = buffer;
      source.connect(gain).connect(master);
      source.start();
    });
  }

  function loop(name, volume, rate = 1) {
    if (!enabled) return;
    const now = ctx.currentTime;
    const live = playing.get(name);
    if (live) {
      live.gain.gain.cancelScheduledValues(now);
      live.gain.gain.setTargetAtTime(volume, now, FADE / 3);
      return;
    }
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(master);
    const entry = { source: null, gain, rate, target: volume };
    playing.set(name, entry);
    load(name).then((buffer) => {
      if (!buffer || playing.get(name) !== entry) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.playbackRate.value = entry.rate;
      source.connect(gain);
      source.start();
      entry.source = source;
      gain.gain.setTargetAtTime(entry.target, ctx.currentTime, entry.driven ? GLIDE : FADE / 3);
    });
  }

  // Sets a loop's gain and playback rate to follow the picture (called every frame).
  function drive(name, g, r) {
    let e = playing.get(name);
    if (!e) {
      if (g < 0.003) return;
      loop(name, 0, r);
      e = playing.get(name);
      if (!e) return;
    }
    e.driven = true; e.target = g; e.rate = r;
    const now = ctx.currentTime;
    e.gain.gain.cancelScheduledValues(now);
    e.gain.gain.setTargetAtTime(g, now, GLIDE);
    if (e.source) {
      e.source.playbackRate.cancelScheduledValues(now);
      e.source.playbackRate.setTargetAtTime(r, now, GLIDE);
    }
  }

  function stop(name) {
    const live = playing.get(name);
    if (!live) return;
    playing.delete(name);
    const now = ctx.currentTime;
    live.gain.gain.cancelScheduledValues(now);
    live.gain.gain.setTargetAtTime(0, now, FADE / 3);
    setTimeout(() => {
      try { if (live.source) live.source.stop(); } catch { /* already stopped */ }
      live.gain.disconnect();
    }, FADE * 1500);
  }

  function scene(name) {
    bed = name;
    if (!enabled) return;
    const want = BEDS[name] || {};
    for (const playingName of [...playing.keys()]) {
      if (!(playingName in want) && playingName !== 'text_ticks' && !wanted.has(playingName)) stop(playingName);
    }
    for (const [loopName, volume] of Object.entries(want)) loop(loopName, volume);
  }

  function setEnabled(on) {
    if (on === enabled) return;
    if (on) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return; // no Web Audio: stay silent
      if (!ctx) {
        ctx = new Ctor();
        master = ctx.createGain();
        master.gain.value = 0.9;
        master.connect(ctx.destination);
      }
      ctx.resume();
      enabled = true;
      if (bed) scene(bed);
      for (const [name, volume] of wanted) loop(name, volume);
    } else {
      enabled = false;
      for (const name of [...playing.keys()]) stop(name);
    }
    try { localStorage.setItem(STORE, on ? 'on' : 'off'); } catch { /* private mode */ }
    if (events) events.emit('audio:change', { enabled });
  }

  // ---- the film: sound from the picture ----
  let filmOn = false, holding = false, prev = null;
  const state = {
    t: 0, scene: 'space', shot: '', card: 0, stars: 0, planet: 0, visible: false, range: 1e3, closing: 0, accel: 0,
    thrust: 0, mode: 'cruise', heat: 0, dive: 0, haze: 0, dust: 0, contact: false, sinceContact: 0, suspV: 0,
    power: -1, bars: 0,
  };
  function onFrame(f) {
    if (!filmOn || !f) return;
    Object.assign(state, f);
    const snap = { ...state };
    // one-shots: only between two close frames (a jump with ?t= or Skip fires nothing)
    if (prev && snap.t >= prev.t && snap.t - prev.t < 0.25) {
      for (const [name, when] of FILM_EVENTS) {
        if (when(prev, snap)) {
          cue(name);
          if (log && enabled) log.cues.push({ t: snap.t, ft: snap.ft, cue: name });
        }
      }
    }
    prev = snap;
    if (!enabled) return;
    const out = {};
    for (const [name, mix] of Object.entries(FILM_MIX)) {
      const [g, r] = mix(snap);
      drive(name, Math.max(0, g), r);
      if (log) {
        const e = playing.get(name);
        out[name] = [+g.toFixed(4), +r.toFixed(4), e ? +e.gain.gain.value.toFixed(4) : 0, e && e.source ? +e.source.playbackRate.value.toFixed(4) : 0];
      }
    }
    if (log) log.frames.push({ t: snap.t, ft: snap.ft, shot: snap.shot, scene: snap.scene, in: {
      range: +snap.range.toFixed(2), closing: +snap.closing.toFixed(3), accel: +snap.accel.toFixed(3), thrust: +snap.thrust.toFixed(3),
      mode: snap.mode, heat: +snap.heat.toFixed(3), dive: +snap.dive.toFixed(3), haze: +snap.haze.toFixed(3), dust: +snap.dust.toFixed(3),
      contact: snap.contact, power: +snap.power.toFixed(3), bars: +snap.bars.toFixed(3), card: +snap.card.toFixed(3) }, out });
  }
  function filmStart() { filmOn = true; holding = false; prev = null; }
  function filmStop() {
    if (holding) return; // the director holds the film in the dust: the picture goes on, so does the sound
    filmOn = false; prev = null;
    if (ctx) for (const name of Object.keys(FILM_MIX)) if (!(bed && BEDS[bed] && name in BEDS[bed])) stop(name);
  }

  // The chat's own sounds follow the terminal's events.
  if (events) {
    events.on('film:frame', onFrame);
    // (registered before main.js's own listeners, so a hold is known before it calls filmStop)
    events.on('intro:hold', () => { holding = true; });
    events.on('intro:resume', () => { holding = false; });
    events.on('terminal:thinking', () => cue('key_clunk'));
    events.on('terminal:answer', () => stop('text_ticks'));
    events.on('terminal:typing-done', () => { stop('text_ticks'); cue('answer_chime'); });
    events.on('terminal:error', () => { stop('text_ticks'); cue('error_buzz'); });
    events.on('terminal:flag-sent', () => cue('flag_sent'));
    events.on('terminal:restart', () => cue('toggle_click'));
    events.on('terminal:stream-start', () => loop('text_ticks', 0.12));
    // Any part of the page may ask for a sound without importing this module:
    //   events.emit('audio:cue', { name: 'toggle_click', volume: 0.3 })
    //   events.emit('audio:loop', { name: 'mars_wind', volume: 0.2 })   (again to change the volume)
    //   events.emit('audio:stop', { name: 'mars_wind' })
    // `name` is a file in /mars-ask/audio/ without its extension. Nothing plays while sound is off.
    events.on('audio:cue', (e) => e && cue(e.name, e.volume));
    events.on('audio:loop', (e) => e && wanted.set(e.name, e.volume ?? 0.2) && loop(e.name, e.volume ?? 0.2));
    events.on('audio:stop', (e) => { if (e) { wanted.delete(e.name); if (ctx) stop(e.name); } });
  }

  // ---- positioned sounds: things out in the world (the sky's creatures and drones) ----
  // A scene says where the listener is and where it is looking, every frame:
  //   events.emit('audio:listener', { x, y, z, fx, fz })        (fx, fz: the view's heading on the ground)
  // and where each sound is, in the same world metres:
  //   events.emit('audio:place', { name, x, y, z, volume, ref, rolloff })   a loop: start it or move it
  //   events.emit('audio:cue-at', { name, x, y, z, volume, ref, rolloff })  a one-shot from a place
  //   events.emit('audio:stop', { name })                                    (the same stop as above)
  // Each goes through its own gain -> low-pass -> stereo pan into the master gain, recomputed
  // whenever the listener or the sound moves, every change glided (no clicks):
  //   level   volume * (ref / max(ref, distance)) ^ rolloff   (full volume within ref metres)
  //   pan     0.9 * sin(bearing from the view), so dead ahead is centred and a turn of the head
  //           towards a sound centres it
  //   air     a low-pass falling with distance (Mars eats the top of a sound)
  //   behind  a sound behind the listener is quieter (to 0.55) and duller, never gone
  // The film's sounds do not use any of this.
  const ear = { x: 0, y: 0, z: 0, fx: 0, fz: -1 };
  const placed = new Map();   // name -> { p: {x,y,z}, volume, ref, rolloff, nodes? }
  if (log) log.placed = [];
  function spatial(o) {
    const dx = o.p.x - ear.x, dy = o.p.y - ear.y, dz = o.p.z - ear.z;
    const d = Math.max(0.5, Math.hypot(dx, dy, dz));
    const h = Math.hypot(dx, dz) || 1e-6, fl = Math.hypot(ear.fx, ear.fz) || 1;
    const fx = ear.fx / fl, fz = ear.fz / fl;
    // the sound's bearing from the view, radians: + to the right
    const cos = (dx * fx + dz * fz) / h, sin = (dx * -fz + dz * fx) / h;   // right = (-fz, fx)
    const front = 0.5 + 0.5 * cos;                                       // 1 ahead, 0 behind
    const gain = (o.volume ?? 0.2) * Math.pow((o.ref ?? 50) / Math.max(o.ref ?? 50, d), o.rolloff ?? 1) * (0.55 + 0.45 * front);
    const freq = clamp(20000 / (1 + d / 120), 600, 20000) * (0.4 + 0.6 * front);
    return { d, rel: Math.atan2(sin, cos) * 180 / Math.PI, pan: clamp(0.9 * sin, -0.9, 0.9), gain, freq };
  }
  function chainFor() {
    const gain = ctx.createGain(); gain.gain.value = 0;
    const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.Q.value = 0.5; filter.frequency.value = 20000;
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    gain.connect(filter);
    if (pan) { filter.connect(pan); pan.connect(master); } else filter.connect(master);
    return { gain, filter, pan };
  }
  function apply(n, s, tc) {
    const now = ctx.currentTime;
    n.gain.gain.setTargetAtTime(s.gain, now, tc);
    n.filter.frequency.setTargetAtTime(s.freq, now, tc);
    if (n.pan) n.pan.pan.setTargetAtTime(s.pan, now, tc);
  }
  function startPlaced(name, o) {
    const n = chainFor();
    o.nodes = n;
    load(name).then((buffer) => {
      if (!buffer || placed.get(name) !== o || o.nodes !== n || !enabled) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer; source.loop = true;
      source.connect(n.gain);
      source.start();
      n.source = source;
      apply(n, spatial(o), FADE / 3);   // fade in
    });
  }
  function dropNodes(o, fast) {
    const n = o.nodes;
    if (!n) return;
    o.nodes = null;
    n.gain.gain.cancelScheduledValues(ctx.currentTime);
    // A thing that leaves is heard going: the level falls away over about four seconds while the
    // low-pass closes, as if it were receding into the air (Justin, 9 Dec 2026: the drones "just
    // suddenly stopped"). Only the sound switch cuts it short.
    const tail = fast ? 0.03 : 1.3;
    n.gain.gain.setTargetAtTime(0, ctx.currentTime, tail);
    if (!fast) { n.filter.frequency.cancelScheduledValues(ctx.currentTime); n.filter.frequency.setTargetAtTime(350, ctx.currentTime, 1.0); }
    setTimeout(() => { try { if (n.source) n.source.stop(); } catch { /* stopped */ } n.gain.disconnect(); n.filter.disconnect(); if (n.pan) n.pan.disconnect(); }, fast ? FADE * 1500 : 6500);
  }
  function update(name, o) {
    if (!enabled || !ctx) return;
    if (!o.nodes) { startPlaced(name, o); return; }
    const s = spatial(o);
    if (o.nodes.source) apply(o.nodes, s, 0.06);
    if (log && log.placed.length < 20000) log.placed.push({ t: +ctx.currentTime.toFixed(3), name, d: +s.d.toFixed(1), rel: +s.rel.toFixed(1), pan: +s.pan.toFixed(3), gain: +s.gain.toFixed(4), freq: Math.round(s.freq),
      now: o.nodes.source ? { gain: +o.nodes.gain.gain.value.toFixed(4), pan: o.nodes.pan ? +o.nodes.pan.pan.value.toFixed(3) : null, freq: Math.round(o.nodes.filter.frequency.value) } : null });
  }
  if (events) {
    events.on('audio:listener', (e) => {
      if (!e) return;
      Object.assign(ear, { x: e.x, y: e.y, z: e.z, fx: e.fx, fz: e.fz });
      for (const [name, o] of placed) update(name, o);
    });
    events.on('audio:place', (e) => {
      if (!e || !e.name) return;
      let o = placed.get(e.name);
      if (!o) { o = { p: {} }; placed.set(e.name, o); }
      o.p.x = e.x; o.p.y = e.y; o.p.z = e.z;
      if (e.volume !== undefined) o.volume = e.volume;
      if (e.ref !== undefined) o.ref = e.ref;
      if (e.rolloff !== undefined) o.rolloff = e.rolloff;
      update(e.name, o);
    });
    events.on('audio:cue-at', (e) => {
      if (!e || !e.name || !enabled) return;
      const o = { p: { x: e.x, y: e.y, z: e.z }, volume: e.volume, ref: e.ref, rolloff: e.rolloff };
      load(e.name).then((buffer) => {
        if (!buffer || !enabled) return;
        const n = chainFor(), s = spatial(o);
        n.gain.gain.value = s.gain; n.filter.frequency.value = s.freq; if (n.pan) n.pan.pan.value = s.pan;
        const source = ctx.createBufferSource();
        source.buffer = buffer; source.connect(n.gain);
        source.onended = () => { n.gain.disconnect(); n.filter.disconnect(); if (n.pan) n.pan.disconnect(); };
        source.start();
        if (log) log.placed.push({ t: +ctx.currentTime.toFixed(3), name: e.name, cue: true, d: +s.d.toFixed(1), rel: +s.rel.toFixed(1), pan: +s.pan.toFixed(3), gain: +s.gain.toFixed(4), freq: Math.round(s.freq) });
      });
    });
    events.on('audio:stop', (e) => {
      const o = e && placed.get(e.name);
      if (!o) return;
      placed.delete(e.name);
      if (ctx) dropNodes(o);
    });
    // sound switched off: everything placed goes quiet; switched on: what is still out there plays
    events.on('audio:change', (e) => {
      for (const [name, o] of placed) {
        if (e && e.enabled) update(name, o);
        else if (ctx) dropNodes(o, true);
      }
    });
  }

  // A visitor who had sound on last time gets it back at their first click or key press.
  if (remembered) {
    const wake = () => {
      removeEventListener('pointerdown', wake, true);
      removeEventListener('keydown', wake, true);
      setEnabled(true);
    };
    addEventListener('pointerdown', wake, true);
    addEventListener('keydown', wake, true);
  }

  return {
    filmStart,
    filmStop,
    get enabled() { return enabled; },
    get remembered() { return remembered; },
    setEnabled,
    cue,
    loop,
    stop,
    scene,
  };
}
