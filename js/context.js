// The sentence around a highlight, for its flashcard. See test/context.test.js.
// A page is given as pieces of text in reading order, [{ text, gap }]. gap is what separates a piece from the next:
// '' nothing, ' ' a new line of the same paragraph, ' | ' the next cell of a table row, '\n' a new paragraph.
import { locate } from './marks.js';
import { cleanPage } from './pages.js';

const REACH = 300; // letters to look at on either side

const joined = (a, gap, b) => (gap === ' ' && /\p{Ll}-$/u.test(a) && /^\p{Ll}/u.test(b) ? a.slice(0, -1) + b : a + gap + b);
const ABBREVIATION = /^(\p{L}|dr|mrs?|ms|st|no|art|rs|vs|etc|fig|approx|cf|viz|prof|gen|col|capt|lt|sr|jr|p\.m|a\.m|e\.g|i\.e|b\.c|a\.d|डॉ|पं|सं|पृ|रु)$/iu;

/** Positions just after each sentence. */
function ends(s) {
  const out = [];
  for (const m of s.matchAll(/([.?!।॥]+)["'”’)\]]*/gu)) {
    const to = m.index + m[0].length;
    if (/[।॥]/.test(m[1])) { out.push(to); continue; }
    if (to < s.length && !/\s/.test(s[to])) continue; // 3.5, example.com
    if (m[1] === '.' && ABBREVIATION.test(/[\p{L}\p{M}.]*$/u.exec(s.slice(0, m.index))[0])) continue;
    out.push(to);
  }
  return out;
}

/** The rest of the sentence before and after characters start to end of the page. */
export function around(pieces, { start, end }) {
  let at = 0;
  const from = pieces.map((p) => (at += p.text.length) - p.text.length);
  let i = pieces.findIndex((p, k) => from[k] + p.text.length > start), j = pieces.findIndex((p, k) => from[k] + p.text.length >= end);
  if (i < 0 || j < 0) return { pre: '', post: '' };
  let pre = pieces[i].text.slice(0, start - from[i]), post = pieces[j].text.slice(end - from[j]);
  while (i > 0 && pieces[i - 1].gap !== '\n' && pre.length <= REACH) { i--; pre = joined(pieces[i].text, pieces[i].gap, pre); }
  while (j < pieces.length - 1 && pieces[j].gap !== '\n' && post.length <= REACH) { post = joined(post, pieces[j].gap, pieces[j + 1].text); j++; }
  const tidy = (s) => s.replace(/\u00ad/g, '').replace(/\s+/g, ' ');
  pre = tidy(pre); post = tidy(post);
  const before = ends(pre).at(-1), after = ends(post)[0];
  if (before) pre = pre.slice(before); else if (pre.length > REACH) pre = `…${pre.slice(-REACH).replace(/^\S*/, '')}`;
  if (after) post = post.slice(0, after); else if (post.length > REACH) post = `${post.slice(0, REACH).replace(/\S*$/, '')}…`;
  return { pre: pre.trimStart(), post: post.trimEnd() };
}

const BULLET = /^\s*([•●▪■◦○‣➢➤►▶✓✔★*–—\-\ue000-\uf8ff]|\(?(\p{N}{1,3}|[a-z]|[ivx]{1,4})[.)])(\s|$)/iu;
/** Some files break every line, as in print. Where most lines are about equally long, a full one does not end the paragraph. */
export function unwrap(pieces) {
  const lines = [];
  let text = '';
  pieces.forEach((p, i) => {
    text += p.text;
    if (p.gap !== '\n' && i < pieces.length - 1) return;
    if (text.trim()) lines.push({ last: p, text: text.trim() });
    text = '';
  });
  const sizes = lines.map((l) => l.text.length).sort((a, b) => a - b), edge = sizes[Math.floor(sizes.length * 0.85)];
  if (!(edge >= 45 && edge <= 120) || sizes.filter((n) => n > edge * 0.8).length < sizes.length / 2) return pieces;
  lines.forEach((l, i) => {
    const next = lines[i + 1]?.text;
    if (next && !BULLET.test(next) && l.text.length + next.split(/\s/)[0].length >= edge) l.last.gap = ' ';
  });
  return pieces;
}

const BLOCK = 'p,li,h1,h2,h3,h4,h5,h6,div,td,th,pre,blockquote,dt,dd,figcaption,summary';
export function htmlPieces(root) {
  const out = [], walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let block = null, broke = false;
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (n.nodeType === 1) { broke ||= n.localName === 'br'; continue; }
    if (n.data.trim()) { // space between blocks belongs to neither
      const now = n.parentElement.closest(BLOCK), cell = now?.closest('td,th'), last = block?.closest('td,th');
      if (block && (broke || now !== block)) out.at(-1).gap = cell && last && cell !== last && cell.parentElement === last.parentElement ? ' | ' : '\n';
      block = now; broke = false;
    }
    out.push({ text: n.data, gap: '' });
  }
  return unwrap(out);
}

/** items: from pdf.js getTextContent(). A PDF has only lines, so paragraphs are told by how the lines end. */
export function pdfPieces(items) {
  const out = [], lines = [];
  let line = null;
  for (const it of items) {
    if (it.str == null) continue;
    if (it.str) out.push({ text: it.str, gap: '' });
    line ??= { words: '', left: Infinity, right: -Infinity, size: 0, ink: 0, letters: 0 };
    line.words += it.str;
    if (it.str.trim()) {
      line.left = Math.min(line.left, it.transform[4]);
      line.right = Math.max(line.right, it.transform[4] + it.width);
      line.size = Math.max(line.size, it.height);
      line.ink += it.width; line.letters += it.str.length;
    }
    if (it.hasEOL && out.length) {
      out.at(-1).gap = ' ';
      if (line.words.trim()) lines.push({ ...line, last: out.at(-1) });
      line = null;
    }
  }
  if (line?.words.trim()) lines.push({ ...line, last: out.at(-1) });
  lines.forEach((l, i) => {
    const next = lines[i + 1];
    if (!next) return;
    const column = lines.filter((x) => x.left < l.right && x.left > l.left - 3 * l.size).map((x) => x.right).sort((a, b) => a - b);
    const edge = column[Math.floor(column.length * 0.85)];
    const fits = l.right + next.ink / next.letters * (next.words.trim().split(/\s/)[0].length * 1.1 + 2) < edge; // the next word had room here, so the break was meant
    if (fits || BULLET.test(next.words) || Math.abs(l.size - next.size) > 0.15 * l.size) l.last.gap = '\n';
  });
  return out;
}

// Indian scripts often come out of a PDF with vowel signs astray, and old fonts such as Kruti Dev as Latin gibberish
const ODD = /[\0-\x08\x0e-\x1f\ufffd]|[\ue000-\uf8ff]\p{L}|\p{L}[\ue000-\uf8ff]|(^|[\s\p{P}])\p{M}/u;
const OLD_FONT = /kruti|devlys|chanakya|walkman|shusha|akruti|shree-?(dev|lipi)|dvb?w?-?tt|aps-|kundli|naidunia|preeti|kantipur|sutonny|bamini/i;
/** Whether the text of a PDF passage cannot be shown as words. */
export const unreadable = (passage, page, fonts = []) =>
  ODD.test(passage) || (/[\u0900-\u0dff]/.test(passage) && ODD.test(page)) || fonts.some((f) => OLD_FONT.test(f));

/** { pre, post } of a highlight in a PDF, and scan: true when its text is unreadable. page: drawn, or its fonts are unknown. */
export function pdfContext(page, items, { start, end }) {
  const full = items.map((x) => x.str ?? '').join(''), out = around(pdfPieces(items), { start, end });
  const names = new Set();
  let at = 0;
  for (const x of items) { if (x.str && at < end && at + x.str.length > start) names.add(x.fontName); at += x.str?.length ?? 0; }
  const fonts = [...names].map((n) => (page.commonObjs.has(n) ? page.commonObjs.get(n)?.name : '') || '');
  return unreadable(out.pre + full.slice(start, end) + out.post, full, fonts) ? { ...out, scan: true } : out;
}

/** The same for saved highlights: { mark id: { pre, post, scan? } }. doc: the opened PDF, or null when content has pages. */
export async function contextsOf(marks, content, doc) {
  const out = {};
  for (const n of new Set(marks.map((m) => m.page))) {
    let full, find;
    if (doc) {
      const page = await doc.getPage(n), { items } = await page.getTextContent();
      await page.getOperatorList(); // loads the fonts
      full = items.map((x) => x.str ?? '').join(''); find = (at) => pdfContext(page, items, at);
    } else {
      const pieces = htmlPieces(cleanPage(content.pages[n - 1]));
      full = pieces.map((p) => p.text).join(''); find = (at) => around(pieces, at);
    }
    for (const m of marks.filter((x) => x.page === n)) { const at = locate(full, m); out[m.id] = at ? find(at) : {}; }
  }
  return out;
}
