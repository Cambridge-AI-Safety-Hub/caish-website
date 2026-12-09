// When the living things in the scene first show themselves. Owner: SKYLIFE.
//
// The owner, 9 December 2026: "too much is appearing too fast ... These should be surprises that
// the person who asks many questions gets after a while." So a visit unfolds. At arrival the
// world is still: the ground, the buildings, the air nearly calm. Things come as a reward for
// staying and asking, mainly by how many answers the visitor has had, and each comes in from the
// edge of the picture or out of the haze, in the part of the frame the chat leaves open.
//
//   ?life=story   (the default) the schedule below
//   ?life=all     everything at once, as before 9 December 2026
//   ?asked=N      test only: behave as if N questions had already been answered
//   ?life-speed=K test only: a time-lapse. The living things' clock (pacing, the creature, the
//                 drones, the courier, the devils) runs K times faster, for captures on a slow
//                 software renderer. The answers and keys are counted as they come.
// ?sky= (skylife.js) still brings one thing on at once and is not paced.
//
// THE SCHEDULE. Each visit draws one plan (see plan()): three slots, in order.
//   slot 1  one quiet distant thing: the courier crossing the plain, or a lone dust devil
//           standing up beside the Camera. Unlocked by the first answer (on some visits the
//           second), or, for a visitor who asks once and stays to read, 2.5 minutes after it.
//   slot 2  the drones' first pass, far off (about 280 m), left to right across the open sky.
//           Unlocked by the second or third answer, or 8 minutes after the first.
//   slot 3  the shoggoth's first drift, out of the haze on the left. Unlocked by the third or
//           fourth answer, or 15 minutes after the first.
//   On some visits (one in three) slots 2 and 3 swap. With ?finale=c the shoggoth belongs to the
//   ending (it comes in at the ending's first stage), so it is never in the plan.
// Answers carry over a Start again: what has been earned stays earned.
//
// WHEN A THING MAY START. An unlocked thing starts only at a quiet moment: no answer being
// waited for or streamed, 5 s after the last answer finished typing, 6 s after the last key
// pressed in the question box, 40 s after the previous first appearance, 25 s after the ending
// moved on a stage, and only after a short random wait (8 to 30 s) from being unlocked. Once
// seen, a thing may come back at long, irregular intervals (RECUR). From the ending's third
// stage (one question left) nothing new starts at all: the ending has the floor.
//
// Plans differ between visits in the same tab (sessionStorage counts them): the quiet thing,
// the order of drones and creature, and the answers that unlock them all rotate.

export const LIFE = (() => {
  try { return (new URLSearchParams(location.search).get('life') || '').toLowerCase() === 'all' ? 'all' : 'story'; } catch { return 'story'; }
})();
const P = (() => { try { return new URLSearchParams(location.search); } catch { return new URLSearchParams(''); } })();
const ASKED = P.has('asked') ? Math.max(0, Math.min(60, Math.floor(Number(P.get('asked')) || 0))) : 0;
export const SPEED = Math.max(0.01, Number(P.get('life-speed')) || 1);

// Waits in seconds of the living things' clock.
const QUIET = { afterAnswer: 4, afterKey: 5, betweenFirsts: 25, afterStage: 25, unlockDelay: [4, 14] };   // a nudge sooner (Justin, 9 Dec 2026): was 5, 6, 40, 25, [8, 30]
const FALLBACK = [120, 360, 660];   // seconds after the first answer that unlock slots 1, 2, 3
const RECUR = { courier: [150, 330], devil: [200, 420], drones: [110, 260], shoggoth: [70, 200] };
// Things that report no end of their own (a dust devil lives its life in atmosphere.js).
const INSTANT = new Set(['devil']);
const THRESHOLDS = [[1, 2, 3], [1, 2, 3], [1, 2, 4], [1, 3, 3]];   // Justin, 9 Dec 2026: drones and creature slightly earlier (was [1,2,3],[1,3,4],[2,3,4],[1,2,4])

function visitNumber() {
  try {
    const n = (Number(sessionStorage.getItem('mars-ask-life-visits')) || 0) + 1;
    sessionStorage.setItem('mars-ask-life-visits', String(n));
    return n;
  } catch { return 1 + Math.floor(Math.random() * 6); }
}

// opts: { reserved: Set of names the plan must leave out, can: { courier(), devil() } }
export function createPacing(ctx, opts = {}) {
  const { events } = ctx;
  const rand = Math.random;
  const visit = visitNumber();
  const reserved = opts.reserved || new Set();

  // ---- the plan for this visit ----
  const quietKinds = ['courier', 'devil'];
  const quiet = quietKinds[(visit + (rand() < 0.25 ? 1 : 0)) % 2];
  let pair = visit % 3 === 0 ? ['shoggoth', 'drones'] : ['drones', 'shoggoth'];
  pair = pair.filter((n) => !reserved.has(n));
  const thr = THRESHOLDS[(visit - 1 + Math.floor(rand() * 2)) % THRESHOLDS.length];
  const slots = [quiet, ...pair].map((name, i) => ({ name, asked: thr[i], fallback: FALLBACK[i], unlockedAt: null, startAt: null }));

  // ---- what the visitor has done ----
  let clock = 0;                    // seconds since arrival (behind the chat), own clock
  let base = ASKED, asked = ASKED;  // answers in earlier conversations, and in all
  let firstAnswerAt = ASKED ? 0 : null;
  let busy = false, quietUntil = 0, lastFirstAt = -1e9, stageAt = -1e9, finaleStage = 0;
  const seen = new Map();           // name -> times started
  const nextAt = new Map();         // name -> clock time of the next recurrence (once seen)
  const running = new Map();        // name -> true while a pass is on
  const log = [];

  const now = () => clock;
  const off = [
    events.on('terminal:thinking', () => { busy = true; }),
    events.on('terminal:stream-start', () => { busy = true; }),
    events.on('terminal:answer', () => { busy = true; }),     // still typing out
    events.on('terminal:typing-done', () => { busy = false; quietUntil = Math.max(quietUntil, clock + QUIET.afterAnswer); }),
    events.on('terminal:error', () => { busy = false; quietUntil = Math.max(quietUntil, clock + 3); }),
    events.on('terminal:keystroke', () => { quietUntil = Math.max(quietUntil, clock + QUIET.afterKey); }),
    events.on('terminal:questions-left', (e) => {
      const left = e ? e.left : null;
      if (left === null || left === undefined) return;
      asked = Math.max(asked, base + Math.max(0, 6 - left));
      if (firstAnswerAt === null && asked > 0) firstAnswerAt = clock;
    }),
    events.on('terminal:restart', () => { base = asked; busy = false; }),
    events.on('finale:stage', (e) => {
      const s = e && Number.isFinite(e.stage) ? e.stage : 0;
      if (s !== finaleStage) { finaleStage = s; if (s > 0 && !e.jump) stageAt = clock; }
    }),
  ];

  function unlocked(name) {
    if (LIFE === 'all') return true;
    if (seen.has(name)) return true;
    const s = slots.find((q) => q.name === name);
    return !!(s && s.unlockedAt !== null);
  }

  // Is this a moment at which something may begin?
  function calm() {
    return !busy && clock >= quietUntil && clock - stageAt >= QUIET.afterStage && finaleStage < 3;
  }

  // Called each frame (idle only) with the starters: { name: () => bool started }.
  function update(dt, start) {
    clock += dt;
    // unlock in order: a slot never unlocks before the one in front of it
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i];
      if (s.unlockedAt !== null) continue;
      if (i > 0 && slots[i - 1].unlockedAt === null) break;
      const byCount = asked >= s.asked;
      const byTime = firstAnswerAt !== null && clock - firstAnswerAt >= s.fallback;
      if (!byCount && !byTime) break;
      s.unlockedAt = clock;
      const [a, b] = QUIET.unlockDelay;
      // things unlocked together still come one at a time
      s.startAt = Math.max(clock + (a + rand() * (b - a)), i > 0 && slots[i - 1].startAt !== null ? slots[i - 1].startAt + QUIET.betweenFirsts : 0);
      log.push([+clock.toFixed(1), 'unlock', s.name, byCount ? `asked ${asked}` : 'time']);
    }
    if (!calm()) return;
    // first appearances, in plan order
    for (const s of slots) {
      if (s.unlockedAt === null) break;
      if (seen.has(s.name)) continue;
      if (clock < s.startAt || clock - lastFirstAt < QUIET.betweenFirsts) return;
      if (start[s.name] && start[s.name](true)) {
        seen.set(s.name, 1); lastFirstAt = clock; running.set(s.name, true);
        log.push([+clock.toFixed(1), 'first', s.name]);
        if (INSTANT.has(s.name)) ended(s.name);
      } else if (!start[s.name]) {
        seen.set(s.name, 0);   // nothing to show for it here (e.g. no courier on this tier): skip it
      }
      return;
    }
    // recurrences
    for (const [name, at] of nextAt) {
      if (running.get(name) || clock < at) continue;
      if (clock - lastFirstAt < 20) continue;
      if (start[name] && start[name](false)) {
        seen.set(name, (seen.get(name) || 0) + 1); running.set(name, true); nextAt.delete(name);
        log.push([+clock.toFixed(1), 'again', name]);
        if (INSTANT.has(name)) ended(name);
        return;
      }
    }
  }
  // A thing reports that its pass is over: schedule its return.
  function ended(name) {
    running.set(name, false);
    const r = RECUR[name] || [200, 400];
    nextAt.set(name, clock + (r[0] + rand() * (r[1] - r[0])));
  }

  return {
    update, ended, unlocked, now,
    get asked() { return asked; },
    get finaleStage() { return finaleStage; },
    state() {
      return {
        life: LIFE, visit, clock: +clock.toFixed(1), asked, busy, calm: calm(), finaleStage,
        plan: slots.map((s) => ({ name: s.name, asked: s.asked, unlockedAt: s.unlockedAt && +s.unlockedAt.toFixed(1), startAt: s.startAt && +s.startAt.toFixed(1) })),
        seen: Object.fromEntries(seen), next: Object.fromEntries([...nextAt].map(([k, v]) => [k, +v.toFixed(1)])), log: log.slice(-20),
      };
    },
    dispose() { off.forEach((f) => f()); },
  };
}
