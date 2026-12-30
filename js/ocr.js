// Reads text from the picture of a PDF page, on this device. Loaded only for scanned pages and for Hindi with letters missing.
import { join } from './hindi.js';
import { fuse, toItems } from './scan.js';

const at = (p) => new URL(`../vendor/tesseract/${p}`, import.meta.url).href;
let worker, speaks = '', last = Promise.resolve();
/** lang: 'hin' or 'eng', fetched when first needed. mode: 3 finds columns and paragraphs, 6 takes the picture as one block. */
async function recognize(canvas, lang, mode) {
  worker ??= import('../vendor/tesseract/tesseract.esm.min.js')
    .then((m) => (m.createWorker || m.default.createWorker)(lang, 1, { workerPath: at('worker.min.js'), corePath: at('tesseract-core-simd-lstm.wasm.js'), langPath: at('.').replace(/\/$/, ''), workerBlobURL: false, cacheMethod: 'none' }))
    .then((w) => { speaks = lang; return w; });
  try {
    const w = await worker;
    if (speaks !== lang) { speaks = ''; await w.reinitialize(lang, 1); speaks = lang; }
    await w.setParameters({ tessedit_pageseg_mode: String(mode) });
    return (await w.recognize(canvas, {}, { blocks: true, text: false })).data;
  } catch (e) { // offline before the first use, for example: start afresh next time
    const old = worker;
    worker = null;
    old.then((w) => w.terminate()).catch(() => {});
    throw e instanceof Error ? e : new Error(String(e));
  }
}

/** The lines of a page: [{ from, to, left, right, base, size }], in raw characters and PDF units. */
function linesOf(items) {
  const out = [];
  let n = 0, line = null;
  for (const it of items) {
    if (it.str == null) continue;
    if (it.str.trim()) {
      const [, , , , x, y] = it.transform;
      line ??= { from: n, to: n, left: x, right: x, base: y, size: 0, spots: [] };
      line.left = Math.min(line.left, x); line.right = Math.max(line.right, x + it.width); line.size = Math.max(line.size, it.height); line.to = n + it.str.length;
      line.spots.push([n, it.str.length, x, it.width]);
    } else if (line) line.to = n + it.str.length;
    n += it.str.length;
    if (it.hasEOL && line) { out.push(line); line = null; }
  }
  if (line) out.push(line);
  return out;
}

/** Words of a PDF page around raw characters start to end, read from its picture. fix: from repair(). Returns new words, as in repair(). */
async function read(page, items, fix, { start, end }) {
  const raw = items.map((x) => x.str ?? '').join(''), lines = linesOf(items);
  const first = lines.findIndex((l) => l.to > start), end_ = lines.findLastIndex((l) => l.from < end);
  if (first < 0 || end_ < first || page.rotate) return fix.words;
  const mine = lines.slice(Math.max(0, first - 3), end_ + 4); // with the sentence around it
  const size = mine.map((l) => l.size).sort((a, b) => a - b)[mine.length >> 1] || 12;
  const view = page.getViewport({ scale: 1 });
  let scale = Math.min(6, 40 / size);
  const box = mine.map((l) => { const [x1, y1] = view.convertToViewportPoint(l.left, l.base + l.size * 1.3), [x2, y2] = view.convertToViewportPoint(l.right, l.base - l.size * 0.6); return [x1, y1, x2, y2]; });
  const left = Math.max(0, Math.min(...box.map((b) => b[0])) - size), top = Math.max(0, Math.min(...box.map((b) => b[1])) - size / 2);
  const w = Math.max(...box.map((b) => b[2])) + size - left, tall = Math.max(...box.map((b) => b[3])) + size / 2 - top;
  scale = Math.min(scale, Math.sqrt(12e6 / (w * tall)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w * scale); canvas.height = Math.ceil(tall * scale);
  await page.render({ canvas, background: '#fff', viewport: page.getViewport({ scale, offsetX: -left * scale, offsetY: -top * scale }) }).promise;
  const data = await recognize(canvas, 'hin', 6);
  const seen = (data.blocks || []).flatMap((b) => b.paragraphs).flatMap((p) => p.lines).flatMap((l) => l.words);

  const out = new Map(lines.map((l, i) => [i, null]));
  mine.forEach((l, k) => {
    const [x1, y1, x2, y2] = box[k].map((v, i) => (v - (i % 2 ? top : left)) * scale), mid = (y1 + y2) / 2;
    const found = seen.filter((s) => { const cy = (s.bbox.y0 + s.bbox.y1) / 2, cx = (s.bbox.x0 + s.bbox.x1) / 2; return Math.abs(cy - mid) < (y2 - y1) * 0.36 && cx > x1 - 9 && cx < x2 + 9; }).sort((a, b) => a.bbox.x0 - b.bbox.x0);
    if (!found.length) return;
    const own = fix.words.filter((s) => s.from >= l.from && s.to <= l.to), words = [];
    if (own.some((s) => s.lost)) { // only the place of the raw letters is of use
      const x = (i) => { const s = l.spots.findLast((p) => p[0] <= i) || l.spots[0]; return (s[2] + s[3] * Math.min(1, (i - s[0] + 0.5) / s[1]) - left) * scale; };
      for (const s of found) {
        let a = -1, b = -1;
        for (let i = l.from; i < l.to; i++) if (x(i) >= s.bbox.x0 - 2 && x(i) <= s.bbox.x1 + 2 && raw[i].trim()) { if (a < 0) a = i; b = i + 1; }
        if (a >= 0 && !(words.length && a < words.at(-1).to)) words.push({ from: a, to: b, text: s.text }); else if (words.length) words.at(-1).text += ` ${s.text}`;
      }
    } else {
      // The PDF's own words in typed order, laid over the raw line
      let line = '';
      const back = [];
      let i = l.from;
      for (const s of own) { while (i < s.from) { back.push(i); line += raw[i++]; } for (const ch of s.text) { back.push(s.from); line += ch; } i = s.to; }
      while (i < l.to) { back.push(i); line += raw[i++]; }
      const { text, map } = join(line, found.map((s) => s.text).join(' '));
      let k0 = 0;
      for (const m of text.matchAll(/\S+/g)) {
        while (k0 < line.length - 1 && map[k0 + 1] <= m.index) k0++;
        let k1 = k0;
        while (k1 < line.length && map[k1] < m.index + m[0].length) k1++;
        const from = Math.max(back[k0], words.at(-1)?.to ?? l.from), to = Math.max(from + 1, k1 < line.length ? back[k1] : l.to);
        if (from >= l.to) { if (words.length) words.at(-1).text += ` ${m[0]}`; continue; }
        words.push({ from, to: Math.min(to, l.to), text: (from > l.from && !/\s/.test(raw[from - 1]) ? ' ' : '') + m[0].normalize('NFC') });
        k0 = k1;
      }
    }
    out.set(lines.indexOf(l), words);
  });
  return lines.flatMap((l, i) => out.get(i) || fix.words.filter((s) => s.from >= l.from && s.to <= l.to));
}

/** One page at a time: phones have little memory. */
export const readWords = (...args) => (last = last.catch(() => {}).then(() => read(...args)));

/** Evens out shadows and yellowed paper: every part of the page is compared with the paper around it. */
function flatten(canvas) {
  const c = canvas.getContext('2d', { willReadFrequently: true }), { width: w, height: h } = canvas, img = c.getImageData(0, 0, w, h), d = img.data;
  const T = Math.max(24, Math.round(w / 48)), nx = Math.ceil(w / T), ny = Math.ceil(h / T), paper = new Float32Array(nx * ny);
  const grey = new Uint8Array(w * h);
  for (let i = 0, k = 0; i < grey.length; i++, k += 4) grey[i] = (d[k] * 77 + d[k + 1] * 150 + d[k + 2] * 29) >> 8;
  for (let ty = 0; ty < ny; ty++) for (let tx = 0; tx < nx; tx++) {
    const count = new Uint32Array(256);
    let n = 0;
    for (let y = ty * T; y < Math.min(h, (ty + 1) * T); y += 2) for (let x = tx * T; x < Math.min(w, (tx + 1) * T); x += 2) { count[grey[y * w + x]]++; n++; }
    let v = 255;
    for (let left = n * 0.15; v > 0 && (left -= count[v]) > 0;) v--;
    paper[ty * nx + tx] = v;
  }
  const least = Math.max(...paper) * 0.4; // a dark picture stays dark
  const at_ = (x, y) => Math.max(least, paper[Math.min(ny - 1, Math.max(0, y)) * nx + Math.min(nx - 1, Math.max(0, x))]);
  for (let y = 0; y < h; y++) {
    const fy = (y + 0.5) / T - 0.5, y0 = Math.floor(fy), v = fy - y0;
    for (let tx = -1; tx < nx; tx++) {
      const a = at_(tx, y0) * (1 - v) + at_(tx, y0 + 1) * v, b = at_(tx + 1, y0) * (1 - v) + at_(tx + 1, y0 + 1) * v;
      const from = Math.max(0, Math.ceil((tx + 0.5) * T - 0.5)), to = Math.min(w, Math.ceil((tx + 1.5) * T - 0.5));
      for (let x = from; x < to; x++) {
        const k = (y * w + x) * 4;
        d[k] = d[k + 1] = d[k + 2] = Math.min(255, grey[y * w + x] * 250 / (a + (b - a) * ((x + 0.5) / T - 0.5 - tx)));
      }
    }
  }
  c.putImageData(img, 0, 0);
}

async function readAll(page, wanted) {
  if (!wanted()) return null;
  const base = page.getViewport({ scale: 1 }), viewport = page.getViewport({ scale: Math.min(2600 / base.width, Math.sqrt(6e6 / (base.width * base.height))) });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
  await page.render({ canvas, background: '#fff', viewport }).promise;
  flatten(canvas);
  const lines = (data) => (data.blocks || []).flatMap((b) => b.paragraphs).flatMap((p) => p.lines)
    .map((l) => ({ base: l.baseline, words: l.words.map((w) => ({ text: w.text, sure: w.confidence, ...w.bbox })) }));
  const eng = await recognize(canvas, 'eng', 3);
  let found = lines(eng);
  const all = found.flatMap((l) => l.words);
  if (all.length && all.reduce((n, w) => n + w.sure * w.text.length, 0) / all.reduce((n, w) => n + w.text.length, 0) < 78) { // English pages reach about 92, Hindi ones 30
    if (!wanted()) return null;
    found = fuse(found, lines(await recognize(canvas, 'hin', 3)));
  }
  const out = toItems(found, canvas.width, canvas.height);
  canvas.width = 0; // phones free the memory at once
  return out;
}
/** All words of a scanned page, see scan.js, or null if no longer wanted() when its turn comes. */
export const readPage = (page, wanted = () => true) => (last = last.catch(() => {}).then(() => readAll(page, wanted)));
