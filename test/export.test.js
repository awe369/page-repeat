import test from 'node:test';
import assert from 'node:assert/strict';
import { anki, csv, html, markdown } from '../js/export.js';

const mark = { page: 2, quote: 'a <b>\n"c"', note: '=1+1', color: 'pink', pre: 'x\t', post: ' y', created: 0 };
const groups = [{ title: 'T & Co', deck: 'D', marks: [mark, { page: 3, quote: '', img: 'data:image/jpeg;base64,AAAA', note: '', color: 'x" onload="', created: 0 }] }];

test('anki: one escaped row of three columns per text highlight', () => {
  const rows = anki(groups).split('\n').filter((l) => l && l[0] !== '#');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].split('\t').length, 3);
  assert.ok(rows[0].startsWith('x <b>[...]</b> y\t<b>a &lt;b&gt;<br>'));
});
test('csv: quotes doubled, formulas made inert', () => {
  assert.ok(csv(groups).includes(`"a <b>\n""c""","'=1+1"`));
});
test('html: nothing from a highlight becomes markup', () => {
  const out = html(groups, '<x>');
  assert.ok(!out.includes('<x>') && !out.includes('onload') && out.includes('a &lt;b&gt;'));
});
test('markdown: every line of a quote stays quoted', () => {
  assert.ok(markdown(groups).includes('> a <b>\n> "c"'));
});
