// Highlights on a rendered page: turning a selection into text offsets and back,
// and drawing. Pages are never modified; colour is painted on a layer above the text.
// Offsets count characters in the page's textContent, so they survive any font or screen size.

export const COLORS = { yellow: '#ffd84d', green: '#8fdc8a', blue: '#8cc8ff', pink: '#ff9fc4', purple: '#c3a6ff' };
export const colorOf = (m) => COLORS[m.color] || COLORS.yellow;

const flat = (s) => s.replace(/\s/g, ' ');

export function textNodes(el) {
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), out = [];
  for (let n = w.nextNode(), at = 0; n; n = w.nextNode()) { out.push({ node: n, at }); at += n.length; }
  return out;
}

/** The user's selection inside `root`, which may be a shadow root. */
export function currentRange(root) {
  const doc = document.getSelection();
  let r = null;
  if (root === document) r = doc.rangeCount ? doc.getRangeAt(0) : null;
  else if (root.getSelection) { const s = root.getSelection(); r = s?.rangeCount ? s.getRangeAt(0) : null; }
  else if (doc.getComposedRanges) {
    let s;
    try { [s] = doc.getComposedRanges({ shadowRoots: [root] }); } catch { [s] = doc.getComposedRanges(root); }
    if (s) { r = document.createRange(); r.setStart(s.startContainer, s.startOffset); r.setEnd(s.endContainer, s.endOffset); }
  } else r = doc.rangeCount ? doc.getRangeAt(0) : null;
  return r && !r.collapsed ? r : null;
}

const LETTER = /[\p{L}\p{M}\p{N}]/u;
/** Grow to whole words, without crossing into the next paragraph or PDF line (textContent has no gap there). */
function wholeWords(text, all, start, end) {
  const nodes = textNodes(text);
  const first = nodes.find((x) => x.at + x.node.length > start), last = nodes.find((x) => x.at + x.node.length >= end);
  if (LETTER.test(all[start])) while (start > first.at && LETTER.test(all[start - 1])) start--;
  if (LETTER.test(all[end - 1])) while (end < last.at + last.node.length && LETTER.test(all[end])) end++;
  return { start, end };
}

/** Range -> {start, end} in `text`, or null when it holds no text of this page. */
export function toOffsets(range, text) {
  if (!range.intersectsNode(text)) return null;
  const count = (node, offset, fallback) => {
    if (!text.contains(node)) return fallback;
    const r = document.createRange();
    r.setStart(text, 0);
    r.setEnd(node, offset);
    return r.toString().length;
  };
  const all = text.textContent;
  let start = count(range.startContainer, range.startOffset, 0);
  let end = count(range.endContainer, range.endOffset, all.length);
  while (start < end && /\s/.test(all[start])) start++;
  while (end > start && /\s/.test(all[end - 1])) end--;
  return end > start ? wholeWords(text, all, start, end) : null;
}

/** Where a saved highlight is now. Falls back to searching for its words if the text has shifted. */
export function locate(full, m) {
  if (m.start == null) return null;
  if (full.slice(m.start, m.end) === m.text) return m;
  const hay = flat(full), needle = flat(m.text);
  let best = -1;
  for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + 1)) {
    if (best < 0 || Math.abs(i - m.start) < Math.abs(best - m.start)) best = i;
  }
  return best < 0 ? null : { start: best, end: best + needle.length };
}

const BLOCK = 'p,li,h1,h2,h3,h4,h5,h6,div,td,th,pre,blockquote,dt,dd,figcaption,summary';
/** The highlighted words as a person would copy them, with breaks between paragraphs or PDF lines. */
export function readable(text, { start, end }, isPdf) {
  let out = '', last = null;
  for (const { node, at } of textNodes(text)) {
    if (at + node.length <= start || at >= end) continue;
    const part = node.data.slice(Math.max(0, start - at), end - at);
    const block = isPdf ? node.parentElement : node.parentElement.closest(BLOCK);
    if (last && block !== last) {
      if (!isPdf) { if (part.trim()) out = `${out.trimEnd()}\n`; }
      else if (block.previousElementSibling?.localName === 'br') out = /[a-z]-$/.test(out) ? out.slice(0, -1) : `${out} `;
    }
    if (isPdf || part.trim()) last = block;
    out += flat(part);
  }
  return out.replace(/ +/g, ' ').replace(/ ?\n ?/g, '\n').trim();
}

/** Places of a highlight on a scanned page, one rectangle per line. boxes: see describeScan(). part: only these characters of it. */
export function boxRects(boxes, W, H, [from, to] = [0, Infinity]) {
  const out = [];
  for (const [at, n, x, y, w, h] of boxes) {
    const a = Math.max(from, at), b = Math.min(to, at + n);
    if (b <= a) continue;
    const r = { x: (x + w * (a - at) / n) * W, y: y * H, w: w * (b - a) / n * W, h: h * H }, prev = out.at(-1);
    if (prev && r.x > prev.x && Math.abs(prev.y + prev.h / 2 - r.y - r.h / 2) < Math.max(prev.h, r.h) / 2) {
      const bottom = Math.max(prev.y + prev.h, r.y + r.h);
      prev.w = r.x + r.w - prev.x; prev.y = Math.min(prev.y, r.y); prev.h = bottom - prev.y;
    } else out.push(r);
  }
  return out;
}

/** One rectangle per line of text, relative to `wrap`. */
export function lineRects(text, { start, end }, box) {
  const out = [];
  for (const { node, at } of textNodes(text)) {
    if (at + node.length <= start || at >= end) continue;
    const r = document.createRange();
    r.setStart(node, Math.max(0, start - at));
    r.setEnd(node, Math.min(node.length, end - at));
    if (!r.toString().trim()) continue;
    for (const c of r.getClientRects()) {
      if (c.width < 1) continue;
      const x = c.left - box.left, y = c.top - box.top, prev = out[out.length - 1];
      const same = prev && Math.abs((prev.y + prev.h / 2) - (y + c.height / 2)) < Math.max(prev.h, c.height) / 2
        && x - (prev.x + prev.w) < c.height && x + c.width > prev.x;
      if (same) {
        const right = Math.max(prev.x + prev.w, x + c.width), bottom = Math.max(prev.y + prev.h, y + c.height);
        prev.x = Math.min(prev.x, x); prev.y = Math.min(prev.y, y); prev.w = right - prev.x; prev.h = bottom - prev.y;
      } else out.push({ x, y, w: c.width, h: c.height });
    }
  }
  return out;
}

/**
 * Paints highlights over `wrap` (position: relative), whose words are in `text`.
 * marks(): highlights of this page. hiding(): cover them until tapped, for self-testing.
 */
export function createLayer({ wrap, text, marks, hiding, dark, onPick }) {
  // Ink blends with the page so words stay crisp; covers, dots and rings sit above it unblended.
  const [ink, top] = ['ink', 'top'].map((c, i) => {
    const d = document.createElement('div');
    d.className = `marks ${c}`;
    d.style.cssText = `position:absolute;inset:0;pointer-events:none;z-index:${2 + i};`;
    wrap.append(d);
    return d;
  });
  const shown = new Set();
  let hits = [], flash = null;

  const rectsOf = (m, full, box) => {
    if (m.box) { const [x, y, w, h] = m.box; return [{ x: x * box.width, y: y * box.height, w: w * box.width, h: h * box.height }]; }
    if (m.boxes) return boxRects(m.boxes, box.width, box.height);
    const at = locate(full, m);
    return at ? lineRects(text, at, box) : [];
  };
  const paint = (layer, r, css) => {
    const d = document.createElement('div');
    d.style.cssText = `position:absolute;left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px;${css}`;
    layer.append(d);
    return d;
  };

  function draw() {
    const box = wrap.getBoundingClientRect(), full = text.textContent, isDark = dark();
    ink.replaceChildren(); top.replaceChildren();
    ink.style.mixBlendMode = isDark ? 'normal' : 'multiply';
    hits = [];
    for (const m of marks()) {
      const rects = rectsOf(m, full, box), color = colorOf(m), cover = hiding() && !shown.has(m.id);
      hits.push({ m, rects });
      for (const r of rects) {
        const p = m.box ? r : { x: r.x - 2, y: r.y, w: r.w + 4, h: r.h };
        const el = cover ? paint(top, p, `background:${color};border-radius:5px;box-shadow:inset 0 0 0 1px #0002;`)
          : m.box ? paint(ink, p, `border:2px solid ${color};border-radius:6px;background:${color}22;`)
            : m.style === 'line' ? paint(ink, p, `border-bottom:2.5px solid ${color};border-radius:2px;`)
              : paint(ink, p, `background:${color}${isDark ? '55' : '99'};border-radius:4px;`);
        el.dataset.mark = m.id;
      }
      const end = rects[rects.length - 1];
      if (m.note && end) paint(top, { x: end.x + end.w - 1, y: end.y - 4, w: 9, h: 9 }, `background:${color};border:1.5px solid ${isDark ? '#222' : '#fff'};border-radius:50%;box-shadow:0 0 0 1px #0003;`);
    }
    if (flash) for (const r of rectsOf(flash, full, box)) paint(top, { x: r.x - 3, y: r.y - 2, w: r.w + 6, h: r.h + 4 }, 'border-radius:6px;box-shadow:0 0 0 2.5px #2563eb;');
  }

  const at = (e) => {
    const box = wrap.getBoundingClientRect(), x = e.clientX - box.left, y = e.clientY - box.top;
    const size = (hit) => hit.rects.reduce((s, r) => s + r.w * r.h, 0);
    return hits.filter((hit) => hit.rects.some((r) => x >= r.x - 2 && x <= r.x + r.w + 2 && y >= r.y - 2 && y <= r.y + r.h + 2))
      .sort((a, b) => size(a) - size(b))[0]; // the smallest one when they overlap
  };
  wrap.addEventListener('click', (e) => {
    const hit = at(e);
    if (!hit || e.target.closest?.('a')) return;
    if (hiding() && !shown.has(hit.m.id)) { shown.add(hit.m.id); draw(); return; }
    e.stopPropagation();
    onPick(hit.m, () => anchorRect(hit.m));
  });

  function anchorRect(m) {
    const box = wrap.getBoundingClientRect(), rects = rectsOf(m, text.textContent, box);
    if (!rects.length) return box;
    const x = Math.min(...rects.map((r) => r.x)), y = Math.min(...rects.map((r) => r.y));
    return new DOMRect(box.left + x, box.top + y, Math.max(...rects.map((r) => r.x + r.w)) - x, Math.max(...rects.map((r) => r.y + r.h)) - y);
  }

  const watch = new ResizeObserver(draw); // fonts and pictures arrive late and move the text
  watch.observe(wrap);
  document.fonts?.ready.then(draw);
  return {
    draw,
    reset() { shown.clear(); draw(); },
    /** Ring a place and scroll it into view. */
    flash(m) {
      flash = m; draw();
      const r = anchorRect(m);
      setTimeout(() => { flash = null; draw(); }, 1800);
      return r;
    },
    destroy() { watch.disconnect(); },
  };
}

/** Drag a box over a page, for scans and figures that have no text. */
export function areaPicker(wrap, onDone) {
  const pad = document.createElement('div');
  pad.className = 'areapad';
  const sel = document.createElement('div');
  pad.append(sel);
  wrap.append(pad);
  let from = null, box;
  const where = (e) => {
    const b = pad.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), Math.min(1, Math.max(0, (e.clientY - b.top) / b.height))];
  };
  pad.addEventListener('pointerdown', (e) => { from = where(e); box = null; pad.setPointerCapture(e.pointerId); });
  pad.addEventListener('pointermove', (e) => {
    if (!from) return;
    const to = where(e);
    box = [Math.min(from[0], to[0]), Math.min(from[1], to[1]), Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1])];
    sel.style.cssText = `left:${box[0] * 100}%;top:${box[1] * 100}%;width:${box[2] * 100}%;height:${box[3] * 100}%;`;
  });
  const end = () => { const ok = box && box[2] > 0.02 && box[3] > 0.008; from = null; if (ok) { pad.remove(); onDone(box); } else sel.style.cssText = ''; };
  pad.addEventListener('pointerup', end);
  pad.addEventListener('pointercancel', () => { from = null; sel.style.cssText = ''; });
  return () => pad.remove();
}

/** Cut a boxed area out of the rendered page as a small JPEG. */
export function crop(canvas, [x, y, w, h]) {
  const sw = Math.max(1, w * canvas.width), sh = Math.max(1, h * canvas.height);
  const k = Math.min(1, 800 / sw, 1100 / sh), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(sw * k)); c.height = Math.max(1, Math.round(sh * k));
  c.getContext('2d').drawImage(canvas, x * canvas.width, y * canvas.height, sw, sh, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.75);
}
