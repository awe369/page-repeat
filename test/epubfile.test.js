import test from 'node:test';
import assert from 'node:assert/strict';
import { dataImage, navPoints } from '../js/epubfile.js';

test('contents nest by depth and always close', () => {
  const out = navPoints([0, 1, 2, 0, 3, 1].map((depth, i) => ({ label: `<${i}>`, href: 'a', depth })));
  assert.equal(out.match(/<navPoint/g).length, 6);
  assert.equal(out.match(/<\/navPoint>/g).length, 6);
  assert.match(out, /n2".*?<\/navPoint><\/navPoint><\/navPoint><navPoint id="n3"/);
});
test('only real pictures are accepted', () => {
  assert.equal(dataImage('data:image/png;base64,AAAA').ext, 'png');
  assert.equal(atob(dataImage('data:image/svg+xml;charset=utf-8,%3Csvg/%3E').base64), '<svg/>');
  assert.equal(dataImage('data:text/html;base64,AAAA'), null);
  assert.equal(dataImage('https://x/y.png'), null);
  assert.equal(dataImage(undefined), null);
});
