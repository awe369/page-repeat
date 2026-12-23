// Draws a highlight as a shareable picture, and covers for exported books.

export const CARD_THEMES = {
  Dusk: { bg: ['#1f1c3d', '#6a3f7a', '#e08a6d'], fg: '#fff8f0', soft: '#ffffffb8' },
  Paper: { bg: ['#fbf5e6', '#f1e6cd'], fg: '#3b2f22', soft: '#8a765c' },
  Forest: { bg: ['#0f2e2a', '#2c6e5b'], fg: '#f2fbf4', soft: '#ffffffa8' },
  Ocean: { bg: ['#0b2545', '#2a6f97', '#8fd3d1'], fg: '#ffffff', soft: '#ffffffc0' },
  Rose: { bg: ['#fde7ea', '#f7c5cf'], fg: '#5a2333', soft: '#a2596c' },
  Ink: { bg: ['#121212', '#262626'], fg: '#f5f5f5', soft: '#9b9b9b' },
};
const SERIF = 'Georgia, "Noto Serif", "Noto Serif Devanagari", "Noto Sans Devanagari", serif';
const SANS = 'system-ui, "Segoe UI", Roboto, "Noto Sans", "Noto Sans Devanagari", sans-serif';

function wrap(ctx, text, width) {
  const out = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (let word of para.split(/\s+/)) {
      while (ctx.measureText(word).width > width) { // a very long word: break it
        let k = word.length - 1;
        while (k > 1 && ctx.measureText(word.slice(0, k)).width > width) k--;
        if (line) { out.push(line); line = ''; }
        out.push(word.slice(0, k)); word = word.slice(k);
      }
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > width) { out.push(line); line = word; } else line = next;
    }
    out.push(line);
  }
  return out;
}
/** Largest size at which the text fits; shortens with an ellipsis if even the smallest does not. */
function fit(ctx, text, font, width, height, max, min, lead = 1.45) {
  for (let size = max; ; size -= 2) {
    ctx.font = font(size);
    let lines = wrap(ctx, text, width);
    if (lines.length * size * lead <= height || size <= min) {
      const room = Math.max(1, Math.floor(height / (size * lead)));
      if (lines.length > room) { lines = lines.slice(0, room); lines[room - 1] = `${lines[room - 1].replace(/\s*\S*$/, '')}…`; }
      return { size, lines, height: lines.length * size * lead, lead: size * lead };
    }
  }
}
function background(ctx, w, h, stops) {
  const g = ctx.createLinearGradient(0, 0, w * 0.6, h);
  stops.forEach((c, i) => g.addColorStop(i / Math.max(1, stops.length - 1), c));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

export function drawCard(canvas, { quote, title, page }, themeName) {
  const t = CARD_THEMES[themeName], w = 1080, h = 1350, m = 110;
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  background(ctx, w, h, t.bg);
  ctx.textBaseline = 'top';
  ctx.fillStyle = t.soft;
  ctx.font = `220px ${SERIF}`;
  ctx.fillText('“', m - 14, 90);
  const q = fit(ctx, quote, (s) => `${s}px ${SERIF}`, w - 2 * m, h - 560, 74, 30);
  ctx.fillStyle = t.fg;
  let y = 290 + Math.max(0, (h - 560 - q.height) / 2);
  for (const l of q.lines) { ctx.fillText(l, m, y); y += q.lead; }
  ctx.fillStyle = t.soft;
  ctx.fillRect(m, h - 205, 70, 4);
  const f = fit(ctx, `${title} · p. ${page}`, (s) => `600 ${s}px ${SANS}`, w - 2 * m, 84, 34, 26, 1.3);
  y = h - 175;
  for (const l of f.lines) { ctx.fillText(l, m, y); y += f.lead; }
}

export function coverImage(title, sub) {
  const c = document.createElement('canvas'), w = 1200, h = 1800;
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  background(ctx, w, h, CARD_THEMES.Dusk.bg);
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#ffffffb8';
  ctx.font = `600 44px ${SANS}`;
  ctx.fillText('PAGE REPEAT', 120, 300);
  ctx.fillRect(120, 380, 110, 6);
  ctx.fillStyle = '#fff';
  const t = fit(ctx, title, (s) => `bold ${s}px ${SERIF}`, w - 240, 800, 130, 50, 1.3);
  let y = 460;
  for (const l of t.lines) { ctx.fillText(l, 120, y); y += t.lead; }
  ctx.fillStyle = '#ffffffc0';
  ctx.font = `44px ${SANS}`;
  ctx.fillText(sub, 120, h - 260);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not draw the cover'))), 'image/jpeg', 0.88));
}
