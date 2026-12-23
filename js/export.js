// Highlight exports. Input: groups = [{ title, deck, marks: [{page, quote, note, color, img, pre, post, created}] }].
import { COLORS } from './marks.js';
import { dataImage, esc, packEpub } from './epubfile.js';

const day = (t) => (t ? new Date(t).toISOString().slice(0, 10) : '');
const quoteOf = (m) => m.quote || (m.img ? `[Picture on page ${m.page}]` : '');

export function markdown(groups) {
  const lines = (s, p) => s.split('\n').map((x) => `${p}${x}`).join('\n');
  return `${groups.map((g) => `# ${g.title}\n\n${g.marks.map((m) =>
    `${lines(quoteOf(m), '> ')}\n>\n> — p. ${m.page}, ${m.color}${m.note ? `\n\n**Note:** ${m.note}` : ''}`).join('\n\n---\n\n')}`).join('\n\n\n')}\n`;
}

export function csv(groups) {
  // A leading = + - @ would run as a formula in a spreadsheet
  const cell = (v) => { const s = String(v ?? ''); return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
  const rows = groups.flatMap((g) => g.marks.map((m) => [g.deck, g.title, m.page, quoteOf(m), m.note, m.color, day(m.created)]));
  return `\ufeff${[['Deck', 'File', 'Page', 'Highlight', 'Note', 'Color', 'Date'], ...rows].map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}

/** Anki text import: the sentence with the highlighted words missing on the front. Pictures cannot go in a text file. */
export function anki(groups) {
  const f = (s) => esc(s).replace(/\t/g, ' ').replace(/\n/g, '<br>');
  const tag = (s) => s.replace(/\s+/g, '_').replace(/[^\p{L}\p{M}\p{N}_-]/gu, '');
  const rows = groups.flatMap((g) => g.marks.filter((m) => m.quote).map((m) => {
    const blank = `${f(m.pre)}<b>[...]</b>${f(m.post)}`;
    const front = m.pre || m.post ? blank : m.note ? f(m.note) : `${f(g.title)}, p. ${m.page}`;
    const back = `<b>${f(m.quote)}</b>${m.note ? `<br><br>${f(m.note)}` : ''}<br><br><small>${f(g.title)}, p. ${m.page}</small>`;
    return [front, back, `page-repeat ${tag(g.title)} ${m.color}`].join('\t');
  }));
  return `#separator:tab\n#html:true\n#notetype:Basic\n#tags column:3\n${rows.join('\n')}\n`;
}

const CSS = `
body { font-family: Georgia, "Noto Serif", "Noto Serif Devanagari", serif; line-height: 1.6; margin: 1em; color: #222; }
h1 { font-size: 1.5em; line-height: 1.25; margin: 1em 0 0.2em; }
.sub { color: #777; font-size: 0.85em; margin: 0 0 1.6em; }
.hl { margin: 0 0 1.5em; padding: 0.1em 0 0.1em 1em; border-left: 4px solid #ccc; page-break-inside: avoid; }
.q { margin: 0; } .n { margin: 0.5em 0 0; font-style: italic; color: #555; } .p { margin: 0.35em 0 0; font-size: 0.78em; color: #888; }
img { max-width: 100%; }
${Object.entries(COLORS).map(([k, v]) => `.${k} { border-left-color: ${v}; }`).join('\n')}
`;
const br = (s) => esc(s).replace(/\n/g, '<br/>');
const body = (g, src) => `<h1>${esc(g.title)}</h1>
<p class="sub">${g.deck ? `${esc(g.deck)} · ` : ''}${g.marks.length} highlight${g.marks.length === 1 ? '' : 's'}</p>
${g.marks.map((m) => `<div class="hl ${COLORS[m.color] ? m.color : 'yellow'}">${m.img ? `<p class="q"><img src="${src(m)}" alt="Page ${m.page}"/></p>` : `<p class="q">${br(m.quote)}</p>`}${m.note ? `<p class="n">${br(m.note)}</p>` : ''}<p class="p">Page ${m.page}</p></div>`).join('\n')}`;
const safeImg = (m) => (/^data:image\/jpeg;base64,[\w+/=]+$/.test(m.img) ? m.img : '');

export const html = (groups, title) => `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<style>${CSS}body { max-width: 42em; margin: 2.5em auto; padding: 0 1.2em; } section { margin-bottom: 4em; }</style></head>
<body>${groups.map((g) => `<section>${body(g, safeImg)}</section>`).join('\n')}</body></html>`;

/** The highlights alone, one chapter per file. cover: JPEG data URL. */
export function epub(groups, title, cover, JSZip, id) {
  const images = [];
  const src = (m) => { const img = dataImage(safeImg(m)), name = `img${images.length + 1}.jpg`; images.push({ name, type: 'image/jpeg', base64: img?.base64 || '' }); return name; };
  const docs = groups.map((g, i) => ({ name: `c${i}.xhtml`, title: g.title, body: body(g, src) }));
  return packEpub({ JSZip, id, title, creator: 'Page Repeat', css: CSS, docs, nav: docs.map((d) => ({ label: d.title, href: d.name, depth: 0 })), images, cover: dataImage(cover) });
}
