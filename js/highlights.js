// Everything the user sees around highlights: the pop-up toolbar, note editor, lists, export, quote cards.
import { h, uid, plural, toast, safe, dialog, download, icon, iconButton, copyText } from './ui.js';
import { COLORS, colorOf, currentRange, toOffsets, readable, createLayer, areaPicker, crop } from './marks.js';
import { blanks, face, onPage, words } from './flashcards.js';
import * as out from './export.js';
import { CARD_THEMES, drawCard, coverImage } from './card.js';
import { loadZip, importFile } from './importers.js';
import { annotate } from './pdfmarks.js';
import { highlightedEpub } from './bookepub.js';
import { highlightedDocx } from './bookdocx.js';
import { highlightedHtml } from './bookhtml.js';
import { highlightedTxt } from './booktxt.js';
import { bookText } from './place.js';
import * as db from './db.js';

/**
 * app: { marks(), books(), bookOf(id), deckOf(book), decks(), settings(), saveSettings(), save(mark), isDark(), go(hash),
 * remove(mark) -> function that brings it back, flashOn(book), full(mark) -> with the words around it, next(mark) -> when its flashcard comes,
 * mend(mark) -> resolves when the broken text of a PDF is repaired }
 */
let app;
export const init = (x) => { app = x; };

const name = (c) => c[0].toUpperCase() + c.slice(1);
export const marksOf = (bookId) => app.marks().filter((m) => m.bookId === bookId).sort(byPlace);
const byPlace = (a, b) => a.page - b.page || (a.start ?? 1e9) - (b.start ?? 1e9) || a.created - b.created;
const sourceOf = (m) => `${app.bookOf(m.bookId)?.title ?? ''} · p. ${m.page}`;

// ---------- pop-up toolbar ----------
let pop = null;
export function closePop() { pop?.el.remove(); pop?.stop.abort(); pop = null; }

function openPop(getRect, kids, onKey) {
  closePop();
  const el = h('div', { class: 'pop', role: 'toolbar', 'aria-label': 'Highlight' }, kids);
  el.addEventListener('pointerdown', (e) => e.preventDefault()); // keep the selection
  document.body.append(el);
  const place = () => {
    const r = getRect();
    if (!r || matchMedia('(pointer: coarse)').matches) return; // on phones it sits at the bottom, clear of the system menu
    const w = el.offsetWidth, tall = el.offsetHeight;
    const y = r.top - tall - 10 > 50 ? r.top - tall - 10 : r.bottom + 10;
    el.style.left = `${Math.min(innerWidth - w - 8, Math.max(8, r.left + r.width / 2 - w / 2))}px`;
    el.style.top = `${Math.min(innerHeight - tall - 8, Math.max(54, y))}px`;
  };
  place();
  const stop = new AbortController(), o = { signal: stop.signal, capture: true };
  document.addEventListener('scroll', place, o);
  document.addEventListener('keydown', (e) => {
    if (document.querySelector('dialog[open]')) return;
    if (e.key === 'Escape') { e.stopPropagation(); closePop(); document.getSelection().removeAllRanges(); return; }
    if (!e.ctrlKey && !e.metaKey && !e.altKey && onKey(e.key.toLowerCase())) { e.preventDefault(); e.stopPropagation(); }
  }, o);
  pop = { el, stop, place };
}

const swatches = (current, pick) => h('div', { class: 'swatches' }, Object.entries(COLORS).map(([k, v], i) =>
  h('button', { class: 'swatch', type: 'button', style: `--c:${v}`, title: `${name(k)} (${i + 1})`, 'aria-label': name(k), 'aria-pressed': String(k === current), onclick: () => pick(k) })));

export function speak(text) {
  if (!('speechSynthesis' in window)) { toast('This browser cannot read aloud'); return; }
  if (speechSynthesis.speaking) { speechSynthesis.cancel(); return; }
  const u = new SpeechSynthesisUtterance(text);
  u.lang = /[\u0900-\u097f]/.test(text) ? 'hi-IN' : 'en-IN';
  speechSynthesis.speak(u);
}
export const stopSpeaking = () => window.speechSynthesis?.cancel();
const translate = (text) => window.open(`https://translate.google.com/?sl=auto&tl=${/[\u0900-\u097f]/.test(text) ? 'en' : 'hi'}&text=${encodeURIComponent(text.slice(0, 1500))}&op=translate`, '_blank', 'noopener,noreferrer');

const textTools = (quote) => [iconButton('copy', 'Copy', () => copyText(quote)), iconButton('speak', 'Read aloud', () => speak(quote)),
  iconButton('translate', 'Translate (opens Google Translate)', () => translate(quote))];

function markPop(m, getRect, changed) {
  const update = safe(async (patch) => { Object.assign(m, patch); await app.save(m); changed(); markPop(m, getRect, changed); });
  const keys = Object.keys(COLORS);
  const edit = () => { closePop(); editNote(m, changed); };
  const remove = safe(async () => {
    closePop();
    const back = await app.remove(m); changed();
    toastUndo('Highlight deleted', async () => { await back(); changed(); });
  });
  openPop(getRect, [
    swatches(m.color, (color) => update({ color })), h('i', { class: 'sep' }),
    m.box ? null : iconButton('line', 'Underline', () => update({ style: m.style === 'line' ? 'fill' : 'line' }), { 'aria-pressed': String(m.style === 'line') }),
    iconButton('note', m.note ? 'Edit note' : 'Add note', edit),
    ...(m.quote ? [...textTools(m.quote), iconButton('card', 'Make a picture', () => { closePop(); cardDialog(m); })] : []),
    iconButton('trash', 'Delete highlight', remove),
    m.note ? h('p', { class: 'popnote' }, m.note) : null,
  ], (k) => {
    if (keys[k - 1]) { update({ color: keys[k - 1] }); return true; }
    if (k === 'n') { edit(); return true; }
    if (k === 'delete' || k === 'backspace') { remove(); return true; }
    return false;
  });
}

function toastUndo(msg, undo) {
  toast(msg, 6000);
  document.getElementById('toast').append(h('button', { class: 'plain', onclick: safe(async () => { await undo(); toast('Restored', 1500); }) }, 'Undo'));
}

// ---------- on the page ----------
/**
 * Adds highlighting to a rendered page. wrap: positioned box; text: element with the page's words;
 * root: document or shadow root; canvas: the PDF page's canvas, if any; around({start, end}, quote): what to save with it: the sentence
 * around it, and the right words where a PDF gives them broken.
 */
export function attach({ book, page, wrap, text, root, canvas, study, around }) {
  const hiding = () => !!study && app.settings().hideMarks;
  const layer = createLayer({ wrap, text, hiding, dark: app.isDark,
    marks: () => app.marks().filter((m) => m.bookId === book.id && m.page === page),
    onPick: (m, rect) => markPop(m, rect, layer.draw) });
  const stop = new AbortController(), o = { signal: stop.signal };
  const isPdf = !!canvas;

  const create = safe(async (extra, thenNote) => {
    const { markColor, markStyle } = app.settings();
    const m = { id: uid(), bookId: book.id, page, color: markColor, style: markStyle, note: '', created: Date.now(), ...extra };
    await app.save(m);
    closePop();
    document.getSelection().removeAllRanges();
    layer.draw();
    if (m.color !== markColor) await app.saveSettings({ markColor: m.color });
    const mended = isPdf && m.quote && m.v < 4 ? app.mend(m).catch((e) => console.warn('Could not read this text', e)) : null;
    if (thenNote) editNote(m, layer.draw, true, mended);
  });

  function offer() {
    if (stop.signal.aborted || document.querySelector('dialog[open]')) return;
    const range = currentRange(root), at = range && toOffsets(range, text);
    if (!at) { if (pop?.selection) closePop(); return; }
    const full = text.textContent, quote = readable(text, at, isPdf);
    if (!quote) return;
    const extra = { ...at, text: full.slice(at.start, at.end), quote, v: 2, ...around(at, quote) };
    const keys = Object.keys(COLORS), copy = range.cloneRange();
    openPop(() => copy.getBoundingClientRect(), [
      swatches(null, (color) => create({ ...extra, color })), h('i', { class: 'sep' }),
      iconButton('line', 'Underline', () => create({ ...extra, style: 'line' })),
      iconButton('note', 'Highlight and add note', () => create(extra, true)), ...textTools(extra.quote),
    ], (k) => {
      if (keys[k - 1]) { create({ ...extra, color: keys[k - 1] }); return true; }
      if (k === 'h') { create(extra); return true; }
      if (k === 'n') { create(extra, true); return true; }
      return false;
    });
    pop.selection = true;
  }
  let timer, down = false;
  const later = (ms) => { clearTimeout(timer); timer = setTimeout(() => { if (!down) offer(); }, ms); };
  document.addEventListener('pointerdown', (e) => {
    if (e.target.closest?.('.pop')) return;
    down = e.pointerType === 'mouse';
    if (pop && !pop.selection) closePop();
  }, { ...o, capture: true });
  if (isPdf) document.addEventListener('copy', (e) => { // Ctrl+C gives the right words too
    const range = currentRange(root), at = range && !e.target.closest?.('dialog, input, textarea') && toOffsets(range, text), said = at && around(at, null);
    if (said?.quote) { e.clipboardData.setData('text/plain', said.quote); e.preventDefault(); }
  }, o);
  document.addEventListener('pointerup', () => { down = false; later(20); }, o);
  document.addEventListener('selectionchange', () => later(250), o);
  document.addEventListener('keyup', (e) => { if (e.shiftKey || e.key === 'Shift') later(20); }, o);

  let stopArea = null;
  return {
    layer,
    toggleArea() {
      if (stopArea) { stopArea(); stopArea = null; return; }
      toast('Drag a box around what you want to keep');
      stopArea = areaPicker(wrap, (box) => { stopArea = null; create({ box, img: crop(canvas, box), quote: '' }); });
    },
    destroy() { clearTimeout(timer); stop.abort(); layer.destroy(); stopArea?.(); closePop(); },
  };
}

// ---------- note editor ----------
export function quoteView(m) {
  const img = m.img && /^data:image\/jpeg;base64,/.test(m.img) ? h('img', { src: m.img, alt: `Part of page ${m.page}` }) : null;
  return img || h('blockquote', { class: m.style === 'line' ? 'under' : '' }, h('span', {}, m.quote));
}

/** The highlight with its words as switches: pressed ones are hidden on the flashcard. */
function wordPicker(quote, chosen, toggle) {
  const kids = [];
  let at = 0;
  words(quote).forEach((w, i) => {
    const from = quote.indexOf(w, at);
    kids.push(quote.slice(at, from), h('button', { class: 'word', type: 'button', 'aria-pressed': String(chosen.includes(i)), onclick: (e) => e.target.setAttribute('aria-pressed', String(toggle(i))) }, w));
    at = from + w.length;
  });
  return h('blockquote', { class: 'words' }, kids);
}

/** typing: open the keyboard at once. mended: promise, when the words are still being read from the page. */
export function editNote(m, changed = () => {}, typing = true, mended = null) {
  let color = m.color, fixing = null, own = m.blanks?.length ? m.blanks : null; // own: indexes of the words the user chose to hide
  const cards = app.flashOn(app.bookOf(m.bookId)), pdf = app.bookOf(m.bookId)?.type === 'pdf' && !!m.quote;
  const check = (on, text) => { const box = h('input', { type: 'checkbox', onchange: () => paint() }); box.checked = on; return [box, h('label', { class: 'check' }, box, h('span', {}, text))]; };
  const [ask, askRow] = check(!m.skip, 'Ask me this on a flashcard'), [page, pageRow] = check(onPage(app.full(m)), 'Show it there as a picture of the page');
  const note = h('textarea', { rows: 4, placeholder: 'Your thoughts, a memory trick… End it with ? to make it the question on the flashcard.', 'aria-label': 'Note' });
  note.value = m.note || '';
  const holder = h('div', { class: 'edit', style: `--c:${colorOf(m)}` }), hint = h('p', { class: 'muted small', style: 'margin:0' });
  const draft = () => ({ ...app.full(m), ...(fixing && { quote: fixing.value.trim() || m.quote }), note: note.value.trim(), blanks: own, look: page.checked ? 'page' : 'text' });
  const paint = () => {
    const f = cards && ask.checked ? face(draft()) : null, pick = f?.ask === 'text' && !fixing;
    const toggle = (i) => {
      const now = own || blanks(draft());
      own = now.includes(i) ? now.filter((x) => x !== i) : [...now, i].sort((a, b) => a - b);
      explain();
      return own.includes(i);
    };
    const explain = () => hint.replaceChildren(...(!f ? [] : f.ask === 'note' ? ['Your note is the question, and the highlight is the answer.']
      : f.ask === 'picture' ? [note.value.trim() ? 'The picture is asked, and your note is the answer.' : 'Add a note to get a flashcard: the picture is asked, and your note is the answer.']
        : !pick ? [] : own && !own.length ? ['No word is marked, so they will be chosen for you.']
          : ['The marked words are hidden on the flashcard. Tap a word to change that. ', own ? h('button', { class: 'link', type: 'button', onclick: () => { own = null; paint(); } }, 'Choose for me') : '']));
    holder.style.setProperty('--c', COLORS[color]);
    holder.replaceChildren(pick ? wordPicker(m.quote, blanks(draft()), toggle) : fixing || quoteView(m), fixing ? '' : hint,
      pdf && !fixing ? h('p', { class: 'small', style: 'margin:0' }, h('button', { class: 'link', type: 'button', onclick: () => { fixing = h('textarea', { rows: 3, 'aria-label': 'Highlighted text' }); fixing.value = m.quote; paint(); fixing.focus(); } }, 'Correct the text')) : '', swatches(color, (c) => { color = c; paint(); }));
    pageRow.hidden = !cards || !pdf || !ask.checked;
    askRow.hidden = !cards;
    explain();
  };
  let last = '';
  note.addEventListener('input', () => { const kind = JSON.stringify([!!note.value.trim(), face(draft()).ask]); if (kind !== last) { last = kind; paint(); } });
  paint();
  mended?.then(() => { if (d.open && !fixing) { own = null; paint(); } });
  const save = safe(async () => {
    const typed = fixing?.value.trim();
    if (typed && typed !== m.quote) { Object.assign(m, { raw: m.raw || m.quote, quote: typed, v: 4, read: false }); own = null; }
    Object.assign(m, { note: note.value.trim(), color, skip: !ask.checked, blanks: own?.length ? own : undefined,
      look: pdf && page.checked !== !!app.full(m).scan ? (page.checked ? 'page' : 'text') : undefined });
    await app.save(m); d.close(); changed();
  });
  note.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save(); });
  const d = dialog('Note', h('p', { class: 'muted small', style: 'margin:-8px 0 10px' }, sourceOf(m)), holder, note, h('div', { class: 'cardopts' }, askRow, pageRow),
    h('div', { class: 'row', style: 'margin-top:14px' }, h('button', { onclick: () => d.close() }, 'Cancel'), h('button', { class: 'primary', onclick: save }, 'Save')));
  if (typing || !matchMedia('(pointer: coarse)').matches) note.focus();
}

// ---------- lists ----------
function markCard(m, { onOpen, changed, brief }) {
  const book = app.bookOf(m.bookId), next = app.next(m);
  return h('article', { class: 'mark', style: `--c:${colorOf(m)}`, 'data-id': m.id },
    h('button', { class: 'quote', 'aria-label': `Open page ${m.page}`, onclick: () => onOpen(m) }, quoteView(m)),
    m.note ? h('p', { class: 'marknote' }, m.note) : null,
    h('footer', {}, h('span', { class: 'muted small' }, brief ? `Page ${m.page}` : `${book?.title ?? ''} · page ${m.page}`, next ? h('span', { class: 'next' }, ` · Flashcard: ${next}`) : null, m.read ? h('span', {}, ' · Read from the page image, may have mistakes') : null),
      h('span', { class: 'acts' },
        iconButton('note', 'Edit note', () => editNote(m, changed)),
        m.quote ? iconButton('copy', 'Copy', () => copyText(`${m.quote}\n— ${sourceOf(m)}`)) : null,
        m.quote ? iconButton('card', 'Make a picture', () => cardDialog(m)) : null,
        iconButton('trash', 'Delete highlight', safe(async () => {
          const back = await app.remove(m); changed();
          toastUndo('Highlight deleted', async () => { await back(); changed(); });
        })))));
}

const matches = (m, q) => `${m.quote} ${m.note} ${app.bookOf(m.bookId)?.title}`.toLowerCase().includes(q);

/** The Highlights screen. scope: a file or deck id, or undefined. onScope(id): called with it now and when it changes. */
export function library(scope, onScope) {
  let color = '', newest = false;
  const search = h('input', { type: 'search', placeholder: 'Search highlights and notes', 'aria-label': 'Search highlights' });
  const where = h('select', { 'aria-label': 'Deck or file' }, h('option', { value: '' }, 'All files'),
    app.decks().map((d) => h('option', { value: d.id }, `${d.name} (deck)`)), app.books().map((b) => h('option', { value: b.id }, b.title)));
  where.value = scope || '';
  if (where.selectedIndex < 0) where.value = '';
  const sort = h('select', { 'aria-label': 'Order' }, h('option', { value: '' }, 'Page order'), h('option', { value: 'new' }, 'Newest first'));
  const chips = h('div', { class: 'chips' }), list = h('div', { class: 'marklist' });
  const open = (m) => app.go(`#/read/${m.bookId}/${m.page}/${m.id}`);

  const inScope = () => app.marks().filter((m) => {
    const b = app.bookOf(m.bookId);
    return b && (!where.value || b.id === where.value || b.deckId === where.value) && matches(m, search.value.trim().toLowerCase());
  });
  const current = () => {
    const l = inScope().filter((m) => !color || m.color === color);
    const order = new Map(app.books().map((b, i) => [b.id, i]));
    return l.sort(newest ? (a, b) => b.created - a.created : (a, b) => order.get(a.bookId) - order.get(b.bookId) || byPlace(a, b));
  };
  const fill = () => {
    newest = sort.value === 'new';
    const all = inScope(), shown = current();
    chips.replaceChildren(...['', ...Object.keys(COLORS)].map((c) => {
      const n = c ? all.filter((m) => m.color === c).length : all.length;
      return h('button', { class: 'chip', style: c ? `--c:${COLORS[c]}` : '', 'aria-pressed': String(color === c), onclick: () => { color = c; fill(); } }, c ? h('i') : null, `${c ? name(c) : 'All'} ${n}`);
    }));
    list.replaceChildren(...(shown.length ? shown.map((m) => markCard(m, { onOpen: open, changed: fill }))
      : [h('div', { class: 'box center' }, h('p', {}, app.marks().length ? 'No highlights match' : 'No highlights yet'),
        app.marks().length ? null : h('p', { class: 'muted' }, 'Open a file and select some words. Pick a colour, and they are saved here.'))]));
  };
  [search, where, sort].forEach((x) => x.addEventListener('input', fill));
  where.addEventListener('input', () => onScope(where.value));
  fill();
  onScope(where.value);

  const pool = app.marks().filter((m) => m.quote && app.bookOf(m.bookId)).sort((a, b) => (a.id < b.id ? -1 : 1));
  const pick = !scope && pool.length > 2 ? pool[Math.floor(Date.now() / 864e5) % pool.length] : null;
  const el = h('div', { class: 'wrap' },
    pick ? h('button', { class: 'hero', onclick: () => open(pick) }, h('small', {}, 'Highlight of the day'), h('p', {}, pick.quote.length > 260 ? `${pick.quote.slice(0, 260)}…` : pick.quote), h('small', {}, sourceOf(pick))) : null,
    h('div', { class: 'filters' }, search, where, sort), chips, list);
  return { el, exportNow: () => exportDialog(current()) };
}

// ---------- side panel in the reader ----------
/** tabs: contents, highlights, search. jump(page, anchor, mark). unread: after a search, the scanned pages it could not look into; readPage(page, wanted) */
export function panel({ book, toc, jump, searchText, unread, readPage, changed }) {
  const body = h('div', { class: 'panelbody' });
  let run = 0;
  const go = (...a) => { d.close(); jump(...a); };
  const views = {
    Contents: () => (toc?.length ? toc.map((t) => h('button', { class: 'tocrow', style: `padding-left:${10 + Math.min(t.depth, 4) * 16}px`, onclick: () => go(t.page) }, h('span', {}, t.label), h('span', { class: 'muted' }, String(t.page))))
      : [h('p', { class: 'muted' }, 'This file has no contents list.')]),
    Highlights: () => {
      const l = marksOf(book.id), redo = () => { show('Highlights'); changed(); };
      return l.length ? [...l.map((m) => markCard(m, { brief: true, changed: redo, onOpen: () => go(m.page, null, m) })), h('button', { onclick: () => exportDialog(l) }, icon('export'), ' Export')]
        : [h('p', { class: 'muted' }, 'Select words on a page to highlight them.')];
    },
    Search: () => {
      const q = h('input', { type: 'search', placeholder: 'Find in this file', 'aria-label': 'Find in this file' });
      const res = h('div', {}), info = h('p', { class: 'muted small', role: 'status' });
      let timer;
      q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(safe(async () => {
        const mine = ++run, needle = q.value.replace(/\s+/g, ' ').trim().toLowerCase();
        res.replaceChildren(); info.textContent = '';
        if (needle.length < 2) return;
        let n = 0;
        for (let p = 1; p <= book.total && n < 200; p++) {
          const text = await searchText(p);
          if (mine !== run || !d.open) return;
          const hay = text.replace(/\s/g, ' '), low = hay.toLowerCase();
          for (let i = low.indexOf(needle); i >= 0 && n < 200; i = low.indexOf(needle, i + needle.length)) {
            n++;
            const end = i + needle.length, hit = { start: i, end, text: text.slice(i, end) };
            res.append(h('button', { class: 'hit', onclick: () => go(p, null, hit) },
              h('span', {}, `${i > 40 ? '…' : ''}${hay.slice(Math.max(0, i - 40), i)}`, h('mark', {}, hay.slice(i, end)), hay.slice(end, end + 60)), h('span', { class: 'muted' }, String(p))));
          }
          if (p % 5 === 0) info.textContent = `Searching page ${p} of ${book.total}…`;
        }
        info.textContent = n >= 200 ? 'First 200 results' : n ? plural(n, 'result') : 'Nothing found.';
        if (n < 200 && unread?.size) {
          const pages = [...unread].sort((a, b) => a - b), some = plural(pages.length, 'scanned page');
          info.append(` ${some} not read yet. `, h('button', { class: 'link', type: 'button', onclick: safe(async () => {
            for (const [i, p] of pages.entries()) {
              info.textContent = `Reading scanned page ${i + 1} of ${pages.length}. Keep this open…`;
              await readPage(p, () => mine === run && d.open);
              if (mine !== run || !d.open) return;
            }
            q.dispatchEvent(new Event('input'));
          }) }, pages.length > 1 ? 'Read them now' : 'Read it now'));
        }
      }), 250); });
      setTimeout(() => q.focus());
      return [q, info, res];
    },
  };
  const tabs = h('div', { class: 'paneltabs', role: 'tablist' });
  const show = (t) => {
    run++;
    tabs.replaceChildren(...Object.keys(views).map((v) => h('button', { role: 'tab', 'aria-selected': String(v === t), onclick: () => show(v) }, v)));
    body.replaceChildren(...views[t]());
  };
  const d = dialog(book.title, tabs, body);
  d.classList.add('panel');
  d.append(h('button', { class: 'plain close', 'aria-label': 'Close', onclick: () => d.close() }, '✕'));
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  show(toc?.length ? 'Contents' : 'Highlights');
}

// ---------- export ----------
// Files that highlights are written back into. Older books were stored without their original.
const ORIGINALS = {
  docx: { name: 'Word file', accept: '.docx', write: async (x) => highlightedDocx({ ...x, JSZip: await loadZip() }) },
  html: { name: 'HTML file', accept: '.html,.htm,.xhtml', write: highlightedHtml },
  txt: { name: 'TXT file', accept: '.txt', write: highlightedTxt },
};
const askOriginal = (title, kind) => new Promise((res, rej) => {
  const input = h('input', { type: 'file', accept: kind.accept, hidden: true });
  let file = null;
  input.addEventListener('change', () => { [file] = input.files; if (file) d.close(); });
  const d = dialog(`Choose the original ${kind.name}`,
    h('p', {}, `"${title}" was added before this app kept original files. Choose the same ${kind.name} once, and highlights will be written into a copy of it.`), input,
    h('div', { class: 'row' }, h('button', { onclick: () => d.close() }, 'Cancel'), h('button', { class: 'primary', onclick: () => input.click() }, 'Choose File')));
  d.addEventListener('close', () => (file ? res(file) : rej(new Error('Nothing was exported'))));
});

async function originalCopy(content, g) {
  const { type } = g.book, kind = ORIGINALS[type], kept = content[type];
  if (kept) {
    const bytes = Uint8Array.from(atob(kept.slice(kept.indexOf(',') + 1)), (c) => c.charCodeAt(0));
    return kind.write({ file: new Blob([bytes]), content, marks: g.marks });
  }
  toast(`Waiting for the ${kind.name}`, 1500);
  const file = await askOriginal(g.title, kind);
  toast(`Reading the ${kind.name}…`, 600000);
  const { type: got, content: fresh } = await importFile(file, app.settings().pageChars);
  if (got !== type) throw new Error(`Choose a ${kind.name}`);
  const r = await kind.write({ file, content, marks: g.marks });
  if (bookText(fresh.pages) === bookText(content.pages)) await db.putLocal('contents', { ...content, [type]: fresh[type] }); // do not ask again
  else if (r.missed > g.marks.length / 2) throw new Error(`This does not look like "${g.title}". Choose the file you added to the app`);
  return r;
}

export function exportDialog(list) {
  if (!list.length) { toast('No highlights to export'); return; }
  const groups = [];
  for (const b of app.books()) {
    const marks = list.filter((m) => m.bookId === b.id).sort(byPlace);
    if (marks.length) groups.push({ book: b, title: b.title, deck: app.deckOf(b)?.name || '', marks });
  }
  const title = groups.length === 1 ? groups[0].title : 'My Highlights';
  const clean = (s) => s.replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'highlights';
  const file = (ext) => `${clean(groups.length === 1 ? `${title} highlights` : title)}.${ext}`;
  const pdfs = groups.filter((g) => g.book.type === 'pdf'), texts = groups.filter((g) => g.book.type !== 'pdf'), ofType = (t) => groups.filter((g) => g.book.type === t);
  const save = (data, type, ext) => download(new Blob([data], { type }), file(ext));
  const words = list.filter((m) => m.quote).length;
  const choice = (label, about, run) => h('button', { class: 'choice', onclick: safe(async () => {
    const all = [...d.querySelectorAll('button')];
    all.forEach((b) => { b.disabled = true; }); // big files take a while
    try { await run(); d.close(); } finally { all.forEach((b) => { b.disabled = false; }); }
  }) }, h('b', {}, label), h('span', { class: 'muted small' }, about));
  /** Whole files with the highlights inside; several go into one ZIP. */
  const copies = (which, kind, ext, make, about) => (which.length ? choice(which.length > 1 ? `${which.length} ${kind}s with highlights` : `${kind} with highlights`,
    about || (which.length > 1 ? 'Each whole file with highlights and notes inside, in one ZIP' : `The whole file, highlights and notes inside${groups.length > 1 ? `: ${which[0].title}` : ''}`), async () => {
      const done = new Map();
      let missed = 0;
      for (const [i, g] of which.entries()) {
        toast(`Writing ${i + 1} of ${which.length}…`, 600000);
        const content = await db.get('contents', g.book.id);
        if (!content) throw new Error(`"${g.title}" has not reached this device yet. Press Sync and try again`);
        const r = await make(content, g);
        missed += r.missed;
        const base = clean(`${g.title} highlighted`);
        let n = `${base}.${ext}`;
        for (let k = 2; done.has(n); k++) n = `${base}-${k}.${ext}`;
        done.set(n, r.blob);
      }
      if (done.size === 1) download(...[...done][0].reverse());
      else {
        const zip = new (await loadZip())();
        for (const [n, blob] of done) zip.file(n, await blob.arrayBuffer());
        download(await zip.generateAsync({ type: 'blob' }), `highlighted-${ext}s.zip`);
      }
      toast(missed ? `Saved, but ${plural(missed, 'highlight')} could not be placed on the page` : 'Saved to your downloads', missed ? 7000 : 2500);
    }) : null);
  const d = dialog(`Export ${plural(list.length, 'highlight')}`, h('div', { class: 'choices' },
    copies(pdfs, 'PDF', 'pdf', async (content, g) => { const r = await annotate(content.pdf, g.marks); return { blob: new Blob([r.bytes], { type: 'application/pdf' }), missed: r.missed }; }),
    copies(ofType('docx'), 'Word file', 'docx', originalCopy),
    copies(ofType('html'), 'HTML file', 'html', originalCopy),
    copies(ofType('txt'), 'TXT file', 'txt', originalCopy, 'Words marked ==like this==, as plain text has no colours'),
    copies(texts, 'EPUB', 'epub', async (content, g) => highlightedEpub({ title: g.title, content, marks: g.marks, JSZip: await loadZip(), id: uid() })),
    choice('Highlights only, EPUB', 'Just your highlights, for Kindle and KOReader', async () => {
      const cover = coverImage(title === 'My Highlights' ? title : groups[0].title, plural(list.length, 'highlight'));
      download(await out.epub(groups, `${title}${title === 'My Highlights' ? '' : ': Highlights'}`, cover, await loadZip(), uid()), file('epub'));
    }),
    choice('Anki cards', words < list.length ? 'Fill-in-the-blank cards. Boxed pictures are left out' : 'Fill-in-the-blank cards. Import the file in Anki', () => {
      if (!words) throw new Error('Only highlighted words can become Anki cards');
      save(out.anki(groups), 'text/plain;charset=utf-8', 'txt');
    }),
    choice('Markdown', 'For Obsidian, Notion and notes apps', () => save(out.markdown(groups), 'text/markdown;charset=utf-8', 'md')),
    choice('Web page', 'Just your highlights, to read, print or save as PDF', () => save(out.html(groups, title), 'text/html;charset=utf-8', 'html')),
    choice('Spreadsheet', 'CSV for Excel and Google Sheets', () => save(out.csv(groups), 'text/csv;charset=utf-8', 'csv')),
    choice('Copy', 'Copy everything as text', () => copyText(out.markdown(groups)))),
  h('div', { class: 'row', style: 'margin-top:14px' }, h('button', { onclick: () => d.close() }, 'Cancel')));
}

// ---------- quote card ----------
export function cardDialog(m) {
  const canvas = h('canvas', { class: 'cardview', role: 'img', 'aria-label': m.quote });
  const info = { quote: m.quote, title: app.bookOf(m.bookId)?.title ?? '', page: m.page };
  const picks = h('div', { class: 'swatches big' });
  const use = (theme) => {
    drawCard(canvas, info, theme);
    picks.replaceChildren(...Object.entries(CARD_THEMES).map(([k, t]) => h('button', { class: 'swatch', title: k, 'aria-label': k, 'aria-pressed': String(k === theme), style: `--c:linear-gradient(135deg, ${t.bg.join(', ')})`, onclick: () => use(k) })));
  };
  use('Dusk');
  const blob = () => new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not make the picture'))), 'image/png'));
  const d = dialog('Quote picture', canvas, picks, h('div', { class: 'row' }, h('button', { onclick: () => d.close() }, 'Close'),
    navigator.canShare ? h('button', { onclick: safe(async () => {
      const f = new File([await blob()], 'quote.png', { type: 'image/png' });
      if (!navigator.canShare({ files: [f] })) throw new Error('This browser cannot share pictures. Download it instead');
      await navigator.share({ files: [f] }).catch((e) => { if (e.name !== 'AbortError') throw e; });
    }) }, 'Share') : null,
    h('button', { class: 'primary', onclick: safe(async () => download(await blob(), 'quote.png')) }, 'Download')));
}

