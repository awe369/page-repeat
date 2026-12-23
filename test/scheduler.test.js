import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../js/scheduler.js';

const opts = S.DEFAULT_OPTS;
const card = (o = opts) => S.newCard({ id: 'a', bookId: 'b', from: 1, to: 4 }, o, 100);

test('parses steps and rejects bad ones', () => {
  assert.deepEqual(S.parseSteps('1d, 3 2w 1mo 1y'), [1, 3, 14, 30, 365]);
  for (const bad of ['', '0d', '10m', 'abc', '-3d', '1.5d']) assert.throws(() => S.parseSteps(bad));
});

test('good walks 1, 3, 7, 30 days, each counted from the actual review day', () => {
  let c = card();
  assert.equal(c.due, 101);
  c = S.review(c, 'good', opts, 101); assert.equal(c.due, 104);
  c = S.review(c, 'good', opts, 106); assert.equal(c.due, 113); // two days late
  c = S.review(c, 'good', opts, 113); assert.equal(c.due, 143);
  c = S.review(c, 'good', opts, 143); assert.equal(c.due, 173); // repeats last
});

test('after the last step: grow and finish', () => {
  const run = (o) => { let c = card(o); for (let i = 0; i < 4; i++) c = S.review(c, 'good', o, c.due); return c; };
  const g = { ...opts, after: 'grow', growth: 2 };
  assert.equal(run(g).ivl, 60);
  assert.equal(S.review(run(g), 'good', g, 0).ivl, 120);
  assert.equal(run({ ...opts, after: 'finish' }).done, true);
});

test('again returns today, then restarts at the first step', () => {
  let c = S.review(card(), 'good', opts, 101);
  c = S.review(c, 'again', opts, 104);
  assert.ok(c.learning && S.isDue(c, 104));
  assert.equal(S.review(c, 'again', opts, 104).lapses, 1);
  assert.equal(S.review(c, 'good', opts, 104).ivl, 1);
  assert.equal(S.review(c, 'hard', opts, 104).ivl, 1);
});

test('hard repeats the step, easy skips one', () => {
  assert.equal(S.review(card(), 'hard', opts, 101).ivl, 1);
  assert.equal(S.review(card(), 'easy', opts, 101).ivl, 7);
});

test('reschedule moves waiting cards to the new steps', () => {
  assert.equal(S.reschedule(card(), { ...opts, steps: '2d 5d' }).due, 102);
});

test('queue skips future, suspended and finished; learning goes last', () => {
  const c = (id, x) => ({ ...card(), id, ...x });
  const q = S.queue([c('l', { learning: true, due: 1 }), c('f', { due: 9 }), c('s', { due: 1, suspended: true }),
    c('x', { due: 1, done: true }), c('d', { due: 5 })], 5);
  assert.deepEqual(q.map((x) => x.id), ['d', 'l']);
});

test('day number respects rollover', () => {
  const at = (h) => S.dayNumber(new Date(2026, 0, 2, h), 4);
  assert.equal(at(5) - at(3), 1);
});

test('ranges', () => {
  assert.deepEqual(S.parseRanges('1-4, 9', 10), [[1, 4], [9, 9]]);
  for (const bad of ['', '4-1', '0-2', '5-11', 'x']) assert.throws(() => S.parseRanges(bad, 10));
  assert.deepEqual(S.toRuns([3, 1, 2, 9, 2]), [[1, 3], [9, 9]]);
});
