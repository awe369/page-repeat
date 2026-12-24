import test from 'node:test';
import assert from 'node:assert/strict';
import { merge, canonical, sharedSettings } from '../js/merge.js';

const lib = (x) => ({ decks: [], books: [{ id: 'b', mod: 1, pos: 1 }], cards: [], log: [], tomb: [], settings: {}, ...x });
const both = (a, b) => {
  const m = merge(a, b);
  assert.equal(canonical(m), canonical(merge(b, a)), 'order must not matter');
  assert.equal(canonical(m), canonical(merge(m, a)), 'merging again must change nothing');
  assert.equal(canonical(m), canonical(merge(m, b)));
  return m;
};
const card = (id, mod, x) => ({ id, bookId: 'b', mod, ...x });

test('keeps records from both sides; newer wins', () => {
  const m = both(lib({ cards: [card('1', 5, { due: 9 }), card('2', 1)] }), lib({ cards: [card('1', 4, { due: 3 }), card('3', 1)] }));
  assert.deepEqual(m.cards.map((c) => c.id), ['1', '2', '3']);
  assert.equal(m.cards[0].due, 9);
});

test('equal or missing times still converge', () => {
  both(lib({ cards: [card('1', 5, { due: 9 })] }), lib({ cards: [card('1', 5, { due: 3 })] }));
  both(lib({ cards: [card('1', undefined, { due: 9 })] }), lib({ cards: [card('1', undefined, { due: 3 })] }));
});

test('a delete beats older changes, a later change beats the delete', () => {
  const dead = lib({ tomb: [{ key: 'cards/1', mod: 5 }] });
  assert.equal(both(dead, lib({ cards: [card('1', 4)] })).cards.length, 0);
  const back = both(dead, lib({ cards: [card('1', 6)] }));
  assert.equal(back.cards.length, 1);
  assert.equal(back.tomb.length, 0);
});

test('cards of a deleted book go with it', () => {
  const m = both(lib({ books: [], tomb: [{ key: 'books/b', mod: 5 }] }), lib({ cards: [card('1', 9)] }));
  assert.equal(m.books.length + m.cards.length, 0);
});

test('reading position is merged separately from other book changes', () => {
  const m = both(lib({ books: [{ id: 'b', mod: 9, title: 'New', pos: 2, posMod: 3 }] }), lib({ books: [{ id: 'b', mod: 4, title: 'Old', pos: 50, posMod: 4 }] }));
  assert.deepEqual([m.books[0].title, m.books[0].pos], ['New', 50]);
});

test('untouched default settings never override chosen ones', () => {
  const chosen = sharedSettings({ steps: '2d', font: 120, sharedMod: 5 });
  assert.equal('font' in chosen, false);
  assert.equal(both(lib({ settings: sharedSettings({ steps: '1d' }) }), lib({ settings: chosen })).settings.steps, '2d');
});

test('highlights merge like other records and go with their book', () => {
  const mark = (id, mod) => ({ id, bookId: 'b', mod });
  assert.equal(both(lib({ marks: [mark('1', 1)] }), lib({ marks: [mark('2', 1)] })).marks.length, 2);
  assert.equal(both(lib({ marks: [mark('1', 1)] }), lib({ books: [], tomb: [{ key: 'books/b', mod: 5 }] })).marks.length, 0);
});

test('an answered flashcard and an edited note on two devices both survive; without its highlight a card goes', () => {
  const mark = (mod, note) => ({ id: 'm', bookId: 'b', mod, note }), flash = (mod, step) => ({ id: 'm', bookId: 'b', mod, step });
  const m = both(lib({ marks: [mark(1, '')], flash: [flash(9, 2)] }), lib({ marks: [mark(5, 'new note')], flash: [flash(2, 1)] }));
  assert.deepEqual([m.marks[0].note, m.flash[0].step], ['new note', 2]);
  assert.equal(both(lib({ marks: [mark(1, '')], flash: [flash(9, 2)] }), lib({ tomb: [{ key: 'marks/m', mod: 5 }, { key: 'flash/m', mod: 5 }] })).flash.length, 0);
});
