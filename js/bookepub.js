// Rebuilds a whole EPUB, Word, HTML or text file as an EPUB with the highlights and notes inside it.
import { COLORS, locate, textNodes } from './marks.js';
import { cleanPage } from './pages.js';
import { dataImage, esc, packEpub } from './epubfile.js';
import { coverImage } from './card.js';

const MAX_PAGES = 40; // per chapter file, so that old e-readers stay quick
const XLINK = 'http://www.w3.org/1999/xlink';
const colorName = (m) => (COLORS[m.color] ? m.color : 'yellow');

const CSS = `
.pr-hl { color: inherit; }
${Object.entries(COLORS).map(([k, v]) => `.pr-${k} { background-color: ${v}; color: #111; }\n.pr-line-${k} { text-decoration: underline; border-bottom: 2px solid ${v}; }`).join('\n')}
.pr-ref { font-size: 0.7em; vertical-align: super; line-height: 0; text-decoration: none; }
.pr-note { margin: 0 0 1.2em; } .pr-quote { font-style: italic; color: #666; margin: 0.2em 0 0; }
`;

/** Wrap highlighted text in spans, and put a numbered link after each one that has a note. */
function mark(page, marks, addNote) {
  const nodes = textNodes(page), full = page.textContent;
  const found = marks.map((m) => ({ m, at: locate(full, m) })).filter((x) => x.at);
  // Wider ones first, so a small highlight inside a large one stays visible
  found.sort((a, b) => (b.at.end - b.at.start) - (a.at.end - a.at.start));
  for (const { node, at } of nodes) {
    const stop = at + node.length, here = found.filter((x) => x.at.start < stop && x.at.end > at);
    if (!here.length || node.parentElement.closest('svg')) continue;
    const cuts = [...new Set([at, stop, ...here.flatMap((x) => [x.at.start, x.at.end])])].filter((c) => c >= at && c <= stop).sort((a, b) => a - b);
    const out = document.createDocumentFragment();
    for (let i = 0; i < cuts.length - 1; i++) {
      const [from, to] = [cuts[i], cuts[i + 1]], part = node.data.slice(from - at, to - at);
      const on = here.filter((x) => x.at.start <= from && x.at.end >= to);
      if (!on.length || !part.trim()) out.append(part);
      else {
        const span = document.createElement('span');
        span.className = ['pr-hl', ...on.map(({ m }) => (m.style === 'line' ? `pr-line-${colorName(m)}` : ''))].filter(Boolean).join(' ');
        const fill = on.filter(({ m }) => m.style !== 'line').pop();
        if (fill) span.className += ` pr-${colorName(fill.m)}`;
        span.append(part);
        out.append(span);
      }
      for (const { m } of here.filter((x) => x.at.end === to && x.m.note)) out.append(addNote(m));
    }
    node.replaceWith(out);
  }
  return found.length;
}

// Not part of EPUB 2; <details> would also stay closed on e-readers
const HTML5 = new Set(['section', 'article', 'aside', 'header', 'footer', 'nav', 'main', 'figure', 'figcaption', 'hgroup', 'details', 'summary', 'mark', 'time']);

/** If a numbered list was split between two pages, put it back together. Returns the first item moved. */
function joinList(before, after) {
  const a = before.lastElementChild, b = after.firstElementChild;
  if (!a || !b || a.localName !== b.localName || a.className !== b.className) return null;
  let first;
  if (a.localName === 'ol') {
    first = b.firstElementChild;
    if (!first || +first.getAttribute('value') !== +a.lastElementChild?.getAttribute('value') + 1) return null;
  } else first = joinList(a, b);
  if (first) { a.append(...b.childNodes); b.remove(); }
  return first;
}

/** Page numbers at which a new chapter file starts. */
function chapterStarts(content) {
  const total = content.pages.length;
  let starts = Object.entries(content.anchors).filter(([k]) => /^c\d+-$/.test(k)).map(([, p]) => p);
  if (!starts.length && content.toc.length) {
    const top = Math.min(...content.toc.map((t) => t.depth));
    starts = content.toc.filter((t) => t.depth === top).map((t) => t.page);
  }
  starts = [...new Set([1, ...starts])].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
  return starts.flatMap((p, i) => {
    const end = starts[i + 1] ?? total + 1, out = [];
    for (let q = p; q < end; q += MAX_PAGES) out.push(q);
    return out;
  });
}

const safeCss = (css) => css.replace(/@import[^;]*;?/gi, '').replace(/@font-face\s*\{[^}]*\}/gi, '').replace(/@charset[^;]*;?/gi, '')
  .replace(/url\([^)]*\)/gi, 'none').replace(/(^|[\s,{}>]):root\b/g, '$1html');

/** Returns { blob, missed }. */
export async function highlightedEpub({ title, content, marks, JSZip, id }) {
  const starts = chapterStarts(content);
  const chapterOf = (page) => { let i = 0; while (i + 1 < starts.length && starts[i + 1] <= page) i++; return i; };
  const file = (i) => `c${i}.xhtml`;
  const images = [], names = new Map(), notes = [], links = [], where = new Map();
  const store = (url) => {
    if (names.has(url)) return names.get(url);
    const img = dataImage(url);
    const name = img && `img${images.length + 1}.${img.ext}`;
    if (img) images.push({ name, type: img.type, base64: img.base64 });
    names.set(url, name);
    return name;
  };

  let placed = 0, cover = null;
  const chapters = starts.map((from, c) => {
    const holder = document.implementation.createHTMLDocument('').body, seen = new Set();
    for (let n = from; n < (starts[c + 1] ?? content.pages.length + 1); n++) {
      const part = document.createElement('div');
      part.append(cleanPage(content.pages[n - 1]));
      placed += mark(part, marks.filter((m) => m.page === n), (m) => {
        notes.push({ m, file: file(c) });
        const a = document.createElement('a');
        a.id = `prref${notes.length}`; a.className = 'pr-ref'; a.setAttribute('href', `notes.xhtml#prnote${notes.length}`);
        a.textContent = `[${notes.length}]`;
        return a;
      });
      for (const el of [...part.querySelectorAll('*')]) {
        const tag = el.localName;
        for (const a of [...el.attributes]) if (!a.namespaceURI && !/^[a-z_][\w-]*$/i.test(a.name)) el.removeAttributeNode(a); // breaks XML
        if (el.id) { if (seen.has(el.id)) el.removeAttribute('id'); else { seen.add(el.id); where.set(el.id, c); } }
        if (tag === 'img' || tag === 'image') {
          const src = content.res[el.dataset.res] || el.getAttribute('src') || el.getAttribute('href') || el.getAttributeNS(XLINK, 'href');
          const name = store(src);
          if (!name) { el.remove(); continue; } // a picture on the web cannot be packed
          el.removeAttribute('data-res'); el.removeAttribute('srcset');
          if (tag === 'img') { el.setAttribute('src', name); if (!el.hasAttribute('alt')) el.setAttribute('alt', ''); } else { el.removeAttribute('href'); el.setAttributeNS(XLINK, 'xlink:href', name); }
          if (n === 1 && !cover && part.textContent.trim().length < 60) cover = images.find((i) => i.name === name && /jpeg|png/.test(i.type));
        } else if (tag === 'a' && /^#./.test(el.getAttribute('href') || '')) links.push(el);
        else if (HTML5.has(tag)) {
          const div = document.createElement(tag === 'mark' || tag === 'time' ? 'span' : 'div');
          for (const a of ['id', 'class', 'style', 'lang', 'dir']) if (el.hasAttribute(a)) div.setAttribute(a, el.getAttribute(a));
          div.append(...el.childNodes);
          el.replaceWith(div);
        }
      }
      const joined = joinList(holder, part);
      const top = document.createElement(joined ? 'span' : 'div');
      top.id = `pr-p${n}`;
      if (joined) joined.prepend(top); else holder.append(top);
      holder.append(...part.childNodes);
    }
    for (const ol of holder.querySelectorAll('ol')) [...ol.children].forEach((li, i) => { if (+li.getAttribute('value') === i + 1) li.removeAttribute('value'); });
    return holder;
  });
  for (const a of links) {
    let to = a.getAttribute('href').slice(1);
    try { to = decodeURIComponent(to); } catch { /* keep raw */ }
    const page = content.anchors[to] ?? content.anchors[/^c\d+-/.exec(to)?.[0]];
    if (where.has(to)) a.setAttribute('href', `${file(where.get(to))}#${encodeURIComponent(to)}`);
    else if (page) a.setAttribute('href', `${file(chapterOf(page))}#pr-p${page}`);
    else a.removeAttribute('href');
  }

  const xml = new XMLSerializer();
  const titleAt = (i) => content.toc.filter((t) => t.page <= starts[i]).pop()?.label || title;
  const docs = chapters.map((body, i) => ({
    name: file(i), title: titleAt(i),
    body: [...body.childNodes].map((x) => xml.serializeToString(x)).join('').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ''),
  }));
  const nav = content.toc.map((t) => ({ label: t.label, depth: t.depth, href: `${file(chapterOf(t.page))}#pr-p${t.page}` }));
  if (!nav.length) nav.push({ label: title, depth: 0, href: file(0) });
  if (notes.length) {
    const top = Math.min(...nav.map((x) => x.depth));
    nav.push({ label: 'My notes', depth: top, href: 'notes.xhtml' });
    docs.push({ name: 'notes.xhtml', title: 'My notes', body: `<h1>My notes</h1>${notes.map(({ m, file: f }, i) => {
      const q = m.quote.length > 140 ? `${m.quote.slice(0, 140)}…` : m.quote;
      return `<div class="pr-note" id="prnote${i + 1}"><p><a href="${f}#prref${i + 1}">[${i + 1}]</a> ${esc(m.note).replace(/\n/g, '<br/>')}</p><p class="pr-quote">${esc(q)}</p></div>`;
    }).join('')}` });
  }
  const own = !!cover;
  if (!cover) {
    cover = dataImage(coverImage(title, `${marks.length} highlight${marks.length === 1 ? '' : 's'}`));
  } else cover = { ...cover, ext: cover.name.split('.').pop() };

  const sample = chapters.map((c) => c.textContent.slice(0, 3000)).join('').slice(0, 20000);
  const hindi = (sample.match(/[\u0900-\u097f]/g) || []).length > sample.length / 4;
  const blob = await packEpub({ JSZip, id, title: `${title} (highlighted)`, lang: hindi ? 'hi' : 'en', css: `${safeCss(content.css)}\n${CSS}`, docs, nav, images, cover, coverPage: !own });
  return { blob, missed: marks.length - placed };
}
