// Entry point for /mars-ask. Owner: integrator.
// The terminal (the chat) always starts first and never depends on the 3D scene. The scene is
// an extra: if WebGL is missing, slow to load, or fails, the visitor gets the flat terminal.

import { createEvents } from './core/events.js';
import { createTerminal } from './terminal/terminal.js';
import { createAudio } from './core/audio.js';
import { PACE } from './core/timeline.js';

const events = createEvents();
const root = document.documentElement;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
// The film plays once per browser, not once per tab: a visitor who clicks the email link again,
// or reloads in the middle of the film, goes straight to the chat. The flag holds no secret.
// The key was renamed on 14 Dec 2026: under the old one, visitors whose scenes loaded slowly were
// marked as having seen a film that never played. Everyone gets it once under the new key.
const SEEN = 'mars-ask-intro-seen-2';
let seen = false;
try { seen = localStorage.getItem(SEEN) === '1' || sessionStorage.getItem(SEEN) === '1'; } catch { /* private mode */ }
// ?intro=1 forces the opening to play again (for testing), ?intro=0 skips it.
// ?t=8.5 starts the opening at that second (for builders working on one shot).
const params = new URLSearchParams(location.search);
const force = params.get('intro');
const startAt = Number(params.get('t')) || 0;
const playIntro = force === '1' ? true : force === '0' ? false : !seen;

const terminal = createTerminal({ root: document.getElementById('terminal'), events, reducedMotion });

// Sound is off until the visitor asks for it (core/audio.js). The choice is remembered.
const audio = createAudio({ events });
const soundButton = document.getElementById('sound');
function showSound() {
  const on = audio.enabled;
  soundButton.textContent = on ? 'Sound on' : 'Sound off';
  soundButton.setAttribute('aria-pressed', on ? 'true' : 'false');
}
soundButton.hidden = false;
soundButton.addEventListener('click', () => audio.setEnabled(!audio.enabled));
events.on('audio:change', showSound);
showSound();
events.on('intro:start', () => audio.filmStart(startAt, PACE));
events.on('intro:skip', () => audio.filmStop());
// The film may wait in the entry dust for the set dressing (core/director.js): the cues wait too.
events.on('intro:hold', () => audio.filmStop());
events.on('intro:resume', ({ at }) => audio.filmStart(at, PACE));
events.on('intro:end', () => { audio.filmStop(); audio.scene('terminal'); });
events.on('terminal:ready', () => audio.scene('terminal'));
events.on('terminal:gate', () => audio.scene('terminal'));

// For whoever reads the console (tools/faq-bot/world-bible.md, "Buried").
console.info('%cBUREAU OF MENTORED RESEARCH%c\nYou are reading the console. The Bureau approves of people who look inside.\nMentor applications: caish.org/mars', 'font: 11px Michroma, sans-serif; letter-spacing: 0.2em; color: #d4551f', 'color: inherit');

const skipButton = document.getElementById('skip');
const frameHost = document.getElementById('frame');

function flat(reason, err) {
  if (err) console.error('mars-ask: no 3D scene (' + reason + ')', err);
  else console.info('mars-ask: no 3D scene (' + reason + ')');
  root.classList.remove('has-scene');
  root.classList.add('no-scene');
  skipButton.hidden = true;
  terminal.show({ immediate: true });
}

// Test for a real WebGL2 context before downloading three.js: the constructor exists even when
// WebGL is turned off or blocklisted, and the 3D files are most of the page's weight.
function canWebGL2() {
  if (!window.WebGL2RenderingContext) return false;
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return false;
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return true;
  } catch { return false; }
}

if (!canWebGL2()) {
  flat('WebGL2 is not available');
} else {
  root.classList.add('has-scene');
  let director = null, skipAsked = false;
  const skip = () => {
    if (director) return director.skip();
    skipAsked = true; // the scene is still loading: show the terminal now, the scene joins at idle
    try { localStorage.setItem(SEEN, '1'); } catch { /* private mode */ }   // they chose to skip: do not show it again
    skipButton.hidden = true;
    terminal.show({ immediate: true });
  };
  if (playIntro && !reducedMotion) {
    skipButton.hidden = false;
    // Marked as seen by the director when the film really starts (core/director.js), not here:
    // a visitor who gives up or times out while it loads has not seen it.
  }
  skipButton.addEventListener('click', skip);
  // Escape, Enter, Space or starting to type skips the film. A typed letter is not lost: the
  // terminal is shown at once, so focus lands in the question (or password) box for the next key.
  addEventListener('keydown', (e) => {
    if (skipButton.hidden || e.metaKey || e.ctrlKey || e.altKey) return;
    const onPage = document.activeElement === document.body || document.activeElement === skipButton;
    if (e.key === 'Escape' || (onPage && (e.key === 'Enter' || e.key === ' ' || e.key.length === 1))) {
      if (e.key === ' ' || e.key === 'Enter') e.preventDefault();
      skip();
    }
  });
  import('./core/director.js')
    .then((m) => m.startDirector({
      host: document.getElementById('scene'),
      events, terminal, playIntro, reducedMotion, skipButton, frameHost, startAt,
    }))
    .then((d) => {
      director = d;
      if (skipAsked) d.skip();
      window.__marsDirector = d; // for tests and the console
    })
    .catch((err) => {
      // A browser that cannot make a WebGL2 context is an expected case, not an error.
      if (err && err.message === 'WebGL2 is not available') flat(err.message);
      else flat('the scene could not start', err);
    });
}
