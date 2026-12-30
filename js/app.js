import * as db from './db.js';
import * as S from './scheduler.js';
import { importFile, openPdf, getPdfjs, loadZip, ACCEPT } from './importers.js';
import { SHARED_SETTINGS, SYNCED } from './merge.js';
import * as remote from './sync.js';
import * as hl from './highlights.js';
import * as F from './flashcards.js';
import { cardFace, closePdfs } from './flashview.js';
import { around, contextsOf, htmlPieces } from './context.js';
import { describe, describeRead, pageText, plainText } from './pdftext.js';
import { locate } from './marks.js';
import { FEW, describeScan, fill, isPicture, letters, textOf } from './scan.js';
import { cleanPage } from './pages.js';

import { h, uid, plural, toast, fail, safe, dialog, confirmBox, download, iconButton } from './ui.js';

const $app = document.getElementById('app');

// ---------- state ----------
const DEFAULTS = { key: 'settings', ...S.DEFAULT_OPTS, rollover: 4, theme: 'auto', font: 100, zoom: 100, pageChars: 1500, invertPdf: true,
  readFont: 'book', spacing: 0, markColor: 'yellow', markStyle: 'fill', hideMarks: false, flash: true, newCards: 20 };
let decks = [], books = [], cards = [], marks = [], settings = { ...DEFAULTS };
let flash = new Map(); // highlight id -> schedule of its flashcard, from the first answer on
let contexts = {};     // highlight id -> { pre, post, scan? } for highlights made before v 2
let undo = null;       // the last answer: { kind: 'cards' or 'flash', id, before, logId }

async function load() {
  const [k, b, c, m, f, s, x] = await Promise.all([...['decks', 'books', 'cards', 'marks', 'flash'].map(db.all), db.get('kv', 'settings'), db.get('kv', 'contexts')]);
  const by = (key) => (x, y) => x[key].localeCompare(y[key], undefined, { numeric: true });
  decks = k.sort(by('name'));
  books = b.sort(by('title'));
  cards = c;
  marks = m;
  flash = new Map(f.map((r) => [r.id, r]));
  contexts = x?.of || {};
  settings = { ...DEFAULTS, ...s };
  applyTheme();
}
const today = () => S.dayNumber(new Date(), settings.rollover);
const deckById = (id) => decks.find((d) => d.id === id);
const deckOf = (book) => (book?.deckId ? deckById(book.deckId) : undefined);
const booksIn = (deck) => books.filter((b) => b.deckId === deck.id);
// The file's own steps win, then its deck's, then the general ones.
const optsOf = (book) => book?.opts || deckOf(book)?.opts || settings;
const homeOf = (book) => (deckOf(book) ? `#/deck/${book.deckId}` : '#/');
const cardsOf = (id) => cards.filter((c) => c.bookId === id);
const bookOf = (id) => books.find((b) => b.id === id);
const dateText = (day, o = { day: 'numeric', month: 'short', year: 'numeric' }) =>
  new Date(day * 864e5).toLocaleDateString(undefined, { ...o, timeZone: 'UTC' });
const whenText = (day) => { const n = day - today(); return n < 0 ? `${plural(-n, 'day')} late` : n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : dateText(day); };

const darkQuery = matchMedia('(prefers-color-scheme: dark)');
const isDark = () => settings.theme === 'dark' || settings.theme === 'black' || (settings.theme === 'auto' && darkQuery.matches);
function applyTheme() {
  document.documentElement.dataset.theme = ['sepia', 'black'].includes(settings.theme) ? settings.theme : isDark() ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
}
darkQuery.addEventListener('change', applyTheme);
async function saveSettings(patch) { settings = { ...settings, ...patch, ...(SHARED_SETTINGS.some((k) => k in patch) && { sharedMod: Date.now() }) }; await db.put('kv', settings); applyTheme(); }

hl.init({
  marks: () => marks, books: () => books, decks: () => decks, bookOf: (id) => bookOf(id), deckOf: (b) => deckOf(b),
  settings: () => settings, saveSettings, isDark: () => isDark(), go: (x) => go(x),
  async save(m) { await db.put('marks', m); if (!marks.includes(m)) marks = [...marks.filter((x) => x.id !== m.id), m]; },
  async remove(m) {
    const card = flash.get(m.id);
    await db.write(['marks', 'flash'], (tx) => { tx.marks.delete(m.id); if (card) tx.flash.delete(m.id); });
    marks = marks.filter((x) => x.id !== m.id); flash.delete(m.id);
    return async () => {
      await db.write(['marks', 'flash'], (tx) => { tx.marks.put(m); if (card) tx.flash.put(card); });
      marks = [...marks.filter((x) => x.id !== m.id), m];
      if (card) flash.set(m.id, card);
    };
  },
  flashOn: (b) => !!b && flashOn(b), full: (m) => full(m), mend: (m) => mend(bookOf(m.bookId), m.page),
  next(m) {
    const b = bookOf(m.bookId);
    if (!b || !flashOn(b) || !(m.quote || m.img)) return '';
    if (m.skip) return 'off';
    if (!F.isCard(m)) return 'needs a note';
    const c = flash.get(m.id) || firstCard(m);
    const when = whenText(c.due);
    return c.done ? 'finished' : !c.reps && c.due <= today() ? 'new' : c.due - today() < 2 ? when.toLowerCase() : when;
  },
});

// ---------- flashcards from highlights ----------
const flashOn = (b) => b.flash ?? deckOf(b)?.flash ?? settings.flash;
/** Before its first answer, a highlight waits like a page that was read on the day it was made. */
const firstCard = (m) => {
  const { from, to, ...card } = S.newCard(m, optsOf(bookOf(m.bookId)), S.dayNumber(new Date(m.created), settings.rollover)); // no page range
  return card;
};
/** Today's flashcards of these files, see plan(). */
function flashIn(list) {
  const ids = new Set(list.filter(flashOn).map((b) => b.id)), t = today();
  const room = settings.newCards + (settings.moreNew?.day === t ? settings.moreNew.n : 0) - [...flash.values()].filter((c) => c.first === t).length;
  return F.plan(marks.filter((m) => ids.has(m.bookId) && F.isCard(m)), flash, { today: t, room, card: firstCard });
}
const flashCount = (list) => { const { fresh, learn, due } = flashIn(list); return fresh.length + learn.length + due.length; };
const full = (m) => (m.v >= 4 ? m : { ...m, ...contexts[m.id] });
/** Works out the words around an older highlight, and others with it. Kept on this device only, so it never competes with an edit made elsewhere. */
async function improve(mark, book) {
  if (mark.v || !mark.quote || contexts[mark.id]) return;
  if (book.type === 'pdf') { await mend(book, mark.page, true); return; }
  const old = marks.filter((m) => m.bookId === book.id && m.quote && !m.v && !contexts[m.id]);
  const content = await db.get('contents', book.id);
  if (!content) return;
  await keepContexts(contextsOf(old, content));
}
async function keepContexts(found) {
  const alive = new Set(marks.map((m) => m.id));
  contexts = { ...Object.fromEntries(Object.entries(contexts).filter(([id]) => alive.has(id))), ...found };
  await db.putLocal('kv', { key: 'contexts', of: contexts });
}

// ---------- broken text of PDFs, see pdftext.js ----------
let mending = Promise.resolve();
const unmended = (b, page) => marks.filter((m) => m.bookId === b.id && m.quote && !(m.v >= 4) && m.read !== false && !contexts[m.id]?.done && (!page || m.page === page));
/** Repairs the saved words of highlights, of one page or the whole file. quick: without reading pictures, which takes seconds. */
function mend(book, page, quick = false) {
  if (book?.type !== 'pdf' || !unmended(book, page).length) return Promise.resolve();
  const work = async () => {
    const pdf = unmended(book, page).length && (await db.get('contents', book.id))?.pdf;
    if (!pdf) return;
    const doc = await openPdf(pdf);
    try {
      for (const n of new Set(unmended(book, page).map((m) => m.page))) {
        const p = await doc.getPage(n), t = await pageText(p), local = {};
        for (const m of unmended(book, n)) {
          const at = locate(t.raw, m), was = m.raw || m.quote;
          if (!at) { local[m.id] = { ...contexts[m.id], done: true }; continue; }
          const r = describe(p, t, at, was);
          // Text that was fine stays as it is, so that an Anki deck made from it does not get second copies
          if (!t.fix) { local[m.id] = m.v ? { done: true } : { pre: r.pre, post: r.post, ...(r.scan && { scan: true }), done: true }; continue; }
          if (m.v && r.v >= 4 && (r.quote || was) === m.quote && r.pre === m.pre && r.post === m.post && !r.scan === !m.scan) { local[m.id] = { done: true }; continue; }
          if (r.v >= 4 || !m.v) await patch(m, r);
          if (r.v < 4 && !quick) await patch(m, await describeRead(p, t, at, was));
        }
        if (Object.keys(local).length) await keepContexts(local);
        p.cleanup();
      }
    } finally { doc.loadingTask.destroy(); }
  };
  const run = quick ? work() : mending.catch(() => {}).then(work);
  if (!quick) mending = run;
  return run;
}
async function patch({ id, quote }, found) {
  const saved = await db.mend(id, (m) => m.quote === quote && { ...m, scan: undefined, ...found, ...(found.quote && found.quote !== m.quote && { blanks: undefined }) });
  const live = marks.find((m) => m.id === id);
  if (saved && live) Object.assign(live, saved);
}
let mendTimer;
/** Older highlights, a little after the app has opened. */
function mendSoon() {
  clearTimeout(mendTimer);
  mendTimer = setTimeout(async () => {
    db.pruneScans(books.map((b) => b.id)).catch((e) => console.warn(e));
    const before = JSON.stringify(marks.map((m) => m.quote));
    for (const b of books) await mend(b).catch((e) => console.warn('Could not repair the text of highlights', e)); // tried again next time
    const idle = !document.querySelector('dialog[open]') && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName);
    if (idle && /^#\/highlights/.test(location.hash) && before !== JSON.stringify(marks.map((m) => m.quote))) route();
  }, 1500);
}

function coveredSet(bookId) {
  const s = new Set();
  for (const c of cardsOf(bookId)) for (let p = c.from; p <= c.to; p++) s.add(p);
  return s;
}
const unread = (b) => b.total - coveredSet(b.id).size;

// ---------- router ----------
let cleanup = null, routeId = 0;
const go = (hash) => { if (location.hash === hash) route(); else location.hash = hash; };
const route = safe(async () => {
  const mine = ++routeId;
  cleanup?.(); cleanup = null;
  hl.closePop(); hl.stopSpeaking();
  document.querySelectorAll('dialog').forEach((d) => d.close());
  await load();
  if (mine !== routeId) return;
  syncSoon(); mendSoon();
  navigator.setAppBadge?.(S.queue(cards, today()).length + flashCount(books)).catch(() => {});
  const [name = '', arg, at, markId] = location.hash.replace(/^#\/?/, '').split('/');
  const book = bookOf(arg);
  const deck = deckById(arg);
  if (name === 'deck' && deck) return deckView(deck);
  if (name === 'file' && book) return overview(book);
  if (name === 'read' && book) return readView(book, mine, Number(at), markId);
  if (name === 'study' && (book || deck || arg === 'all')) {
    const inScope = deck ? new Set(booksIn(deck).map((b) => b.id)) : book ? new Set([book.id]) : null;
    return studyView(inScope, deck ? `#/deck/${deck.id}` : book ? `#/file/${book.id}` : '#/', mine);
  }
  if (name === 'cards' && (book || deck || arg === 'all')) return cardsView(arg, mine);
  if (name === 'highlights') return highlightsView(arg);
  if (name === 'browse') return browseView();
  if (name === 'stats') return statsView();
  if (name === 'settings') return settingsView();
  return deckList();
});
addEventListener('hashchange', route);

function page(active, content, ...bottom) {
  const tab = (hash, label) => h('a', { href: hash, 'aria-current': active === label ? 'page' : null }, label);
  $app.replaceChildren(
    h('nav', { class: 'tabs' }, tab('#/', 'Decks'), tab('#/highlights', 'Highlights'), tab('#/browse', 'Browse'), tab('#/stats', 'Stats'), tab('#/settings', 'Settings'),
      h('button', { id: 'sync', onclick: () => (syncing.on ? runSync(true) : openSyncSettings()) }, 'Sync')),
    h('main', {}, content), bottom.length ? h('div', { class: 'bottombar' }, bottom) : '');
  showSync();
}
const num = (n, cls) => h('td', { class: `num ${n ? cls : 'zero'}` }, String(n));

// ---------- deck list ----------
const cardsIn = (list) => { const ids = new Set(list.map((b) => b.id)); return cards.filter((c) => ids.has(c.bookId)); };
const openDecks = new Set(JSON.parse(localStorage.getItem('openDecks') || '[]'));
const gear = (name, onclick) => h('td', { class: 'gear' }, h('button', { class: 'plain', title: 'Options', 'aria-label': `Options for ${name}`, onclick }, '⚙'));
/** The files that a deck id, a file id or 'all' stands for, and the page to return to. */
const scopeOf = (id) => (deckById(id) ? { list: booksIn(deckById(id)), home: `#/deck/${id}` } : bookOf(id) ? { list: [bookOf(id)], home: `#/file/${id}` } : { list: books, home: '#/' });
const cardsLink = (id, list) => { const n = flashCount(list); return n ? h('button', { class: 'link cardslink', onclick: () => go(`#/cards/${id}`) }, plural(n, 'flashcard')) : null; };
const countCells = (list) => {
  const { learn, due } = S.counts(cardsIn(list), today());
  return [num(list.reduce((s, b) => s + unread(b), 0), 'n'), num(learn, 'l'), num(due, 'd')];
};
const fileRow = (b, inDeck = false) => h('tr', {},
  h('td', { class: inDeck ? 'indent' : '' }, h('button', { class: 'link', onclick: () => go(`#/file/${b.id}`) }, b.title), cardsLink(b.id, [b])),
  ...countCells([b]), gear(b.title, () => fileOptions(b)));
const table = (first, rows) => h('div', { class: 'box' }, h('table', { class: 'decks' },
  h('thead', {}, h('tr', {}, h('th', {}, first), h('th', { class: 'num', title: 'Pages you have not added to revision yet' }, 'New'),
    h('th', { class: 'num', title: 'Page sets you answered Again today' }, 'Learn'), h('th', { class: 'num', title: 'Page sets to revise today' }, 'Due'), h('th', {}))),
  h('tbody', {}, rows)));

function deckList() {
  const totalDue = S.queue(cards, today()).length, totalCards = flashCount(books);
  const any = books.length || decks.length;
  const rows = decks.flatMap((d) => {
    const files = booksIn(d), open = openDecks.has(d.id);
    const toggle = () => {
      if (open) openDecks.delete(d.id); else openDecks.add(d.id);
      localStorage.setItem('openDecks', JSON.stringify([...openDecks]));
      deckList();
      document.querySelector(`[data-toggle="${d.id}"]`)?.focus();
    };
    return [h('tr', { class: 'deck' },
      h('td', {}, h('div', { class: 'deckname' },
        h('button', { class: 'plain toggle', 'data-toggle': d.id, 'aria-expanded': String(open), 'aria-label': `Files in ${d.name}`, disabled: !files.length, onclick: toggle }, open ? '−' : '+'),
        h('div', {}, h('button', { class: 'link', onclick: () => go(`#/deck/${d.id}`) }, d.name), cardsLink(d.id, files)))),
      ...countCells(files), gear(d.name, () => deckOptions(d))),
    ...(open ? files.map((b) => fileRow(b, true)) : [])];
  });
  const loose = books.filter((b) => !deckOf(b));
  page('Decks', h('div', { class: 'wrap' },
    totalCards ? h('button', { class: 'hero slim', onclick: () => go('#/cards/all') }, h('span', {}, h('b', {}, plural(totalCards, 'flashcard')), ' from your highlights'), h('b', {}, 'Start ›')) : null,
    any ? table('Deck', [...rows, ...loose.map((b) => fileRow(b))])
      : h('div', { class: 'box center' }, h('h1', {}, 'Add your first book'),
        h('p', { class: 'muted' }, 'PDF, EPUB, Word (.docx), HTML or TXT. Read a few pages, and they come back to you on your schedule.'),
        h('p', { class: 'muted' }, 'Create a deck to keep many files together, such as one deck per subject.')),
    h('p', { class: 'center muted' }, totalDue ? `${plural(totalDue, 'page set')} to revise today` : books.length && !totalCards ? 'Nothing left to revise today' : '')),
  h('button', { onclick: createDeck }, 'Create Deck'),
  h('button', { class: any ? '' : 'primary', onclick: () => pickFiles() }, 'Add File'),
  totalDue ? h('button', { class: 'primary', onclick: () => go('#/study/all') }, 'Study All Due') : null);
}

function checkName(name, self) {
  const n = name.trim();
  if (!n) throw new Error('Enter a name');
  if (decks.some((d) => d !== self && d.name.toLowerCase() === n.toLowerCase())) throw new Error(`You already have a deck named "${n}"`);
  return n;
}
function createDeck() {
  const name = h('input', { autocomplete: 'off', placeholder: 'e.g. History' });
  const err = h('p', { class: 'error' });
  const submit = safe(async () => {
    let n;
    try { n = checkName(name.value); } catch (e) { err.textContent = e.message; return; }
    const deck = { id: uid(), name: n, opts: null };
    await db.put('decks', deck);
    d.close(); go(`#/deck/${deck.id}`);
  });
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  const d = dialog('Create Deck', h('label', { class: 'field' }, h('span', {}, 'Name'), name), err,
    h('div', { class: 'row' }, h('button', { onclick: () => d.close() }, 'Cancel'), h('button', { class: 'primary', onclick: submit }, 'Create')));
  name.focus();
}

function deckView(deck) {
  const files = booksIn(deck), { learn, due } = S.counts(cardsIn(files), today()), quiz = flashCount(files);
  const others = books.filter((b) => b.deckId !== deck.id);
  page('', h('div', { class: 'wrap' },
    h('h1', {}, deck.name),
    h('p', { class: 'center muted small' }, `${plural(files.length, 'file')} · steps ${(deck.opts || settings).steps}`),
    learn + due + quiz ? h('div', { class: 'row mid', style: 'margin:18px 0' },
      learn + due ? h('button', { class: 'primary', onclick: () => go(`#/study/${deck.id}`) }, `Study Now (${learn + due})`) : null,
      quiz ? h('button', { class: learn + due ? '' : 'primary', onclick: () => go(`#/cards/${deck.id}`) }, `Flashcards (${quiz})`) : null) : null,
    files.length ? table('File', files.map((b) => fileRow(b)))
      : h('div', { class: 'box center muted' }, 'This deck is empty. Add as many files as you like; you can choose several at once.')),
  h('button', { class: files.length ? '' : 'primary', onclick: () => pickFiles(deck.id) }, 'Add Files'),
  others.length ? h('button', { onclick: () => moveInto(deck, others) }, 'Move Files Here') : null,
  h('button', { onclick: () => deckOptions(deck) }, 'Options'));
}

function moveInto(deck, list) {
  const boxes = list.map((b) => [b, h('input', { type: 'checkbox' })]);
  const d = dialog(`Move files to ${deck.name}`,
    ...boxes.map(([b, box]) => h('label', { class: 'check' }, box, h('span', {}, b.title, deckOf(b) ? h('span', { class: 'muted' }, ` (in ${deckOf(b).name})`) : null))),
    h('div', { class: 'row' }, h('button', { onclick: () => d.close() }, 'Cancel'), h('button', { class: 'primary', onclick: safe(async () => {
      const chosen = boxes.filter(([, box]) => box.checked).map(([b]) => b);
      await db.write(['books'], (tx) => chosen.forEach((b) => tx.books.put({ ...b, deckId: deck.id })));
      d.close(); route();
    }) }, 'Move')));
}

function pickFiles(deckId) {
  const input = h('input', { type: 'file', multiple: true, accept: ACCEPT, hidden: true });
  input.addEventListener('change', () => { addFiles([...input.files], deckId); input.remove(); });
  document.body.append(input); // Safari ignores detached inputs
  input.click();
}
let adding = false;
const addFiles = safe(async (files, deckId) => {
  if (adding || !files.length) return;
  adding = true;
  const errors = [];
  let count = 0;
  try {
    navigator.storage?.persist?.().catch(() => {});
    for (const f of files) {
      toast(`Adding ${f.name}…`, 600000);
      try {
        const { content, ...meta } = await importFile(f, settings.pageChars);
        const id = uid();
        const book = { id, ...meta, pos: 1, read: [], opts: null, deckId: deckId || null, added: Date.now() };
        await db.write(['books', 'contents'], (tx) => { tx.books.put(book); tx.contents.put({ id, ...content }); });
        count++;
      } catch (e) {
        console.error(e);
        errors.push(`${f.name}: ${e?.name === 'QuotaExceededError' ? 'not enough storage in this browser' : e.message}`);
      }
    }
  } finally { adding = false; }
  toast([count ? `${plural(count, 'file')} added` : '', ...errors].filter(Boolean).join('\n'), errors.length ? 9000 : 2500);
  if (!inReader()) go(deckId ? `#/deck/${deckId}` : '#/');
});
const inReader = () => /^#\/(read|study|cards)/.test(location.hash);
addEventListener('dragover', (e) => { e.preventDefault(); if (!inReader()) $app.classList.add('dropping'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) $app.classList.remove('dropping'); });
addEventListener('drop', (e) => { e.preventDefault(); $app.classList.remove('dropping'); if (!inReader()) addFiles([...e.dataTransfer.files], deckById(/^#\/deck\/(.+)/.exec(location.hash)?.[1])?.id); });

// ---------- file overview ----------
function overview(b) {
  const t = today(), mine = cardsOf(b.id).sort((x, y) => x.from - y.from);
  const { learn, due } = S.counts(mine, t);
  const quiz = flashCount([b]), start = learn + due + quiz ? '' : 'primary';
  const waiting = b.read.length ? S.toRuns(b.read).map(S.fmtRange).join(', ') : '';
  page('', h('div', { class: 'wrap' },
    deckOf(b) ? h('p', { class: 'center small', style: 'margin:0 0 4px' }, h('button', { class: 'link muted', onclick: () => go(homeOf(b)) }, `← ${deckOf(b).name}`)) : null,
    h('h1', {}, b.title),
    h('p', { class: 'center muted small' }, `${b.type.toUpperCase()} · ${plural(b.total, 'page')} · steps ${optsOf(b).steps}`),
    h('div', { class: 'counts' }, 'New pages:', h('b', { class: 'n' }, String(unread(b))), 'Learning:', h('b', { class: 'l' }, String(learn)), 'To revise:', h('b', { class: 'd' }, String(due))),
    h('div', { class: 'row mid', style: 'margin-bottom:22px' },
      learn + due ? h('button', { class: 'primary', onclick: () => go(`#/study/${b.id}`) }, 'Study Now') : null,
      quiz ? h('button', { class: learn + due ? '' : 'primary', onclick: () => go(`#/cards/${b.id}`) }, `Flashcards (${quiz})`) : null,
      h('button', { class: start, onclick: () => go(`#/read/${b.id}`) }, b.pos > 1 || mine.length ? `Continue Reading (page ${b.pos})` : 'Start Reading')),
    waiting ? h('div', { class: 'box row' }, h('span', { style: 'flex:1' }, `You read pages ${waiting} but have not added them to revision.`),
      h('button', { onclick: () => addDialog(b, () => route()) }, 'Add')) : null,
    mine.length ? h('div', { class: 'box scroll' }, h('table', { class: 'browse' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Pages'), h('th', {}, 'Next revision'), h('th', {}, 'Step'), h('th', {}))),
      h('tbody', {}, mine.map(cardRow(false)))))
      : h('p', { class: 'center muted' }, 'Pages you read will be listed here with their next revision date.')),
  h('button', { onclick: () => go(`#/highlights/${b.id}`) }, `Highlights (${hl.marksOf(b.id).length})`),
  h('button', { onclick: () => fileOptions(b) }, 'Options'));
}

function highlightsView(scope) {
  const quiz = h('button', { class: 'primary', onclick: () => go(`#/cards/${quiz.dataset.scope || 'all'}`) });
  const { el, exportNow } = hl.library(scope, (id) => {
    const n = flashCount(scopeOf(id).list);
    quiz.dataset.scope = id; quiz.hidden = !n; quiz.textContent = `Flashcards (${n})`;
  });
  page('Highlights', el, quiz, h('button', { onclick: exportNow }, 'Export'));
}

const cardState = (c) => (c.suspended ? 'Suspended' : c.done ? 'Finished' : whenText(c.due));
const cardRow = (withDeck) => (c) => {
  const b = bookOf(c.bookId), n = S.parseSteps(optsOf(b).steps).length;
  return h('tr', {},
    withDeck ? h('td', {}, deckOf(b) ? h('span', { class: 'muted' }, `${deckOf(b).name} › `) : null, b.title) : null,
    h('td', {}, S.fmtRange([c.from, c.to])), h('td', { class: S.isDue(c, today()) ? 'd' : '' }, cardState(c)),
    h('td', {}, c.learning ? 'Again' : c.step >= n ? 'Past last' : `${c.step + 1} of ${n}`),
    withDeck ? h('td', {}, `${c.reps}`) : null,
    h('td', { class: 'gear' }, h('button', { class: 'plain', 'aria-label': `Edit pages ${S.fmtRange([c.from, c.to])}`, title: 'Edit', onclick: () => editCard(c) }, '✎')));
};

function editCard(c) {
  const b = bookOf(c.bookId);
  const pages = h('input', { value: S.fmtRange([c.from, c.to]), inputmode: 'text' });
  const due = h('input', { type: 'date', value: new Date(c.due * 864e5).toISOString().slice(0, 10) });
  const err = h('p', { class: 'error' });
  const save = (next) => db.put('cards', next).then(() => { d.close(); route(); });
  const d = dialog(`${b.title}`,
    h('label', { class: 'field' }, h('span', {}, 'Pages'), pages),
    h('label', { class: 'field' }, h('span', {}, 'Next revision'), due), err,
    h('div', { class: 'row' },
      h('button', { class: 'danger', onclick: safe(async () => {
        await db.write(['cards'], (tx) => tx.cards.delete(c.id)); d.close(); route();
      }) }, 'Delete'),
      h('button', { onclick: safe(() => save({ ...c, suspended: !c.suspended })) }, c.suspended ? 'Unsuspend' : 'Suspend'),
      h('button', { class: 'primary', onclick: safe(async () => {
        let r;
        try { r = S.parseRanges(pages.value, b.total); if (r.length > 1) throw new Error('Enter one range, e.g. 1-4'); if (!due.valueAsNumber) throw new Error('Choose a date'); } catch (e) { err.textContent = e.message; return; }
        const day = due.valueAsNumber / 864e5;
        await save({ ...c, from: r[0][0], to: r[0][1], ...(day !== c.due && { due: day, done: false, learning: false, step: Math.max(0, c.step) }) });
      }) }, 'Save')));
}

// ---------- schedule editor (used by Settings and per-deck options) ----------
function scheduleEditor(o) {
  const steps = h('input', { value: o.steps, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Steps' });
  const after = h('select', {}, h('option', { value: 'repeat' }, 'Keep repeating the last step'), h('option', { value: 'grow' }, 'Keep growing the gap'), h('option', { value: 'finish' }, 'Finish, stop showing these pages'));
  after.value = o.after;
  const growth = h('input', { type: 'number', min: 1.1, max: 10, step: 0.1, value: o.growth });
  const growthField = h('label', { class: 'field' }, h('span', {}, 'Multiply the gap by'), growth);
  const preview = h('div', { class: 'preview', 'aria-live': 'polite' });
  const value = () => {
    const g = Number(growth.value);
    S.parseSteps(steps.value);
    if (after.value === 'grow' && !(g >= 1.1 && g <= 10)) throw new Error('Multiply by a number from 1.1 to 10');
    return { steps: steps.value.trim(), after: after.value, growth: g || 2 };
  };
  const update = () => {
    growthField.hidden = after.value !== 'grow';
    try {
      const v = value(), t = today(), out = [];
      let c = S.newCard({}, v, t);
      const shown = S.parseSteps(v.steps).length + (v.after === 'finish' ? 0 : 1);
      for (let i = 0; i < Math.min(shown, 12) && !c.done; i++) { out.push(dateText(c.due, { day: 'numeric', month: 'short', year: c.due - t > 300 ? 'numeric' : undefined })); c = S.review(c, 'good', v, c.due); }
      preview.className = 'preview';
      preview.textContent = `Pages read today come back on: ${out.join(' → ')}${v.after === 'finish' ? '' : ' → …'}`;
    } catch (e) { preview.className = 'preview error'; preview.textContent = e.message; }
  };
  [steps, after, growth].forEach((x) => x.addEventListener('input', update));
  update();
  return { value, el: h('div', {},
    h('label', { class: 'field' }, h('span', {}, 'Repetition steps'), steps),
    h('p', { class: 'muted small', style: 'margin:-8px 0 12px' }, 'd = days, w = weeks, mo = months, y = years. Add as many as you like.'),
    preview, h('label', { class: 'field' }, h('span', {}, 'After the last step'), after), growthField) };
}

/** Options for a deck or a file; both can have a name, their own steps, and be deleted. */
function optionsDialog({ title, name, opts, inherited, stepsLabel, extra, quiz, inheritedQuiz, askDelete, onDelete, onSave }) {
  const input = h('input', { value: name });
  const custom = h('input', { type: 'checkbox' });
  custom.checked = !!opts;
  const ed = scheduleEditor(opts || inherited);
  const move = h('input', { type: 'checkbox' });
  const cardsOn = h('select', {}, h('option', { value: '' }, inheritedQuiz), h('option', { value: 'on' }, 'On'), h('option', { value: 'off' }, 'Off'));
  cardsOn.value = quiz == null ? '' : quiz ? 'on' : 'off';
  const sync = () => { ed.el.hidden = !custom.checked; };
  custom.addEventListener('change', sync); sync();
  const err = h('p', { class: 'error' });
  const d = dialog(title,
    h('label', { class: 'field' }, h('span', {}, 'Name'), input), extra,
    h('label', { class: 'field' }, h('span', {}, 'Flashcards from highlights'), cardsOn),
    h('label', { class: 'check' }, custom, h('span', {}, stepsLabel)), ed.el,
    h('label', { class: 'check' }, move, h('span', {}, 'Also move what is already waiting to these steps')), err,
    h('div', { class: 'row' },
      h('button', { class: 'danger', onclick: safe(async () => {
        if (!await confirmBox(...askDelete, 'Delete')) return;
        await onDelete(); d.close();
      }) }, 'Delete'),
      h('button', { onclick: () => d.close() }, 'Cancel'),
      h('button', { class: 'primary', onclick: safe(async () => {
        let next;
        try { next = { name: input.value.trim(), opts: custom.checked ? ed.value() : null, flash: cardsOn.value ? cardsOn.value === 'on' : null, move: move.checked }; if (!next.name) throw new Error('Enter a name'); await onSave(next); } catch (e) { err.textContent = e.message; return; }
        d.close(); route();
      }) }, 'Save')));
}

const flashOf = (list) => { const ids = new Set(list.map((b) => b.id)); return [...flash.values()].filter((c) => ids.has(c.bookId)); };
async function deleteBooks(list, deck) {
  const ids = new Set(list.map((b) => b.id));
  const logs = (await db.all('log')).filter((l) => ids.has(l.bookId));
  await db.write(['decks', 'books', 'contents', 'cards', 'log', 'marks', 'flash'], (tx) => {
    if (deck) tx.decks.delete(deck.id);
    ids.forEach((id) => { tx.books.delete(id); tx.contents.delete(id); });
    marks.filter((m) => ids.has(m.bookId)).forEach((m) => tx.marks.delete(m.id));
    flashOf(list).forEach((c) => tx.flash.delete(c.id));
    cards.filter((c) => ids.has(c.bookId)).forEach((c) => tx.cards.delete(c.id));
    logs.forEach((l) => tx.log.delete(l.id));
  });
  undo = null;
}

/** Moves the waiting pages and flashcards of these files to other steps. */
function reschedule(tx, list, opts) {
  cardsIn(list).forEach((c) => tx.cards.put(S.reschedule(c, opts)));
  flashOf(list).forEach((c) => tx.flash.put(S.reschedule(c, opts)));
}

function deckOptions(deck) {
  const files = booksIn(deck);
  optionsDialog({
    title: 'Deck Options', name: deck.name, opts: deck.opts, inherited: settings, stepsLabel: 'Use different steps for this deck',
    quiz: deck.flash, inheritedQuiz: `As in Settings (${settings.flash ? 'on' : 'off'})`,
    askDelete: ['Delete deck?', files.length
      ? `"${deck.name}", the ${plural(files.length, 'file')} in it with their highlights and revision history will be deleted from this browser. This cannot be undone.`
      : `The empty deck "${deck.name}" will be deleted.`],
    onDelete: async () => { await deleteBooks(files, deck); go('#/'); },
    onSave: async ({ name, opts, flash: on, move }) => {
      const next = { ...deck, name: checkName(name, deck), opts, flash: on };
      await db.write(['decks', 'cards', 'flash'], (tx) => {
        tx.decks.put(next);
        if (move) reschedule(tx, files.filter((b) => !b.opts), opts || settings);
      });
    },
  });
}

function fileOptions(b) {
  const where = h('select', {}, h('option', { value: '' }, 'No deck'), decks.map((d) => h('option', { value: d.id }, d.name)));
  where.value = deckOf(b)?.id || '';
  optionsDialog({
    title: 'File Options', name: b.title, opts: b.opts, inherited: optsOf(b), stepsLabel: 'Use different steps for this file',
    quiz: b.flash, inheritedQuiz: `As in ${deckOf(b) ? 'its deck' : 'Settings'} (${(deckOf(b)?.flash ?? settings.flash) ? 'on' : 'off'})`,
    extra: h('label', { class: 'field' }, h('span', {}, 'Deck'), where),
    askDelete: ['Delete file?', `"${b.title}" with its highlights and revision history will be deleted from this browser. This cannot be undone.`],
    onDelete: async () => { await deleteBooks([b]); go(homeOf(b)); },
    onSave: async ({ name, opts, flash: on, move }) => {
      const next = { ...b, title: name, opts, flash: on, deckId: where.value || null };
      await db.write(['books', 'cards', 'flash'], (tx) => {
        tx.books.put(next);
        if (move) reschedule(tx, [b], optsOf(next));
      });
    },
  });
}

// ---------- reader ----------
const BOOK_CSS = `
:host { all: initial; display: block; }
.body { font: 1em/1.65 Georgia, "Noto Serif", "Noto Serif Devanagari", "Noto Sans Devanagari", serif; color: #111; }
img, svg { max-width: 100%; height: auto; } svg { max-height: 85vh; }
table { max-width: 100%; border-collapse: collapse; } td, th { padding: 4px 7px; }
pre { white-space: pre-wrap; }
`;
const FONTS = {
  serif: 'Georgia, "Noto Serif", "Noto Serif Devanagari", "Noto Sans Devanagari", serif',
  sans: 'system-ui, "Segoe UI", Roboto, "Noto Sans", "Noto Sans Devanagari", sans-serif',
};
const INK = { dark: '#eee', black: '#d6d6d6', sepia: '#4a3a28' };
// Our overrides come after the book's own CSS.
const overrideCss = () => {
  const ink = INK[document.documentElement.dataset.theme], font = FONTS[settings.readFont];
  return `
.body { margin: 0 !important; padding: 0 !important; max-width: none !important; width: auto !important; height: auto !important; min-height: 0 !important; font-size: ${settings.font / 100 * 18}px !important; column-count: auto !important; }
::selection { background: #2563eb40; }
${font ? `.body, .body *:not(pre):not(code) { font-family: ${font} !important; }` : ''}
${settings.spacing ? `.body, .body p, .body li, .body div, .body blockquote { line-height: ${settings.spacing} !important; }` : ''}
${ink ? `.body, .body * { color: ${ink} !important; background-color: transparent !important; background-image: none !important; border-color: #8886 !important; } .body a { color: ${isDark() ? '#93c5fd' : '#8a4b14'} !important; }` : ''}`;
};
// In a shadow root there is no <html>/<body>, so point those selectors at our wrapper.
const adaptCss = (css) => css.replace(/:root\b/g, ':host').replace(/(^|[\s,{}>])(?:html|body)(?=[\s,{.:#>[]|$)/gi, '$1.body');

/** Shows page n of a book inside `stage`. */
async function openBook(book, stage, onJump, study = false) {
  const content = await db.get('contents', book.id);
  if (!content) throw new Error(syncing.on ? 'This file has not reached this device yet. Go back and press Sync' : 'This file is missing its contents. Delete it and add it again');
  let job = 0, task = null, hand = null; // hand: highlighting on the page now shown
  const attach = (o) => { hand?.destroy(); hand = hl.attach({ book, study, ...o }); };
  const shared = {
    toc: content.toc,
    redrawMarks: () => hand?.layer.draw(),
    resetMarks: () => hand?.layer.reset(),
    toggleArea: () => hand?.toggleArea(),
    flash: (m) => {
      const r = hand?.layer.flash(m), s = document.querySelector('.stage');
      if (r && s) { const b = s.getBoundingClientRect(); s.scrollBy({ top: r.top - b.top - b.height / 3, left: r.left < b.left || r.right > b.right ? r.left - b.left - 20 : 0 }); }
    },
  };

  if (content.pdf) {
    const doc = await openPdf(content.pdf), unread = new Set(); // unread: pages that may be scans and have not been read
    const scanOf = async (n) => (await db.get('scans', `${book.id}/${n}`))?.items;
    /** The words of page n if it is a scan, [] if not, null if no longer wanted. Kept, as reading takes seconds. */
    const readScan = async (n, p, raw, wanted = () => true) => {
      const known = await scanOf(n);
      if (known) return known;
      const items = isPicture(raw, await p.getOperatorList(), getPdfjs().OPS, p.view) ? await (await import('./ocr.js')).readPage(p, wanted) : [];
      if (items) await db.putLocal('scans', { id: `${book.id}/${n}`, items });
      return items;
    };
    return {
      ...shared,
      async text(n) {
        const text = plainText(await pageText(await doc.getPage(n)));
        if (letters(text) >= FEW) return text;
        const items = await scanOf(n);
        if (items) unread.delete(n); else unread.add(n);
        return items?.length ? textOf(items) : text;
      },
      unread,
      async read(n, wanted) { const p = await doc.getPage(n); return readScan(n, p, plainText(await pageText(p)), wanted); },
      async show(n) {
        const mine = ++job;
        task?.cancel();
        const p = await doc.getPage(n);
        if (mine !== job) return;
        const base = p.getViewport({ scale: 1 });
        const width = Math.max(200, Math.min(stage.clientWidth, 1000)) * settings.zoom / 100;
        let ratio = Math.min(devicePixelRatio || 1, 3);
        const area = width * width * base.height / base.width;
        ratio = Math.min(ratio, Math.sqrt(16e6 / area)); // phones refuse larger canvases
        const viewport = p.getViewport({ scale: width / base.width * ratio });
        const canvas = h('canvas', { class: `pdf ${settings.invertPdf ? 'invert' : ''}`, role: 'img', 'aria-label': `Page ${n}` });
        canvas.width = Math.floor(viewport.width); canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${width}px`;
        const words = h('div', { class: 'textLayer' });
        const wrap = h('div', { class: 'pdfpage', style: `width:${width}px;--total-scale-factor:${width / base.width}` }, canvas, words);
        task = p.render({ canvas, viewport });
        try { await task.promise; } catch (e) { if (e?.name === 'RenderingCancelledException') return; throw e; }
        if (mine !== job) return;
        const t = await pageText(p).catch((e) => { console.warn('No text on this page', e); return { content: { items: [], styles: {}, lang: null }, raw: '', items: [], fix: null }; }); // still readable as a picture
        let scan = letters(t.raw) < FEW ? await scanOf(n) : [];
        if (scan?.length) fill(words, scan, base);
        else await new (getPdfjs().TextLayer)({ textContentSource: t.content, container: words, viewport: p.getViewport({ scale: width / base.width }) }).render();
        if (mine !== job) return;
        stage.replaceChildren(wrap);
        stage.scrollTo(0, 0);
        attach({ page: n, wrap, text: words, root: document, canvas, around: (at, quote) => (scan?.length ? describeScan(scan, at, base) : describe(p, t, at, quote)) });
        if (scan) return;
        const note = h('div', { class: 'reading', role: 'status' }), here = () => mine === job;
        const read = async () => {
          const first = !(await db.keys('scans')).length;
          const slow = setTimeout(() => { if (here()) { note.replaceChildren(`Reading the words on this page…${first ? ' The first time takes longer.' : ''}`); wrap.append(note); } }, 400);
          try {
            const found = await readScan(n, p, t.raw, here);
            if (!here()) return;
            if (found?.length) { fill(words, found, base); scan = found; hand.layer.draw(); }
            note.remove();
          } catch (e) {
            if (!here()) return;
            console.error(e);
            note.replaceChildren('Could not read the words on this page. ', h('button', { class: 'link', type: 'button', onclick: read }, 'Try again'));
            wrap.append(note);
            return;
          } finally { clearTimeout(slow); }
          if (n >= doc.numPages) return; // have the next page ready
          const q = await doc.getPage(n + 1), raw = plainText(await pageText(q));
          if (letters(raw) < FEW && here()) await readScan(n + 1, q, raw, here);
        };
        read().catch((e) => console.warn('The next page was not read', e));
      },
      close() { job++; hand?.destroy(); task?.cancel(); doc.loadingTask.destroy(); },
    };
  }

  const bookCss = adaptCss(content.css);
  return {
    ...shared,
    async text(n) { return new DOMParser().parseFromString(content.pages[n - 1], 'text/html').body.textContent; },
    async show(n, anchor) {
      const host = h('div', { class: 'host' });
      const root = host.attachShadow({ mode: 'open' });
      const frag = cleanPage(content.pages[n - 1]);
      for (const el of frag.querySelectorAll('[data-res]')) {
        const url = content.res[el.dataset.res];
        if (url) el.setAttribute(el.localName === 'img' ? 'src' : 'href', url);
      }
      const wrap = h('div', { style: 'position:relative' });
      wrap.append(frag);
      root.append(h('style', {}, BOOK_CSS), h('style', {}, bookCss), h('style', {}, overrideCss()), wrap);
      root.addEventListener('click', (e) => {
        const a = e.target.closest?.('a');
        const href = a && (a.getAttribute('href') || a.getAttribute('xlink:href'));
        if (!href) return;
        e.preventDefault();
        if (href.startsWith('#')) {
          let id = href.slice(1);
          try { id = decodeURIComponent(id); } catch { /* keep raw */ }
          const to = content.anchors[id] ?? content.anchors[/^c\d+-/.exec(id)?.[0]];
          if (to) onJump(to, id);
        } else if (/^(https?|mailto):/i.test(href)) window.open(href, '_blank', 'noopener,noreferrer');
      });
      stage.replaceChildren(host);
      stage.scrollTo(0, 0);
      const text = wrap.querySelector('.body') || wrap;
      attach({ page: n, wrap, text, root, around: (at) => around(htmlPieces(text), at) });
      if (anchor) root.getElementById(anchor)?.scrollIntoView();
    },
    close() { hand?.destroy(); },
  };
}

function readerShell(title, onBack) {
  const stage = h('div', { class: 'stage', tabindex: '-1' }, h('p', { class: 'center muted' }, 'Opening…'));
  const bar = h('div', { class: 'bottombar' });
  const state = { redraw() {} };
  const tools = h('span', { class: 'tools' });
  $app.replaceChildren(h('header', { class: 'topbar' }, h('button', { class: 'plain ibtn', onclick: onBack, 'aria-label': 'Back' }, '←'),
    h('span', { class: 'title' }, title), tools,
    h('button', { class: 'plain ibtn aa', title: 'Text and theme', 'aria-label': 'Text and theme', onclick: () => lookDialog(state) }, 'Aa')), stage, bar);
  return { stage, bar, state, tools };
}

function lookDialog(state) {
  const box = h('div', { class: 'look' });
  const set = (patch) => safe(async () => { await saveSettings(patch()); draw(); await state.redraw(); });
  const seg = (label, key, options) => [h('span', { class: 'muted small' }, label), h('div', { class: 'seg', role: 'group', 'aria-label': label }, options.map(([v, text]) =>
    h('button', { 'aria-pressed': String(settings[key] === v), class: key === 'theme' ? `t-${v}` : v === 'serif' ? 'f-serif' : '', onclick: set(() => ({ [key]: v })) }, text)))];
  const draw = () => {
    const key = state.isPdf ? 'zoom' : 'font';
    const step = (d, label, text) => h('button', { 'aria-label': label, onclick: set(() => ({ [key]: Math.min(300, Math.max(60, settings[key] + d * 10)) })) }, text);
    box.replaceChildren(...[
      h('span', { class: 'muted small' }, state.isPdf ? 'Zoom' : 'Text size'),
      h('div', { class: 'seg' }, step(-1, 'Smaller', 'A−'), h('output', {}, `${settings[key]}%`), step(1, 'Larger', 'A+')),
      ...seg('Theme', 'theme', [['auto', 'Auto'], ['light', 'Light'], ['sepia', 'Sepia'], ['dark', 'Dark'], ['black', 'Black']]),
      ...(state.isPdf ? [] : [...seg('Font', 'readFont', [['book', 'Original'], ['serif', 'Serif'], ['sans', 'Sans']]),
        ...seg('Line spacing', 'spacing', [[0, 'Original'], [1.4, 'Tight'], [1.7, 'Normal'], [2, 'Wide']])])]);
  };
  draw();
  const d = dialog('Text and theme', box, h('div', { class: 'row', style: 'margin-top:16px' }, h('button', { class: 'primary', onclick: () => d.close() }, 'Done')));
  d.classList.add('sheet');
}

/** Keyboard, swipe and resize handling shared by reading and studying. Returns an unbind function. */
function bindReader(stage, { next, prev, key, redraw }) {
  const ac = new AbortController(), o = { signal: ac.signal };
  addEventListener('keydown', (e) => {
    if (document.querySelector('dialog[open]') || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || e.altKey) return;
    if (key?.(e)) { e.preventDefault(); return; }
    if (e.ctrlKey || e.metaKey) return;
    if (e.key === ' ' && e.target.tagName === 'BUTTON') return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); next(); }
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); prev(); }
    if (e.key === ' ') { // scroll first, then turn the page
      e.preventDefault();
      if (stage.scrollTop + stage.clientHeight < stage.scrollHeight - 4) stage.scrollBy(0, stage.clientHeight * 0.85); else next();
    }
  }, o);
  let sx = null, sy;
  stage.addEventListener('touchstart', (e) => { sx = e.touches.length === 1 && stage.scrollWidth <= stage.clientWidth + 2 ? e.touches[0].clientX : null; sy = e.touches[0].clientY; }, { ...o, passive: true });
  stage.addEventListener('touchend', (e) => {
    if (sx == null || document.querySelector('.pop, .areapad')) return; // selecting, not swiping
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) (dx < 0 ? next : prev)();
  }, o);
  let timer, width = innerWidth;
  addEventListener('resize', () => { if (innerWidth === width) return; width = innerWidth; clearTimeout(timer); timer = setTimeout(redraw, 200); }, o);
  return () => { clearTimeout(timer); ac.abort(); };
}

let returnTo = null; // the flashcards from which a page was opened
const DWELL = 3000; // a page counts as read after this long, or as soon as you turn it

async function readView(book, mine, at, markId) {
  const covered = coveredSet(book.id);
  let n = at >= 1 && at <= book.total ? at : Math.min(book.pos, book.total), dwell;
  let target = marks.find((m) => m.id === markId); // opened from a highlight
  let peek = !!target; // looking up a highlight is not reading the page
  if (at) history.replaceState(null, '', `#/read/${book.id}`);
  const home = returnTo || `#/file/${book.id}`;
  returnTo = null;
  const back = () => { if (book.read.length) addDialog(book, () => go(home), true); else go(home); };
  const { stage, bar, state, tools } = readerShell(book.title, back);
  const view = await openBook(book, stage, (p, id) => jump(p, id));
  if (mine !== routeId) { view.close(); return; }
  state.isPdf = book.type === 'pdf';

  const addBtn = h('button', { class: 'primary', onclick: () => addDialog(book, () => { coveredSet(book.id).forEach((p) => covered.add(p)); jump(book.pos); }) });
  const input = h('input', { class: 'pageno', type: 'number', min: 1, max: book.total, 'aria-label': 'Page number' });
  input.addEventListener('change', () => { const v = Math.round(+input.value); if (v >= 1 && v <= book.total) jump(v); else input.value = n; });
  const prevBtn = h('button', { onclick: () => prev() }, '‹ Prev'), nextBtn = h('button', { onclick: () => next() }, 'Next ›');
  bar.append(prevBtn, input, h('span', { class: 'muted' }, `/ ${book.total}`), nextBtn, addBtn);
  if (state.isPdf) tools.append(iconButton('area', 'Highlight an area', () => view.toggleArea()));
  tools.append(iconButton('menu', 'Contents, highlights and search', () => hl.panel({ book, toc: view.toc, searchText: view.text, unread: view.unread, readPage: view.read, changed: view.redrawMarks,
    jump: (p, anchor, mark) => { target = mark; if (p === n) draw(anchor); else jump(p, anchor); } })));

  const refresh = () => {
    input.value = n;
    prevBtn.disabled = n <= 1; nextBtn.disabled = n >= book.total;
    addBtn.textContent = book.read.length ? `Add to revision (${book.read.length})` : 'Add to revision';
  };
  const markRead = () => {
    if (covered.has(n) || book.read.includes(n)) return;
    book.read.push(n);
    db.put('books', book).catch(fail);
    refresh();
  };
  const draw = safe(async (anchor) => {
    clearTimeout(dwell);
    refresh();
    const page = n;
    await view.show(n, anchor);
    clearTimeout(dwell);
    if (target && mine === routeId && page === n) { view.flash(target); target = null; }
    if (mine === routeId && !peek) dwell = setTimeout(markRead, DWELL);
  });
  const jump = (p, anchor) => { n = p; peek = false; book.pos = n; book.posMod = Date.now(); db.put('books', book).catch(fail); draw(anchor); };
  const next = () => { if (!peek) markRead(); if (n < book.total) jump(n + 1); };
  const prev = () => { if (n > 1) jump(n - 1); };
  state.redraw = () => draw();
  const unbind = bindReader(stage, { next, prev, redraw: () => draw() });
  cleanup = () => { clearTimeout(dwell); unbind(); view.close(); };
  draw();
}

/** Confirm which pages were read and schedule them. */
function addDialog(book, done, leaving = false) {
  const guess = book.read.length ? S.toRuns(book.read) : [[book.pos, book.pos]];
  const input = h('input', { value: guess.map(S.fmtRange).join(', '), autocomplete: 'off' });
  const err = h('p', { class: 'error' });
  const o = optsOf(book), first = S.parseSteps(o.steps)[0];
  const submit = safe(async () => {
    let ranges;
    try { ranges = S.parseRanges(input.value, book.total); } catch (e) { err.textContent = e.message; return; }
    const have = cardsOf(book.id);
    const dup = ranges.find(([a, b]) => have.some((c) => c.from === a && c.to === b));
    if (dup) { err.textContent = `Pages ${S.fmtRange(dup)} are already in revision`; return; }
    const made = ranges.map(([from, to]) => S.newCard({ id: uid(), bookId: book.id, from, to }, o, today()));
    const end = Math.max(...ranges.map((r) => r[1]));
    const next = { ...book, read: [], pos: Math.min(book.total, Math.max(end + 1, book.pos)), posMod: Date.now() };
    await db.write(['books', 'cards'], (tx) => { tx.books.put(next); made.forEach((c) => tx.cards.put(c)); });
    Object.assign(book, next);
    cards.push(...made);
    d.close();
    toast(`Added. First revision ${whenText(today() + first).toLowerCase()}`);
    done();
  });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  const d = dialog('Add to revision',
    h('label', { class: 'field' }, h('span', {}, 'Pages you read'), input),
    h('p', { class: 'muted small', style: 'margin:-6px 0 6px' }, `Each range comes back as one set: 1-4 is one set, 1-2, 3-4 is two. Steps: ${o.steps}`), err,
    h('div', { class: 'row' },
      book.read.length ? h('button', { class: 'danger', onclick: safe(async () => { book.read = []; await db.put('books', book); d.close(); done(); }) }, "Don't add") : null,
      h('button', { onclick: () => { d.close(); if (leaving) done(); } }, leaving ? 'Decide later' : 'Cancel'),
      h('button', { class: 'primary', onclick: submit }, 'Add')));
  input.focus();
}

// ---------- study ----------
const RATINGS = [['again', 'Again'], ['hard', 'Hard'], ['good', 'Good'], ['easy', 'Easy']];

const answers = (card, opts, rate) => h('div', { class: 'answers' }, RATINGS.map(([r, label]) =>
  h('div', { class: 'answer' }, h('span', {}, S.previewLabel(card, r, opts, today())), h('button', { onclick: () => rate(r) }, label))));
const undoButton = (kind, onclick) => (undo?.kind === kind ? h('button', { class: 'plain', title: 'Undo last answer (Ctrl+Z)', 'aria-label': 'Undo last answer', onclick }, '↶') : '');

/** inScope: Set of file ids to study, or null for everything. */
async function studyView(inScope, home, mine) {
  const scoped = () => (inScope ? cards.filter((c) => inScope.has(c.bookId)) : cards);
  const pool = () => S.queue(scoped(), today());
  let view = null, viewId = null, card = null, n = 0, unbind = null, busy = false, stage, bar, state;
  cleanup = () => { unbind?.(); view?.close(); };

  const undoLast = safe(async () => {
    if (undo?.kind !== 'cards' || busy) return;
    const { before, logId } = undo; undo = null;
    await db.write(['cards', 'log'], (tx) => { tx.cards.put(before); tx.log.delete(logId); });
    cards = cards.map((c) => (c.id === before.id ? before : c));
    toast('Review undone');
    await start(before);
  });

  const start = async (force) => {
    unbind?.(); unbind = null;
    card = force || pool()[0];
    if (!card) { view?.close(); view = null; return finished(home, 'cards', undoLast); }
    const book = bookOf(card.bookId);
    let tools;
    ({ stage, bar, state, tools } = readerShell(book.title, () => go(home)));
    const hide = iconButton('hide', 'Hide highlights to test yourself', safe(async () => {
      await saveSettings({ hideMarks: !settings.hideMarks });
      hide.setAttribute('aria-pressed', String(settings.hideMarks));
      toast(settings.hideMarks ? 'Highlights are covered. Recall each one, then tap to check' : 'Highlights are visible', 3000);
      view?.resetMarks();
    }), { 'aria-pressed': String(settings.hideMarks) });
    tools.append(hide);
    if (viewId !== book.id || !view) {
      view?.close(); view = null;
      viewId = book.id;
      const v = await openBook(book, { // the stage is rebuilt for each card, so always use the current one
        get clientWidth() { return stage.clientWidth; }, replaceChildren: (...k) => stage.replaceChildren(...k), scrollTo: (...a) => stage.scrollTo(...a),
      }, (p, id) => { if (p >= card.from && p <= card.to) { n = p; draw(id); } else toast(`That link goes to page ${p}, outside this set`); }, true);
      if (mine !== routeId) { v.close(); return; }
      view = v;
    }
    state.isPdf = book.type === 'pdf';
    state.redraw = () => draw();
    n = card.from;
    unbind = bindReader(stage, { next, prev, redraw: () => draw(), key: (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { undoLast(); return true; }
      if (!e.ctrlKey && !e.metaKey && n === card.to && /^[1-4]$/.test(e.key)) { rate(RATINGS[e.key - 1][0]); return true; }
      return false;
    } });
    await draw();
  };
  const next = () => { if (n < card.to) { n++; draw(); } };
  const prev = () => { if (n > card.from) { n--; draw(); } };

  const draw = safe(async (anchor) => {
    const { learn, due } = S.counts(scoped(), today());
    const o = optsOf(bookOf(card.bookId));
    bar.replaceChildren(
      undoButton('cards', undoLast),
      h('span', { class: 'small', title: 'Learning + due' }, h('span', { class: 'l' }, String(learn)), ' + ', h('span', { class: 'd' }, String(due))),
      h('button', { onclick: prev, disabled: n <= card.from, 'aria-label': 'Previous page' }, '‹'),
      h('span', { class: 'muted small' }, `Page ${n} (${n - card.from + 1} of ${card.to - card.from + 1})`),
      ...(n < card.to ? [h('button', { class: 'primary', onclick: next }, 'Next Page ›')]
        : [answers(card, o, rate)]));
    await view.show(n, anchor);
  });

  const rate = safe(async (rating) => {
    if (busy) return;
    busy = true;
    try {
      const before = card, after = S.review(card, rating, optsOf(bookOf(card.bookId)), today());
      const entry = { id: uid(), cardId: card.id, bookId: card.bookId, day: today(), at: Date.now(), rating, pages: card.to - card.from + 1 };
      await db.write(['cards', 'log'], (tx) => { tx.cards.put(after); tx.log.put(entry); });
      undo = { kind: 'cards', before, logId: entry.id };
      cards = cards.map((c) => (c.id === after.id ? after : c));
      if (mine === routeId) await start();
    } finally { busy = false; }
  });
  await start();
}

/** kind: what was just finished, 'cards' (pages) or 'flash'. The other kind may still be waiting. */
function finished(home, kind, undoLast) {
  const id = home.split('/')[2] || 'all', { list } = scopeOf(id), all = home === '#/';
  const pages = kind === 'flash' ? S.queue(cardsIn(list), today()).length : 0, plan = flashIn(list), quiz = kind === 'cards' ? flashCount(list) : 0;
  const more = kind === 'flash' ? Math.min(20, plan.waiting) : 0;
  page('', h('div', { class: 'wrap center' }, h('h1', {}, 'Congratulations!'),
    h('p', {}, pages ? `All flashcards are done. ${plural(pages, 'page set')} left to revise.` : quiz ? `All pages are done. ${plural(quiz, 'flashcard')} left.`
      : all ? 'You have finished all revision for today.' : 'You have finished this for now.'),
    more ? h('p', { class: 'muted small' }, `${plural(plan.waiting, 'more highlight')} not asked yet. Up to ${settings.newCards} new ones come each day.`) : null,
    h('div', { class: 'row mid' },
      undo?.kind === kind ? h('button', { onclick: undoLast }, 'Undo last answer') : null,
      more ? h('button', { onclick: safe(async () => { const t = today(); await saveSettings({ moreNew: { day: t, n: (settings.moreNew?.day === t ? settings.moreNew.n : 0) + more } }); route(); }) }, `${more} more today`) : null,
      pages ? h('button', { class: 'primary', onclick: () => go(`#/study/${id}`) }, 'Study pages') : null,
      quiz ? h('button', { class: 'primary', onclick: () => go(`#/cards/${id}`) }, `Flashcards (${quiz})`) : null,
      h('button', { class: pages || quiz ? '' : 'primary', onclick: () => go(home) }, all ? 'Decks' : 'Back'))));
}

/** Flashcards from highlights. id: a deck, a file or 'all'. */
async function cardsView(id, mine) {
  const { list, home } = scopeOf(id), turns = new Map(), now = () => flashIn(list);
  let card = null, m = null, shown = null, open = false, busy = false, shell, stage, bar, unbind = null;
  cleanup = () => { unbind?.(); closePdfs(); };

  const undoLast = safe(async () => {
    if (undo?.kind !== 'flash' || busy) return;
    const u = undo; undo = null;
    await db.write(['flash', 'log'], (tx) => { if (u.before) tx.flash.put(u.before); else tx.flash.delete(u.id); tx.log.delete(u.logId); });
    if (u.before) flash.set(u.id, u.before); else flash.delete(u.id);
    toast('Answer undone');
    await start(u.id);
  });

  const start = async (want) => {
    unbind?.(); unbind = null;
    const queue = F.queue(now(), turns);
    card = queue.find((c) => c.id === want) || queue[0];
    if (!card) return finished(home, 'flash', undoLast);
    m = marks.find((x) => x.id === card.id); open = false;
    const book = bookOf(m.bookId);
    shell = readerShell(book.title, () => go(home));
    ({ stage, bar } = shell);
    stage.classList.add('desk');
    shell.tools.append(iconButton('speak', 'Read aloud', () => { const t = shown?.say(); if (t) hl.speak(t); else toast('There is no text to read here'); }), iconButton('note', 'Edit this flashcard (E)', edit));
    shell.state.redraw = draw;
    unbind = bindReader(stage, { next: () => show(), prev() {}, redraw() {}, key(e) {
      const onButton = /^(BUTTON|A)$/.test(e.target.tagName);
      if (e.ctrlKey || e.metaKey) { if (e.key.toLowerCase() !== 'z') return false; undoLast(); return true; }
      if ((e.key === ' ' || e.key === 'Enter') && !onButton) { if (open) rate('good'); else show(); return true; }
      if (e.key.toLowerCase() === 'e') { edit(); return true; }
      if (open && /^[1-4]$/.test(e.key)) { rate(RATINGS[e.key - 1][0]); return true; }
      return false;
    } });
    await improve(m, book).catch((e) => console.warn('Could not look around the highlights', e)); // the card still works
    if (mine === routeId) draw();
  };

  const draw = () => {
    const back = `#/cards/${id}`, face = full(m), size = settings.font / 100;
    shown = cardFace(face, { opened: () => show(), look: { zoom: settings.zoom, invert: settings.invertPdf },
      source: h('button', { class: 'link small source', onclick: () => { returnTo = back; go(`#/read/${m.bookId}/${m.page}/${m.id}`); } }, `${bookOf(m.bookId).title} · page ${m.page} ›`) });
    shown.el.style.fontSize = `${size}em`;
    if (settings.readFont === 'sans') shown.el.classList.add('sans');
    if (settings.spacing) shown.el.style.setProperty('--lead', settings.spacing);
    shell.state.isPdf = F.onPage(face); // which sizes the Aa button offers
    stage.replaceChildren(shown.el);
    stage.scrollTo(0, 0);
    if (open) shown.reveal();
    drawBar();
  };
  const drawBar = () => {
    const { fresh, learn, due } = now(), n = (l, cls) => h('span', { class: cls }, String(l.length));
    bar.replaceChildren(undoButton('flash', undoLast),
      h('span', { class: 'small', title: 'New + answered Again + due' }, n(fresh, 'n'), ' + ', n(learn, 'l'), ' + ', n(due, 'd')),
      open ? answers(card, optsOf(bookOf(m.bookId)), rate) : h('button', { class: 'primary', onclick: show }, 'Show Answer'));
  };
  const show = () => { if (!open && shown) { open = true; shown.reveal(); drawBar(); } };
  const edit = () => { const was = card.id; hl.editNote(m, () => { if (F.isCard(m)) draw(); else if (was === card.id) start(); }, false); };

  const rate = safe(async (rating) => {
    if (busy) return;
    busy = true;
    try {
      const before = flash.get(card.id), t = today();
      const after = { ...S.review(card, rating, optsOf(bookOf(card.bookId)), t), first: before?.first ?? t };
      const entry = { id: uid(), cardId: card.id, bookId: card.bookId, day: t, at: Date.now(), rating }; // no pages: that tells it from a page review
      await db.write(['flash', 'log'], (tx) => { tx.flash.put(after); tx.log.put(entry); });
      flash.set(after.id, after); turns.set(after.id, entry.at);
      undo = { kind: 'flash', id: card.id, before, logId: entry.id };
      hl.stopSpeaking();
      if (mine === routeId) await start();
    } finally { busy = false; }
  });
  await start();
}

// ---------- browse / stats ----------
function browseView() {
  const search = h('input', { type: 'search', placeholder: 'Search by deck or file name', style: 'width:100%;margin-bottom:12px', 'aria-label': 'Search' });
  const body = h('tbody');
  const fill = () => {
    const q = search.value.trim().toLowerCase();
    const list = cards.filter((c) => { const b = bookOf(c.bookId); return b && `${deckOf(b)?.name || ''} ${b.title}`.toLowerCase().includes(q); })
      .sort((a, b) => (a.done || a.suspended) - (b.done || b.suspended) || a.due - b.due || a.from - b.from);
    body.replaceChildren(...(list.length ? list.map(cardRow(true)) : [h('tr', {}, h('td', { colspan: 6, class: 'muted' }, cards.length ? 'No match' : 'No pages in revision yet. Read a few pages first.'))]));
  };
  search.addEventListener('input', fill);
  fill();
  page('Browse', h('div', { class: 'wrap wide' }, search, h('div', { class: 'box scroll' }, h('table', { class: 'browse' },
    h('thead', {}, h('tr', {}, ['File', 'Pages', 'Next revision', 'Step', 'Reviews', ''].map((x) => h('th', {}, x)))), body))));
}

async function statsView() {
  const log = await db.all('log'), t = today();
  const days = new Set(log.map((l) => l.day));
  let streak = 0;
  for (let d = days.has(t) ? t : t - 1; days.has(d); d--) streak++;
  const now = log.filter((l) => l.day === t && l.pages), quizzed = log.filter((l) => l.day === t && !l.pages).length;
  const tile = (v, label) => h('div', { class: 'box' }, h('b', {}, String(v)), label);
  const active = cards.filter((c) => !c.done && !c.suspended);
  const upcoming = Map.groupBy ? Map.groupBy(active, (c) => Math.max(c.due, t)) : active.reduce((m, c) => { const k = Math.max(c.due, t); m.set(k, [...(m.get(k) || []), c]); return m; }, new Map());
  const later = new Map(), plan = flashIn(books);
  const add = (day, n) => { if (n) { later.set(day, (later.get(day) || 0) + n); if (!upcoming.has(day)) upcoming.set(day, []); } };
  for (const m of marks) {
    const b = bookOf(m.bookId), c = b && flashOn(b) && F.isCard(m) && (flash.get(m.id) || firstCard(m));
    if (c && !c.done && (c.reps || c.due > t)) add(Math.max(c.due, t), 1);
  }
  add(t, plan.fresh.length);
  const pagesIn = books.reduce((s, b) => s + b.total - unread(b), 0);
  page('Stats', h('div', { class: 'wrap' },
    h('div', { class: 'tiles' }, tile(now.length, 'sets revised today'), tile(now.reduce((s, l) => s + l.pages, 0), 'pages revised today'),
      tile(quizzed, 'flashcards today'), tile(streak, 'day streak'), tile(pagesIn, 'pages in revision'), tile(flash.size, 'flashcards in revision')),
    h('div', { class: 'box scroll' }, h('h2', {}, 'Coming up'),
      upcoming.size ? h('table', { class: 'browse' }, h('tbody', {}, [...upcoming].sort((a, b) => a[0] - b[0]).slice(0, 30).map(([day, cs]) =>
        h('tr', {}, h('td', { style: 'white-space:nowrap;vertical-align:top' }, whenText(day)),
          h('td', {}, cs.map((c) => h('div', {}, `${bookOf(c.bookId)?.title ?? ''}: ${S.fmtRange([c.from, c.to])}`)), later.has(day) ? h('div', {}, plural(later.get(day), 'flashcard')) : null)))))
        : h('p', { class: 'muted' }, 'Nothing scheduled yet.'),
      plan.waiting ? h('p', { class: 'muted small' }, `${plural(plan.waiting, 'highlight')} not asked yet, up to ${settings.newCards} new ones come each day.`) : null)));
}

// ---------- settings ----------
function settingsView() {
  const ed = scheduleEditor(settings);
  const move = h('input', { type: 'checkbox' });
  const field = (label, el, hint) => h('label', { class: 'field' }, h('span', {}, label), el, hint ? h('span', { class: 'muted small', style: 'font-weight:400' }, hint) : null);
  const theme = h('select', { onchange: safe(() => saveSettings({ theme: theme.value })) }, ['auto', 'light', 'sepia', 'dark', 'black'].map((x) => h('option', { value: x }, x[0].toUpperCase() + x.slice(1))));
  theme.value = settings.theme;
  const number = (key, min, max) => {
    const el = h('input', { type: 'number', min, max, value: settings[key] });
    el.addEventListener('change', safe(async () => {
      const v = Math.round(+el.value);
      if (el.value === '' || !(v >= min && v <= max)) { el.value = settings[key]; toast(`Enter a number from ${min} to ${max}`); return; }
      await saveSettings({ [key]: v }); toast('Saved');
    }));
    return el;
  };
  const quiz = h('input', { type: 'checkbox', onchange: safe(() => saveSettings({ flash: quiz.checked })) });
  quiz.checked = settings.flash;
  const invert = h('input', { type: 'checkbox', onchange: safe(() => saveSettings({ invertPdf: invert.checked })) });
  invert.checked = settings.invertPdf;
  const time = h('input', { type: 'time', value: '20:00' });

  page('Settings', h('div', { class: 'wrap' },
    h('section', { class: 'box' }, h('h2', {}, 'Spaced repetition'), ed.el,
      h('label', { class: 'check' }, move, h('span', {}, 'Also move what is already waiting to these steps')),
      h('button', { class: 'primary', onclick: safe(async () => {
        const v = ed.value();
        await db.write(['kv', 'cards', 'flash'], (tx) => {
          tx.kv.put({ ...settings, ...v, sharedMod: Date.now() });
          if (move.checked) reschedule(tx, books.filter((b) => optsOf(b) === settings), v);
        });
        await load(); toast('Saved');
      }) }, 'Save steps'),
      h('p', { class: 'muted small' }, 'A deck or a file can have its own steps: use the ⚙ next to it.')),
    h('section', { class: 'box' }, h('h2', {}, 'Flashcards'),
      h('label', { class: 'check' }, quiz, h('span', {}, 'Ask me my highlights as flashcards')),
      h('p', { class: 'muted small', style: 'margin-top:-6px' }, 'Words are hidden, and you recall them. They come back on the steps above. A deck or a file can have its own choice: use the ⚙ next to it.'),
      field('New flashcards a day', number('newCards', 0, 999), 'Highlights that were never asked before. The latest come first.')),
    syncSection(),
    h('section', { class: 'box' }, h('h2', {}, 'Reading'),
      field('Theme', theme),
      h('label', { class: 'check' }, invert, h('span', {}, 'Darken PDF pages in dark theme')),
      field('Letters per page', number('pageChars', 400, 10000), 'For EPUB, Word, HTML and TXT. Applies to files you add from now on.'),
      field('New day starts at (hour, 0-12)', number('rollover', 0, 12), 'With 4, reading at 1 am still counts as the previous day.')),
    h('section', { class: 'box' }, h('h2', {}, 'Daily reminder'),
      h('p', { class: 'muted small' }, 'Downloads a calendar file. Open it once, and your phone or computer calendar reminds you every day.'),
      h('div', { class: 'row' }, time, h('button', { onclick: () => reminder(time.value || '20:00') }, 'Get reminder'))),
    h('section', { class: 'box' }, h('h2', {}, 'Backup'),
      h('p', { class: 'muted small' }, 'Without sync, books and progress are stored only in this browser, and clearing site data deletes them. Save a backup now and then. Sync details are not part of the backup.'),
      h('div', { class: 'row' }, h('button', { onclick: safe(backup) }, 'Save backup'), h('button', { onclick: pickBackup }, 'Restore backup')))));
}

// ---------- sync ----------
const syncing = { on: false, running: false, dirty: false, last: 0, error: '', status: '', timer: 0 };
db.events.changed = () => { syncing.dirty = true; };

function showSync() {
  const b = document.getElementById('sync');
  if (b) {
    b.textContent = syncing.running ? 'Syncing…' : syncing.error ? 'Sync !' : 'Sync';
    b.className = syncing.error && !syncing.running ? 'l' : '';
    b.title = syncing.error || (syncing.on ? 'Sync with your other devices' : 'Set up sync');
  }
  const line = document.getElementById('syncstatus');
  if (line) {
    line.className = syncing.error && !syncing.running ? 'error' : 'muted small';
    line.textContent = syncing.running ? syncing.status || 'Syncing…' : syncing.error
      || (syncing.last ? `Last synced at ${new Date(syncing.last).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` : 'Not synced yet');
  }
}

async function runSync(manual = false) {
  if (!syncing.on || syncing.running) return;
  syncing.running = true; syncing.dirty = false; syncing.status = ''; showSync();
  try {
    const job = () => remote.sync((t) => { syncing.status = t; showSync(); });
    const r = await (navigator.locks ? navigator.locks.request('page-repeat-sync', job) : job()); // one tab at a time
    if (!r) { syncing.on = false; return; }
    syncing.error = r.skipped.length ? `Too large to sync (over 70 MB): ${r.skipped.join(', ')}` : '';
    syncing.last = Date.now();
    if (manual) toast(syncing.error || 'Synced', syncing.error ? 8000 : 2000);
    if (r.changed && !document.querySelector('dialog[open]') && !location.hash.startsWith('#/settings')) route();
  } catch (e) {
    syncing.dirty = true;
    syncing.error = e instanceof remote.SyncError ? e.message : `Sync failed: ${e?.name === 'QuotaExceededError' ? 'not enough storage in this browser' : e?.message || e}`;
    console.error(e);
    if (manual) toast(syncing.error, 8000);
  } finally { syncing.running = false; showSync(); }
}
/** A few seconds after a change, but not while reading: every page turn would become a commit. */
function syncSoon() {
  clearTimeout(syncing.timer);
  if (syncing.on && syncing.dirty && !inReader()) syncing.timer = setTimeout(runSync, 4000);
}
setInterval(() => { if (syncing.dirty && !inReader()) runSync(); }, 60000);
addEventListener('online', () => runSync());

function openSyncSettings() {
  if (location.hash.startsWith('#/settings')) document.getElementById('syncbox')?.scrollIntoView();
  else go('#/settings/sync');
}

function syncSection() {
  const box = h('section', { class: 'box', id: 'syncbox' });
  const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);
  const draw = safe(async () => {
    const cfg = await remote.config();
    if (cfg) {
      box.replaceChildren(h('h2', {}, 'Sync'), h('p', {}, `Syncing with ${cfg.repo}`), h('p', { id: 'syncstatus', class: 'muted small' }),
        h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => runSync(true) }, 'Sync now'),
          h('button', { onclick: safe(async () => {
            if (!await confirmBox('Turn off sync?', 'Your books stay on this device and in the repository. The token is removed from this browser.', 'Turn off')) return;
            await remote.disconnect(); Object.assign(syncing, { on: false, error: '', last: 0 }); showSync(); draw();
          }) }, 'Turn off')));
      showSync();
      return;
    }
    const repo = h('input', { placeholder: 'yourname/page-repeat-data', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
    const token = h('input', { type: 'password', autocomplete: 'off', placeholder: 'github_pat_…' });
    const err = h('p', { class: 'error' });
    const btn = h('button', { class: 'primary', onclick: async () => {
      btn.disabled = true; err.textContent = '';
      try {
        await remote.connect(repo.value, token.value);
        syncing.on = true;
        await draw();
        await runSync(true);
      } catch (e) { err.textContent = e.message; } finally { btn.disabled = false; }
    } }, 'Connect');
    box.replaceChildren(h('h2', {}, 'Sync'),
      h('p', { class: 'muted small' }, 'Keeps your phone and laptop the same, through a private GitHub repository that only you can see.'),
      h('ol', { class: 'small steps' },
        h('li', {}, link('https://github.com/new?name=page-repeat-data&visibility=private', 'Create a private repository'), ' called page-repeat-data. Skip this on your second device.'),
        h('li', {}, link('https://github.com/settings/personal-access-tokens/new?name=Page+Repeat&contents=write', 'Create a token'), '. Under Repository access choose "Only select repositories" and pick page-repeat-data. Under Permissions, Contents must be "Read and write".'),
        h('li', {}, 'Enter both here. Do the same on each device; each can have its own token.')),
      h('label', { class: 'field' }, h('span', {}, 'Repository'), repo),
      h('label', { class: 'field' }, h('span', {}, 'Token'), token),
      h('p', { class: 'muted small', style: 'margin-top:-6px' }, 'The token is kept only in this browser and sent only to GitHub. Do not set this up on a shared computer.'), err, btn);
  });
  draw().then(() => { if (location.hash === '#/settings/sync') box.scrollIntoView(); });
  return box;
}

function reminder(hhmm) {
  const p = (n) => String(n).padStart(2, '0'), d = new Date();
  const start = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}T${hhmm.replace(':', '')}00`;
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//page-repeat//EN', 'BEGIN:VEVENT', `UID:${uid()}@page-repeat`,
    `DTSTAMP:${d.toISOString().replace(/[-:]|\.\d+/g, '')}`, `DTSTART:${start}`, 'DURATION:PT15M', 'RRULE:FREQ=DAILY', 'SUMMARY:Page Repeat: revise today\'s pages',
    `URL:${location.origin}${location.pathname}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Revise today\'s pages', 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
  download(new Blob([ics], { type: 'text/calendar' }), 'page-repeat-reminder.ics');
}

async function backup() {
  toast('Preparing backup…', 600000);
  const zip = new (await loadZip())();
  zip.file('data.json', JSON.stringify({ app: 'page-repeat', version: 4, decks, books, marks, cards, flash: [...flash.values()], log: await db.all('log'), settings }));
  for (const b of books) {
    const { pdf, ...rest } = await db.get('contents', b.id);
    zip.file(`contents/${b.id}.json`, JSON.stringify(rest));
    if (pdf) zip.file(`contents/${b.id}.pdf`, await pdf.arrayBuffer());
  }
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  download(blob, `page-repeat-${dateText(today(), { year: 'numeric', month: 'short', day: 'numeric' }).replace(/[^\p{L}\p{N}]+/gu, '-')}.zip`);
  toast('Backup saved to your downloads');
}

function pickBackup() {
  const input = h('input', { type: 'file', accept: '.zip', hidden: true });
  input.addEventListener('change', () => { restore(input.files[0]); input.remove(); });
  document.body.append(input);
  input.click();
}
const restore = safe(async (file) => {
  if (!file) return;
  const bad = () => { throw new Error('This is not a Page Repeat backup'); };
  const zip = await (await loadZip()).loadAsync(file).catch(bad);
  let data;
  try { data = JSON.parse(await zip.file('data.json').async('string')); } catch { bad(); }
  if (data?.app !== 'page-repeat' || ![1, 2, 3, 4].includes(data.version) || ![data.books, data.cards, data.log, data.decks ?? [], data.marks ?? [], data.flash ?? []].every(Array.isArray)) bad();
  if ((books.length || decks.length) && !await confirmBox('Restore backup?', `This replaces the ${plural(books.length, 'file')} and all decks in this browser with the ${plural(data.books.length, 'file')} in the backup${syncing.on ? ', and on every device you sync' : ''}.`, 'Replace')) return;
  toast('Restoring…', 600000);
  const contents = [];
  for (const b of data.books) { // read everything before touching what is already stored
    const json = zip.file(`contents/${b.id}.json`), pdf = zip.file(`contents/${b.id}.pdf`);
    if (!json) throw new Error('This backup is incomplete, so nothing was changed');
    contents.push({ ...JSON.parse(await json.async('string')), id: b.id, ...(pdf && { pdf: new Blob([await pdf.async('arraybuffer')], { type: 'application/pdf' }) }) });
  }
  const current = {};
  for (const name of SYNCED) current[name] = (await db.all(name)).map((x) => x.id);
  await db.write([...SYNCED, 'contents', 'kv'], (tx) => {
    tx.contents.clear();
    contents.forEach((x) => tx.contents.put(x));
    for (const name of SYNCED) {
      const list = data[name] || [], keep = new Set(list.map((x) => x.id)); // older backups have no decks, highlights or flashcards
      current[name].filter((id) => !keep.has(id)).forEach((id) => tx[name].delete(id));
      list.forEach((x) => tx[name].put(x));
    }
    tx.kv.put({ ...DEFAULTS, ...data.settings, key: 'settings', sharedMod: Date.now() });
  });
  undo = null;
  toast('Backup restored');
  go('#/');
});

// ---------- start ----------
db.events.blocked = () => toast('Page Repeat was updated. Close its other tabs to continue', 600000);
// Refresh lists when the app is reopened, so a new day's pages appear.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (syncing.dirty) runSync(); return; }
  if (!inReader() && !document.querySelector('dialog[open]') && !location.hash.startsWith('#/settings')) route();
  if (Date.now() - syncing.last > 30000) runSync();
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
route();
remote.config().then((c) => { syncing.on = !!c; runSync(); }).catch(fail);
