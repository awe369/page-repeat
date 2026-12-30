import test from 'node:test';
import assert from 'node:assert/strict';
import { join, mended, passage, place, repair, typed, wrong } from '../js/hindi.js';

const it = (str, hasEOL = false, fontName = 'f') => ({ str, hasEOL, fontName });
const span = (text, ...items) => [{ type: 'beginMarkedContentProps', actualText: text }, ...items, { type: 'endMarkedContent' }];
const show = (items, font) => { const f = repair(items, () => font); return mended(items, f.words).map((x) => x.str).join(''); };

test('English pages are left alone', () => assert.equal(repair([it('The Battle of Plassey')], () => 'Times'), null));
test('the typed words of the PDF are used, with the spaces between them', () => {
  const items = [...span('को', it(' '), it('को')), ...span('मु', it(' '), it('मु')), ...span('र्शि', it('िश ')), ...span('दा', it('दा')), ...span('बा', it('बा')), it('द'), it(' '), it('1757', true)];
  assert.equal(show(items), ' को मुर्शिदाबाद 1757');
  const f = repair(items), raw = items.map((x) => x.str ?? '').join(''), at = raw.indexOf('बा');
  assert.equal(f.broken, false);
  assert.equal(passage(mended(items, f.words), place(raw, f.words, { start: at, end: at + 2 })), 'मुर्शिदाबाद');
  assert.equal(passage(mended(items, f.words), place(raw, f.words, { start: raw.indexOf('57'), end: raw.length })), '57');
});
test('old fonts', () => {
  assert.equal(show([it('Hkkjr dk lafo/kku 26 tuojh gSA')], 'ABCDEF+Kruti Dev 010'), 'भारत का संविधान 26 जनवरी है।');
  assert.equal(show([it('½f"k iQy [kkrs')], 'Walkman-Chanakya905Normal'), 'ऋषि फल खाते');
  // As the 2026-27 NCERT books have it
  for (const [code, word] of [['osQ', 'के'], ['dasæh;', 'केंद्रीय'], ['lokZfèkd', 'सर्वाधिक'], ['Ük`axkj', 'शृंगार'], ['¯gnqLrku', 'हिंदुस्तान'], ['çfr¯cfcr', 'प्रतिबिंबित'], ['fu£er', 'निर्मित'],
    ['laLÑfr', 'संस्कृति'], ['Åij', 'ऊपर'], ['”k:jh', 'ज़रूरी'], ['O+kQkuwu', 'क़ानून'], ['I+kzQkalhlh', 'फ़्रांसीसी'], ['Ïksr', 'स्रोत'], ['jQudrk', 'रुनकता'], ['oko~Qpkrq;Z', 'वाक्चातुर्य'], ['vr%', 'अतः'],
    ['fy[kk%', 'लिखा:'], ['Fkh_', 'थी;'], ['la?k"kks±', 'संघर्षों'], ['[+kcj', 'ख़बर'], ['X+kjhch', 'ग़रीबी'], ['oqQ²iLdh', 'कुर्पिंस्की'], ['essa', 'में'], ['yksxkas', 'लोगों'], ['lkWj;w', 'सॉरयू']]) assert.equal(show([it(code)], 'YBFLMG+Walkman-Chanakya905Normal'), word.normalize('NFC'));
  assert.equal(repair([it('Hkkjr')], () => 'Shusha').picture, true);
});
test('a word without its comma', () => {
  const items = [it('Hkkjr] dk')], f = repair(items, () => 'Kruti'), m = mended(items, f.words);
  assert.equal(passage(m, place('Hkkjr] dk', f.words, { start: 0, end: 5 })), 'भारत');
});
test('signs go where they are typed', () => {
  assert.equal(typed('िकताब'), 'किताब');
  assert.equal(typed('कमर्'), 'कर्म');
  assert.equal(typed('िस्थित'), 'स्थिति');
  assert.ok(wrong('ा') && wrong('मे\u0001ं') && !wrong('किताबें') && !wrong('माँ') && !wrong('आई।'));
});
test('missing letters come from the picture, numbers from the PDF', () => {
  assert.equal(join('23 जून 1757 को', '23 जून 757 को').text, '23 जून 1757 को');
  assert.equal(join('भारत की  थम महिला', 'भारत की प्रथम महिला').text, 'भारत की प्रथम महिला');
  assert.equal(join('मौलिक GDP', 'मौलिंक 607?').text, 'मौलिक GDP');
});
