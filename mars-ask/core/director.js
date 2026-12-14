// The director: one renderer, one camera, the shot list, Skip, the dust cut, the hand-off to
// the terminal, quality tiers and WebGL failure. Owner: integrator.
// Scenes never touch the renderer, the canvas size or the DOM. See intro-design.md.
//
// Loading, so that nothing pops into the plain (scenes/surface/dressing.js loads the whole set
// of street furniture at once and emits 'dressing:ready' when every piece is in the scene):
//   - The film: the set loads while the film plays in space. If it is not ready when the dust
//     covers the cut, the film holds inside the solid dust (up to HOLD_MAX_MS) and goes on as
//     soon as it is. Past that the film goes on and the set arrives later, all at once.
//   - Skip, a return visit, reduced motion, slow scene building: the chat appears at once over
//     the screen colour, and the world behind it fades up as a whole when it is ready (up to
//     REVEAL_WAIT_MS, after which it fades up anyway and the set arrives all at once).
// After the film, core/lookaround.js lets the visitor turn their head and raise binoculars.

import * as THREE from 'three';
import { SHOTS, INTRO_LENGTH, PACE, hazeAt, shotAt, overlayAt, SUPERS, barsAt, liftAt, DUST_HOLD } from './timeline.js';
import { palette } from './palette.js';
import { TIERS, initialTier, frameWatch } from './quality.js';
import { dockPose, dockFov, DOCK_FOV, SCREEN_WIDTH, DESK, deskAim } from './fit.js';
import { createScreenPass, ungrade } from './pass.js';
import { getEnvironment } from './environment.js';
import { configureShadows } from './lights.js';
import { createFrame } from './frame.js';
import { createLookAround } from './lookaround.js';

// How long the film waits for its scenes before giving up and showing the terminal. It was 2.5 s,
// which a first visit on an ordinary connection often missed (the models alone are tens of MB),
// so first-time visitors got no film at all (found 14 Dec 2026). The screen is black with the Skip
// intro key while it waits.
const LOAD_BUDGET_MS = 25000;
const IDLE_FRAME_MS = 1000 / 30; // behind the chat the scene is calm: 30 frames a second is plenty
const IDLE_FRAME_LOW_MS = 1000 / 20;
const WAKE_MS = 2500;            // reduced motion: after a change, render this long (the lamp's longest change is 2 s), then stop
const HOLD_AT = DUST_HOLD;       // film seconds: the dust is solid here, just before the cut (timeline.js)
const HOLD_MAX_MS = 10000;       // the longest the film waits in the dust for the set dressing
const REVEAL_WAIT_MS = 45000;    // the longest the world behind the chat waits for the set dressing (the chat works meanwhile)
const SCREEN_CSS = '#' + palette.ink.toString(16).padStart(6, '0'); // = --screen in terminal.css

// opts: { host, events, terminal, playIntro, reducedMotion, skipButton, frameHost, startAt }
// Resolves to { skip() } or rejects if WebGL cannot start (the caller then shows the flat terminal).
export async function startDirector(opts) {
  const { host, events, terminal, reducedMotion } = opts;
  let playIntro = opts.playIntro && !reducedMotion;
  let filmStarted = false;   // true once the film has actually begun (not while its scenes load)
  // The resting composition (core/fit.js DESK): terminal.css lays the panel out by it, before
  // the first dock pose is fitted to the panel.
  if (DESK !== 'a') document.documentElement.dataset.desk = DESK;

  // ---- renderer ----
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  // No canvas antialiasing: every frame is drawn into the screen pass's own buffer, which is
  // multisampled on the high tier, then put on the canvas as one full-screen triangle.
  const probe = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
  if (!probe) throw new Error('WebGL2 is not available');
  const { tier: firstTier, renderer: gpuName, forced: tierForced } = initialTier(probe);
  const renderer = new THREE.WebGLRenderer({ canvas, context: probe, antialias: false });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; // applied per material, into the pass's buffer
  renderer.toneMappingExposure = 1.0;
  renderer.autoClear = false;
  renderer.setClearColor(palette.void, 1);
  configureShadows(renderer, TIERS[firstTier]);
  // Behind a veiled canvas the page is the screen's own colour, so the chat panel and the
  // window around it are one dark glass until the world fades up.
  host.style.backgroundColor = SCREEN_CSS;
  host.appendChild(canvas);

  // ---- the set dressing's arrival (scenes/surface/dressing.js) ----
  // Subscribed before the scenes are built: the event may come at any time after.
  let setReady = false;
  events.on('dressing:ready', () => { setReady = true; if (veiled) unveilSoon(); wake(); });

  // ---- the veil: the canvas hidden until the world behind the chat is whole ----
  let veiled = false, veilTimer = 0, unveilPending = false;
  function veil() {
    if (setReady || veiled) return;
    veiled = true;
    canvas.style.transition = 'none';
    canvas.style.opacity = '0';
    veilTimer = setTimeout(() => {
      if (!setReady) console.warn('mars-ask: the set dressing took longer than', REVEAL_WAIT_MS, 'ms. Showing the scene without it.');
      unveilSoon();
    }, REVEAL_WAIT_MS);
  }
  // Fade up only after a frame with everything in it has been drawn.
  function unveilSoon() { if (veiled) { unveilPending = true; wake(); } }
  function unveil() {
    veiled = false; unveilPending = false;
    clearTimeout(veilTimer);
    canvas.style.transition = reducedMotion ? 'opacity 250ms linear' : 'opacity 1100ms cubic-bezier(0.3, 0, 0.2, 1)';
    canvas.style.opacity = '1';
    // The look-around's controls arrive with the world they look at.
    if (ended && !dead && look) look.enable();
  }
  // A visitor who will not see the film sees the world only once it is whole.
  if (!playIntro) veil();

  const camera = new THREE.PerspectiveCamera(DOCK_FOV, 1, 0.05, 2e5);

  // ---- the look: the screen pass (grade, halation, grain, dust), the letterbox and supers ----
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, TIERS[firstTier].maxDpr));
  renderer.setSize(host.clientWidth || innerWidth, host.clientHeight || innerHeight, false);
  const software = /swiftshader|llvmpipe|software|basic render/i.test(gpuName || '');
  const pass = createScreenPass(renderer, { tier: firstTier, reducedMotion, lowSamples: software ? 0 : 4 });
  const frameHost = opts.frameHost || null;
  const filmFrame = frameHost ? createFrame(frameHost) : null;
  if (filmFrame) filmFrame.setBars(playIntro ? 0 : 1);

  const ctx = {
    THREE, renderer, camera, events, palette, reducedMotion,
    quality: { ...TIERS[firstTier] },
    gpu: gpuName,
    shots: SHOTS,
    // The shared look (core/pass.js, core/environment.js, core/frame.js). Scenes and props use
    // look.environment(kind) and look.ungrade(hex). The director alone drives pass and frame.
    look: {
      ungrade,
      environment: (kind) => getEnvironment(renderer, kind),
      pass,
      frame: filmFrame,
    },
    frame: null,            // the frame object last passed to update()
    dock: {
      // The dock's vertical field of view: 35 degrees, wider on tall screens (fit.js dockFov).
      get fov() { return currentDockPose().fov; },
      screenWidth: SCREEN_WIDTH,
      getPose: () => currentDockPose(),   // { position, quaternion } in surface-scene world space
    },
  };

  // ---- scenes ----
  let space = null, surface = null;
  const loading = Promise.all([
    playIntro ? import('../scenes/space.js').then((m) => m.createSpace(ctx)) : null,
    import('../scenes/surface.js').then((m) => m.createSurface(ctx)),
  ]);
  const timedOut = new Promise((res) => setTimeout(() => res('timeout'), LOAD_BUDGET_MS));
  const first = await Promise.race([loading, timedOut]);
  if (first === 'timeout') {
    console.warn('mars-ask: scenes took longer than', LOAD_BUDGET_MS, 'ms to build. Going straight to the terminal.');
    playIntro = false;
    veil();
    terminal.show({ immediate: true });
    [space, surface] = await loading;
  } else {
    [space, surface] = first;
  }
  const scenes = { space, surface };
  // Reflections for every physically shaded material: the Bureau's studio in space, the dusk sky
  // on the surface (so lacquer reflects the sky it stands under). Scenes may override this.
  if (space && !space.scene.environment) space.scene.environment = getEnvironment(renderer, 'studio');
  if (surface && !surface.scene.environment) surface.scene.environment = getEnvironment(renderer, 'dusk');

  // ---- size and the dock pose ----
  let dockCache = null;
  const panel = terminal.getScreenElement();
  const terminalRoot = document.getElementById('terminal');
  // At idle with reduced motion nothing moves, so frames are drawn only for a short while after
  // something changes (a resize, the terminal changing state). Elsewhere this is a no-op.
  let wakeUntil = 0;
  function wake() { wakeUntil = performance.now() + WAKE_MS; }
  for (const name of ['terminal:gate', 'terminal:ready', 'terminal:thinking', 'terminal:answer', 'terminal:typing-done',
    'terminal:error', 'terminal:limit', 'terminal:restart', 'terminal:flag-sent', 'intro:end']) events.on(name, wake);

  function resize() {
    const w = host.clientWidth || innerWidth, h = host.clientHeight || innerHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, ctx.quality.maxDpr));
    renderer.setSize(w, h, false);
    pass.setSize();
    if (filmFrame) filmFrame.layout();
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    dockCache = null;
    if (look) look.resize();
  }
  // The panel's box as CSS lays it out. While the visitor looks around, #terminal carries a
  // transform that keeps the panel on the 3D screen (core/lookaround.js): read the box without it.
  function restRect() {
    const t = terminalRoot ? terminalRoot.style.transform : '';
    if (t) terminalRoot.style.transform = 'none';
    const r = panel.getBoundingClientRect();
    if (t) terminalRoot.style.transform = t;
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  }
  function currentDockPose() {
    if (dockCache) return dockCache;
    const rect = restRect();
    const viewport = { width: host.clientWidth || innerWidth, height: host.clientHeight || innerHeight };
    const t3d = surface.terminal3d;
    if (surface.aim) surface.aim(viewport.width / viewport.height);
    // ?desk=b|c: their own turn and lean, over aim()'s (fit.js deskAim). Set before the screen is
    // sized, so the scene's shadow for the terminal (scenes/surface.js) is taken with this pose.
    const da = deskAim(viewport.width / viewport.height);
    if (da) { t3d.object3d.rotation.order = 'YXZ'; t3d.object3d.rotation.y = da.yaw; t3d.object3d.rotation.x = da.tilt; t3d.object3d.updateMatrixWorld(true); }
    t3d.setScreenSize(SCREEN_WIDTH, SCREEN_WIDTH * (rect.height / rect.width));
    dockCache = dockPose(t3d.screenAnchor, rect, viewport, dockFov(viewport.width / viewport.height));
    dockCache.rect = rect;
    return dockCache;
  }

  // ---- looking around (core/lookaround.js): only once the film is over ----
  let look = null;
  look = createLookAround({
    camera, events, reducedMotion, host, terminalRoot, panel,
    getPose: currentDockPose,
    getAnchor: () => surface.terminal3d.screenAnchor,
    getScene: () => (scenes.surface ? scenes.surface.scene : null),
    wake,
  });

  resize();
  addEventListener('resize', () => { resize(); wake(); });
  new ResizeObserver(() => { dockCache = null; wake(); }).observe(panel);
  // The terminal keeps the panel above a phone keyboard with the visual viewport. That can move
  // the panel without resizing it, which the ResizeObserver would not notice.
  if (window.visualViewport) {
    visualViewport.addEventListener('resize', () => { dockCache = null; wake(); });
    visualViewport.addEventListener('scroll', () => { dockCache = null; wake(); });
  }

  // ---- quality watch ----
  const watch = frameWatch(28, (median) => {
    if (ctx.quality.name === 'low' || tierForced) return;
    console.info('mars-ask: frames at', median.toFixed(1), 'ms, switching to the low tier');
    ctx.quality = { ...TIERS.low };
    pass.setTier('low');
    resize();
    events.emit('quality:change', { tier: 'low' });
    wake();
  });

  // ---- context loss and scene failure: the chat must keep working ----
  let dead = false;
  function die(reason, err) {
    if (dead) return;
    dead = true;
    renderer.setAnimationLoop(null);
    if (err) console.error('mars-ask: the 3D scene stopped:', reason, err);
    else console.warn('mars-ask: the 3D scene stopped:', reason);
    if (look) look.destroy();
    clearTimeout(veilTimer);
    document.documentElement.classList.remove('has-scene');
    document.documentElement.classList.add('no-scene');
    if (filmFrame) filmFrame.setVisible(false);
    finishIntro(true);
    events.emit('scene:lost', { reason });
  }
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); die('webgl context lost'); });

  // ---- the clock ----
  let t = playIntro ? Math.min(Math.max(0, opts.startAt || 0), INTRO_LENGTH) : INTRO_LENGTH;
  let phase = playIntro ? 'intro' : 'idle';
  let active = null;
  let docked = false, ended = false;
  let last = performance.now();
  // ?clock=manual (for capture scripts only): the film advances only when advance(seconds) is
  // called, in steps of at most 1/30 s, so software GL renders exactly the frames a real GPU would.
  const manualClock = new URLSearchParams(location.search).get('clock') === 'manual';
  const manualStep = Math.min(0.1, Number(new URLSearchParams(location.search).get('clockstep')) || 1 / 30);
  let pending = 0;
  // The hold in the dust while the set dressing arrives (see the top of this file).
  let holdStart = 0, holdGaveUp = false, holdResumed = false, holdFlow = 0;
  wake();

  function finishIntro(skipped) {
    if (!docked) { docked = true; events.emit('intro:dock', { skipped }); terminal.show({ immediate: skipped }); }
    if (!ended) {
      ended = true;
      phase = 'idle';
      t = Math.max(t, INTRO_LENGTH);
      // Seen only if the film really played: a visitor whose scenes were too slow gets it next time.
      if (filmStarted) { try { localStorage.setItem('mars-ask-intro-seen-2', '1'); } catch { /* private mode */ } }
      if (opts.skipButton) opts.skipButton.hidden = true;
      if (filmFrame) { filmFrame.clear(); filmFrame.setBars(1); }
      events.emit('intro:end', { skipped });
      if (!dead && look && !veiled) look.enable();
      // The space scene is never seen again: free its GPU memory once the cut is long past.
      setTimeout(() => {
        if (scenes.space && active !== scenes.space) { scenes.space.dispose(); scenes.space = null; }
      }, 1000);
    }
  }

  function skip() {
    if (ended) return;
    events.emit('intro:skip', { at: t });
    // Skipped before the set is in: the world behind the chat waits for it, then fades up whole.
    if (!setReady) veil();
    finishIntro(true);
  }

  if (playIntro) {
    filmStarted = true;
    try { localStorage.setItem('mars-ask-intro-seen-2', '1'); } catch { /* private mode */ }   // a reload mid-film does not start it again
    events.emit('intro:start', { tier: ctx.quality.name });
  } else {
    finishIntro(true);
  }

  // Compile the surface during the space shots, so the cut has no hitch.
  if (playIntro) setTimeout(() => { if (!dead) renderer.compile(surface.scene, camera); }, 1500);

  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dtMs = now - last;
    // Looking around (or the world fading up) wants every frame the display offers.
    const moving = phase === 'idle' && (look.busy() || unveilPending);
    if (phase === 'idle' && !moving) {
      // Behind the chat: at most 30 frames a second, and none at all with reduced motion
      // unless something just changed.
      // On the low tier (phones, software GL) 20 a second, to leave the main thread to the chat.
      if (dtMs < (ctx.quality.name === 'low' ? IDLE_FRAME_LOW_MS : IDLE_FRAME_MS) - 2) return;
      if (reducedMotion && now > wakeUntil) { last = now; return; }
    }
    last = now;
    const realDt = Math.min(dtMs / 1000, 0.1);
    let dt = realDt; // a backgrounded tab resumes where it left off
    if (manualClock) { dt = Math.min(pending, manualStep); pending -= dt; }
    // The film runs at its own pace (core/timeline.js, PACE). Behind the chat time is real.
    if (phase === 'intro') dt *= PACE;
    if (phase === 'intro') {
      if (!manualClock) watch(dtMs);
      // Hold in the solid dust until the set dressing is in the scene, so the plain is never
      // seen without it. The dust keeps moving while the clock waits.
      const crossing = t <= HOLD_AT + 1e-9 && t + dt > HOLD_AT;
      if (crossing && !setReady && !holdGaveUp) {
        if (!holdStart) {
          holdStart = now;
          console.info('mars-ask: holding the film in the dust until the set dressing has loaded');
          events.emit('intro:hold', { at: HOLD_AT });
        }
        if (now - holdStart > HOLD_MAX_MS) {
          holdGaveUp = true;
          console.warn('mars-ask: the set dressing took longer than', HOLD_MAX_MS, 'ms. The film goes on without it.');
        }
        if (manualClock) pending += dt / PACE; // the capture script's time is kept for after the hold
        holdFlow += realDt * PACE;
        t = HOLD_AT;
      } else {
        if (crossing && holdStart && !holdResumed) { holdResumed = true; events.emit('intro:resume', { at: t }); }
        t += dt;
      }
      if (t >= INTRO_LENGTH) finishIntro(false);
    } else {
      t += dt;
    }

    let shot = null, sceneName = 'surface';
    if (phase === 'intro') {
      const s = shotAt(t);
      sceneName = s.owner;
      shot = { name: s.name, t: t - s.start, p: (t - s.start) / (s.end - s.start), duration: s.end - s.start };
      if (s.name === 'dock' && !docked) {
        docked = true;
        // The film is over for the visitor: Skip would only sit on top of the panel (on phones, over Ask).
        if (opts.skipButton) opts.skipButton.hidden = true;
        events.emit('intro:dock', { skipped: false });
        terminal.show({ immediate: false });
      }
    }
    const scene = scenes[sceneName] || scenes.surface;
    if (scene !== active) {
      if (active) events.emit('intro:cut', { from: active.name, to: scene.name });
      active = scene;
    }
    const frame = { t, dt, phase, shot, haze: phase === 'intro' ? hazeAt(t) : 0 };
    ctx.frame = frame;

    try {
      // In the dock shot the director holds the camera on the dock pose. At idle the visitor
      // may be looking around: the look-around turns the camera about the same standing point,
      // and at rest it is exactly the dock pose.
      if (phase === 'idle') look.frame(realDt);
      else if (shot && shot.name === 'dock') holdDock();
      scene.update(frame);
      if (phase === 'idle') look.place(); // a scene may not move it
      else if (shot && shot.name === 'dock') holdDock();
    } catch (err) {
      die('a scene threw in update()', err);
      return;
    }

    if (filmFrame && phase === 'intro') {
      filmFrame.setBars(barsAt(t));
      filmFrame.drive(t, SUPERS);
    }

    // Through the screen pass. Grain, weave and vignette belong to the film: they fade out as
    // the walk ends, so at the dock the 3D screen is exactly the screen colour (the DOM panel
    // then covers it with no visible change) and the scene behind the chat is calm.
    const p = pass.params;
    p.film = phase === 'idle' ? 0 : overlayAt(t);
    p.lift = phase === 'idle' ? 1 : liftAt(t);
    p.haze = frame.haze;
    p.hazeFlow = t + holdFlow;
    p.time = (t + holdFlow) % 600;
    pass.render(scene.scene, camera);
    if (unveilPending && phase === 'idle') unveil();
  });

  function holdDock() {
    const pose = currentDockPose();
    camera.position.copy(pose.position);
    camera.quaternion.copy(pose.quaternion);
    if (camera.fov !== pose.fov || camera.near !== 0.05 || camera.far !== 6000) {
      camera.fov = pose.fov; camera.near = 0.05; camera.far = 6000; camera.updateProjectionMatrix();
    }
  }

  return {
    skip, ctx,
    // Capture scripts only (?clock=manual): queue film time, and read how much is still queued.
    advance: (seconds) => { pending += Math.max(0, seconds); },
    pending: () => pending,
    // Tests and the console: the surface scene, and what the look-around is doing.
    scene: () => (scenes.surface ? scenes.surface.scene : null),
    lookState: () => look.state(),
    setReady: () => setReady,
  };
}
