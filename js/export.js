// Highlight exports. Input: groups = [{ title, deck, marks: [{page, quote, note, color, img, pre, post, created}] }].
import { COLORS } from './marks.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ''); // not allowed in EPUB's XML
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

/** Plain EPUB 2 with a cover and NCX: the variant that e-readers convert most reliably. */
export async function epub(groups, title, coverBlob, JSZip, id) {
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  const page = (t, b) => `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.1//EN" "http://www.w3.org/TR/xhtml11/DTD/xhtml11.dtd">\n<html xmlns="http://www.w3.org/1999/xhtml"><head><title>${esc(t)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head><body>${b}</body></html>`;
  zip.file('OEBPS/style.css', CSS);
  zip.file('OEBPS/cover.jpg', await coverBlob.arrayBuffer());
  zip.file('OEBPS/cover.xhtml', page('Cover', '<div style="text-align:center"><img src="cover.jpg" alt="Cover"/></div>'));
  let pics = '', n = 0;
  groups.forEach((g, i) => {
    const src = (m) => {
      const name = `img${++n}.jpg`;
      zip.file(`OEBPS/${name}`, safeImg(m).split(',')[1] || '', { base64: true });
      pics += `<item id="img${n}" href="${name}" media-type="image/jpeg"/>`;
      return name;
    };
    zip.file(`OEBPS/c${i}.xhtml`, page(g.title, body(g, src)));
  });
  const uid = `urn:uuid:${id}`;
  zip.file('OEBPS/content.opf', `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf"><dc:title>${esc(title)}</dc:title><dc:creator opf:role="aut">Page Repeat</dc:creator><dc:language>en</dc:language><dc:identifier id="id">${uid}</dc:identifier><meta name="cover" content="cover-img"/></metadata>
<manifest><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="css" href="style.css" media-type="text/css"/><item id="cover-img" href="cover.jpg" media-type="image/jpeg"/><item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>${groups.map((_, i) => `<item id="c${i}" href="c${i}.xhtml" media-type="application/xhtml+xml"/>`).join('')}${pics}</manifest>
<spine toc="ncx"><itemref idref="cover"/>${groups.map((_, i) => `<itemref idref="c${i}"/>`).join('')}</spine><guide><reference type="cover" title="Cover" href="cover.xhtml"/></guide></package>`);
  zip.file('OEBPS/toc.ncx', `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${uid}"/><meta name="dtb:depth" content="1"/><meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head><docTitle><text>${esc(title)}</text></docTitle><navMap>${groups.map((g, i) => `<navPoint id="n${i}" playOrder="${i + 1}"><navLabel><text>${esc(g.title)}</text></navLabel><content src="c${i}.xhtml"/></navPoint>`).join('')}</navMap></ncx>`);
  return zip.generateAsync({ type: 'blob', mimeType: 'application/epub+zip', compression: 'DEFLATE' });
}


