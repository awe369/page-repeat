import test from 'node:test';
import assert from 'node:assert/strict';
import { match } from '../js/bookdocx.js';

test('repeated words are told apart by what surrounds them', () => {
  const book = 'onefoxtwo.redfoxblue.onefoxthree';
  for (const i of [3, 13, 24]) assert.equal(match(book, `TITLE${book}`, i, i + 3), i + 5);
});
test('identical passages keep their order, and missing words are reported', () => {
  const book = 'abc'.repeat(200);
  assert.equal(match(book, book, 300, 303), 300);
  assert.equal(match(book, 'xyz', 0, 3), -1);
  assert.equal(match(book, book, 5, 5), -1);
});
