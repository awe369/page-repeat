import test from 'node:test';
import assert from 'node:assert/strict';
import { describeScan, fuse, isPicture, textOf, toItems } from '../js/scan.js';
import { boxRects } from '../js/marks.js';

const line = (y, ...words) => ({ base: { x0: 0, y0: y, x1: 1000, y1: y }, words: words.map(([text, sure, x0, x1]) => ({ text, sure, x0, x1, y0: y - 30, y1: y + 8 })) });
const size = { width: 500, height: 800 };

test('numbers and English come from the English reading, Hindi from the Hindi one', () => {
  const hin = [line(100, ['वह', 91, 0, 50], ['।848', 0, 60, 120], ['की', 93, 130, 160], ['चित्र', 95, 170, 220], ['।', 83, 230, 236], ['में', 95, 240, 270], ['है।', 90, 280, 310], ['हरटा80', 0, 320, 400])];
  const eng = [line(100, ['98', 36, 0, 50], ['1848', 82, 60, 120], ['#1', 69, 130, 160], ['1', 67, 230, 236], ['#1', 81, 280, 310], ['Renan', 79, 320, 400])];
  assert.equal(textOf(toItems(fuse(eng, hin), 1000, 1600)), 'वह 1848 की चित्र 1 में है। Renan');
});
test('a full stop before a number is a 1', () => assert.equal(textOf(toItems(fuse([], [line(9, ['।882', 40, 0, 50])]), 100, 100)), '1882'));
test('specks are no words', () => assert.deepEqual(toItems([line(100, ['ae', 12, 0, 40])], 1000, 1600), []));

const items = toItems([line(100, ['पहला', 90, 0, 100], ['वाक्य', 90, 110, 200], ['है।', 90, 210, 250]), line(150, ['दूसरा', 90, 0, 100], ['1757', 90, 110, 200])], 1000, 1600);
test('a highlight knows its sentence and its places', () => {
  const full = textOf(items), start = full.indexOf('है।'), end = full.indexOf(' 1757'), m = describeScan(items, { start, end }, size);
  assert.equal(m.quote, 'है। दूसरा');
  assert.equal(m.pre, 'पहला वाक्य ');
  assert.equal(m.boxes.length, 2);
  assert.deepEqual(boxRects(m.boxes, 1000, 1600).map((r) => [r.x, r.w].map(Math.round)), [[210, 40], [0, 100]]);
  assert.equal(boxRects(m.boxes, 1000, 1600, [3, 8]).length, 1);
});
test('words of one line make one rectangle', () => assert.equal(boxRects(describeScan(items, { start: 0, end: 10 }, size).boxes, 1000, 1600).length, 1));
test('which pages are pictures', () => {
  const OPS = { save: 1, restore: 2, transform: 3, paintImageXObject: 4 }, ops = (w) => ({ fnArray: [1, 3, 4, 2], argsArray: [null, [w, 0, 0, 800, 0, 0], ['i'], null] });
  assert.ok(isPicture('Scanned by CamScanner', ops(500), OPS, [0, 0, 500, 800]));
  assert.ok(!isPicture('', ops(100), OPS, [0, 0, 500, 800]));
  assert.ok(!isPicture('A page of real text that has a big picture behind it', ops(500), OPS, [0, 0, 500, 800]));
});
