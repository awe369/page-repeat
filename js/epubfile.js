// Packs an EPUB 2 with a cover and NCX: the variant that e-readers convert most reliably.
export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ''); // not allowed in XML

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/svg+xml': 'svg', 'image/webp': 'webp' };
/** data: URL -> { type, ext, base64 } or null if it is not a picture we can store. */
export function dataImage(url) {
  const m = /^data:(image\/[\w+.-]+)(?:;[\w=-]+)*?(;base64)?,(.*)$/s.exec(url || '');
  if (!m || !EXT[m[1]]) return null;
  let base64 = m[3];
  if (!m[2]) { try { base64 = btoa(unescape(encodeURIComponent(decodeURIComponent(m[3])))); } catch { return null; } }
  return { type: m[1], ext: EXT[m[1]], base64 };
}

/** <navPoint>s nested by depth. */
export function navPoints(nav) {
  let out = '';
  const open = [];
  nav.forEach((x, i) => {
    while (open.length && open[open.length - 1] >= x.depth) { out += '</navPoint>'; open.pop(); }
    out += `<navPoint id="n${i}" playOrder="${i + 1}"><navLabel><text>${esc(x.label)}</text></navLabel><content src="${esc(x.href)}"/>`;
    open.push(x.depth);
  });
  return out + '</navPoint>'.repeat(open.length);
}

/**
 * docs: [{ name, title, body }] in reading order; nav: [{ label, href, depth }];
 * images: [{ name, type, base64 }]; cover: { type, ext, base64 }; coverPage: add a page showing it.
 */
export function packEpub({ JSZip, id, title, creator, lang = 'en', css, docs, nav, images = [], cover, coverPage = true }) {
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  const coverName = `cover.${cover.ext}`, uid = `urn:uuid:${id}`;
  const all = [...(coverPage ? [{ name: 'cover.xhtml', title: 'Cover', body: `<div style="text-align:center"><img src="${coverName}" alt="Cover" style="max-width:100%"/></div>` }] : []), ...docs];
  zip.file(`OEBPS/${coverName}`, cover.base64, { base64: true });
  zip.file('OEBPS/style.css', css);
  for (const i of images) zip.file(`OEBPS/${i.name}`, i.base64, { base64: true });
  for (const d of all) {
    zip.file(`OEBPS/${d.name}`, `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.1//EN" "http://www.w3.org/TR/xhtml11/DTD/xhtml11.dtd">\n<html xmlns="http://www.w3.org/1999/xhtml"><head><title>${esc(d.title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head><body>${d.body}</body></html>`);
  }
  const depth = Math.max(1, ...nav.map((x) => x.depth + 1));
  zip.file('OEBPS/content.opf', `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf"><dc:title>${esc(title)}</dc:title>${creator ? `<dc:creator opf:role="aut">${esc(creator)}</dc:creator>` : ''}<dc:language>${lang}</dc:language><dc:identifier id="id">${uid}</dc:identifier><meta name="cover" content="cover-img"/></metadata>
<manifest><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="css" href="style.css" media-type="text/css"/><item id="cover-img" href="${coverName}" media-type="${cover.type}"/>${all.map((d, i) => `<item id="d${i}" href="${d.name}" media-type="application/xhtml+xml"/>`).join('')}${images.map((x, i) => `<item id="i${i}" href="${x.name}" media-type="${x.type}"/>`).join('')}</manifest>
<spine toc="ncx">${all.map((_, i) => `<itemref idref="d${i}"/>`).join('')}</spine><guide><reference type="cover" title="Cover" href="${all[0].name}"/></guide></package>`);
  zip.file('OEBPS/toc.ncx', `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${uid}"/><meta name="dtb:depth" content="${depth}"/><meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head><docTitle><text>${esc(title)}</text></docTitle><navMap>${navPoints(nav)}</navMap></ncx>`);
  return zip.generateAsync({ type: 'blob', mimeType: 'application/epub+zip', compression: 'DEFLATE' });
}
