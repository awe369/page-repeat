// Text for the pages of a scanned PDF, which are only pictures: the words that ocr.js reads, and where they stand.
// A page's words are kept on this device as items [text, x, y, width, height, last of its line], measured in parts of the page.
// A highlight carries the boxes of its own words, so it shows on devices that have not read the page. See test/scan.test.js.
import { around, pdfPieces } from './context.js';
import { passage } from './hindi.js';

export const FEW = 40; // letters: a page with fewer may be a picture with a page number or the stamp of a scanning app
export const letters = (s) => s.replace(/\s/g, '').length;

const share = (a0, a1, b0, b1) => (Math.min(a1, b1) - Math.max(a0, b0)) / Math.min(a1 - a0, b1 - b0);
const over = (a, b) => share(a.x0, a.x1, b.x0, b.x1) > 0.4 && share(a.y0, a.y1, b.y0, b.y1) > 0.4;
const DEVA = /[\u0900-\u097f]/, BAR = /^[।|]$/;

/**
 * Joins two readings of a page: the Hindi reader cannot read numbers or English, but knows it, as its confidence is then near 0.
 * eng, hin: lines [{ base: { x0, y0, x1, y1 }, words: [{ text, sure, x0, y0, x1, y1 }] }]. Returns lines like them.
 */
export function fuse(eng, hin) {
  const E = eng.flatMap((l) => l.words).filter((w) => w.sure >= 60 && (/\d/.test(w.text) || (w.sure >= 75 && /[A-Za-z]/.test(w.text))));
  const used = new Set();
  return hin.map((l) => {
    const words = [];
    for (const w of l.words) {
      const best = E.filter((e) => over(e, w));
      const digits = best.some((e) => /\d/.test(e.text)), weak = w.sure < 60 || (digits && (/\d/.test(w.text) || BAR.test(w.text)));
      if (!best.length || !weak || (DEVA.test(w.text.replace(/[।०-९]/g, '')) && w.sure > 35)) { words.push({ ...w, text: w.text.replace(/^[।|](?=\d)/, '1') }); continue; } // a full stop never starts a word
      for (const e of best) if (!used.has(e)) { used.add(e); words.push(e); }
    }
    return { ...l, words };
  });
}

/** Lines as in fuse() of a picture of w by h -> the items to keep. */
export function toItems(lines, w, h) {
  const out = [], r = (n) => Math.round(n * 1e4) / 1e4;
  for (const l of lines) {
    const words = l.words.filter((x) => x.text.trim() && x.x1 > x.x0).sort((a, b) => a.x0 - b.x0);
    if (!words.length || !words.some((x) => x.sure >= 30 && /[\p{L}\p{N}]/u.test(x.text))) continue; // specks and drawings
    // Scans are seldom straight: all words of a line get the same height, measured from its slanted base line
    const { x0, y0, x1, y1 } = l.base, slope = x1 > x0 ? (y1 - y0) / (x1 - x0) : 0, base = (x) => y0 + (x - x0) * (Math.abs(slope) < 0.2 ? slope : 0);
    const typical = (f) => { const n = words.map(f).sort((a, b) => a - b); return Math.max(0, n[Math.floor(n.length * 0.75)]); };
    const mid = (x) => (x.x0 + x.x1) / 2, up = typical((x) => base(mid(x)) - x.y0), down = typical((x) => x.y1 - base(mid(x)));
    if (up + down < 3) continue;
    words.forEach((x, i) => {
      const last = i === words.length - 1;
      out.push([x.text.normalize('NFC').replace(/[\s\u200b-\u200d\u0951-\u0954]+/g, '') + (last ? '' : ' '), r(x.x0 / w), r((base(mid(x)) - up) / h), r((x.x1 - x.x0) / w), r((up + down) / h), last ? 1 : 0]);
    });
  }
  return out;
}

export const textOf = (items) => items.map((x) => x[0]).join('');

/** Invisible words over the picture, built like the text layer of pdf.js. size: of the page at scale 1. */
export function fill(layer, items, size) {
  const pen = document.createElement('canvas').getContext('2d');
  pen.font = '100px sans-serif';
  const kids = [];
  items.forEach(([str, x, y, w, h, last], i) => {
    const el = document.createElement('span'), tall = h * size.height;
    const right = last ? x + w : Math.max(x + w, items[i + 1][1]); // up to the next word, so that a selection has no holes
    el.textContent = str;
    el.style.cssText = `left:${x * 100}%;top:${y * 100}%;font-family:sans-serif;--font-height:${tall.toFixed(2)}px;--scale-x:${((right - x) * size.width / (pen.measureText(str).width / 100 * tall || 1)).toFixed(4)}`;
    kids.push(el);
    if (last) kids.push(document.createElement('br'));
  });
  layer.replaceChildren(...kids);
}

/** What to save with a highlight at characters start to end, like describe() in pdftext.js. size: of the page. */
export function describeScan(items, range, size) {
  const like = items.map(([str, x, y, w, h, last]) => ({ str, hasEOL: !!last, width: w * size.width, height: h * size.height, transform: [1, 0, 0, 1, x * size.width, (1 - y - h) * size.height] }));
  const boxes = [];
  let at = 0;
  for (const [str, x, y, w, h] of items) {
    const n = str.trimEnd().length, a = Math.max(0, range.start - at), b = Math.min(n, range.end - at);
    if (b > a) boxes.push([at + a - range.start, b - a, Math.round((x + w * a / n) * 1e4) / 1e4, y, Math.round(w * (b - a) / n * 1e4) / 1e4, h]);
    at += str.length;
  }
  return { ...around(pdfPieces(like), range), quote: passage(like, range), boxes, scan: true, read: true, v: 4 };
}

/** Whether a page is a picture of text. ops: getOperatorList(), OPS: from pdf.js. */
export function isPicture(raw, { fnArray, argsArray }, OPS, [x0, y0, x1, y1]) {
  if (letters(raw) >= FEW) return false;
  let m = [1, 0, 0, 1, 0, 0], inked = 0, shapes = 0;
  const stack = [], by = (n) => { m = [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], 0, 0]; };
  fnArray.forEach((f, i) => {
    const a = argsArray[i];
    if (f === OPS.save) stack.push(m);
    else if (f === OPS.restore || f === OPS.paintFormXObjectEnd) m = stack.pop() || m;
    else if (f === OPS.transform) by(a);
    else if (f === OPS.paintFormXObjectBegin) { stack.push(m); if (a?.[0]) by(a[0]); }
    else if ([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject].includes(f)) inked += Math.abs(m[0] * m[3] - m[1] * m[2]);
    else if (f === OPS.constructPath) shapes++;
  });
  return inked > 0.4 * Math.abs((x1 - x0) * (y1 - y0)) || (!letters(raw) && shapes > 100); // or letters drawn as shapes
}
