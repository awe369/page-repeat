// Makes the text of a PDF readable where the PDF itself gives it broken, as Hindi often is. See test/hindi.test.js.
// Highlights stay anchored to the text as pdf.js gives it ("raw"); this module only says what that text really is.
// 1. /ActualText: the typed words, written by Chrome, Google Docs, LibreOffice and others. 2. Old fonts such as Kruti Dev,
// whose letters are Latin codes. 3. Vowel signs stored where they are drawn. What is still broken is read from the picture, see ocr.js.
import { convert } from '../vendor/legacy-font-converter.js';

const FONTS = [[/walkman.*chanakya.*905/i, 'walkman-chanakya-905'], [/kruti/i, 'krutidev'], [/dev-?\s*lys/i, 'devlys'], [/^(?!.*(walkman|ht)).*chanakya/i, 'chanakya']];
const OTHER = /walkman|chanakya|shusha|akruti|shree-?(dev|lipi)|dvb?w?-?tt|aps-|kundli|naidunia/i; // old Hindi fonts without a table
const DEVA = /[\u0900-\u097f]/;
const C = '[\\u0915-\\u0939\\u0958-\\u095f]\\u093c?', CLUSTER = `${C}(?:्${C})*`, SIGNS = '[\\u093e-\\u094c\\u0900-\\u0903]';
const tidy = (s) => s.normalize('NFC').replace(/\u00ad/g, '').replace(/आॅ/g, 'ऑ').replace(/ाॅ/g, 'ॉ');

/** Not a possible Hindi word: a sign without its letter, signs that exclude each other, or no letter at all. */
const WRONG = new RegExp(`(^|[^\\p{L}\\p{M}\u200c\u200d])\\p{M}|[ािीुूृेैोौ]{2}|्[ािीुूृेैोौंँ]|[\\0-\\x08\\x0e-\\x1f\\ufffd\\ue000-\\uf8ff]|[\u0900-\u097f][\u00a1-\u024f]|[\u00a1-\u024f][\u0900-\u097f]`, 'u');
export const wrong = (word) => WRONG.test(word);

// Codes of the NCERT font that the table lacks or has wrong, checked against the pages of NCERT books. A letter here is what it draws:
// "f" the sign of i, "Z" the r on top, "a" the dot, "Q" the tail that makes ka out of va, and pha out of pa.
const HALF = `["'.?CDEFHILOPRTUXY[{}¶¸ºè÷]`, NEXT = `((?:${HALF}(?!k))*(?:${HALF}k|[^\\s\\x00-\\x1f])\\+?z?)`;
const NCERT = [[/”k/g, 't+'], [/”/g, 'T+'], [/Ü(?=k)/g, "'"], [/([aAZ¡])`/g, '`$1'], [/±/g, 'Za'], [/èk/g, '/'],
  [new RegExp(`¯${NEXT}`, 'g'), 'f$1a'], [new RegExp(`£${NEXT}`, 'g'), 'f$1Z'], [new RegExp(`²${NEXT}`, 'g'), 'f$1Za'],
  [/ç\+Q/g, 'I+kzQ'], [/ç/g, 'iz'], [/Ñ/g, '—'], [/Ï/g, 'lz'], [/jQ/g, '#'], [/êð/g, 'ê'], [/([[T])\+k/g, '$1k+'], [/X\+k/g, 'x+'], [/Ô/g, 'î'], [/Â/g, 'Uu'], [/Å/g, 'ऊ'],
  [/(?:o|Ok)([zZqwsSa`¡W~]*)Q/g, 'd$1'], [/(?:O\+k|o\+)([zZqwsSa`¡W~]*)Q/g, 'd+$1'], [/(?:I\+k|i\+)([zZqwsSa`¡W~]*)Q/g, 'फ़$1'], [/i([zZqwsSa`¡W~]+)Q/g, 'फ$1'], [/iQ/g, 'फ'],
  [/_/g, ';;']];
const old = (font, s) => {
  const id = FONTS.find(([re]) => re.test(font))?.[1];
  if (!id) return null;
  // Symbol fonts put their codes at U+F000
  s = s.replace(/[\uf020-\uf0ff]/g, (c) => new TextDecoder('windows-1252').decode(Uint8Array.of(c.charCodeAt(0) & 255)));
  if (id !== FONTS[0][1]) return tidy(convert(s, { from: id, to: 'unicode' }));
  for (const [re, to] of NCERT) s = s.replace(re, to);
  return tidy(convert(s, { from: id, to: 'unicode' })).replace(/यय$|यय(?=\s)/g, ';').replace(/μ/g, '–').replace(/‘‘/g, '“').replace(/’’/g, '”')
    .replace(/(^|\s)ः|(?<=[\u093e-\u094c])ः(?!\p{L})/gu, '$1:').replace(/ं([\u093e-\u094c]+)/g, '$1ं')
    .replace(/([\u0900-\u0903\u093e-\u094c])\1+/g, '$1').replace(/ाे/g, 'ो').replace(/ाै/g, 'ौ'); // signs set twice, or in two parts
};

/** Signs from the place where they are drawn to the place where they are typed. */
export const typed = (word) => word.replace(new RegExp(`ि(${CLUSTER})`, 'gu'), '$1ि')
  .replace(new RegExp(`(${CLUSTER}${SIGNS}*)र्(?!${C})`, 'gu'), 'र्$1').replace(/([ंँ])([ािीुूृेैोौ]+)/gu, '$2$1');

/**
 * items: getTextContent({ includeMarkedContent: true }). fontOf(fontName): the font's real name.
 * Returns null when there is nothing to repair, else { words: [{ from, to, text, line }], broken, picture }: from and to count
 * raw characters. broken: letters are missing and must be read from the picture. picture: nothing of the raw text can be used.
 */
export function repair(items, fontOf = () => '') {
  const raw = items.map((x) => x.str ?? '').join('');
  const names = new Set(items.filter((x) => x.str?.trim()).map((x) => fontOf(x.fontName) || ''));
  const unknown = [...names].some((f) => OTHER.test(f) && old(f, '') == null), known = [...names].some((f) => old(f, '') != null);
  if (!known && !unknown && !DEVA.test(raw) && !items.some((x) => DEVA.test(x.actualText))) return null;

  const words = [];
  let word = null, span = null, depth = 0, at = 0, line = 0, exact = false;
  const end = () => { if (word) words.push(word); word = null; };
  const add = (n, text, font) => {
    word ??= { from: at, to: at, line, bits: [] };
    const last = word.bits.at(-1);
    if (last && last.font === font && font != null) last.text += text; else word.bits.push({ text, font });
    word.to = at + n;
  };
  items.forEach((it, i) => {
    if (it.str == null) {
      if (/^begin/.test(it.type)) {
        if (span) { depth++; return; }
        if (it.actualText == null) return;
        let size = 0, open = 1; // a long passage cannot be matched letter by letter
        for (let k = i + 1; k < items.length && open; k++) { size += items[k].str?.length ?? 0; open += /^begin/.test(items[k].type) ? 1 : items[k].type === 'endMarkedContent' ? -1 : 0; }
        if (size <= 24) { span = { text: tidy(it.actualText), done: false }; depth = 0; }
      } else if (span) {
        if (depth) { depth--; return; }
        if (!span.done && span.text.trim()) add(0, span.text, null);
        span = null;
      }
      return;
    }
    const font = fontOf(it.fontName) || '';
    if (span && (span.done || it.str.trim())) { // the space between two words comes first, on its own
      if (!span.done) { exact ||= DEVA.test(span.text); add(it.str.length, span.text, null); span.done = true; } else if (word) word.to = at + it.str.length;
      at += it.str.length;
      return;
    }
    for (const ch of it.str) { if (/\s/.test(ch)) end(); else add(ch.length, ch, font); at += ch.length; }
    if (it.hasEOL) { end(); line++; }
  });
  end();

  const isOld = (w) => w.bits.some((b) => b.font && OTHER.test(b.font));
  for (const w of words) w.text = w.bits.map((b) => (b.font != null && old(b.font, b.text)) || b.text).join('');
  if (!exact && words.some((w) => new RegExp('(^|[^\\u0915-\\u0939\\u0958-\\u095f\\u093c])\\u093f', 'u').test(w.text) && !w.bits.some((b) => b.font && old(b.font, '') != null))) {
    for (const w of words) if (DEVA.test(w.text)) w.text = typed(w.text);
  }
  const hindi = words.filter((w) => DEVA.test(w.text)), bad = hindi.filter((w) => wrong(w.text)).length;
  const picture = unknown || (known && bad > hindi.length * 0.08); // or a font that only shares the name
  const out = words.map((w) => ({ from: w.from, to: w.to, line: w.line, text: w.text, lost: picture && (isOld(w) || known) }));
  return { words: out, broken: picture || (!exact && !known && bad > 0), picture };
}

/** The same items with the repaired words. A word that runs over several items goes to the first. */
export function mended(items, words) {
  const plain = items.filter((x) => x.str != null);
  let at = 0, i = 0, rest = null;
  return plain.map((it) => {
    const to = at + it.str.length;
    let str = '';
    for (let k = at; k < to;) {
      if (rest && k < rest.to) { k = Math.min(rest.to, to); continue; }
      while (i < words.length && words[i].to <= k && words[i].from < k) i++;
      if (words[i]?.from === k) { str += words[i].text; rest = words[i++]; if (rest.to === k) rest = null; continue; }
      const next = Math.min(to, words[i]?.from ?? to);
      str += it.str.slice(k - at, next - at).replace(/\S+/g, ''); k = next;
    }
    at = to;
    return { ...it, str };
  });
}

const EDGE = /[\p{P}\p{S}]/u;
/** raw { start, end } -> the same place in the mended text. Whole words, unless a word was right from the start. */
export function place(raw, words, { start, end }) {
  let from = null, to = null, shift = 0, at = 0;
  for (const w of words) {
    shift += (w.from - at); at = w.to; // the space before the word is kept as it is
    const here = shift; shift += w.text.length;
    if (w.to <= start || w.from >= end) continue;
    const same = raw.slice(w.from, w.to) === w.text;
    let a = here + (w.text[0] === ' '), b = shift; // see ocr.js: a word that the raw text has no space before
    if (same) { a += Math.max(0, start - w.from); b -= Math.max(0, w.to - end); }
    else {
      if (start > w.from) while (a < b && EDGE.test(w.text[a - here])) a++;
      if (end < w.to) while (b > a && EDGE.test(w.text[b - here - 1])) b--;
    }
    from ??= a; to = b;
  }
  return from == null ? null : { start: from, end: to };
}

/** A stretch of the mended text as a person would copy it. */
export function passage(items, { start, end }) {
  let out = '', at = 0;
  for (const it of items) {
    out += it.str.slice(Math.max(0, start - at), Math.max(0, end - at));
    at += it.str.length;
    if (it.hasEOL && at > start && at < end) out = /[a-z]-$/.test(out) ? out.slice(0, -1) : `${out} `;
  }
  return out.replace(/\s+/g, ' ').trim();
}

const isGap = (ch) => /[\s\0-\x1f\ufffd\ue000-\uf8ff]/u.test(ch) || /[\u00a1-\u024f]/.test(ch);
/**
 * Joins what the PDF knows with what was read from the picture. Letters and numbers that the PDF gives are right; the reading
 * may only fill places where a letter is missing, which the PDF shows as a space or an odd sign. Returns { text, map }: map[i] is where raw character i went.
 */
export function join(raw, read) {
  const R = [...raw], O = [...read.replace(/\s+/g, ' ').trim()], n = R.length, m = O.length;
  const gap = R.map(isGap), near = Array.from({ length: n + 1 }, (_, i) => { for (let k = i - 4; k < i + 4; k++) if (gap[k]) return true; return false; });
  const cost = Array.from({ length: n + 1 }, () => new Float64Array(m + 1).fill(Infinity)), how = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1));
  cost[0][0] = 0;
  const go = (i, j, c, k) => { if (c < cost[i][j]) { cost[i][j] = c; how[i][j] = k; } };
  for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
    const c = cost[i][j];
    if (c === Infinity) continue;
    if (i < n && j < m) go(i + 1, j + 1, c + (R[i] === O[j] ? 0 : gap[i] ? (O[j] === ' ' ? 0 : 0.3) : 1.6), 1);
    if (i < n) go(i + 1, j, c + (gap[i] ? 0.25 : 1), 2);
    if (j < m) go(i, j + 1, c + (O[j] === ' ' ? 0.4 : near[i] ? 0.35 : 1), 3);
  }
  const steps = [];
  for (let i = n, j = m; i || j;) { const k = how[i][j]; steps.push([k, i, j]); if (k !== 3) i--; if (k !== 2) j--; }
  let text = '';
  const map = new Array(n + 1);
  const mark = (ch) => /[\u0900-\u0963\u200c\u200d ]/.test(ch); // the reading may add Hindi letters, never numbers
  steps.reverse();
  const missing = new Set(steps.filter(([k, i, j]) => k !== 3 && gap[i - 1] && !(k === 1 && O[j - 1] === ' ')).map(([, i]) => i));
  /** Letters that only the reading has. A lone dot or sign is more often a speck unless a letter is known to be missing there. */
  const believe = (s) => {
    const [, i] = steps[s];
    if (!near[i] || /[A-Za-z0-9]/.test((R[i - 1] || '') + (R[i] || ''))) return false;
    if (gap[i] || gap[i - 1] || i === n) return true; // the sign may be what the space hides
    for (let k = i - 4; k <= i + 4; k++) if (missing.has(k)) return true;
    let a = s, b = s;
    while (steps[a - 1]?.[0] === 3) a--;
    while (steps[b + 1]?.[0] === 3) b++;
    return /[\u0915-\u0939\u093f\u094d]/.test(steps.slice(a, b + 1).map((x) => O[x[2] - 1]).join(''));
  };
  steps.forEach(([k, i, j], s) => {
    if (k !== 3) map[i - 1] = text.length;
    if (k === 1) { const r = R[i - 1], o = O[j - 1]; text += !gap[i - 1] ? r : mark(o) || /[\p{L}\p{P}]/u.test(o) ? o : ''; }
    if (k === 2 && !gap[i - 1]) text += R[i - 1];
    if (k === 3 && mark(O[j - 1]) && (O[j - 1] === ' ' || believe(s))) text += O[j - 1];
  });
  map[n] = text.length;
  return { text, map };
}
