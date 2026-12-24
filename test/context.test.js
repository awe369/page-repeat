import test from 'node:test';
import assert from 'node:assert/strict';
import { around, pdfPieces, unreadable, unwrap } from '../js/context.js';

const find = (pieces, words) => { const s = pieces.map((p) => p.text).join('').indexOf(words); assert.ok(s >= 0, words); return around(pieces, { start: s, end: s + words.length }); };
/** Lines of a PDF set in letters 5 wide; [text, left, size]. */
const pdf = (...lines) => pdfPieces(lines.flatMap(([str, x = 50, height = 10]) => [
  { str, width: str.length * 5, height, transform: [10, 0, 0, 10, x, 0], hasEOL: false }, { str: '', width: 0, height: 0, transform: [1, 0, 0, 1, x, 0], hasEOL: true }]));

test('keeps to the sentence', () => {
  const p = [{ text: 'It rained. Clive won at Plassey in 1757. Then he left.', gap: '' }];
  assert.deepEqual(find(p, 'Plassey'), { pre: 'Clive won at ', post: ' in 1757.' });
  assert.deepEqual(find([{ text: 'वर्षा हुई।क्लाइव 1757 में जीता। फिर वह गया।', gap: '' }], '1757'), { pre: 'क्लाइव ', post: ' में जीता।' });
});
test('short forms and decimals do not end a sentence', () => {
  const p = [{ text: 'Yes! Dr. B. R. Ambedkar, i.e. the chairman, got 3.5 lakh votes, see Art. 21 of it. No.', gap: '' }];
  assert.deepEqual(find(p, 'votes'), { pre: 'Dr. B. R. Ambedkar, i.e. the chairman, got 3.5 lakh ', post: ', see Art. 21 of it.' });
});
test('does not run into the next paragraph; cells of a row are kept apart', () => {
  assert.deepEqual(find([{ text: 'Chapter 1', gap: '\n' }, { text: 'Iron ', gap: '' }, { text: 'rusts', gap: '\n' }, { text: 'Next', gap: '' }], 'rusts'), { pre: 'Iron ', post: '' });
  assert.deepEqual(find([{ text: 'Year', gap: '\n' }, { text: 'Buxar', gap: ' | ' }, { text: '1764', gap: ' | ' }, { text: 'Munro', gap: '\n' }], '1764'), { pre: 'Buxar | ', post: ' | Munro' });
});
test('a very long sentence is cut at a word', () => {
  const { pre, post } = find([{ text: `${'alpha beta '.repeat(60)}KEY${' gamma delta'.repeat(60)}`, gap: '' }], 'KEY');
  assert.match(pre, /^… (alpha|beta) /); assert.match(post, / (gamma|delta) …$/);
  assert.ok(pre.length < 310 && post.length < 310);
});
test('files with every line broken: full lines are joined, short ones end the paragraph', () => {
  const lines = ['The Battle of Plassey was won by the British East India Company over the', 'Nawab of Bengal and his French allies on 23 June 1757, under the command', 'of Robert Clive.', 'It helped the Company to take control of Bengal in the year 1772, and of',
    'most of the subcontinent in the hundred years that followed the battle of', 'Plassey.'].map((text) => ({ text, gap: '\n' }));
  assert.equal(find(unwrap(lines), 'Robert Clive').pre, 'The Battle of Plassey was won by the British East India Company over the Nawab of Bengal and his French allies on 23 June 1757, under the command of ');
  assert.equal(find(lines, '1772').pre, 'It helped the Company to take control of Bengal in the year ');
  const notes = ['Plassey 1757', 'Buxar 1764, fought by Hector Munro against three rulers who had joined hands', 'Panipat 1761'].map((text) => ({ text, gap: '\n' }));
  assert.deepEqual(find(unwrap(notes), 'Panipat'), { pre: '', post: ' 1761' });
});
test('PDF: lines of a paragraph are joined, hyphens undone, headings left out', () => {
  const p = pdf(['The Battle', 50, 14], ['The Battle of Plassey was won by the East India Company over the'], ['Nawab of Bengal on 23 June 1757, under the leadership of the estab-'],
    ['lished Robert Clive.'], ['It helped the Company to take control of Bengal in the year 1772.']);
  assert.deepEqual(find(p, 'Robert Clive'), { pre: 'The Battle of Plassey was won by the East India Company over the Nawab of Bengal on 23 June 1757, under the leadership of the established ', post: '.' });
  assert.deepEqual(find(p, '1772'), { pre: 'It helped the Company to take control of Bengal in the year ', post: '.' });
});
test('PDF: list items and table rows stand alone', () => {
  const p = pdf(['A long line that shows where the right edge of this page really is, more or less'], ['• Battle of Buxar in the year 1764, fought by Munro against three rulers at once'], ['• Treaty of Allahabad, 1765'], ['Plassey 1757 Clive'], ['Buxar 1764 Hector'], ['1. Iron rusts']);
  assert.deepEqual(find(p, 'Munro'), { pre: '• Battle of Buxar in the year 1764, fought by ', post: ' against three rulers at once' });
  assert.deepEqual(find(p, '1765'), { pre: '• Treaty of Allahabad, ', post: '' });
  assert.deepEqual(find(p, 'Hector'), { pre: 'Buxar 1764 ', post: '' });
});
test('PDF: rows of a table with wide gaps between the cells stay apart', () => {
  const cell = (str, x) => ({ str, width: str.length * 5, height: 10, transform: [10, 0, 0, 10, x, 0], hasEOL: false });
  const row = (...cells) => [...cells.flatMap((c, i) => [cell(c, 50 + i * 160), cell(' ', 100 + i * 160)]), { str: '', width: 0, height: 0, transform: [1, 0, 0, 1, 50, 0], hasEOL: true }];
  const p = pdfPieces([...row('This line of the page reaches the far right edge, as body text of a book does, and shows it'), ...row('Battle', 'Year', 'Winner'), ...row('Plassey', '1757', 'Clive'), ...row('Buxar', '1764', 'Munro')]);
  assert.deepEqual(find(p, '1757'), { pre: 'Plassey ', post: ' Clive' });
});
test('knows PDF text that cannot be shown as words', () => {
  assert.equal(unreadable('मु' + 'िश\0दाबाद', ''), true);
  assert.equal(unreadable('नामक स्थान में', 'नामक िजले में'), true); // this passage looks right, but the page has its vowel signs astray
  assert.equal(unreadable('English words', 'नामक िजले में'), false);
  assert.equal(unreadable('मुर्शिदाबाद के दक्षिण में – “किनारे” (नदी)।', 'मुर्शिदाबाद के दक्षिण में \uf0b7 पानी'), false);
  assert.equal(unreadable('Hkkjr dk lafo/kku', '', ['AAAAAA+KrutiDev010']), true);
  assert.equal(unreadable('Plain words', '', ['BAAAAA+TimesNewRoman']), false);
});
