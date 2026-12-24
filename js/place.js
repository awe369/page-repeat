// Finds highlights made on the app's pages in the text of the original file, and wraps text in a document.
import { locate } from './marks.js';
import { cleanPage } from './pages.js';

const GAP = /[\s\u00ad]/; // pages and original files differ in spacing, so words are matched without it
const CONTEXT = 60;

/** Text without gaps, and where each character was. */
function squeeze(s) {
  const at = [];
  let out = '';
  for (let i = 0; i < s.length; i++) if (!GAP.test(s[i])) { out += s[i]; at.push(i); }
  return { out, at };
}
/** The whole book as one string without gaps; also used to tell whether two files hold the same text. */
export const bookText = (pages) => pages.map((p) => squeeze(new DOMParser().parseFromString(p, 'text/html').body.textContent).out).join('');

/** The occurrence of page text [start, end) in the original text whose surroundings match best. */
export function match(book, word, start, end) {
  const needle = book.slice(start, end);
  if (!needle) return -1;
  let best = -1, score = -Infinity;
  for (let i = word.indexOf(needle); i >= 0; i = word.indexOf(needle, i + 1)) {
    let same = 0;
    for (let k = 1; k <= CONTEXT && start - k >= 0 && book[start - k] === word[i - k]; k++) same++;
    for (let k = 0; k < CONTEXT && end + k < book.length && book[end + k] === word[i + needle.length + k]; k++) same++;
    const s = same - Math.abs(i / word.length - start / book.length);
    if (s > score) { best = i; score = s; }
  }
  return best;
}

/** text: all text of the original file. Returns [{ m, start, end }], widest first so that small ones stay visible. */
export function findMarks(content, marks, text) {
  const file = squeeze(text), wanted = [];
  let book = '';
  content.pages.forEach((html, i) => {
    const mine = marks.filter((m) => m.page === i + 1);
    if (!mine.length) { book += bookText([html]); return; }
    const full = cleanPage(html).textContent;
    for (const m of mine) {
      const at = locate(full, m);
      if (!at) continue;
      const start = book.length + squeeze(full.slice(0, at.start)).out.length;
      wanted.push({ m, start, end: start + squeeze(full.slice(at.start, at.end)).out.length });
    }
    book += squeeze(full).out;
  });
  const found = [];
  for (const { m, start, end } of wanted) {
    const i = match(book, file.out, start, end);
    if (i >= 0) found.push({ m, start: file.at[i], end: file.at[i + end - start - 1] + 1 });
  }
  return found.sort((a, b) => (b.end - b.start) - (a.end - a.start));
}

/**
 * nodes: [{ node, at }] text nodes with their offsets; found: as from findMarks.
 * wrap(marks) returns the element for a piece of highlighted text; addNote(m) what follows a highlight that has a note.
 */
export function wrapText(nodes, found, wrap, addNote) {
  for (const { node, at } of nodes) {
    const stop = at + node.length, here = found.filter((x) => x.start < stop && x.end > at);
    if (!here.length) continue;
    const cuts = [...new Set([at, stop, ...here.flatMap((x) => [x.start, x.end])])].filter((c) => c >= at && c <= stop).sort((a, b) => a - b);
    const out = node.ownerDocument.createDocumentFragment();
    for (let i = 0; i < cuts.length - 1; i++) {
      const [from, to] = [cuts[i], cuts[i + 1]], part = node.data.slice(from - at, to - at);
      const on = here.filter((x) => x.start <= from && x.end >= to);
      if (!on.length || !part.trim()) out.append(part);
      else { const el = wrap(on.map((x) => x.m)); el.append(part); out.append(el); }
      for (const { m } of here.filter((x) => x.end === to && x.m.note)) out.append(addNote(m));
    }
    node.replaceWith(out);
  }
}
