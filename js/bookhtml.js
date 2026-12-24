// Writes highlights and notes into a copy of the original HTML file. Its own styles and scripts stay.
import { colorOf } from './marks.js';
import { decode } from './importers.js';
import { findMarks, wrapText } from './place.js';

const HIDDEN = 'script,style,noscript,template,iframe'; // the importer leaves these out as well
const PLAIN = 'svg,math,textarea,select,title'; // may hold only text, or would break

/** file: the original page. Returns { blob, missed }. */
export async function highlightedHtml({ file, content, marks }) {
  const doc = new DOMParser().parseFromString(decode(await file.arrayBuffer()), 'text/html');
  const w = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT), nodes = [];
  let text = '';
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (n.parentElement.closest(HIDDEN)) continue;
    nodes.push({ node: n, at: text.length });
    text += n.data;
  }
  const found = findMarks(content, marks, text), notes = [];

  // Styles sit on the elements, so the page's own CSS rarely gets in the way
  const el = (tag, style, props = {}, ...kids) => {
    const e = doc.createElement(tag);
    for (const [k, v] of Object.entries(props)) e.setAttribute(k, v);
    e.style.cssText = style;
    e.append(...kids);
    return e;
  };
  wrapText(nodes.filter(({ node }) => !node.parentElement.closest(PLAIN)), found, (on) => {
    const line = on.filter((m) => m.style === 'line').pop(), fill = on.filter((m) => m.style !== 'line').pop();
    const note = on.filter((m) => m.note).pop();
    return el('mark', `${fill ? `background:${colorOf(fill)};color:#111` : 'background:none;color:inherit'};padding:0${line ? `;text-decoration:underline 2px ${colorOf(line)};text-underline-offset:3px` : ''}`,
      { class: 'page-repeat', ...(note && { title: note.note }) });
  }, (m) => {
    const n = notes.push(m);
    return el('sup', 'line-height:0', { id: `page-repeat-ref${n}` }, el('a', 'text-decoration:none', { href: `#page-repeat-note${n}` }, `[${n}]`));
  });
  if (notes.length) {
    doc.body.append(el('section', 'clear:both;max-width:46em;margin:3em auto;padding:1em;border-top:1px solid #8888', { id: 'page-repeat-notes' },
      el('h2', '', {}, 'My notes'),
      ...notes.map((m, i) => el('div', 'margin:0 0 1.2em', { id: `page-repeat-note${i + 1}` },
        el('div', 'white-space:pre-wrap', {}, el('a', '', { href: `#page-repeat-ref${i + 1}` }, `[${i + 1}]`), ` ${m.note}`),
        el('div', 'font-style:italic;opacity:.7', {}, m.quote.length > 140 ? `${m.quote.slice(0, 140)}…` : m.quote)))));
  }

  // The copy is always UTF-8, whatever the original was
  doc.querySelectorAll('meta[charset],meta[http-equiv="content-type" i]').forEach((m) => m.remove());
  const meta = doc.createElement('meta');
  meta.setAttribute('charset', 'utf-8');
  doc.head.prepend(meta);
  const whole = [...doc.childNodes].map((n) => n.outerHTML ?? new XMLSerializer().serializeToString(n)).join('\n');
  return { blob: new Blob([whole], { type: 'text/html' }), missed: marks.length - found.length };
}
