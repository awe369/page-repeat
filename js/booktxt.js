// Writes highlights and notes into a copy of a text file. Plain text has no colours, so words are marked:
// ==highlight==, __underline__ and [1] for a note, with the notes at the end.
import { decode } from './importers.js';
import { findMarks } from './place.js';

/** found: [{ m, start, end }] offsets in text. Everything between the marks stays exactly as it was. */
export function markText(text, found) {
  const kind = new Uint8Array(text.length); // 1 underline, 2 highlight; a highlight wins where both meet
  for (const { m, start, end } of found) for (let i = start; i < end; i++) kind[i] = Math.max(kind[i], m.style === 'line' ? 1 : 2);
  const adds = []; // [position, order at that position, text]
  for (let i = 0; i < text.length;) {
    const k = kind[i];
    let j = i;
    while (j < text.length && kind[j] === k && !/[\r\n]/.test(text[j])) j++; // each line gets its own marks
    if (j === i) { i++; continue; }
    if (k && text.slice(i, j).trim()) {
      const sign = k === 2 ? '==' : '__', part = text.slice(i, j);
      adds.push([i + part.length - part.trimStart().length, 2, sign], [i + part.trimEnd().length, 0, sign]);
    }
    i = j;
  }
  const notes = found.filter((x) => x.m.note).sort((a, b) => a.end - b.end || a.start - b.start);
  notes.forEach((x, i) => adds.push([x.end, 1, `[${i + 1}]`]));
  adds.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let out = '', at = 0;
  for (const [pos, , s] of adds) { out += text.slice(at, pos) + s; at = pos; }
  out += text.slice(at);
  if (!notes.length) return out;
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const list = notes.map(({ m }, i) => {
    const q = m.quote.replace(/\s+/g, ' ');
    return `[${i + 1}] ${m.note.replace(/\r?\n/g, eol)}${eol}    "${q.length > 140 ? `${q.slice(0, 140)}…` : q}"${eol}`;
  });
  return `${out.trimEnd()}${eol}${eol}----------${eol}My notes${eol}${eol}${list.join(eol)}`;
}

/** file: the original text file. Returns { blob, missed }. */
export async function highlightedTxt({ file, content, marks }) {
  const text = decode(await file.arrayBuffer()), found = findMarks(content, marks, text);
  // The byte order mark tells every app that this is UTF-8, which Hindi needs
  return { blob: new Blob(['\ufeff', markText(text, found)], { type: 'text/plain;charset=utf-8' }), missed: marks.length - found.length };
}
