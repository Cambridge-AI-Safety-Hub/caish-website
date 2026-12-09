// The ending: what happens to the outpost as the visitor's six questions run out. Owner: FINALE.
// The scene's half is scenes/surface/finale.js; the look is in terminal/finale.css.
//
//   ?finale=a   Brownout (the default). The mains sag a little more after each answer: the tube
//               dims and flickers, the windows and lamps of Oxford fail one by one, the
//               annunciator admits it. When the last answer has been read the tube collapses to
//               a line, then a dot, and the whole outpost goes dark with it. A small plate
//               remains on the glass, with Show my answers.
//   ?finale=b   Orderly evacuation. Something far off fails in stages (a dust plume, its windows
//               go dark, it leans, it goes down into its own dust), a slow two-tone siren far
//               away, and the terminal asks visitors to evacuate in an orderly manner while it
//               goes on answering. When it is all over, the all-clear.
//   ?finale=c   It has noticed you. The shoggoth comes a little closer after each answer and at
//               the end leans in over the visitor's shoulder to read the screen. It has no
//               further questions.
//   ?finale=d   The counter resets. The DAYS SINCE LAST MISALIGNMENT board: a beacon starts
//               turning, then the flaps start to flip, more beacons, and at the end it reads 0
//               under a dimmer, oranger sky. The terminal says nothing about it.
//   ?finale=0   none of this.
// Stages, by questions left after an answer has finished typing: 3 -> 1, 2 -> 2, 1 -> 3, 0 -> 4.
// Nothing happens before three are left. Start again puts everything back.
// ?finale-stage=1..4 jumps straight to a stage (for testing and captures; the counter is faked).
// ?finale-idle=SECONDS sets how long a reader must be idle before Brownout switches the tube off
// (default 60, for testing; with ?finale-stage and no ?finale-idle it is the old quick 2.6 s).
// With prefers-reduced-motion only the words change.
//
// ONE BEAT, THREE CHANNELS. This module is the conductor: it decides when a stage begins, and
// the picture on the tube, the scene and the sound all take their timing from it.
//   events it emits:  'finale:stage'  { variant, stage, jump, conductor }  (conductor.level(now)
//                       is the mains level the tube, the windows and the lamps all follow)
//   events it hears:  'terminal:questions-left' { left } (terminal.js), 'terminal:answer',
//                     'terminal:restart', 'finale:scene-ready' (the scene asks for the state),
//                     'finale:sound' { name, delay, gain } (the scene asks for a sound in step
//                     with what it shows), 'audio:change' { enabled }.
// The sounds are synthesised here with WebAudio (no files): only while the page's Sound is on.

import { createDiffusion } from './diffuse.js';

const BEAT_DELAY = 650;   // ms after the counter changes (the answer chime) before the stage begins

// The words. Site copy: US English, no em dashes, no semicolons. The status word replaces
// "Ready" while the terminal is idle (it never hides Reading or Receiving).
const WORDS = {
  a: {
    word: [null, 'Mains low', 'Economy', 'Reserve', 'Reserve'],   // 'Off' when it is
    tag: [null, 'POWER BROADLY NOMINAL', 'ECONOMY MODE', 'RESERVE POWER', 'SWITCHED OFF'],
    note: [null,
      'Mains supply reduced. Non-essential lighting has been reassigned.',
      'Non-essential lighting has been switched off to save power. The Bureau thanks you for your patience.',
      'Reserve power. One question remains. Please make it a good one.',
      'Reserve exhausted. This terminal will switch itself off when you have finished reading.'],
  },
  b: {
    word: [null, null, 'Evacuate', 'Evacuate', 'Closed'],
    tag: [null, 'STRUCTURAL EVENT (MINOR)', 'EVACUATION IN PROGRESS', 'EVACUATION IN PROGRESS', 'EVACUATION ORDERLY'],
    note: [null,
      'A minor structural event has been reported in Oxford. There is no cause for alarm. Questions continue as normal.',
      'Visitors are asked to make their way to the nearest exit in an orderly manner. There is no need to hurry. You may finish your question.',
      'Please evacuate in an orderly manner. The terminal will take one more question on your way out.',
      'This terminal has closed for the evacuation. Thank you for leaving in an orderly manner.'],
  },
  c: {
    word: [null, null, null, 'Observed', 'Readers: 2'],
    tag: [null, 'SIGHTINGS 1 · REPORTS FILED 0', 'WILDLIFE APPROACHING', 'WILDLIFE ADJACENT', 'READERS 2'],
    note: [null,
      'A large friendly animal has been sighted over the plain. No report has been filed.',
      'The animal is approaching the terminal. Visitors are asked not to feed it.',
      'It is now quite close. Please avoid sudden questions.',
      'It is reading over your shoulder. It has no further questions.'],
  },
  d: { word: [], tag: [], note: [] },  // the board says it all, and the terminal says nothing
};
// When, after the stage begins, the notice is typed (ms): after the picture has made its point.
const NOTE_AT = { a: [0, 1300, 2600, 2400, 1600], b: [0, 2200, 2000, 1400, 1200], c: [0, 3500, 3500, 3000, 7200], d: [] };
// The tube's brightness for Brownout at each stage, and the flicker that takes it there:
// pairs of [ms from the start, level]. One pattern drives the tube, the city and the hum.
const LEVEL_A = [1, 0.93, 0.84, 0.72, 0.62];
const FLICKER_A = [null,
  [[0, 0.55], [70, 1], [190, 0.7], [300, 0.93]],
  [[0, 0.4], [60, 0.95], [140, 0.5], [230, 0.9], [420, 0.45], [520, 0.84]],
  [[0, 0.3], [90, 0.8], [160, 0.25], [300, 0.75], [380, 0.35], [470, 0.9], [700, 0.5], [800, 0.72]],
  [[0, 0.45], [80, 0.75], [200, 0.62]],
];

export function attachFinale({ root, events, reducedMotion }) {
  const params = new URLSearchParams(location.search);
  const variant = (params.get('finale') || 'a').toLowerCase();
  if (!WORDS[variant]) return null;   // 0, or anything unknown: nothing at all
  const debugStage = Math.max(0, Math.min(4, Number(params.get('finale-stage')) || 0));
  const idleParam = params.has('finale-idle') ? Math.max(0, Number(params.get('finale-idle'))) : NaN;
  const IDLE_MS = (Number.isFinite(idleParam) ? idleParam : 60) * 1000;
  const motion = !reducedMotion;
  root.dataset.finale = variant;

  const screen = root.querySelector('.screen');
  const statusWord = root.querySelector('.status-word');
  const tagLine = root.querySelector('.tag');
  const lamp = root.querySelector('.head .lamp');
  const synth = createSynth(events);

  // The tube's dimmer: an ink veil over everything on the glass, so the phosphor fades into the
  // same dark glass the 3D screen behind it shows.
  const veil = el('div', 'finale-veil'); veil.setAttribute('aria-hidden', 'true');
  screen.appendChild(veil);

  // ---- state ----
  let stage = 0, stageAt = 0, timers = [], lastChars = 600, raf = 0;
  let flick = null;           // { at, pattern } the flicker being played
  let microAt = Infinity, microHeard = false;   // next small flicker (Brownout, stages 3 and 4)
  let offAt = Infinity;       // Brownout: when the tube switched off (performance.now() ms)
  let revived = false;        // Brownout: switched back on from the plate
  let sirenFrom = 0;          // Evacuation: the siren's clock (ms), shared by the lamp and the sound

  const conductor = {
    variant,
    get stage() { return stage; },
    get stageAt() { return stageAt; },
    get offAt() { return offAt; },
    // The mains, 0..1: what the tube, the windows and the lamps show at time `now` (ms).
    level(now = performance.now()) {
      if (variant !== 'a' || stage === 0) return 1;
      if (now >= offAt) return revived ? 0.6 : 0;
      let base = LEVEL_A[stage];
      if (flick && now >= flick.at) {
        const t = now - flick.at, p = flick.pattern;
        if (t < p[p.length - 1][0] + 1) {
          let v = p[0][1];
          for (const [ms, lv] of p) if (t >= ms) v = lv;
          return v;
        }
      }
      if (now >= microAt && now < microAt + 90) base *= 0.72;
      return base;
    },
    // Evacuation: which of the siren's two tones is sounding (0 or 1), or -1 when it is silent.
    sirenTone(now = performance.now()) {
      if (variant !== 'b' || stage < 2 || !sirenFrom || now < sirenFrom) return -1;
      if (stage === 4 && now > stageAt + 10500) return -1;
      return Math.floor((now - sirenFrom) / 1500) % 2;
    },
  };

  function emitStage(jump) { events.emit('finale:stage', { variant, stage, jump, conductor }); }

  // ---- the beat ----
  function later(ms, fn) { timers.push(setTimeout(fn, ms)); }
  function clearTimers() { timers.forEach(clearTimeout); timers = []; }

  function go(next, jump = false) {
    if (next === stage) return;
    if (next < stage) { reset(next === 0 ? !jump : false); if (next === 0) return; }
    for (let s = stage + 1; s <= next; s++) begin(s, jump || s < next);
  }

  function begin(s, jump) {
    stage = s;
    stageAt = performance.now();
    root.dataset.finaleStage = String(s);
    const W = WORDS[variant];
    setWord(W.word[s] || null);
    setTag(W.tag[s] || null);
    if (variant === 'a') beatBrownout(s, jump);
    if (variant === 'b') beatEvacuation(s, jump);
    if (variant === 'c' && !jump && s === 4) later(7000, () => setWord(W.word[4]));
    if (variant === 'c' && !jump && s === 4) setWord(W.word[3]);
    if (W.note[s] && (!jump || s === Number(debugStage))) later(jump ? 0 : NOTE_AT[variant][s], () => notice(W.note[s], jump));
    emitStage(jump);
    loop();
  }

  function beatBrownout(s, jump) {
    if (!motion) return;
    if (!jump) {
      flick = { at: performance.now(), pattern: FLICKER_A[s] };
      synth.sag(FLICKER_A[s], s);
    }
    synth.hum(LEVEL_A[s]);
    if (s >= 3) microAt = performance.now() + 7000 + Math.random() * 6000;
    if (s === 4) armSwitchOff(jump);
  }

  function beatEvacuation(s, jump) {
    if (s === 2 && !sirenFrom) sirenFrom = performance.now() + (jump ? 0 : 900);
    synth.siren(s >= 2 ? (s === 2 ? 0.035 : 0.05) : 0, sirenFrom);
    if (s === 4) {
      // the siren runs on through the collapse, then the all-clear, then nothing
      later(jump ? 0 : 10500, () => { synth.siren(0); if (!jump) synth.allClear(); lampTone(-1); });
    }
  }

  // ---- the tube (Brownout) ----
  function loop() {
    if (raf || !motion) return;
    const tick = () => {
      raf = 0;
      if (stage === 0) { veil.style.opacity = '0'; lampTone(-1); return; }
      const now = performance.now();
      if (variant === 'a') {
        // a small dip now and then on reserve power, its crackle on the same frame
        if (now >= microAt && !microHeard && offAt === Infinity) { microHeard = true; synth.crackle(0.6); }
        if (now > microAt + 90) { microAt = now + 9000 + Math.random() * 11000; microHeard = false; }
        veil.style.opacity = String(Math.max(0, Math.min(1, 1 - conductor.level(now))).toFixed(3));
      }
      if (variant === 'b') lampTone(conductor.sirenTone(now));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }
  function lampTone(k) {
    if (k < 0) delete lamp.dataset.finaleTone;
    else lamp.dataset.finaleTone = String(k);
  }

  // Brownout: the tube switches off once the last answer has been read, and never while someone
  // may still want it. All of these must hold:
  //   - the reading time from the answer's length has passed (12 to 55 s);
  //   - the tab is visible and the window has the focus (someone who has gone to paste the
  //     answer elsewhere comes back to it, and their return counts as activity);
  //   - the end of the answer is in view and has been for IDLE_MS (60 s; ?finale-idle=SECONDS
  //     for testing), with nothing happening on the screen in that time (someone who has
  //     scrolled back up to read the start keeps the tube on);
  //   - the copy panel is shut and nobody is typing in a field.
  let lastActive = 0, armed = false, endSeenAt = 0;
  const active = () => { lastActive = performance.now(); };
  ['pointermove', 'pointerdown', 'wheel', 'keydown', 'focusin', 'scroll'].forEach((type) => screen.addEventListener(type, active, { passive: true, capture: true }));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) active(); });
  addEventListener('focus', active);
  // Is the end of the newest answer in view in the log?
  function endInView() {
    const log = root.querySelector('#log');
    const answers = root.querySelectorAll('#turns > .turn .a');
    if (!answers.length) return true;
    const a = answers[answers.length - 1];
    return a.getBoundingClientRect().bottom <= log.getBoundingClientRect().bottom + 2;
  }
  function armSwitchOff(jump) {
    armed = true;
    endSeenAt = 0;
    const readMs = jump ? 2600 : Math.min(55000, Math.max(12000, 5000 + lastChars * 48));
    const idleMs = jump && !Number.isFinite(idleParam) ? 2600 : IDLE_MS;
    const due = performance.now() + readMs;
    const check = () => {
      if (!armed || stage !== 4) return;
      const now = performance.now();
      // the end must be in view now, and have been for the whole idle time
      if (!endInView()) endSeenAt = 0;
      else if (!endSeenAt) endSeenAt = now;
      const away = document.hidden || !document.hasFocus();
      if (away) lastActive = now;   // the idle time starts again when they are back
      const busy = away
        || !endSeenAt
        || !root.querySelector('#keep-panel').hidden
        || (document.activeElement && screen.contains(document.activeElement) && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName) && !document.activeElement.disabled)
        || now - Math.max(lastActive, endSeenAt) < idleMs;
      if (now < due || busy) { later(1000, check); return; }
      switchOff();
    };
    later(jump ? Math.min(readMs, 1000) : 1000, check);
  }

  const plate = buildPlate();
  const line = el('div', 'finale-line'); line.setAttribute('aria-hidden', 'true');
  root.appendChild(line);
  const parts = () => [...screen.children].filter((n) => n !== veil && n !== plate && !n.classList.contains('visually-hidden'));

  function switchOff() {
    armed = false;
    offAt = performance.now();
    revived = false;
    emitStage(false);           // the scene darkens on this frame
    setWord('Off');
    synth.off();
    synth.hum(0);
    const box = screen.getBoundingClientRect();
    const cy = box.top + box.height / 2;
    // the picture squashes into a bright line at the middle of the tube...
    for (const n of parts()) {
      const r = n.getBoundingClientRect();
      n.style.transformOrigin = `50% ${cy - r.top}px`;
      n.animate([{ transform: 'scaleY(1)', filter: 'brightness(1)' }, { transform: 'scaleY(0.015)', filter: 'brightness(2.4)' }],
        { duration: 170, easing: 'cubic-bezier(0.7, 0, 1, 1)', fill: 'forwards' });
    }
    // ...which shrinks to a dot, which fades as the phosphor lets go
    Object.assign(line.style, { left: box.left + 'px', top: (cy - 1) + 'px', width: box.width + 'px' });
    later(150, () => {
      screen.classList.add('finale-off');
      line.classList.add('is-on');
      line.animate([
        { transform: 'scaleX(1) scaleY(1)', opacity: 1, offset: 0 },
        { transform: 'scaleX(0.004) scaleY(1.6)', opacity: 1, offset: 0.16 },
        { transform: 'scaleX(0.004) scaleY(1.6)', opacity: 0.9, offset: 0.3 },
        { transform: 'scaleX(0.002) scaleY(0.8)', opacity: 0, offset: 1 },
      ], { duration: 1700, easing: 'ease-out', fill: 'forwards' }).finished.then(() => line.classList.remove('is-on'), () => {});
    });
    later(2700, () => {
      plate.hidden = false;
      plate.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 900, easing: 'ease-out' });
      if (matchMedia('(pointer: fine)').matches) plate.querySelector('[data-plate="on"]').focus({ preventScroll: true });
    });
  }
  function switchOn(warm) {
    for (const n of parts()) { n.getAnimations().forEach((a) => a.cancel()); n.style.transformOrigin = ''; }
    line.getAnimations().forEach((a) => a.cancel());
    line.classList.remove('is-on');
    screen.classList.remove('finale-off');
    plate.hidden = true;
    if (warm && motion) {
      events.emit('audio:cue', { name: 'crt_on' });
      for (const n of parts()) n.animate([{ opacity: 0, filter: 'brightness(2)' }, { opacity: 1, filter: 'brightness(1)' }], { duration: 650, easing: 'ease-out' });
    }
  }

  function buildPlate() {
    const p = el('div', 'finale-plate');
    p.hidden = true;
    p.setAttribute('role', 'group');
    p.setAttribute('aria-label', 'Terminal switched off');
    p.innerHTML = `
      <div class="finale-plate-face">
        <i class="screw"></i><i class="screw"></i><i class="screw"></i><i class="screw"></i>
        <p class="finale-plate-head">Terminal 6</p>
        <p class="finale-plate-main">Switched off to save power</p>
        <p class="finale-plate-small">The Bureau apologizes for any convenience. Your answers have been kept.</p>
        <div class="finale-plate-keys">
          <button type="button" class="primary" data-plate="on">Show my answers</button>
        </div>
      </div>`;
    p.addEventListener('click', (e) => {
      const what = e.target && e.target.dataset ? e.target.dataset.plate : null;
      if (what === 'on') {
        revived = true;
        setWord('Reserve');
        switchOn(true);
        synth.hum(0.6);
        const keep = root.querySelector('#keep');
        if (keep && !keep.hidden) keep.focus({ preventScroll: true });   // no Start again at the limit (Justin, 9 Dec)
      }
    });
    screen.appendChild(p);
    return p;
  }

  // ---- words ----
  function setWord(w) { if (w) statusWord.dataset.finale = w; else delete statusWord.dataset.finale; }
  function setTag(t) { if (t) tagLine.dataset.finale = `BMR TERMINAL 6 · ${t} · DAY 14,213`; else delete tagLine.dataset.finale; }
  // A dry line from the Bureau, typed after the answer that brought it on, like the self-test
  // lines. Decoration: hidden from screen readers, never part of an answer or of the kept copy.
  // It goes into the newest ANSWERED turn (terminal.js sets data-turn when the answer is
  // complete), so a question asked meanwhile is never separated from its answer.
  function notice(text, jump) {
    const turns = root.querySelectorAll('#turns > .turn[data-turn]');
    const host = turns.length ? turns[turns.length - 1] : root.querySelector('#turns');
    if (!host) return;
    const box = el('div', 'finale-note');
    box.setAttribute('aria-hidden', 'true');
    box.appendChild(el('span', 'finale-note-mark', 'Notice'));
    const p = el('p', 'finale-note-text');
    box.appendChild(p);
    host.appendChild(box);
    if (!motion || jump) p.textContent = text;
    else { const d = createDiffusion(p, {}); d.push(text); d.finish(); events.emit('audio:cue', { name: 'toggle_click', volume: 0.12 }); }
    requestAnimationFrame(() => {
      const log = root.querySelector('#log');
      const over = box.getBoundingClientRect().bottom - log.getBoundingClientRect().bottom + 12;
      if (over > 0) log.scrollTo({ top: log.scrollTop + over, behavior: motion ? 'smooth' : 'auto' });
    });
  }

  // ---- back to the start ----
  function reset(warm) {
    clearTimers();
    armed = false;
    const wasOff = offAt !== Infinity;
    if (wasOff) switchOn(warm && !revived);
    else if (warm && variant === 'a' && stage > 0 && motion) events.emit('audio:cue', { name: 'crt_on' });
    stage = 0; flick = null; microAt = Infinity; offAt = Infinity; revived = false; sirenFrom = 0;
    delete root.dataset.finaleStage;
    setWord(null); setTag(null); lampTone(-1);
    veil.style.opacity = '0';
    synth.siren(0); synth.hum(1, true);
    emitStage(!warm);
  }

  // ---- the terminal's events ----
  const off = [
    events.on('terminal:answer', (e) => { if (e && e.chars) lastChars = e.chars; }),
    events.on('terminal:questions-left', (e) => {
      const left = e ? e.left : null;
      const next = left === null || left === undefined || left > 3 ? 0 : 4 - Math.max(0, left);
      if (next === 0) { go(0); return; }
      if (next > stage) later(BEAT_DELAY, () => go(next));
    }),
    events.on('terminal:restart', () => go(0)),
    events.on('finale:scene-ready', () => emitStage(true)),
    events.on('finale:sound', (e) => { if (e && motion) synth.play(e.name, e); }),
  ];

  // ?finale-stage=N: once the chat is up, fake the counter and go straight there.
  if (debugStage) {
    // (the chat may already be up: this module is attached after the terminal has started)
    const wait = () => (root.classList.contains('is-shown') && !root.querySelector('#chat').hidden ? fire() : setTimeout(wait, 300));
    const fire = () => {
      setTimeout(() => {
        const left = 4 - debugStage;
        const form = root.querySelector('#ask-form');
        form.dataset.left = String(left);
        root.querySelector('#left').textContent = left ? `${left} ${left === 1 ? 'question' : 'questions'} left in this conversation.` : 'This conversation has reached its six questions.';
        if (!left) { form.classList.add('is-locked'); root.querySelector('#message').disabled = true; root.querySelector('#ask').disabled = true; root.querySelector('#restart').hidden = true; }
        go(debugStage, true);
      }, 1200);
    };
    wait();
  }

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }

  return { conductor, dispose() { clearTimers(); off.forEach((f) => f()); cancelAnimationFrame(raf); synth.siren(0); } };
}

// ---------------------------------------------------------------------------------------------
// The sounds, made here. Levels are set against the page's own cues (core/audio.js: one-shots
// at 0.3 to 0.6 of files that all peak at the same level): the far-off things are quiet.
function createSynth(events) {
  let ac = null, out = null, enabled = false, noise = null;
  let humWant = 1;
  const siren = { gain: null, osc: null, timer: 0, want: 0, from: 0 };

  events.on('audio:change', (e) => {
    enabled = !!(e && e.enabled);
    if (enabled) { ensure(); if (siren.want) startSiren(); }
    else stopSiren(true);
  });
  function ensure() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return true; }
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return false;
    ac = new Ctor();
    out = ac.createGain(); out.gain.value = 0.9; out.connect(ac.destination);
    const len = ac.sampleRate * 2;
    noise = ac.createBuffer(1, len, ac.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return true;
  }
  const ready = () => enabled && ensure();
  const T = (delay = 0) => ac.currentTime + 0.02 + delay;

  function env(g, t0, a, peak, d) {
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + a);
    g.gain.setTargetAtTime(0, t0 + a, d / 4);
  }
  function burst(t0, dur, { type = 'lowpass', f = 1000, q = 0.7, peak = 0.2, a = 0.005, to = out } = {}) {
    const src = ac.createBufferSource(); src.buffer = noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    const g = ac.createGain();
    env(g, t0, a, peak, dur);
    src.connect(fl).connect(g).connect(to);
    src.start(t0, Math.random() * 1.5); src.stop(t0 + a + dur * 1.6 + 0.05);
    return fl;
  }
  function tone(t0, dur, { type = 'sine', f = 100, f2 = null, peak = 0.2, a = 0.005, to = out, lp = 0 } = {}) {
    const o = ac.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t0);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
    const g = ac.createGain();
    env(g, t0, a, peak, dur);
    let n = o;
    if (lp) { const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = lp; n = o.connect(fl); }
    n.connect(g).connect(to);
    o.start(t0); o.stop(t0 + a + dur * 1.6 + 0.05);
    return o;
  }

  const S = {
    // the mains sag: a relay, the transformer buzz swelling while the supply dips, a crackle at
    // every dip. `pattern` is the same [ms, level] list the tube and the windows follow.
    sag(pattern, stage) {
      if (!ready()) return;
      const t0 = T();
      burst(t0, 0.02, { type: 'highpass', f: 1800, peak: 0.12 });
      tone(t0, 0.03, { f: 1150, peak: 0.05 });
      const end = pattern[pattern.length - 1][0] / 1000 + 0.35;
      const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 100;
      const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 520;
      const g = ac.createGain(); g.gain.setValueAtTime(0, t0);
      for (const [ms, lv] of pattern) {
        const at = t0 + ms / 1000;
        g.gain.setTargetAtTime(0.05 * (1 - lv) * (1 + stage * 0.25), at, 0.012);
        o.frequency.setTargetAtTime(100 - 14 * (1 - lv), at, 0.02);
        if (lv < 0.6) burst(at, 0.05 + Math.random() * 0.05, { type: 'bandpass', f: 2600 + Math.random() * 1500, q: 0.9, peak: 0.07 * (1 - lv) });
      }
      g.gain.setTargetAtTime(0, t0 + end, 0.08);
      o.connect(fl).connect(g).connect(out);
      o.start(t0); o.stop(t0 + end + 0.6);
    },
    crackle(k = 1) { if (ready()) burst(T(), 0.06, { type: 'bandpass', f: 3200, q: 0.9, peak: 0.04 * k }); },
    // The terminal's own hum (core/audio.js's bed) follows the tube's brightness.
    hum(level, restore = false) {
      if (restore && humWant === 1) return;
      humWant = level;
      events.emit('audio:loop', { name: 'terminal_hum', volume: 0.1 * level });
    },
    // A picture tube switching off: the relay's thunk, the flyback's whine falling away, and
    // static draining off the glass.
    off() {
      if (!ready()) return;
      const t0 = T();
      tone(t0, 0.35, { f: 92, f2: 34, peak: 0.32, a: 0.004 });
      burst(t0, 0.06, { type: 'highpass', f: 3000, peak: 0.12 });
      tone(t0, 0.6, { f: 7600, f2: 1400, peak: 0.018, a: 0.01 });
      burst(t0 + 0.05, 1.5, { type: 'bandpass', f: 4200, q: 0.6, peak: 0.035, a: 0.02 });
    },
    // far away, so late, low and dull (Mars eats the top of a sound)
    whump(gain = 1, delay = 0) {
      if (!ready()) return;
      const t0 = T(delay);
      burst(t0, 2.4, { f: 200, peak: 0.42 * gain, a: 0.03 });
      tone(t0, 0.9, { f: 48, f2: 28, peak: 0.3 * gain, a: 0.02 });
    },
    groan(gain = 1, delay = 0) {
      if (!ready()) return;
      const t0 = T(delay);
      const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 46;
      const lfo = ac.createOscillator(); lfo.frequency.value = 0.7;
      const depth = ac.createGain(); depth.gain.value = 7;
      lfo.connect(depth).connect(o.frequency);
      const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 240; bp.Q.value = 3.5;
      const g = ac.createGain();
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(0.16 * gain, t0 + 1.1);
      g.gain.setValueAtTime(0.16 * gain, t0 + 2.4);
      g.gain.linearRampToValueAtTime(0, t0 + 4.2);
      o.connect(bp).connect(g).connect(out);
      o.start(t0); lfo.start(t0); o.stop(t0 + 4.4); lfo.stop(t0 + 4.4);
      for (let i = 0; i < 4; i++) burst(t0 + 0.4 + Math.random() * 3, 0.05, { f: 900, peak: 0.08 * gain });
    },
    rumble(gain = 1, delay = 0, dur = 7) {
      if (!ready()) return;
      const t0 = T(delay);
      const src = ac.createBufferSource(); src.buffer = noise; src.loop = true; src.playbackRate.value = 0.6;
      const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 170;
      const g = ac.createGain();
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(0.18 * gain, t0 + dur * 0.4);
      g.gain.linearRampToValueAtTime(0.5 * gain, t0 + dur * 0.85);
      g.gain.setTargetAtTime(0, t0 + dur, 1.2);
      src.connect(fl).connect(g).connect(out);
      src.start(t0); src.stop(t0 + dur + 6);
      tone(t0 + dur * 0.8, 2.5, { f: 40, f2: 26, peak: 0.28 * gain, a: 0.3 });
    },
    // one split flap falling, far off
    flap(gain = 1, delay = 0) {
      if (!ready()) return;
      const t0 = T(delay);
      burst(t0, 0.012, { type: 'bandpass', f: 2400 + Math.random() * 900, q: 1.4, peak: 0.09 * gain, a: 0.001 });
      tone(t0, 0.02, { f: 820 + Math.random() * 200, peak: 0.02 * gain, a: 0.001 });
    },
    relay(gain = 1, delay = 0) {
      if (!ready()) return;
      const t0 = T(delay);
      burst(t0, 0.03, { type: 'bandpass', f: 1500, q: 1, peak: 0.1 * gain });
      tone(t0, 0.08, { f: 140, f2: 90, peak: 0.08 * gain });
    },
    // the far siren: two tones a fourth apart, a second and a half each, dulled and echoing off
    // the city. Its clock (`from`, performance.now() ms) is the same one the screen's lamp uses.
    siren(volume, from) {
      siren.want = volume;
      if (from) siren.from = from;
      if (!volume) { stopSiren(); return; }
      if (!ready()) return;
      if (siren.gain) { siren.gain.gain.setTargetAtTime(volume, ac.currentTime, 0.8); return; }
      startSiren();
    },
    allClear() {
      if (!ready()) return;
      const t0 = T();
      const chain = sirenChain(0.045);
      const o = ac.createOscillator(); o.type = 'triangle'; o.frequency.value = 466;
      chain.g.gain.setValueAtTime(0, t0);
      chain.g.gain.linearRampToValueAtTime(0.045, t0 + 1.2);
      chain.g.gain.setValueAtTime(0.045, t0 + 5.5);
      chain.g.gain.linearRampToValueAtTime(0, t0 + 7.5);
      o.connect(chain.input); o.start(t0); o.stop(t0 + 8);
    },
    play(name, e) {
      const fn = S[name];
      if (typeof fn === 'function' && !['play', 'siren', 'hum', 'sag', 'off', 'allClear'].includes(name)) fn(e.gain ?? 1, e.delay || 0);
    },
  };
  function sirenChain(volume) {
    const g = ac.createGain(); g.gain.value = 0;
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1500;
    const dl = ac.createDelay(1); dl.delayTime.value = 0.42;
    const fb = ac.createGain(); fb.gain.value = 0.35;
    const wet = ac.createGain(); wet.gain.value = 0.5;
    lp.connect(g); g.connect(out); g.connect(dl); dl.connect(fb).connect(dl); dl.connect(wet).connect(out);
    return { input: lp, g, volume };
  }
  function startSiren() {
    if (!ready() || siren.gain || !siren.want) return;
    const chain = sirenChain(siren.want);
    const o = ac.createOscillator(); o.type = 'triangle';
    const vib = ac.createOscillator(); vib.frequency.value = 5.5;
    const vd = ac.createGain(); vd.gain.value = 3;
    vib.connect(vd).connect(o.frequency);
    o.connect(chain.input);
    o.start(); vib.start();
    chain.g.gain.setTargetAtTime(siren.want, ac.currentTime, 1.0);
    siren.gain = chain.g; siren.osc = o; siren.vib = vib;
    // keep the tones scheduled two seconds ahead, on the shared clock
    let k = -1;
    const schedule = () => {
      const now = performance.now();
      const toAudio = (ms) => ac.currentTime + (ms - now) / 1000;
      for (let i = Math.max(k + 1, Math.floor((now - siren.from) / 1500)); siren.from + i * 1500 < now + 2000; i++) {
        if (i < 0) continue;
        const at = Math.max(ac.currentTime, toAudio(siren.from + i * 1500));
        o.frequency.setTargetAtTime(i % 2 ? 349 : 466, at, 0.03);
        k = i;
      }
    };
    schedule();
    siren.timer = setInterval(schedule, 500);
  }
  function stopSiren(now = false) {
    if (!siren.gain) return;
    clearInterval(siren.timer);
    const { gain, osc, vib } = siren;
    siren.gain = null; siren.osc = null;
    gain.gain.setTargetAtTime(0, ac.currentTime, now ? 0.05 : 0.9);
    setTimeout(() => { try { osc.stop(); vib.stop(); } catch { /* stopped */ } gain.disconnect(); }, now ? 300 : 5000);
  }
  return S;
}
