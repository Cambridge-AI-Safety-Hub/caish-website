// Shows text that arrives in pieces as if it were being denoised: a field of shifting glyphs
// stands where the answer will be, and each piece that arrives settles out of that noise into
// real characters. Purely visual: the element is aria-hidden and screen readers are given the
// finished answer elsewhere.
//
//   const d = createDiffusion(el, { reducedMotion });
//   d.push("some text");   // call for every piece that arrives
//   await d.finish();      // no more text is coming; resolves when everything has settled
//   d.skip();              // settle everything now (a click or key press)
//
// With reducedMotion the text is shown as it arrives, with no noise.
//
// Options for a quicker settle (terminal.js uses them for ?stream=b, the opening notice and the
// Bureau's notices keep the defaults):
//   settleMs   how long one character takes to come into focus (default 620)
//   spreadMs   the characters of one piece start settling at random moments within this (380)
//   noiseAhead cells of pure noise shown ahead of the text while more is expected (28)
//   lineOnly   only the line being written scrambles: when a new line starts, everything above
//              it settles at once, so reading can start while the answer is still arriving
//
// Layout. The text is not poured into one pre-wrapped run. Each source line becomes a block
// (div.d-line) that already has the shape format.js will give it when the answer is complete:
// list markers ("- ", "* ", "1. ") are lifted out of the text and hung in the gutter as the
// formatted list does, heading marks ("## ") are dropped and the line is set bold, and a blank
// line in the text becomes the same one-line gap that format.js leaves. The face is monospaced and every weight has the same
// advance, so the noise glyphs, the settled text and the formatted answer all break their lines
// in the same places, and the swap to the formatted answer barely moves anything.
// The rules for when a gap appears mirror renderAnswer() in format.js: change one, change both.

// Noise glyphs: Latin only, so they come from IBM Plex Mono's own latin subset and have the same
// colour, weight and advance as the text they resolve into. Light marks are weighted in so the
// noise reads as a signal settling rather than as a scrambled word.
const GLYPHS = "abcdefghijklmnopqrstuvwxyz0123456789··::;;++==*/\\<>~^%#";
const SETTLE_MS = 620; // how long one character takes to come into focus
const SPREAD_MS = 380; // characters of one piece start settling at random moments within this
const NOISE_AHEAD = 28; // cells of pure noise shown ahead of the text while more is expected
const FRAME_MS = 45; // glyphs change at about 22 frames a second, which reads as film grain

// A line start that is, or may still become, a list marker or a heading mark.
const BULLET = /^\s*[-*•]\s$/;
const NUMBER = /^\s*(\d{1,3})[.)]\s$/;
const HEADING = /^\s{0,3}#{1,6}\s$/;
const MAYBE = [/^\s*$/, /^\s*[-*•]$/, /^\s*\d{1,3}$/, /^\s*\d{1,3}[.)]$/, /^\s{0,3}#{1,6}$/];

export function createDiffusion(el, { reducedMotion = false, settleMs = SETTLE_MS, spreadMs = SPREAD_MS, noiseAhead = NOISE_AHEAD, lineOnly = false } = {}) {
  el.setAttribute("aria-hidden", "true");
  el.classList.add("diffuse");
  const ahead = document.createElement("span"); // noise where text has not arrived yet
  ahead.className = "diffuse-ahead";
  ahead.setAttribute("aria-hidden", "true");
  el.append(ahead);

  let cells = []; // {ch, blank, start, span, line} for characters not yet settled, in text order
  let cur = null; // the line being written
  let listKind = null; // 'li' | 'num' while a list is open (format.js keeps adding to it)
  let afterBlank = false;
  let lines = 0;
  let expecting = true;
  let raf = 0;
  let lastFrame = 0;
  let done = null;

  const rand = () => GLYPHS[(Math.random() * GLYPHS.length) | 0];
  const noise = (n) => Array.from({ length: n }, rand).join("");

  function newLine() {
    if (lineOnly) for (const c of cells) c.start = -Infinity;
    const node = document.createElement("div");
    node.className = "d-line";
    const set = document.createElement("span");
    const live = document.createElement("span");
    live.className = "diffuse-live";
    node.append(set, live, ahead);
    el.append(node);
    cur = { node, set, live, pending: "", kind: null, trimLead: false };
  }

  // Decides what a line is from its first few characters. Returns false while it cannot tell yet.
  function decide(line, force) {
    const p = line.pending;
    let kind = null, mark = null, m;
    if (BULLET.test(p)) { kind = "li"; mark = "–"; }
    else if ((m = p.match(NUMBER))) { kind = "num"; mark = m[1] + "."; }
    else if (HEADING.test(p)) { kind = "head"; }
    else if (!force && MAYBE.some((r) => r.test(p))) return false;
    else if (listKind && !afterBlank && /^\s/.test(p)) kind = "cont";
    else kind = "p";

    line.kind = kind;
    const first = lines === 0;
    let gap = "";
    if (!first) {
      if (afterBlank || kind === "head") gap = "gap";
      else if ((kind === "li" || kind === "num") && listKind === kind) gap = "gap-item";
    }
    line.node.className = "d-line is-" + kind + (gap ? " " + gap : "");
    if (kind === "li" || kind === "num") {
      const mk = document.createElement("span");
      mk.className = "d-mark";
      mk.textContent = mark;
      line.node.prepend(mk);
    }
    if (kind === "li" || kind === "num") listKind = kind;
    else if (kind !== "cont") listKind = null;
    afterBlank = false;
    lines++;

    if (kind === "p") for (const ch of p) addChar(line, ch);
    else if (kind === "cont") for (const ch of p.replace(/^\s+/, "")) addChar(line, ch);
    else line.trimLead = true; // the marker is consumed, and so are any extra spaces after it
    line.pending = null;
    return true;
  }

  function endLine() {
    if (!cur) { afterBlank = true; return; }
    if (cur.pending !== null) {
      if (/^\s*$/.test(cur.pending)) {
        // A blank line: it is a paragraph break, not a block.
        el.append(ahead);
        cur.node.remove();
        cur = null;
        afterBlank = true;
        return;
      }
      decide(cur, true);
    }
    cur.node.classList.add("is-closed");
    cur = null;
  }

  function addChar(line, ch) {
    if (line.trimLead) {
      if (ch === " " || ch === "\t") return;
      line.trimLead = false;
    }
    if (reducedMotion) {
      line.set.append(ch);
      return;
    }
    const span = document.createElement("span");
    const blank = ch === " " || ch === "\t";
    span.textContent = blank ? ch : rand();
    span.style.opacity = blank ? "1" : "0.35";
    line.live.append(span);
    cells.push({ ch, blank, span, line, start: performance.now() + Math.random() * spreadMs });
  }

  function push(text) {
    if (!text) return;
    for (const ch of text) {
      if (ch === "\r") continue;
      if (ch === "\n") { endLine(); continue; }
      if (!cur) newLine();
      if (cur.pending !== null) { cur.pending += ch; decide(cur, false); continue; }
      addChar(cur, ch);
    }
    if (!reducedMotion) run();
  }

  // Lines that never got far enough to be told apart are shown as what they are.
  function flushPending() {
    if (cur && cur.pending !== null) {
      if (/^\s*$/.test(cur.pending)) { el.append(ahead); cur.node.remove(); cur = null; }
      else decide(cur, true);
    }
    if (cur) cur.node.classList.add("is-closed");
  }

  function frame(now) {
    raf = 0;
    const tick = now - lastFrame >= FRAME_MS;
    if (tick) lastFrame = now;

    // Settle from the front so finished text can be merged into one cheap text node per line.
    let firstUnsettled = 0;
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      const t = (now - c.start) / settleMs;
      if (t >= 1) {
        if (c.span.textContent !== c.ch) c.span.textContent = c.ch;
        c.span.style.opacity = "1";
        if (i === firstUnsettled) firstUnsettled++;
      } else if (!c.blank && tick) {
        // Early on almost every frame is noise; near the end the real character mostly holds.
        const p = Math.max(0, t);
        c.span.textContent = Math.random() < p * p ? c.ch : rand();
        c.span.style.opacity = String(0.35 + 0.65 * p);
      }
    }
    if (firstUnsettled) {
      let line = null, text = "";
      for (let i = 0; i < firstUnsettled; i++) {
        const c = cells[i];
        if (c.line !== line) {
          if (line && text) line.set.append(text);
          line = c.line;
          text = "";
        }
        text += c.ch;
        c.span.remove();
      }
      if (line && text) line.set.append(text);
      cells = cells.slice(firstUnsettled);
    }

    if (expecting) {
      if (tick) ahead.textContent = noise(noiseAhead);
    } else if (ahead.textContent) {
      ahead.textContent = "";
    }

    if (cells.length || expecting) run();
    else if (done) done();
  }

  function run() {
    if (!raf) raf = requestAnimationFrame(frame);
  }

  function finish() {
    expecting = false;
    flushPending();
    if (reducedMotion || !cells.length) {
      ahead.textContent = "";
      return Promise.resolve();
    }
    run();
    return new Promise((resolve) => {
      done = resolve;
    });
  }

  function skip() {
    for (const c of cells) c.start = -Infinity;
    expecting = false;
    flushPending();
    run();
  }

  if (!reducedMotion) run();
  return { push, finish, skip };
}
