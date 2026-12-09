// The chat, as real DOM text, on the terminal's paper screen. Owner: TERMINAL.
// Interface and behaviour: tools/faq-bot/intro-design.md, section "Terminal (TERMINAL)".
// The server contract (/api/faq/chat, /api/faq/flag) is in worker/index.js. Do not change what is sent.
// Answers are streamed: each piece settles out of noise as it arrives (diffuse.js), and when the
// answer is complete it is swapped for the formatted version.

import { renderAnswer } from './format.js';
import { createDiffusion } from './diffuse.js';
import { applyType } from './type.js';
import { attachFinale } from './finale.js';

const KEY = 'mars-ask-password';
const AUDIENCE_KEY = 'mars-ask-audience';   // { pw, audience }, from the password check or an answer (keepAudience)
const WAIT_LONG_MS = 6000;      // "Reading the documentation" becomes "Still reading the documentation"

// Two variants for the owner to compare (tools/faq-bot/review/items/85-notice.json, 15-stream.json).
//   ?welcome=a  The opening notice comes up one sentence at a time and goes (the default).
//   ?welcome=b  "The terminal speaks first": once the scene is in, the notice arrives the same
//               way and then stays, as plain text with three example questions and a line about
//               looking around, until the first question is asked. Then it folds into a one-line
//               Notice that can be opened again.
//   ?stream=a   The streamed answer settles out of noise as it arrives (the default).
//   ?stream=b   Only the line being written scrambles, and each character settles in about 0.3 s.
// Display only: nothing here changes what is sent to the server.
const PARAMS = new URLSearchParams(location.search);
const WELCOME = PARAMS.get('welcome') === 'a' ? 'a' : 'b';   // b (stays until the first question) chosen by Justin, 9 Dec 2026
const STREAM = PARAMS.get('stream') === 'a' ? 'a' : 'b';   // b (only the arriving line shimmers) chosen by Justin, 9 Dec 2026
const STREAM_B = { settleMs: 260, spreadMs: 40, noiseAhead: 10, lineOnly: true };

// The welcome (b). Site copy: US English, no em dashes, no semicolons. The example questions are
// ones the documentation for that audience certainly covers. The password check says which
// audience a password opens (worker/index.js), so the notice and the examples fit it from the
// first visit; without that ('any') the mentor wording and the shared examples are shown.
// ?audience=mentor|fellow forces one for review captures (display only).
//
// The notice is a script, one list of steps per line (Justin's text, 9 Dec 2026):
//   ['say', text]          the line's first words settle out of noise, as the old lines did
//   ['wait', ms]           a pause
//   ['type', text, ms]     typed on calmly, about ms a character
//   ['erase', text, ms]    backspaced quickly (text: what goes, from the end of the line)
//   ['seize', text]        another voice takes the line: hot phosphor, fast, with noise at its edge
//   ['yield']              that voice is erased, reluctantly
// The finished text of each line is what the script leaves behind (welcomeLines()).
const WELCOME_BREAKIN = "I don't hallucinate! I'm uncertainty aware! This was solved in 2028 when self-introspection reached down to the circuit-level.";
function welcomeScript(who) {
  return [
    [['say', 'This terminal answers from the MARS documentation.']],
    [['say', 'When the documentation does not cover something, it says so.'], ['wait', 1200], ['type', ' We hope, anyway.', 55], ['wait', 1000],
      ['erase', 'We hope, anyway.', 22], ['seize', WELCOME_BREAKIN], ['wait', 3500], ['yield'], ['wait', 700], ['type', 'Fingers crossed.', 60]],
    [['say', 'Questions and answers are relayed back to the MARS base for quality control.'], ['wait', 1100], ['type', ' So', 70], ['wait', 900],
      ...(who === 'fellow'
        ? [['type', ", don't reveal your darkest secrets", 50], ['wait', 1300], ['type', ' unless we can monetize them', 50], ['wait', 1000],
          ['type', ' or', 70], ['wait', 1000], ['type', ' solve a cold case.', 55]]
        : [['type', ", don't reveal your darkest secrets.", 50]])],
    // Only fellows are told of a limit at the start: mentors have ten questions and no line about it (Justin, 9 Dec 2026).
    ...(who === 'fellow' ? [[['say', 'This machine can answer six questions.'], ['wait', 1100], ['type', ' No more.', 70]]] : []),
  ];
}
function welcomeLines(who) {
  return welcomeScript(who).map((steps) => {
    let plain = '', hot = '';
    for (const [kind, arg] of steps) {
      if (kind === 'say' || kind === 'type') plain += arg;
      else if (kind === 'erase') plain = plain.slice(0, plain.length - arg.length);
      else if (kind === 'seize') hot = arg;
      else if (kind === 'yield') hot = '';
    }
    return plain + hot;
  });
}
const welcomeFolded = (who) => 'MARS documentation only. Can be wrong. Questions are relayed to the MARS base.' + (who === 'fellow' ? ' Six questions.' : '');
const WELCOME_ASK = 'You might start with:';
const EXAMPLES = {
  any: ['When does the program run?', 'How much time does MARS take each week?', 'What does MARS pay for?'],
  mentor: ['When does the program run?', 'How many hours a week does mentoring take?', 'What does MARS pay for during the in-person week?'],
  fellow: ['When does the program run?', 'How many hours a week will MARS take?', 'Is MARS paid, and what does it cover?'],
};
const WELCOME_LOOK = 'Visitors may look around: drag the view, or use the arrows at the edges of the window. Binoculars: B, when you are not typing.';

export function createTerminal({ root, events, reducedMotion }) {
  root.setAttribute('inert', '');
  root.innerHTML = `
    <div class="screen" id="screen">
      <header class="head">
        <svg class="roundel" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="6.4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="8" cy="8" r="2.2" fill="currentColor"/></svg>
        <h1>Ask about MARS</h1>
        <span class="status" aria-hidden="true"><span class="lamp"></span><span class="status-word"></span></span>
      </header>
      <div class="screen-scroll" id="log">
        <section id="gate" class="gate" hidden>
          <p class="small">Enter the password from your MARS email.</p>
          <form id="gate-form" class="gate-form">
            <label for="password" class="label">Password</label>
            <div class="gate-row">
              <input type="password" id="password" autocomplete="off" autocapitalize="off" spellcheck="false" required>
              <button type="submit" class="primary" id="gate-go">Continue</button>
            </div>
            <div id="gate-notice" class="notice" role="alert" hidden></div>
          </form>
        </section>
        <section id="chat" class="chat" hidden>
          <p class="visually-hidden" id="sr-notice">This terminal answers from the MARS documentation. When the documentation does not cover something, it says so. Fingers crossed. Questions and answers are relayed back to the MARS base for quality control. This machine can answer six questions.</p>
          <div id="brief" class="brief" aria-hidden="true"></div>
          <section id="welcome" class="welcome" hidden aria-label="Notice">
            <p class="welcome-head" aria-hidden="true"><span class="welcome-mark">Notice</span></p>
            <button type="button" class="welcome-toggle" id="welcome-toggle" aria-expanded="false" aria-controls="welcome-body" hidden>
              <span class="welcome-mark">Notice</span><span class="welcome-folded" aria-hidden="true"></span>
            </button>
            <div id="welcome-body" class="welcome-body">
              <div class="welcome-lines"></div>
              <div class="welcome-more" hidden>
                <p class="welcome-ask"></p>
                <ul class="welcome-examples"></ul>
                <p class="welcome-look"></p>
              </div>
            </div>
          </section>
          <div id="turns" class="turns"></div>
        </section>
      </div>
      <form id="ask-form" class="composer" hidden>
        <div id="notice" class="notice" role="alert" hidden></div>
        <div class="prompt">
          <span class="gutter" aria-hidden="true">&rsaquo;</span>
          <label for="message" class="visually-hidden">Your question</label>
          <textarea id="message" maxlength="1200" rows="1" required enterkeyhint="send" placeholder="Type a question about MARS"></textarea>
        </div>
        <div id="keep-panel" class="keep" hidden>
          <span class="label">This conversation</span>
          <div class="keep-row">
            <button type="button" class="secondary" data-keep="copy">Copy</button>
            <button type="button" class="secondary" data-keep="download">Download</button>
            <button type="button" class="secondary" data-keep="print">Print</button>
            <button type="button" class="secondary" data-keep="email">Email it to me</button>
          </div>
          <div class="keep-status" id="keep-status" role="status"></div>
        </div>
        <div class="controls">
          <div class="meter">
            <span class="pips" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></span>
            <div class="left" id="left"></div>
          </div>
          <button type="button" class="quiet" id="keep" aria-expanded="false" aria-controls="keep-panel" hidden>Keep a copy</button>
          <button type="button" class="quiet" id="restart" hidden>Start again</button>
          <button type="submit" class="primary" id="ask">Ask</button>
        </div>
      </form>
      <div class="tag" aria-hidden="true">BMR TERMINAL 6 <span>&middot;</span> ALIGNMENT NOMINAL <span>&middot;</span> DAY 14,213</div>
      <div id="said" class="visually-hidden" aria-live="polite"></div>
    </div>`;

  const $ = (id) => root.querySelector('#' + id);
  const log = $('log');
  const message = $('message');
  let password = null, state = null, busy = false, shown = false, checking = false;
  let generation = 0;          // bumped by Start again, so a late reply to the old conversation is ignored
  let typing = null;           // { finish() } while an answer is typing itself
  let pendingLeft = null;      // questions left, shown when the answer has finished typing
  // The opening notice (see brief() below). Declared here because the chat view can be shown
  // during start-up, before the function's own lines are reached.
  const BRIEF = [
    'This assistant answers from the MARS documentation and nothing else.',
    'It can be wrong, and it will say when the documentation does not cover something.',
    'Questions and answers are saved so the MARS team can see what people ask.',
  ];
  let briefed = false, briefTimers = [];

  // The typefaces (type.js). Stepping through the sets shows the set's name in the property line.
  const tagLine = root.querySelector('.tag');
  const tagText = tagLine.innerHTML;
  let tagTimer = 0;
  applyType(root, {
    onChange(key, set) {
      if (!shown) return;
      clearTimeout(tagTimer);
      tagLine.textContent = `TYPE ${key.toUpperCase()}: ${set.name}`;
      tagTimer = setTimeout(() => { tagLine.innerHTML = tagText; }, 2600);
    },
  });
  // A line on the property tag for a moment: events.emit('terminal:say', { text, ms }) (the 3D
  // terminal's switches, props/terminal3d/controls.js). It borrows the ending's attribute
  // (finale.js setTag) and gives it back, unless the ending has changed it meanwhile.
  let sayTimer = 0, sayOwn = null, sayPrev;
  events.on('terminal:say', ({ text, ms = 3000 } = {}) => {
    if (!text) return;
    if (sayOwn === null || tagLine.dataset.finale !== sayOwn) sayPrev = tagLine.dataset.finale;
    clearTimeout(sayTimer);
    sayOwn = tagLine.dataset.finale = `BMR TERMINAL 6 · ${text} · DAY 14,213`;
    sayTimer = setTimeout(() => {
      if (tagLine.dataset.finale === sayOwn) { if (sayPrev === undefined) delete tagLine.dataset.finale; else tagLine.dataset.finale = sayPrev; }
      sayOwn = null;
    }, ms);
  });

  // A link of the form /mars-ask#p=PASSWORD signs the visitor in.
  // The part after # is never sent to the server by the browser.
  const m = location.hash.match(/^#p=(.+)$/);
  if (m) {
    password = decodeURIComponent(m[1]);
    sessionStorage.setItem(KEY, password);
    history.replaceState(null, '', location.pathname + location.search);
    // A mistyped or old link: find out now, while the film plays, not after the first question.
    checkPassword(password).then((r) => { if (r.wrong && password === r.pw) wrongPassword(r.message); });
  } else {
    password = sessionStorage.getItem(KEY);
  }
  view(password ? 'chat' : 'gate');

  // ---- the gate ----
  // The password is checked here, so a wrong one never opens the chat.
  $('gate-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const pw = $('password').value.trim();
    if (!pw || checking) return;
    checking = true;
    const go = $('gate-go');
    go.disabled = true;
    go.textContent = 'Checking';
    gateNote('');
    checkPassword(pw).then((r) => {
      checking = false;
      go.disabled = false;
      go.textContent = 'Continue';
      if (!r.ok) {
        gateNote(r.message);
        $('password').focus();
        $('password').select();
        return;
      }
      password = pw;
      sessionStorage.setItem(KEY, password);
      view('chat');
      message.focus();
    });
  });

  // Asks the server about the password without asking the model anything: the chat endpoint
  // checks the password before it reads the question, so with an empty question a right password
  // comes back as "the message is empty" (400) and a wrong one as 401. See chat() in worker/index.js.
  function checkPassword(pw) {
    return post('/api/faq/chat', { password: pw, message: '', state: null }).then((r) => {
      if (r.ok || r.body.error === 'message') { keepAudience(pw, r.body.audience); return { ok: true, pw }; }
      if (r.body.error === 'password') return { ok: false, wrong: true, pw, message: r.body.message || 'That password is not recognized.' };
      return { ok: false, pw, message: r.body.message || 'Something went wrong. Please try again.' };
    });
  }
  function wrongPassword(text) {
    sessionStorage.removeItem(KEY);
    password = null;
    view('gate');
    $('password').value = '';
    gateNote(text || 'That password is not recognized.');
    if (shown) $('password').focus();
  }

  // ---- the composer ----
  message.addEventListener('input', grow);
  message.addEventListener('input', () => { if (wState === 'arriving') completeWelcome(); });   // typing during the notice: finish it at once
  // the 3D keyboard follows the typing (props/terminal3d/controls.js)
  message.addEventListener('keydown', (e) => { if (!e.isComposing && !e.repeat) events.emit('terminal:keystroke', { key: e.key }); });
  message.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing || e.shiftKey || e.altKey) return;
    // Enter asks, on keyboards and touch screens alike (the phone keyboard's key says "Send").
    // Shift and Enter starts a new line.
    e.preventDefault();
    $('ask-form').requestSubmit();
  });

  $('restart').addEventListener('click', () => {
    generation++;
    record.length = 0;
    $('keep').hidden = true;
    $('keep-panel').hidden = true;
    $('keep').setAttribute('aria-expanded', 'false');
    if (typing) typing.cancel();
    state = null;
    pendingLeft = null;
    $('turns').textContent = '';
    $('said').textContent = '';
    $('restart').hidden = true;   // back until the next question is asked
    setLeft(null);
    note('');
    setBusy(false);
    $('ask').disabled = false;
    message.disabled = false;
    $('ask-form').classList.remove('is-locked');
    if (WELCOME === 'b') reopenWelcome();
    message.focus();
    events.emit('terminal:restart');
  });

  $('ask-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (typing) typing.finish();
    if (busy || message.disabled) return;
    const text = message.value.trim();
    if (!text) return;
    endBrief(); // a question ends the opening notice at once (b: folds it into a one-line Notice)
    $('restart').hidden = false;
    const gen = generation;
    setBusy(true);
    note('');
    message.value = '';
    grow();
    const turn = pendingTurn(text);
    events.emit('terminal:thinking');
    let live = null; // the answer being shown while it streams
    const onDelta = (piece) => {
      if (gen !== generation) return;
      if (!live) {
        turn.stopWaiting();
        live = turn.stream();
        events.emit('terminal:stream-start');
      }
      live.push(piece);
    };
    postStream('/api/faq/chat', { password, message: text, state, stream: true }, onDelta).then((r) => {
      if (gen !== generation) return;
      turn.stopWaiting();
      setBusy(false);
      if (!r.ok) {
        if (live) live.cancel();
        turn.remove();
        if (!$('turns').children.length) $('restart').hidden = true;   // nothing to start again from
        // Give the question back, so nothing typed is lost.
        if (!message.value.trim()) { message.value = text; grow(); }
        return fail(r);
      }
      state = r.body.state;
      learnAudience(state);
      pendingLeft = r.body.questions_left;
      events.emit('terminal:answer', { turn: r.body.turn, chars: r.body.answer.length, left: r.body.questions_left });
      turn.answer(r.body.turn, r.body.answer, live);
    });
  });

  function fail(r) {
    events.emit('terminal:error', { code: r.body.error || 'network' });
    if (r.body.error === 'password') return wrongPassword(r.body.message);
    if (r.body.error === 'conversation_full') lock();
    note(r.body.message || 'Something went wrong. Please try again.');
  }

  function lock() {
    $('restart').hidden = true;
    $('ask').disabled = true;
    message.disabled = true;
    $('ask-form').classList.add('is-locked');
  }

  let pipTotal = 0;
  function setLeft(n) {
    events.emit('terminal:questions-left', { left: n });   // the ending (finale.js) follows the count
    // The six pips beside the counter read this (terminal.css). Purely visual.
    if (n === null) delete $('ask-form').dataset.left;
    else $('ask-form').dataset.left = String(Math.max(0, n));
    // One pip per question of this conversation (six for fellows, ten for mentors): as many as the
    // most ever left plus the one just asked, the first n of them lit.
    if (n !== null) {
      const pips = document.querySelector('.pips');
      if (pips) {
        pipTotal = Math.max(pipTotal, n + 1);
        while (pips.children.length < pipTotal) pips.appendChild(document.createElement('i'));
        while (pips.children.length > pipTotal) pips.lastChild.remove();
        [...pips.children].forEach((pip, k) => pip.classList.toggle('on', k < n));
      }
    } else pipTotal = 0;
    if (n === null) { $('left').textContent = ''; return; }
    if (n <= 0) {
      lock();
      $('left').textContent = 'This conversation has reached its limit.';
      $('restart').hidden = true;   // no Start again at the limit (Justin, 9 Dec): the conversation simply ends
      events.emit('terminal:limit');
    } else {
      $('left').textContent = n + (n === 1 ? ' question' : ' questions') + ' left in this conversation.';
    }
  }

  // ---- a turn: the question at once, a designed wait, then the answer typing itself ----
  function pendingTurn(question) {
    const wrap = el('article', 'turn');
    const q = el('div', 'q');
    q.appendChild(el('span', 'gutter', '›')).setAttribute('aria-hidden', 'true');
    const qt = el('p', 'q-text');
    qt.appendChild(el('span', 'visually-hidden', 'You asked: '));
    qt.appendChild(document.createTextNode(question));
    q.appendChild(qt);
    wrap.appendChild(q);

    const wait = el('div', 'wait');
    wait.setAttribute('role', 'status');
    const waitText = el('span', '', 'Reading the documentation');
    wait.append(waitText, el('span', 'block'));
    wait.lastChild.setAttribute('aria-hidden', 'true');
    wrap.appendChild(wait);
    const longer = setTimeout(() => { waitText.textContent = 'Still reading the documentation'; }, WAIT_LONG_MS);

    $('turns').appendChild(wrap);
    scrollToTurn(wrap);

    return {
      stopWaiting() { clearTimeout(longer); wait.remove(); },
      remove() { wrap.remove(); },
      // The answer while it is still arriving: plain text settling out of noise.
      stream() {
        const a = el('div', 'a');
        const visible = el('div', 'a-text a-stream');
        a.appendChild(visible);
        wrap.appendChild(a);
        const diffusion = createDiffusion(visible, STREAM === 'b' ? { reducedMotion, ...STREAM_B } : { reducedMotion });
        let held = ''; // a lone "*" at the end of a piece may be half of a "**"
        const skip = () => diffusion.skip();
        const onKey = (e) => { if (!['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(e.key)) skip(); };
        visible.addEventListener('click', skip);
        addEventListener('keydown', onKey, true);
        const release = () => { visible.removeEventListener('click', skip); removeEventListener('keydown', onKey, true); };
        typing = { finish: skip, cancel() { release(); typing = null; } };
        return {
          el: a,
          push(piece) {
            let text = held + piece;
            held = text.endsWith('*') && !text.endsWith('**') ? '*' : '';
            if (held) text = text.slice(0, -1);
            diffusion.push(text.replace(/\*\*/g, ''));
            follow(visible);
          },
          settle() { return diffusion.finish().then(release); },
          cancel() { release(); typing = null; a.remove(); },
        };
      },
      // The complete answer. `live` is the streamed copy, if any piece arrived before the end.
      answer(turn, text, live) {
        wrap.dataset.turn = turn;
        const a = live ? live.el : el('div', 'a');
        if (!live) wrap.appendChild(a);
        // Screen readers: the whole answer, once, through the live region, and a complete
        // copy in the log for reading back. The settling copy is hidden from them.
        const full = el('div', 'visually-hidden');
        full.appendChild(el('span', '', 'Answer: '));
        full.appendChild(renderAnswer(text));
        a.prepend(full);
        $('said').textContent = text;

        const flag = buildFlag(turn);
        flag.hidden = true;
        wrap.appendChild(flag);

        record.push({ q: question, a: text });
        $('keep').hidden = false;
        const done = () => {
          typing = null;
          // Swap the settled plain text for the formatted answer (paragraphs, lists, bold).
          const visible = el('div', 'a-text');
          visible.setAttribute('aria-hidden', 'true');
          visible.appendChild(renderAnswer(text));
          a.querySelectorAll('.a-text').forEach((n) => n.remove());
          a.appendChild(visible);
          flag.hidden = false;
          if (pendingLeft !== null) { setLeft(pendingLeft); pendingLeft = null; }
          // Bring the tick box into view under the answer (on a phone it often lands below the
          // fold). After the counter has been set, which can change the composer's height.
          requestAnimationFrame(() => {
            const over = flag.getBoundingClientRect().bottom - log.getBoundingClientRect().bottom + 12;
            if (over > 0) log.scrollTo({ top: log.scrollTop + over, behavior: reducedMotion ? 'auto' : 'smooth' });
          });
          events.emit('terminal:typing-done', { turn });
        };
        if (live) live.settle().then(done);
        else done();
      },
    };
  }

  function buildFlag(turn) {
    const flag = el('div', 'flag');
    const id = 'flag-' + turn + '-' + Date.now();
    const row = el('div', 'flag-row');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.id = id;
    const lab = el('label', '', "This didn't answer my question");
    lab.htmlFor = id;
    row.append(box, lab);
    flag.appendChild(row);

    const more = el('div', 'more');
    more.hidden = true;
    const email = document.createElement('input');
    email.type = 'email';
    email.autocomplete = 'email';
    email.placeholder = 'Your email, if you would like a reply (optional)';
    email.setAttribute('aria-label', 'Your email, if you would like a reply');
    const noteBox = document.createElement('textarea');
    noteBox.placeholder = 'Anything to add (optional)';
    noteBox.setAttribute('aria-label', 'Anything to add');
    noteBox.maxLength = 1000;
    noteBox.rows = 2;
    const send = el('button', 'secondary', 'Send to the MARS team');
    send.type = 'button';
    const status = el('div', 'flag-status');
    status.setAttribute('role', 'status');
    more.append(email, noteBox, send, status);
    flag.appendChild(more);

    box.addEventListener('change', () => {
      more.hidden = !box.checked;
      if (box.checked) more.scrollIntoView({ block: 'nearest', behavior: reducedMotion ? 'auto' : 'smooth' });
    });
    const sealed = state;
    send.addEventListener('click', () => {
      send.disabled = true;
      status.className = 'flag-status';
      status.textContent = 'Sending...';
      post('/api/faq/flag', { password, state: sealed, turn, email: email.value.trim(), note: noteBox.value.trim() }).then((r) => {
        if (r.ok) {
          status.textContent = email.value.trim() ? "Noted. If you need a response, we'll get back to you!" : 'Noted. Thank you.';   // no promise of a reply (Justin, 9 Dec 2026)
          status.classList.add('is-sent');
          // the confirmation is a passing note, not a fixture: it fades after a few seconds
          setTimeout(() => status.classList.add('is-going'), 6000);
          setTimeout(() => { status.textContent = ''; status.classList.remove('is-sent', 'is-going'); }, 7200);
          box.disabled = true;
          email.disabled = true;
          noteBox.disabled = true;
          // Folds down to the one line that says it went.
          row.hidden = true;
          email.hidden = true;
          noteBox.hidden = true;
          send.hidden = true;
          flag.classList.add('is-sent');
          if (!message.disabled) message.focus({ preventScroll: true });   // the focused key has gone
          events.emit('terminal:flag-sent', { turn });
        } else {
          status.textContent = r.body.message || 'Not sent. Please try again.';
          status.classList.add('is-error');
          send.disabled = false;
        }
      });
    });
    return flag;
  }

  // The tube warms up: three self-test lines in dim phosphor, gone before anyone can read them
  // comfortably. Decoration only (see tools/faq-bot/world-bible.md), hidden from screen readers.
  function boot() {
    const lines = ['BMR TERMINAL 6 ... SELF-TEST OK', 'ALIGNMENT: NOMINAL', 'CORRIGIBILITY: YES, THANK YOU'];
    const box = el('div', 'boot');
    box.setAttribute('aria-hidden', 'true');
    log.prepend(box);
    lines.forEach((text, i) => setTimeout(() => box.appendChild(el('div', '', text)), 180 + i * 260));
    setTimeout(() => box.classList.add('is-leaving'), 1500);
    setTimeout(() => box.remove(), 1900);
  }

  // ---- keeping a copy ----
  // The visitor can take the conversation away: copy it, download it as text, print it as a
  // memo, or open their own mail program with it in the body. Nothing is sent by this site, and
  // no address is asked for.
  const record = []; // { q, a } for each answered question, in order
  const when = () => new Date().toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  function recordText() {
    const lines = ['MARS assistant: record of a conversation', when(), ''];
    record.forEach((t, i) => { lines.push(`Q${i + 1}. ${t.q}`, '', t.a.replace(/\*\*/g, ''), '', ''); });
    lines.push('From the MARS assistant at caish.org. Answers come from the MARS documentation and can be wrong.');
    return lines.join('\n');
  }
  function keepSay(text) { $('keep-status').textContent = text; }
  const keepers = {
    copy() {
      return navigator.clipboard.writeText(recordText()).then(() => keepSay('Copied.'), () => keepSay('Could not copy. Use Download.'));
    },
    download() {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([recordText()], { type: 'text/plain;charset=utf-8' }));
      a.download = `mars-conversation-${new Date().toISOString().slice(0, 10)}.txt`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      keepSay('Downloaded.');
    },
    email() {
      // Mail programs cut off long links, so a long conversation goes by the clipboard.
      const full = recordText();
      const LIMIT = 1700;
      let body = full;
      if (full.length > LIMIT) {
        body = full.slice(0, LIMIT) + '\n\n[Cut short here. The whole conversation is on your clipboard: paste it in.]';
        navigator.clipboard.writeText(full).catch(() => {});
        keepSay('Your mail program is opening. The full text is on your clipboard.');
      } else keepSay('Your mail program is opening.');
      location.href = `mailto:?subject=${encodeURIComponent('My questions to the MARS assistant')}&body=${encodeURIComponent(body)}`;
    },
    print() {
      const esc = (t) => t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
      const turns = record.map((t, i) => `<section><h2>Question ${i + 1}</h2><p class="q">${esc(t.q)}</p><div class="a">${esc(t.a.replace(/\*\*/g, '')).split(/\n{2,}/).map((para) => `<p>${para.replace(/\n/g, '<br>')}</p>`).join('')}</div></section>`).join('');
      const frame = document.createElement('iframe');
      frame.setAttribute('aria-hidden', 'true');
      frame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
      frame.srcdoc = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>MARS assistant: record of a conversation</title><style>
        @page { margin: 22mm 20mm; }
        body { font: 11pt/1.5 "Courier Prime", "Courier New", Courier, monospace; color: #17100b; }
        header { border-bottom: 1.5pt solid #17100b; padding-bottom: 8pt; margin-bottom: 16pt; position: relative; }
        .mark { font: 700 8.5pt/1 Arial, Helvetica, sans-serif; letter-spacing: 0.28em; text-transform: uppercase; }
        h1 { font: inherit; font-weight: 700; margin: 10pt 0 2pt; }
        .meta { font-size: 9.5pt; }
        .stamp { position: absolute; right: 0; top: 2pt; border: 1.5pt solid #b0431a; color: #b0431a; padding: 3pt 8pt; font: 700 9pt/1 Arial, Helvetica, sans-serif; letter-spacing: 0.22em; transform: rotate(-4deg); }
        h2 { font: 700 8.5pt/1 Arial, Helvetica, sans-serif; letter-spacing: 0.2em; text-transform: uppercase; margin: 16pt 0 4pt; }
        .q { font-weight: 700; margin: 0 0 6pt; }
        .a p { margin: 0 0 6pt; }
        section { break-inside: avoid; }
        footer { margin-top: 20pt; border-top: 0.75pt solid #17100b; padding-top: 6pt; font-size: 9pt; }
      </style></head><body><header><div class="mark">Bureau of Mentored Research &middot; Terminal 6</div><div class="stamp">Answered</div><h1>MARS assistant: record of a conversation</h1><div class="meta">${esc(when())}</div></header>${turns}<footer>From the MARS assistant at caish.org. Answers come from the MARS documentation and can be wrong. The letterhead is decoration.</footer></body></html>`;
      frame.onload = () => {
        frame.contentWindow.focus();
        frame.contentWindow.print();
        setTimeout(() => frame.remove(), 60000);
      };
      document.body.appendChild(frame);
      keepSay('Opening the print dialog.');
    },
  };
  $('keep').addEventListener('click', () => {
    const open = $('keep-panel').hidden;
    $('keep-panel').hidden = !open;
    $('keep').setAttribute('aria-expanded', open ? 'true' : 'false');
    keepSay('');
  });
  $('keep-panel').addEventListener('click', (e) => {
    const kind = e.target && e.target.dataset ? e.target.dataset.keep : null;
    if (kind && keepers[kind] && record.length) keepers[kind]();
  });

  // ---- plumbing ----
  function post(path, body) {
    return fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      .then((res) => res.json().then(
        (data) => ({ ok: res.ok, body: data }),
        () => ({ ok: false, body: { message: 'The server sent an unreadable reply. Please try again.' } }),
      ))
      .catch(() => ({ ok: false, body: { message: 'Could not reach the server. Check your connection and try again.' } }));
  }

  // Like post(), for an answer that arrives in pieces (server-sent events). onDelta gets each
  // piece of text. Resolves with the final "done" data, or with the error if one arrived.
  async function postStream(path, body, onDelta) {
    const lost = { ok: false, body: { message: 'The connection dropped before the answer finished. Please ask again.' } };
    let res;
    try {
      res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    } catch {
      return { ok: false, body: { message: 'Could not reach the server. Check your connection and try again.' } };
    }
    if (!(res.headers.get('content-type') || '').includes('text/event-stream')) {
      return res.json().then(
        (data) => ({ ok: res.ok, body: data }),
        () => ({ ok: false, body: { message: 'The server sent an unreadable reply. Please try again.' } }),
      );
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return lost;
        buffer += decoder.decode(value, { stream: true });
        let cut;
        while ((cut = buffer.indexOf('\n\n')) !== -1) {
          const block = buffer.slice(0, cut);
          buffer = buffer.slice(cut + 2);
          const event = (block.match(/^event: (.*)$/m) || [])[1];
          const data = (block.match(/^data: (.*)$/m) || [])[1];
          if (!event || !data) continue;
          const parsed = JSON.parse(data);
          if (event === 'delta') onDelta(parsed.text);
          else if (event === 'done') return { ok: true, body: parsed };
          else if (event === 'error') return { ok: false, body: parsed };
        }
      }
    } catch {
      return lost;
    }
  }

  function setBusy(on) {
    busy = on;
    $('ask').disabled = on;
    $('ask').textContent = on ? 'Asking' : 'Ask';
  }
  function note(text) { $('notice').textContent = text; $('notice').hidden = !text; }
  function gateNote(text) { $('gate-notice').textContent = text; $('gate-notice').hidden = !text; }
  // The terminal's opening notice: three sentences that come up one at a time and go. While
  // they play the status reads "Loading". They are said once per visit: a screen reader has the
  // same words as ordinary hidden text above, so nothing here is announced.
  function endBrief() {
    briefTimers.forEach(clearTimeout);
    briefTimers = [];
    $('brief').textContent = '';
    $('screen').classList.remove('is-briefing');
    if (WELCOME === 'b') foldWelcome();
  }

  // ---- the welcome (?welcome=b): the terminal speaks first ----
  // It waits for the scene to be in (the film over and the world faded up), so the lines do not
  // play to a dark window while the page loads. The status says Loading until they have arrived.
  // The lines arrive with the same diffusion as the notice in a, then settle into plain text that
  // stays until the first question. Then the whole thing folds into one line, which opens again.
  const wBox = $('welcome'), wBody = $('welcome-body'), wToggle = $('welcome-toggle');
  let wState = 'idle';   // idle, waiting, arriving, open (before a question), folded
  let wTimers = [], introEnded = false;
  events.on('intro:end', () => { introEnded = true; });
  wBox.querySelector('.welcome-folded').textContent = welcomeFolded(audience());
  wBox.querySelector('.welcome-ask').textContent = WELCOME_ASK;
  wBox.querySelector('.welcome-look').textContent = WELCOME_LOOK;
  wToggle.addEventListener('click', () => setWelcomeOpen(wBody.hidden));

  function sceneIn() {
    const html = document.documentElement;
    if (html.classList.contains('no-scene') || !html.classList.contains('has-scene')) return true;
    if (!introEnded) return false;
    const canvas = document.querySelector('#scene canvas');
    return !!canvas && canvas.style.opacity !== '0';
  }
  function welcome() {
    wState = 'waiting';
    $('screen').classList.add('is-briefing');
    const wait = () => {
      if (wState !== 'waiting') return;
      if (!sceneIn()) { wTimers.push(setTimeout(wait, 150)); return; }
      // the world takes about a second to fade up: let it, then speak
      wTimers.push(setTimeout(arrive, reducedMotion ? 0 : 900));
    };
    wait();
  }
  function arrive() {
    if (wState !== 'waiting') return;
    if (reducedMotion) { completeWelcome(); return; }
    wState = 'arriving';
    fillExamples();
    wBox.hidden = false;
    wBox.classList.add('is-arriving');
    const lines = wBox.querySelector('.welcome-lines');
    lines.textContent = '';
    // One line at a time at the old notice's reading pace (Justin, 9 Dec: the first version was far
    // too fast): a line starts STEP after the one before, or GAP after that one has finished its
    // script, whichever is later. The examples wait the same beat after the last line.
    const STEP = 3400, GAP = 2400;
    const later = (fn, ms) => wTimers.push(setTimeout(fn, ms));
    const startLine = (i) => {
      if (wState !== 'arriving') return;
      const script = welcomeScript(audience());   // read per line: the password check may answer during the arrival
      if (i >= script.length) { completeWelcome(); return; }
      const line = el('p', 'welcome-line');
      lines.appendChild(line);
      const begun = performance.now();
      playLine(line, script[i], later, () => {
        const wait = Math.max(begun + STEP, performance.now() + GAP) - performance.now();
        later(() => startLine(i + 1), wait);
      });
    };
    startLine(0);
  }
  // Plays one line's script (see welcomeScript) into `line`, then calls done. Stops by itself
  // when the arrival is cut short (completeWelcome clears every timer and rebuilds the lines).
  function playLine(line, steps, later, done) {
    const NOISE = 'abcdefghijklmnopqrstuvwxyz0123456789#%*/<>~^';
    const noise = (n) => Array.from({ length: n }, () => NOISE[(Math.random() * NOISE.length) | 0]).join('');
    let plain = '', hot = '', edge = '', k = 0;
    const live = () => wState === 'arriving' && line.isConnected;
    const render = () => {
      line.textContent = plain;
      if (hot || edge) line.appendChild(el('span', 'welcome-seize', hot + edge));
      if (window.__welcomeTrace) window.__welcomeTrace(line, line.textContent);   // tests only
    };
    const next = () => {
      if (!live()) return;
      if (k >= steps.length) { done(); return; }
      const [kind, arg, ms] = steps[k++];
      if (kind === 'say') {
        const d = createDiffusion(line, {});
        d.push(arg);
        d.finish().then(() => {
          if (!live()) return;
          line.classList.remove('diffuse');
          line.classList.add('is-settled');
          plain = arg;
          render();
          next();
        });
      } else if (kind === 'wait') later(next, arg);
      else if (kind === 'type') {
        let j = 0;
        const tick = () => {
          if (!live()) return;
          plain += arg[j++];
          render();
          if (j < arg.length) later(tick, ms * (0.6 + 0.8 * Math.random()) + (/[,.]/.test(arg[j - 1]) ? ms * 2 : 0));
          else next();
        };
        tick();
      } else if (kind === 'erase') {
        let j = 0;
        const tick = () => {
          if (!live()) return;
          plain = plain.slice(0, -1);
          render();
          if (++j < arg.length) later(tick, ms);
          else later(next, 120);
        };
        tick();
      } else if (kind === 'seize') {
        // Fast and hot: a couple of characters a frame, with noise running ahead of them.
        line.classList.add('is-seized');
        let j = 0;
        const tick = () => {
          if (!live()) return;
          j = Math.min(arg.length, j + 2);
          hot = arg.slice(0, j);
          edge = j < arg.length ? noise(3) : '';
          render();
          if (j < arg.length) later(tick, 26);
          else next();
        };
        tick();
      } else if (kind === 'yield') {
        // Erased with visible reluctance: a few slow strokes, a stall, then it gives up the rest.
        let j = 0;
        const tick = () => {
          if (!live()) return;
          hot = hot.slice(0, -1);
          edge = '';
          j++;
          render();
          if (!hot) { line.classList.remove('is-seized'); later(next, 0); return; }
          later(tick, j < 5 ? 280 : j === 5 ? 650 : j < 9 ? 160 : 10);
        };
        later(tick, 200);
      }
    };
    next();
  }
  // Everything in place as plain text, at once (the end of the arrival, a question asked before
  // it was over, reduced motion, Start again).
  function completeWelcome() {
    wTimers.forEach(clearTimeout);
    wTimers = [];
    // Always the finished lines, as plain text, for the audience as now known.
    const lines = wBox.querySelector('.welcome-lines');
    lines.textContent = '';
    welcomeLines(audience()).forEach((text) => lines.appendChild(el('p', 'welcome-line is-settled', text)));
    fillExamples();
    wBox.querySelector('.welcome-more').hidden = false;
    wBox.hidden = false;
    wBox.classList.remove('is-arriving');
    $('screen').classList.remove('is-briefing');
    $('sr-notice').hidden = true;   // the welcome says it now, as real text
    if (wState !== 'folded') wState = 'open';
  }
  function setWelcomeOpen(open) {
    wBody.hidden = !open;
    wToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  function foldWelcome() {
    briefed = true;   // a question before the scene was in: the notice is not played afterwards
    if (wState === 'folded') return;
    completeWelcome();
    wState = 'folded';
    wBox.classList.add('is-folded');
    wBox.querySelector('.welcome-head').hidden = true;
    wToggle.hidden = false;
    setWelcomeOpen(false);
  }
  // Start again: a new conversation is greeted like the first, without the arrival.
  function reopenWelcome() {
    briefed = true;
    completeWelcome();
    wState = 'open';
    wBox.classList.remove('is-folded');
    wBox.querySelector('.welcome-head').hidden = false;
    wToggle.hidden = true;
    setWelcomeOpen(true);
    log.scrollTop = 0;
  }
  function fillExamples() {
    const list = wBox.querySelector('.welcome-examples');
    list.textContent = '';
    for (const q of EXAMPLES[audience()] || EXAMPLES.any) {
      const b = el('button', 'example', q);
      b.type = 'button';
      b.addEventListener('click', () => {
        // into the box, not sent: the visitor may change it first
        if (wState === 'arriving') completeWelcome();
        if (message.disabled) return;
        message.value = q;
        grow();
        message.focus({ preventScroll: true });
        message.setSelectionRange(q.length, q.length);
      });
      const li = el('li');
      li.appendChild(b);
      list.appendChild(li);
    }
    // Looking around exists only with the 3D scene, on wide screens, in the free-turning mode.
    const canLook = document.documentElement.classList.contains('has-scene') && !matchMedia('(max-width: 700px)').matches && PARAMS.get('look') !== 'b';
    wBox.querySelector('.welcome-look').hidden = true;   // Justin, 9 Dec: the look-around hint is unnecessary
  }

  // Which assistant this is (mentor or fellow). The password check does not say, but the state
  // that comes back with every answer is signed, not secret: its first part is base64url JSON
  // that names the audience. Remembered for this tab, so Start again and a reload get the
  // examples for the right audience. Display only.
  function audience() {
    const forced = PARAMS.get('audience');
    if (forced === 'mentor' || forced === 'fellow') return forced;
    const kept = readJson(sessionStorage.getItem(AUDIENCE_KEY));
    return kept && kept.pw === password ? kept.audience : 'any';
  }
  function learnAudience(sealed) {
    if (typeof sealed !== 'string') return;
    const part = sealed.split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
    let bin;
    try { bin = atob(part + '='.repeat((4 - (part.length % 4)) % 4)); } catch (err) {
      console.warn('mars-ask: the state is not base64, so the examples stay general', err);
      return;
    }
    const data = readJson(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
    keepAudience(password, data && data.audience);
  }
  // The password check (and every answer's state) names the audience: remember it for this tab.
  // The "Official FAQ" key, bottom right: the written FAQ for this visitor's audience. Shown once
  // the audience is known (the password check says which).
  const FAQ_DOCS = {
    mentor: 'https://docs.google.com/document/d/1XAnrtMGAmR-d2ns5Tz3uBxzJxGzeltjt1hAxKpVpHTc/',
    fellow: 'https://docs.google.com/document/d/1IM_V6Ih5UGVC0S2yHkqM26154JyMTiFGvRIOpcW4wjs/',
  };
  function showFaqLink() {
    const a = document.getElementById('official-faq');
    const url = FAQ_DOCS[audience()];
    if (!a) return;
    if (url) { a.href = url; a.hidden = false; } else a.hidden = true;
    const folded = document.querySelector('.welcome-folded');
    if (folded) folded.textContent = welcomeFolded(audience());   // the one-line notice follows the audience too
  }
  function keepAudience(pw, who) {
    if (who === 'mentor' || who === 'fellow') {
      const was = audience();
      sessionStorage.setItem(AUDIENCE_KEY, JSON.stringify({ pw, audience: who }));
      showFaqLink();
      // Learnt after the notice had settled (reduced motion, a fast scene): show it for this audience.
      if (audience() !== was && (wState === 'open' || wState === 'folded')) completeWelcome();
    } else console.warn('mars-ask: no audience named, so the notice and examples stay general');
  }
  function readJson(text) {
    if (!text) return null;
    try { return JSON.parse(text); } catch (err) {
      console.warn('mars-ask: unreadable JSON', err);
      return null;
    }
  }
  function brief(delay) {
    if (briefed || !shown || $('chat').hidden) return;
    briefed = true;
    if (WELCOME === 'b') { welcome(); return; }
    const box = $('brief');
    $('screen').classList.add('is-briefing');
    const HOLD = 2300, SETTLE = 1100, LEAVE = 450;
    let at = delay;
    BRIEF.forEach((text) => {
      briefTimers.push(setTimeout(() => {
        box.textContent = '';
        const line = el('p', 'brief-line');
        box.appendChild(line);
        if (reducedMotion) line.textContent = text;
        else { const d = createDiffusion(line, {}); d.push(text); d.finish(); }
        briefTimers.push(setTimeout(() => line.classList.add('is-leaving'), SETTLE + HOLD));
      }, at));
      at += SETTLE + HOLD + LEAVE;
    });
    briefTimers.push(setTimeout(endBrief, at));
  }

  function view(which) {
    $('gate').hidden = which !== 'gate';
    $('chat').hidden = which !== 'chat';
    $('ask-form').hidden = which !== 'chat';
    if (which === 'chat') brief(300);
    events.emit(which === 'gate' ? 'terminal:gate' : 'terminal:ready');
  }
  function grow() {
    message.style.height = 'auto';
    message.style.height = message.scrollHeight + 'px';
  }
  function scrollToTurn(turn) {
    // The first question scrolls to the very top, so a folded Notice above it (welcome b) stays in view.
    const top = turn === $('turns').firstElementChild ? 0 : Math.max(0, turn.offsetTop - 16);
    log.scrollTo({ top, behavior: reducedMotion ? 'auto' : 'smooth' });
  }
  // Keep the caret in sight while a long answer types past the bottom of the log.
  function follow(node) {
    const below = node.getBoundingClientRect().bottom - log.getBoundingClientRect().bottom + 24;
    if (below > 0) log.scrollTop += below;
  }
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }

  // The newest turn is at least as tall as the log, so it can scroll to the top and its
  // answer types into view below the question instead of below the fold.
  new ResizeObserver(() => { log.style.setProperty('--log-h', log.clientHeight + 'px'); }).observe(log);

  // ---- phones: keep the screen above the on-screen keyboard ----
  // iOS Safari does not shrink the layout viewport when the keyboard opens, so the screen's
  // bottom edge would sit under it. The visual viewport says where the visible area is.
  const vv = window.visualViewport;
  if (vv) {
    const fitKeyboard = () => {
      const layoutH = document.documentElement.clientHeight || innerHeight;
      const covered = Math.max(0, Math.round(layoutH - vv.height - vv.offsetTop));
      const open = covered > 80;
      root.classList.toggle('kb-open', open);
      root.style.setProperty('--kb', (open ? covered : 0) + 'px');
      root.style.setProperty('--vv-top', (open ? Math.round(vv.offsetTop) : 0) + 'px');
    };
    vv.addEventListener('resize', fitKeyboard);
    vv.addEventListener('scroll', fitKeyboard);
    fitKeyboard();
  }

  attachFinale({ root, events, reducedMotion });

  return {
    // The element the 3D screen is fitted behind. It keeps its layout while hidden.
    getScreenElement: () => $('screen'),
    // Called by the director at the dock (or at once when there is no intro). Safe to call twice.
    show({ immediate = false } = {}) {
      if (shown) return;
      shown = true;
      root.classList.toggle('appear-now', immediate || reducedMotion);
      root.classList.add('is-shown');
      root.removeAttribute('inert');
      if (!immediate && !reducedMotion) boot();
      brief(!immediate && !reducedMotion ? 2000 : 300);
      const target = password ? message : $('password');
      if (matchMedia('(pointer: fine)').matches) target.focus({ preventScroll: true });
    },
  };
}
