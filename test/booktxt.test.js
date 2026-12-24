import test from 'node:test';
import assert from 'node:assert/strict';
import { markText } from '../js/booktxt.js';

const T = 'one two three\r\n\r\nfour five six';
const at = (from, to, m = {}) => ({ m: { quote: from, ...m }, start: T.indexOf(from), end: T.indexOf(to) + to.length });

test('marks go around words, line by line, and the rest is untouched', () => {
  assert.equal(markText(T, []), T);
  assert.equal(markText(T, [at('two', 'two')]), 'one ==two== three\r\n\r\nfour five six');
  assert.equal(markText(T, [at('three', 'four'), at('six', 'six', { style: 'line' })]), 'one two ==three==\r\n\r\n==four== five __six__');
});
test('overlapping highlights do not nest', () => {
  assert.equal(markText(T, [at('one', 'three'), at('two', 'two', { style: 'line' }), at('two', 'three')]), '==one two three==\r\n\r\nfour five six');
});
test('notes are numbered in reading order and listed at the end', () => {
  const out = markText(T, [at('five', 'five', { note: 'B' }), at('one', 'one', { note: 'A\nmore' })]);
  assert.ok(out.startsWith('==one==[1] two three\r\n\r\nfour ==five==[2] six\r\n\r\n---'));
  assert.ok(out.includes('[1] A\r\nmore\r\n    "one"\r\n\r\n[2] B\r\n    "five"'));
});
