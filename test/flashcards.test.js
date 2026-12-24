import test from 'node:test';
import assert from 'node:assert/strict';
import { blanks, face, isCard, parts, plan, queue, spots } from '../js/flashcards.js';

const show = (m) => parts(m).map((p) => (p.hidden ? `[${p.text}]` : p.text)).join('');
const long = (quote, x) => ({ quote, pre: 'Before. ', post: '', ...x });

test('a short highlight is hidden whole', () => {
  assert.equal(show(long('Robert Clive, in 1757')), '[Robert Clive, in 1757]');
});
test('in a long one, dates and names are hidden first', () => {
  assert.equal(show(long('The Battle of Plassey was fought on 23 June 1757 between Robert Clive and Siraj-ud-Daulah.')),
    'The Battle of Plassey was fought on [23 June 1757] between Robert Clive and [Siraj-ud-Daulah].');
  assert.equal(show(long('प्लासी का युद्ध 23 जून 1757 को रॉबर्ट क्लाइव और सिराजुद्दौला के बीच हुआ था।')),
    'प्लासी का युद्ध [23 जून 1757] को रॉबर्ट क्लाइव और [सिराजुद्दौला] के बीच हुआ था।');
});
test('without numbers or names, the longest telling word is hidden', () => {
  assert.equal(show(long('Plants make their own food by photosynthesis, which needs light.')), 'Plants make their own food by [photosynthesis], which needs light.');
  assert.equal(show(long('पौधे अपना भोजन प्रकाश संश्लेषण की क्रिया से बनाते हैं।')), 'पौधे अपना भोजन प्रकाश [संश्लेषण] की क्रिया से बनाते हैं।');
});
test('list numbers, footnote marks and capitals of a heading are not facts', () => {
  assert.deepEqual(blanks(long('1. Water boils at a lower temperature on high mountains [2]')), [6]);
  assert.equal(blanks(long('The Rise And Fall Of The Mughal Empire In India')).length, 1);
});
test('punctuation stays, and separate words make separate blanks', () => {
  assert.equal(show(long('alpha, "beta" gamma\ndelta (epsilon) zeta eta', { blanks: [0, 1, 2, 3, 4] })), '[alpha], "[beta]" [gamma]\n[delta] ([epsilon]) zeta eta');
  assert.equal(show(long('a — b c d e f g', { blanks: [1, 2] })), 'a — [b] c d e f g');
  assert.equal(show(long('को 25% लोग', { blanks: [1] })), 'को [25]% लोग');
});
test('the own choice of words wins; one that no longer fits is ignored', () => {
  assert.equal(show(long('one two three', { blanks: [1] })), 'one [two] three');
  assert.equal(show(long('one two', { blanks: [7] })), '[one two]');
});
test('there is always something to go by', () => {
  assert.equal(show({ quote: 'Robert Clive' }), '[Robert] Clive');
  assert.deepEqual(face({ quote: 'प्रकाश', pre: '', post: '.' }), { ask: 'text', parts: [{ text: 'प्रकाश', hidden: true }], clue: 'Starts with “प्”' });
  assert.equal(face({ quote: 'Clive', note: 'Won at Plassey' }).ask, 'note');
});
test('a note that ends with ? becomes the question; a picture needs a note', () => {
  assert.equal(face({ quote: 'x', pre: 'a ', note: 'किसने जीता? ' }).ask, 'note');
  assert.equal(face({ quote: 'x', pre: 'a ', note: 'Why? Because.' }).ask, 'text');
  assert.equal(face({ quote: '', img: 'data:', note: 'Heart' }).ask, 'picture');
  assert.deepEqual([{ quote: 'x' }, { quote: '', img: 'data:' }, { quote: '', img: 'data:', note: 'a' }].map(isCard), [true, false, true]);
});
test('nothing of the highlight is lost, whatever is hidden', () => {
  const quote = '  "One"  two,\nthree — four… (five) 6% सात।  ';
  for (let k = 0; k < 512; k++) {
    const m = { quote, blanks: [...Array(9).keys()].filter((i) => k >> i & 1), pre: 'x', post: '' };
    assert.equal(parts(m).map((p) => p.text).join(''), quote);
  }
});
test('unreadable PDF text is asked on the page itself, unless the user prefers words', () => {
  const m = { quote: 'Hkkjr dk lafo/kku', text: 'Hkkjr dk lafo/kku', pre: '', post: '', scan: true };
  assert.equal(face(m).ask, 'page');
  assert.equal(face({ ...m, look: 'text' }).ask, 'text');
  assert.equal(face({ ...m, scan: undefined, look: 'page' }).ask, 'page');
  assert.equal(face({ ...m, note: 'क्या?' }).ask, 'note');
});
test('hidden words are found in the text as it stands on the page', () => {
  const cut = (m) => spots(m).map(([a, b]) => m.text.slice(a, b));
  assert.deepEqual(cut(long('The estab lished Company won in 1757, at  Plassey near the river.'.replace('estab lished', 'established').replace('  ', ' '), { text: 'The estab-lishedCompany won in 1757, atPlassey  near the river.', blanks: [1, 2, 5, 7] })), ['estab-lishedCompany', '1757', 'Plassey']);
  assert.deepEqual(cut(long('Robert Clive', { text: 'RobertClive' })), ['RobertClive']);
});
test("today's cards: answered ones that are due, and the latest new ones up to the limit", () => {
  const marks = ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => ({ id, created: i }));
  const card = (m) => ({ id: m.id, due: { a: 2, b: 4, c: 4, d: 9 }[m.id], reps: 0, learning: false });
  const records = new Map([['e', { id: 'e', due: 5, reps: 3, learning: false }], ['f', { id: 'f', due: 5, reps: 1, learning: true }]]);
  const p = plan(marks, records, { today: 5, room: 2, card });
  assert.deepEqual([p.fresh, p.learn, p.due].map((l) => l.map((c) => c.id)), [['b', 'c'], ['f'], ['e']]);
  assert.equal(p.waiting, 1);
  assert.deepEqual(queue(p).map((c) => c.id), ['e', 'b', 'c', 'f']);
  assert.equal(plan(marks, records, { today: 5, room: -3, card }).fresh.length, 0);
});
test('known cards start with the longest waiting, new ones with the latest', () => {
  const c = (id, due, reps) => ({ id, due, reps, learning: false });
  assert.deepEqual(queue({ fresh: [c('a', 1, 0), c('b', 3, 0)], due: [c('c', 4, 2), c('d', 2, 2)], learn: [] }).map((x) => x.id), ['d', 'c', 'b', 'a']);
});
test('"Again" cards take turns', () => {
  const learn = ['a', 'b'].map((id) => ({ id, due: 5, reps: 1, learning: true }));
  assert.deepEqual(queue({ fresh: [], due: [], learn }, new Map([['a', 2], ['b', 1]])).map((c) => c.id), ['b', 'a']);
});
