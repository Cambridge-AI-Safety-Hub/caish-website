// Turns an answer (untrusted plain text from the model) into DOM, safely. Owner: TERMINAL.
// Only text nodes and a fixed set of elements are created: no innerHTML, no attributes taken
// from the text except an http(s) link target that has been parsed by URL.
// Understood: paragraphs (blank line), line breaks, "- " / "* " / "• " lists, "1. " lists,
// "#" headings (shown as a bold line), **bold**, *italic*, [text](https://...) and bare http(s) links.
//
// Spacing follows the model's own blank lines: a block that comes after a blank line (and every
// heading but a first one) gets the class "gap", which terminal.css turns into one empty line.
// A list written straight under its lead-in line stays bound to it. diffuse.js gives the settling
// copy the same gaps, so the swap to this formatted copy does not move the text: change one,
// change both.

const BULLET = /^\s*[-*•]\s+(.*)$/;
const NUMBER = /^\s*(\d{1,3})[.)]\s+(.*)$/;
const HEADING = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/;
const INLINE = /(\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)|\*\*(?=\S)[\s\S]+?\*\*|\*(?=[^\s*])[^*\n]+?\*|https?:\/\/[^\s<>"']+)/g;

export function renderAnswer(text) {
  const frag = document.createDocumentFragment();
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  let para = null, list = null, item = null, blank = false, lastLength = 0;

  const close = () => { para = null; list = null; item = null; };
  // Adds a new block, with a one-line gap above it if the text left one.
  const block = (n, heading) => {
    if ((blank || heading) && frag.childNodes.length) n.classList.add('gap');
    blank = false;
    frag.appendChild(n);
    return n;
  };
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) { close(); blank = true; continue; }
    let m;
    if ((m = line.match(HEADING))) {
      close();
      const p = block(node('p', 'a-head'), true);
      inline(p, m[1]);
      continue;
    }
    const bullet = line.match(BULLET);
    const number = bullet ? null : line.match(NUMBER);
    if (bullet || number) {
      const kind = bullet ? 'ul' : 'ol';
      if (!list || list.tagName.toLowerCase() !== kind) {
        para = null;
        list = node(kind);
        if (number && number[1] !== '1') {
          list.start = Number(number[1]);
          list.style.counterReset = 'n ' + (Number(number[1]) - 1);
        }
        block(list);
      }
      item = node('li');
      inline(item, bullet ? bullet[1] : number[2]);
      list.appendChild(item);
      continue;
    }
    if (item && /^\s+/.test(raw)) {
      // An indented line continues the list item above it.
      item.appendChild(document.createTextNode(' '));
      inline(item, line.trim());
      continue;
    }
    list = null; item = null;
    if (para) {
      // A single line break inside a paragraph. Models often break after a sentence for no
      // reason, which leaves a short ragged line in a narrow column: such a break becomes a
      // space. It is kept where it was plainly meant: after a short line, or before a line that
      // starts with a label ("Minimum: ...").
      const meant = lastLength < 48 || /^[A-Z][\w ()'’-]{0,28}:\s/.test(line.trim());
      para.appendChild(meant ? node('br') : document.createTextNode(' '));
    } else para = block(node('p'));
    lastLength = line.trim().length;
    inline(para, line);
  }
  return frag;
}

function inline(parent, text) {
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) parent.appendChild(document.createTextNode(text.slice(last, m.index)));
    const tok = m[0];
    if (tok.startsWith('[')) {
      const mm = tok.match(/^\[([^\]]+)\]\((.+)\)$/);
      link(parent, mm[2], mm[1]);
    } else if (tok.startsWith('**')) {
      const b = node('strong');
      inline(b, tok.slice(2, -2));
      parent.appendChild(b);
    } else if (tok.startsWith('*')) {
      const i = node('em');
      i.textContent = tok.slice(1, -1);
      parent.appendChild(i);
    } else {
      link(parent, tok);
    }
    last = m.index + tok.length;
  }
  if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)));
}

function link(parent, raw, label) {
  // Leave trailing punctuation outside the link: "see https://x.org/a." links x.org/a.
  const trail = label ? null : raw.match(/[.,;:!?)\]]+$/);
  const href = trail ? raw.slice(0, -trail[0].length) : raw;
  let url = null;
  try { url = new URL(href); } catch { url = null; }
  if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) {
    parent.appendChild(document.createTextNode(label || raw));
    return;
  }
  const a = node('a');
  a.href = url.href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.textContent = label || href;
  parent.appendChild(a);
  if (trail) parent.appendChild(document.createTextNode(trail[0]));
}

function node(tag, cls) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  return n;
}
