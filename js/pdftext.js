// The text of a PDF page: as pdf.js gives it, for finding highlights, and as a person reads it, for everything else.
import { mended, passage, place, repair } from './hindi.js';
import { around, pdfPieces, unreadable } from './context.js';

const typeface = (page, name) => (page.commonObjs.has(name) ? page.commonObjs.get(name)?.name : '') || '';

/** { content: for the text layer, raw, items: with the repaired words, fix: from repair() or null, all } */
export async function pageText(page) {
  const content = await page.getTextContent({ includeMarkedContent: true });
  const all = content.items, plain = all.filter((x) => x.str != null);
  if (plain.some((x) => x.str.trim() && !page.commonObjs.has(x.fontName))) await page.getOperatorList(); // loads the fonts, whose names tell old Hindi ones
  let fix = null;
  try { fix = repair(all, (n) => typeface(page, n)); } catch (e) { console.warn('Text left as it is', e); }
  return { content: { ...content, items: plain }, raw: plain.map((x) => x.str).join(''), items: fix ? mended(plain, fix.words) : plain, fix, all };
}
export const plainText = (t) => t.items.map((x) => x.str).join('');

/** What to save with a highlight at raw characters start to end: { quote, pre, post, v } and, if the text was repaired, raw. v 4: nothing left to do (3: repaired before the NCERT font was read right). */
export function describe(page, t, range, was) {
  const at = t.fix ? place(t.raw, t.fix.words, range) : range;
  if (!at) return { pre: '', post: '', v: 4 };
  const out = around(pdfPieces(t.items), at), fonts = new Set();
  const quote = t.fix ? passage(t.items, at) : was;
  let n = 0;
  for (const x of t.content.items) { if (x.str && n < range.end && n + x.str.length > range.start) fonts.add(typeface(page, x.fontName)); n += x.str.length; }
  const scan = t.fix ? t.fix.broken : unreadable(out.pre + quote + out.post, t.raw, [...fonts]);
  return { ...out, ...(quote && quote !== was && { quote, raw: was }), v: t.fix?.broken ? 2 : 4, ...(scan && { scan: true }) };
}

/** The same with missing letters read from the picture. The flashcard keeps showing the page, as a reading can be wrong. */
export async function describeRead(page, t, range, was) {
  const { readWords } = await import('./ocr.js');
  const words = await readWords(page, t.all, t.fix, range);
  const out = describe(page, { ...t, fix: { words, broken: false }, items: mended(t.content.items, words) }, range, was);
  return { ...out, scan: true, ...(out.quote && { read: true }) };
}
