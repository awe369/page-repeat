// What the flashcard of a highlight asks. Pure functions, see test/flashcards.test.js.
import { isDue } from './scheduler.js';

const SHORT = 6; // a highlight of up to this many words is hidden whole
const MOST = 4;  // blanks on one card

// Long words that say little, so they are never chosen as a blank
const COMMON = new Set(`about above after again against all also although among and another any are because been before being below between both but called can cannot
could did does doing down during each either every few for from further had has have having hence her here him his how however into its itself just known like many may
might more most much must near neither nor not now off once one only onto other our out over own same shall she should since some such than that the their them then there
therefore these they this those through thus too towards two under until upon used using very was were what when where whether which while who whom whose why will with
within without would yet you your
और अपना अपनी अपने अन्य इन्हें इन्होंने इसका इसकी इसके इसमें इसलिए उनका उनकी उनके उन्हें उन्होंने उसका उसकी उसके उसमें एवं करता करती करते करना करने कहा किया किसी कुछ क्योंकि
गई गए गया जब जबकि जहाँ जाता जाती जाते जाना जाने जिन्होंने जिस जिसका जिसकी जिसके जिसमें जिसे जैसे तक तथा तरह दिया दिये दोनों द्वारा नहीं पहले प्रत्येक बहुत बाद बीच यदि यहाँ रहा रही रहे
लिए लिया लेकिन वहाँ वाला वाली वाले सकता सकती सकते सभी साथ हुआ हुई हुए होता होती होते होना होने`.split(/\s+/));

const LETTERS = /[\p{L}\p{N}]/u;
/** Punctuation before, the word itself, punctuation after. */
const split = (w) => /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{M}\p{N}]*)$/su.exec(w).slice(1);
export const words = (quote) => quote.match(/\S+/g) || [];

/** Whether a highlight is a flashcard. A picture needs a note: that is what there is to recall. */
export const isCard = (m) => !m.skip && !!(m.quote || (m.img && m.note));
/** Whether it is shown as a picture of its PDF page: when the user wants that, or when its text came out unreadable. */
export const onPage = (m) => (m.look ? m.look === 'page' : !!m.scan);

/** Indexes of the words to hide in a long highlight: numbers and dates first, then names, then the longest words. */
function choose(list, names) {
  const core = list.map((w) => split(w)[1]);
  const fresh = (i) => i === 0 || /[.?!:।]["'”’)]*$/.test(list[i - 1]); // starts a sentence, so a capital means nothing
  const number = (i) => /\p{N}/u.test(core[i]) && !(fresh(i) && /^\(?\p{N}{1,3}[.)]$/u.test(list[i])) && !/^\[\p{N}+\]$/u.test(list[i]); // not "1." or "[1]"
  const capital = (i) => /^\p{Lu}/u.test(core[i] || '') && core[i].length > 1 && !COMMON.has(core[i].toLowerCase());
  const title = list.filter((_, i) => capital(i)).length > list.length / 2; // a heading: capitals mean nothing there either
  const named = (i) => names && !title && capital(i) && (!fresh(i) || (i + 1 < list.length && capital(i + 1) && !fresh(i + 1)));
  // Letters of Indian scripts are fewer than they look: vowel signs are not counted
  const size = (w) => (w.match(/\p{L}/gu) || []).length * (/\p{M}/u.test(w) ? 1.6 : 1);
  const rank = list.map((_, i) => (number(i) || (i > 0 && number(i - 1) && i + 1 < list.length && number(i + 1)) ? 3 // the month in "23 June 1757"
    : named(i) ? 2 : size(core[i]) >= 4.5 && !COMMON.has(core[i].toLowerCase()) ? 1 : 0));

  const runs = [];
  list.forEach((w, i) => {
    if (!rank[i]) return;
    const last = runs.at(-1), joined = last && rank[i] > 1 && rank[i] === last.rank && last.to === i - 1 && !split(list[i - 1])[2] && !split(w)[0];
    if (joined) { last.to = i; last.size += size(core[i]); } else runs.push({ from: i, to: i, rank: rank[i], size: size(core[i]) });
  });
  const room = Math.max(1, Math.min(MOST, Math.round(list.length / 8)));
  return runs.sort((a, b) => b.rank - a.rank || b.size - a.size || a.from - b.from).slice(0, room)
    .flatMap((r) => Array.from({ length: r.to - r.from + 1 }, (_, k) => r.from + k)).sort((a, b) => a - b);
}

/** Indexes of the hidden words: the user's own choice, or ours. */
export function blanks(m) {
  const list = words(m.quote), all = list.map((_, i) => i);
  const own = (m.blanks || []).filter((i) => i < list.length);
  if (own.length) return own;
  const alone = !onPage(m) && !LETTERS.test(`${m.pre || ''}${m.post || ''}`); // nothing around it to go by
  if (list.length <= SHORT && !alone) return all;
  const picked = choose(list, !m.scan);
  if (!picked.length) return all;
  return picked.length === list.length && list.length > 1 ? picked.slice(-1) : picked;
}

/** The highlight in pieces: [{ text, hidden }]. Neighbouring hidden words make one blank; punctuation stays visible. */
export function parts(m) {
  const list = words(m.quote), hide = new Set(blanks(m)), out = [];
  if (hide.size === list.length) return [{ text: m.quote, hidden: true }];
  const add = (text, hidden) => {
    if (!text) return;
    if (out.at(-1)?.hidden === hidden) out.at(-1).text += text; else out.push({ text, hidden });
  };
  let at = 0, open = false; // open: the last word was hidden, with no punctuation after it
  list.forEach((w, i) => {
    const from = m.quote.indexOf(w, at), gap = m.quote.slice(at, from), [before, core, after] = split(w), hidden = hide.has(i) && !!core;
    add(gap, open && hidden && !before && !gap.includes('\n'));
    if (hidden) { add(before, false); add(core, true); add(after, false); } else add(w, false);
    open = hidden && !after;
    at = from + w.length;
  });
  add(m.quote.slice(at), false);
  return out;
}

/** Where the hidden words are in m.text, which has the same words but the spaces and hyphens of the page: [[from, to]]. */
export function spots(m) {
  if (m.raw) m = { ...m, quote: m.raw, blanks: undefined, scan: true }; // repaired words are not those of the page
  const at = [], out = [];
  let t = 0, q = 0;
  for (const ch of m.quote.split('')) {
    const k = /\s/.test(ch) ? -1 : m.text.indexOf(ch, t);
    at.push(k);
    if (k >= 0) t = k + 1;
  }
  for (const p of parts(m)) {
    const found = at.slice(q, q += p.text.length).filter((k) => k >= 0);
    if (p.hidden && found.length) out.push([found[0], found.at(-1) + 1]);
  }
  return out;
}

/**
 * ask 'note': the note is the question and the highlight the answer, when the note ends with "?".
 * ask 'picture': the picture first, then its note. ask 'page': the PDF page with words covered. ask 'text': the sentence with blanks.
 */
export function face(m) {
  if (m.note && /[?？]\s*$/.test(m.note)) return { ask: 'note' };
  if (!m.quote) return { ask: 'picture' };
  if (onPage(m)) return { ask: 'page' };
  const pieces = parts(m);
  const visible = LETTERS.test([m.pre, ...pieces.filter((p) => !p.hidden).map((p) => p.text), m.post].join(''));
  if (!visible && m.note) return { ask: 'note' };
  return { ask: 'text', parts: pieces, clue: visible ? '' : `Starts with “${/[\p{L}\p{N}]\p{M}*/u.exec(m.quote)?.[0] ?? '?'}”` };
}

/**
 * Today's flashcards. records: Map of mark id -> schedule, once answered. card(m): the schedule of one never answered.
 * room: how many new ones may still come today; the latest highlights get it first, so yesterday's reading does not wait behind an old pile.
 */
export function plan(marks, records, { today, room, card }) {
  const learn = [], due = [];
  let fresh = [];
  for (const m of marks) {
    const c = records.get(m.id) || card(m);
    if (!isDue(c, today)) continue;
    if (!c.reps) fresh.push([c, m.created]); else (c.learning ? learn : due).push(c);
  }
  const all = fresh.length;
  fresh = fresh.sort((a, b) => b[0].due - a[0].due || a[1] - b[1]).slice(0, Math.max(0, room)).map(([c]) => c);
  return { fresh, learn, due, waiting: all - fresh.length };
}

const turn = (c) => (c.learning ? 2 : c.reps ? 0 : 1);
/**
 * Known ones first, the longest waiting at the front; then new ones, the latest highlights at the front; then "Again".
 * Mixed within a day, as one card can give away the next. turns: id -> when last answered.
 */
export const queue = ({ fresh, learn, due }, turns = new Map()) => [...due, ...fresh, ...learn].sort((a, b) =>
  turn(a) - turn(b) || (turn(a) === 1 ? b.due - a.due : a.due - b.due) || (turns.get(a.id) || 0) - (turns.get(b.id) || 0) || (a.id < b.id ? -1 : 1));
