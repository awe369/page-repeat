// Pure scheduling logic. No DOM, no storage — see test/scheduler.test.js.

export const DEFAULT_OPTS = {
  steps: '1d 3d 7d 1mo',
  after: 'repeat', // after the last step: 'repeat' it, 'grow' by `growth`, or 'finish'
  growth: 2,
};

const UNIT = { d: 1, w: 7, mo: 30, y: 365 };
const MAX_DAYS = 36500;

/** "1d 3d 1w 1mo" -> [1, 3, 7, 30]. Throws with a readable message on bad input. */
export function parseSteps(text) {
  const parts = String(text).toLowerCase().split(/[\s,]+/).filter(Boolean);
  if (!parts.length) throw new Error('Enter at least one step, e.g. 1d 3d 7d 1mo');
  return parts.map((p) => {
    const m = /^(\d+)(d|w|mo|y)?$/.exec(p);
    if (!m) throw new Error(`"${p}" is not a step. Use d, w, mo or y — e.g. 3d, 2w, 1mo`);
    const days = Number(m[1]) * UNIT[m[2] || 'd'];
    if (days < 1 || days > MAX_DAYS) throw new Error(`"${p}" must be between 1 day and 100 years`);
    return days;
  });
}

export function fmtDays(n) {
  if (n < 30) return `${n}d`;
  if (n < 365) return `${+(n / 30).toFixed(1)}mo`;
  return `${+(n / 365).toFixed(1)}y`;
}

/** Local calendar day as an integer. The day rolls over at `rollover` o'clock. */
export function dayNumber(date = new Date(), rollover = 0) {
  const d = new Date(date);
  d.setHours(d.getHours() - rollover);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5;
}

export function newCard({ id, bookId, from, to }, opts, today) {
  const ivl = parseSteps(opts.steps)[0];
  return {
    id, bookId, from, to,
    step: 0, ivl, due: today + ivl, last: today, created: today,
    reps: 0, lapses: 0, learning: false, suspended: false, done: false,
  };
}

function toStep(card, step, opts, today) {
  const steps = parseSteps(opts.steps);
  const next = { ...card, learning: false, last: today };
  if (step < steps.length) {
    next.step = step;
    next.ivl = steps[step];
  } else {
    next.step = steps.length; // "past the last step"
    if (opts.after === 'finish') return { ...next, done: true };
    const last = steps[steps.length - 1];
    next.ivl = opts.after === 'grow'
      ? Math.min(MAX_DAYS, Math.max(card.ivl + 1, Math.round(Math.max(card.ivl, last) * opts.growth)))
      : last;
  }
  next.due = today + next.ivl;
  return next;
}

/** rating: 'again' | 'hard' | 'good' | 'easy' */
export function review(card, rating, opts, today) {
  const c = { ...card, reps: card.reps + 1 };
  if (rating === 'again') {
    return { ...c, step: -1, learning: true, due: today, last: today, lapses: c.lapses + (card.learning ? 0 : 1) };
  }
  if (rating === 'hard') {
    if (card.step < 0) return toStep(c, 0, opts, today);
    const ivl = Math.max(1, card.ivl);
    return { ...c, learning: false, last: today, ivl, due: today + ivl };
  }
  return toStep(c, card.step + (rating === 'easy' ? 2 : 1), opts, today);
}

/** Text shown above each answer button. */
export function previewLabel(card, rating, opts, today) {
  if (rating === 'again') return 'today';
  const n = review(card, rating, opts, today);
  return n.done ? 'finish' : fmtDays(n.ivl);
}

/** Re-apply changed steps to a card that is already waiting. */
export function reschedule(card, opts) {
  if (card.learning || card.done) return card;
  const steps = parseSteps(opts.steps);
  if (card.step >= steps.length && opts.after === 'grow') return card;
  const ivl = steps[Math.min(card.step, steps.length - 1)];
  return { ...card, ivl, due: card.last + ivl };
}

export const isDue = (c, today) => !c.suspended && !c.done && c.due <= today;

export function counts(cards, today) {
  let learn = 0, due = 0;
  for (const c of cards) if (isDue(c, today)) c.learning ? learn++ : due++;
  return { learn, due };
}

/** Oldest due first; pages answered "Again" come back at the end. */
export function queue(cards, today) {
  return cards.filter((c) => isDue(c, today)).sort((a, b) =>
    a.learning - b.learning || a.due - b.due || (a.bookId < b.bookId ? -1 : a.bookId > b.bookId ? 1 : a.from - b.from));
}

/** "1-4, 9" -> [[1,4],[9,9]] */
export function parseRanges(text, total) {
  const parts = String(text).split(',').map((s) => s.trim()).filter(Boolean);
  if (!parts.length) throw new Error('Enter pages, e.g. 1-4');
  return parts.map((p) => {
    const m = /^(\d+)(?:\s*[-–]\s*(\d+))?$/.exec(p);
    if (!m) throw new Error(`"${p}" is not a page range. Try 1-4`);
    const a = +m[1], b = +(m[2] ?? m[1]);
    if (a < 1 || b < a || b > total) throw new Error(`"${p}" must be within 1-${total}`);
    return [a, b];
  });
}

/** [1,2,3,9] -> [[1,3],[9,9]] */
export function toRuns(pages) {
  const out = [];
  for (const p of [...new Set(pages)].sort((a, b) => a - b)) {
    const last = out[out.length - 1];
    if (last && last[1] === p - 1) last[1] = p; else out.push([p, p]);
  }
  return out;
}

export const fmtRange = ([a, b]) => (a === b ? `${a}` : `${a}-${b}`);
