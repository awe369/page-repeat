// Draws a flashcard: the question, and the answer in the same place. What is asked is decided in flashcards.js.
import { h } from './ui.js';
import { face, onPage, spots } from './flashcards.js';
import { boxRects, colorOf, lineRects, locate } from './marks.js';
import { getPdfjs, openPdf } from './importers.js';
import { quoteView } from './highlights.js';
import * as db from './db.js';

const pdfs = new Map(); // the last few opened files, by book id
const close = (doc) => doc.then((d) => d.loadingTask.destroy()).catch(() => {});
export async function pdfOf(id) {
  let doc = pdfs.get(id);
  if (!doc) {
    const pdf = (await db.get('contents', id))?.pdf;
    if (!pdf) throw new Error('This file has not reached this device yet. Go back and press Sync');
    doc = pdfs.get(id) || openPdf(pdf);
  }
  pdfs.delete(id); pdfs.set(id, doc); // latest last
  if (pdfs.size > 3) { const [old, gone] = pdfs.entries().next().value; pdfs.delete(old); close(gone); }
  return doc;
}
export function closePdfs() { pdfs.forEach(close); pdfs.clear(); }

/** The lines of a PDF page around a highlight. cover(show) is asked for the click handler of each hidden stretch. */
async function pageStrip(m, { cover, zoom, invert, width }) {
  const page = await (await pdfOf(m.bookId)).getPage(m.page), base = page.getViewport({ scale: 1 });
  const W = 1000, H = W * base.height / base.width; // all measuring is done on a page this wide
  let lines, hidden, all;
  const words = h('div', { class: 'textLayer' });
  const box = h('div', { class: 'measure', style: `width:${W}px;height:${H}px;--total-scale-factor:${W / base.width}` }, words);
  if (m.boxes) { // a scanned page
    lines = boxRects(m.boxes, W, H);
    hidden = cover ? spots(m).map((s) => boxRects(m.boxes, W, H, s)) : [];
    const items = (await db.get('scans', `${m.bookId}/${m.page}`))?.items; // not there if the highlight came from another device
    all = items?.length ? items.map(([, x, y, w, tall]) => ({ x: x * W, y: y * H, w: w * W, h: tall * H })) : [...lines, { ...lines[0], x: 0, w: W }];
  } else try {
    document.body.append(box);
    await new (getPdfjs().TextLayer)({ textContentSource: await page.getTextContent(), container: words, viewport: page.getViewport({ scale: W / base.width }) }).render();
    const frame = box.getBoundingClientRect(), at = locate(words.textContent, m);
    if (!at) throw new Error('This highlight was not found on its page');
    const rects = ([from, to]) => lineRects(words, { start: at.start + from, end: at.start + to }, frame);
    lines = rects([0, m.text.length]);
    hidden = cover ? spots(m).map(rects) : [];
    all = lineRects(words, { start: 0, end: words.textContent.length }, frame);
  } finally { box.remove(); }

  const size = lines.map((r) => r.h).sort((a, b) => a - b)[lines.length >> 1];
  const from = Math.min(...lines.map((r) => r.y)) - 4 * size, to = Math.max(...lines.map((r) => r.y + r.h)) + 4 * size, blind = m.boxes && all.length === lines.length + 1;
  // Cut between two lines, never through one
  const mid = (r) => r.y + r.h / 2, near = all.filter((r) => mid(r) > from && mid(r) < to);
  const first = Math.min(...near.map((r) => r.y)), last = Math.max(...near.map((r) => r.y + r.h));
  const top = blind ? Math.max(0, from) : Math.max(first - size, (first + Math.max(0, ...all.filter((r) => mid(r) <= from).map((r) => r.y + r.h))) / 2);
  const bottom = blind ? Math.min(H, to) : Math.min(last + size, (last + Math.min(H, ...all.filter((r) => mid(r) >= to).map((r) => r.y))) / 2);
  const left = Math.max(0, Math.min(...all.map((r) => r.x)) - size), right = Math.min(W, Math.max(...all.map((r) => r.x + r.w)) + size);
  const w = right - left, tall = bottom - top, shown = width * zoom / 100;

  const ratio = Math.min(devicePixelRatio || 1, 3, Math.sqrt(16e6 / (shown * shown * tall / w))); // phones refuse larger canvases
  const k = shown / w * ratio;
  const canvas = h('canvas', { class: `pdf ${invert ? 'invert' : ''}`, role: 'img', 'aria-label': `Part of page ${m.page}` });
  canvas.width = Math.round(w * k); canvas.height = Math.round(tall * k);
  await page.render({ canvas, viewport: page.getViewport({ scale: k * W / base.width, offsetX: -left * k, offsetY: -top * k }) }).promise;

  const place = (r, by = 0) => `left:${(r.x - left - by) / w * 100}%;top:${(r.y - top - by) / tall * 100}%;width:${(r.w + 2 * by) / w * 100}%;height:${(r.h + 2 * by) / tall * 100}%`;
  const covers = hidden.map((rects) => {
    const list = rects.map((r) => h('button', { class: 'cover', type: 'button', 'aria-label': 'Hidden words. Show', style: place(r, size / 8) }));
    const show = cover(() => list.forEach((x) => x.remove()));
    list.forEach((x) => x.addEventListener('click', show));
    return list;
  });
  const fade = Math.min(12, size * shown / w / 2); // half a line, so the lines at the edges can still be read
  const el = h('div', { class: 'strip', style: `--fade:${fade}px` }, h('div', { style: `width:${zoom}%` }, canvas, lines.map((r) => h('i', { style: place(r) })), covers.flat()));
  return { el, center: () => { el.scrollLeft = (lines[0].x + lines[0].w / 2 - left) / w * shown - width / 2; } };
}

/**
 * m: a highlight with the words around it. source: element naming its page. look: { zoom, invert }.
 * opened(): the last blank was tapped open. Returns { el, reveal(), say() }.
 */
export function cardFace(m, { source, look, opened }) {
  const f = face(m), closed = new Set();
  let done = false;
  /** Registers a blank; returns its click handler. */
  const cover = (show) => {
    if (done) show(); else closed.add(show);
    return () => { if (closed.delete(show)) { show(); if (!closed.size) opened(); } };
  };
  const strip = (asked) => {
    const box = h('div', {}, h('p', { class: 'muted small' }, 'Opening the page…'));
    // After it is in the document, as its width is needed
    setTimeout(() => pageStrip(m, { ...look, cover: asked && cover, width: box.clientWidth }).then(({ el, center }) => { box.replaceChildren(el); center(); })
      .catch((e) => {
        if (!box.isConnected) return; // the card was left while its page was opening
        console.error(e);
        box.replaceChildren(h('p', { class: 'muted' }, e.message));
      }));
    return box;
  };
  const front = h('div', {}), back = h('div', { class: 'fback', hidden: true });
  if (f.ask === 'text') {
    const all = [{ text: m.pre || '' }, ...f.parts, { text: m.post || '' }], line = h('p', { class: 'fq' });
    const mark = /[^\s\p{L}\p{M}\p{N}]+/u.source; // punctuation next to a blank must not land on another line
    let tied = '';
    all.forEach((p, i) => {
      if (!p.hidden) {
        const text = p.text.slice(tied.length), ahead = all[i + 1]?.hidden ? new RegExp(`${mark}$`, 'u').exec(text)?.[0] || '' : '';
        line.append(text.slice(0, text.length - ahead.length));
        tied = ahead;
        return;
      }
      const after = all[i + 1].hidden ? '' : new RegExp(`^${mark}`, 'u').exec(all[i + 1].text)?.[0] || '', before = tied;
      const b = h('button', { class: 'blank', type: 'button', 'aria-label': 'Hidden words. Show' }, '…'), tie = h('span', { class: 'tie' }, before, b, after);
      b.addEventListener('click', cover(() => tie.replaceWith(before, h('mark', {}, p.text), after)));
      line.append(tie);
      tied = after;
    });
    front.append(line, f.clue ? h('p', { class: 'muted small' }, f.clue) : '');
  } else if (f.ask === 'note') {
    front.append(h('p', { class: 'fq' }, m.note));
    back.append(m.quote && onPage(m) ? strip(false) : quoteView(m));
  } else if (f.ask === 'picture') front.append(quoteView(m), h('p', { class: 'muted' }, 'What does this show?'));
  else front.append(strip(true));
  if (m.note && f.ask !== 'note') back.append(h('p', { class: 'marknote' }, m.note));
  back.append(source);

  return {
    el: h('div', { class: 'flash' }, h('article', { class: 'fcard', style: `--c:${colorOf(m)}` }, front, back)),
    reveal() {
      if (done) return;
      done = true;
      closed.forEach((show) => show()); closed.clear();
      back.hidden = false;
      back.scrollIntoView({ block: 'nearest' });
    },
    /** What to read aloud now. */
    say() {
      if (onPage(m) || f.ask === 'picture') return done || f.ask === 'note' ? m.note || '' : '';
      if (f.ask === 'note') return done ? `${m.note} ${m.quote}` : m.note;
      return [m.pre, ...f.parts.map((p) => (p.hidden && !done ? ' … ' : p.text)), m.post, done && m.note ? ` ${m.note}` : ''].join('');
    },
  };
}
