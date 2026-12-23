// Writes highlights into a copy of the original Word file: colour on the words, notes as Word comments.
// Nothing else in the file is touched, so its fonts, tables, headers and pictures stay as they were.
import { colorOf, locate } from './marks.js';
import { cleanPage } from './pages.js';

const MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006';
const REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const TYPES = 'http://schemas.openxmlformats.org/package/2006/content-types';
const GAP = /[\s\u00ad]/; // pages and Word files differ in spacing, so words are matched without it
const CONTEXT = 60;

const parse = (s) => {
  const doc = new DOMParser().parseFromString(s, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('This Word file is damaged and could not be changed');
  return doc;
};
const write = (doc) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${new XMLSerializer().serializeToString(doc).replace(/^<\?xml[^>]*\?>\s*/, '')}`;
const kid = (el, name) => [...el.children].find((c) => c.localName === name);

/** Text without gaps, and where each character was. */
function squeeze(s) {
  const at = [];
  let out = '';
  for (let i = 0; i < s.length; i++) if (!GAP.test(s[i])) { out += s[i]; at.push(i); }
  return { out, at };
}
/** The whole book as one string without gaps; also used to tell whether two files hold the same text. */
export const bookText = (pages) => pages.map((p) => squeeze(new DOMParser().parseFromString(p, 'text/html').body.textContent).out).join('');

/** The occurrence of page text [start, end) in the Word text whose surroundings match best. */
export function match(book, word, start, end) {
  const needle = book.slice(start, end);
  if (!needle) return -1;
  let best = -1, score = -Infinity;
  for (let i = word.indexOf(needle); i >= 0; i = word.indexOf(needle, i + 1)) {
    let same = 0;
    for (let k = 1; k <= CONTEXT && start - k >= 0 && book[start - k] === word[i - k]; k++) same++;
    for (let k = 0; k < CONTEXT && end + k < book.length && book[end + k] === word[i + needle.length + k]; k++) same++;
    const s = same - Math.abs(i / word.length - start / book.length);
    if (s > score) { best = i; score = s; }
  }
  return best;
}

/** Reads the text of a Word file in the order the importer shows it. */
class Reader {
  constructor(W) { this.W = W; this.runs = []; this.text = ''; this.notes = []; }
  walk(el, later) {
    for (const c of [...el.children]) {
      if (c.namespaceURI === MC && c.localName === 'AlternateContent') {
        // Word shows Choice; Fallback repeats the same text for old versions
        const choice = kid(c, 'Choice'), pick = choice?.getElementsByTagNameNS(this.W, 't').length ? choice : kid(c, 'Fallback');
        if (pick) this.walk(pick, later);
      } else if (c.namespaceURI !== this.W) this.walk(c, later);
      else if (['del', 'moveFrom', 'pPr', 'rPr', 'sectPr', 'instrText'].includes(c.localName)) continue; // not part of the visible text
      else if (c.localName === 'sdt') {
        const pr = kid(c, 'sdtPr'), body = kid(c, 'sdtContent');
        if (body && !(pr && kid(pr, 'checkbox'))) this.walk(body, later);
      } else if (c.localName === 'p') {
        const boxes = []; // text boxes come after the paragraph that holds them
        this.walk(c, boxes);
        for (const b of boxes) this.walk(b, null);
      } else if (c.localName === 'txbxContent' && later) later.push(c);
      else if (c.localName === 'r') this.run(c, later);
      else this.walk(c, later);
    }
  }
  run(r, later) {
    const run = { r, parts: [] };
    this.runs.push(run);
    for (const c of [...r.children]) {
      if (c.localName === 'rPr') continue;
      let text = '';
      if (c.namespaceURI === this.W) {
        if (c.localName === 't') text = c.textContent;
        else if (c.localName === 'tab') text = '\t';
        else if (c.localName === 'noBreakHyphen') text = '\u2011';
        else if (/^(foot|end)noteReference$/.test(c.localName)) {
          this.notes.push({ kind: `${c.localName.slice(0, -9)}s`, id: c.getAttributeNS(this.W, 'id'), ref: c });
          text = `[${this.notes.length}]`;
        }
      }
      run.parts.push({ el: c, text, at: this.text.length });
      this.text += text;
    }
    for (const { el } of run.parts) if (el.children.length) this.walk({ children: [el] }, later);
  }
}

// Word insists on this order inside <w:rPr>
const AFTER = {
  u: ['effect', 'bdr', 'shd', 'fitText', 'vertAlign', 'rtl', 'cs', 'em', 'lang', 'eastAsianLayout', 'specVanish', 'oMath', 'rPrChange'],
  shd: ['fitText', 'vertAlign', 'rtl', 'cs', 'em', 'lang', 'eastAsianLayout', 'specVanish', 'oMath', 'rPrChange'],
};

class Writer {
  constructor(W) { this.W = W; this.ends = new Map(); }
  el(doc, name, attrs = {}, ...kids) {
    const e = doc.createElementNS(this.W, `w:${name}`);
    for (const [k, v] of Object.entries(attrs)) e.setAttributeNS(this.W, `w:${k}`, v);
    e.append(...kids);
    return e;
  }
  look(r, on) {
    const doc = r.ownerDocument;
    let pr = kid(r, 'rPr');
    if (!pr) { pr = this.el(doc, 'rPr'); r.prepend(pr); }
    const set = (name, attrs) => {
      kid(pr, name)?.remove();
      pr.insertBefore(this.el(doc, name, attrs), [...pr.children].find((c) => AFTER[name].includes(c.localName)) || null);
    };
    const hex = (m) => colorOf(m).slice(1).toUpperCase();
    const line = on.filter((m) => m.style === 'line').pop(), fill = on.filter((m) => m.style !== 'line').pop();
    if (line) set('u', { val: 'thick', color: hex(line) });
    if (fill) { kid(pr, 'highlight')?.remove(); set('shd', { val: 'clear', color: 'auto', fill: hex(fill) }); }
  }
  /** Split one run where highlights begin and end. */
  paint({ r, parts }, found) {
    const last = parts.at(-1);
    if (!last) return;
    const from = parts[0].at, to = last.at + last.text.length;
    const here = found.filter((x) => x.start < to && x.end > from);
    if (!here.length) return;
    const groups = [];
    const put = (el, a, b) => {
      const on = here.filter((x) => (a === b ? x.start < a && x.end > a : x.start < b && x.end > a));
      const g = groups.at(-1);
      if (g && g.on.length === on.length && g.on.every((x, i) => x === on[i])) g.els.push(el); else groups.push({ on, els: [el] });
    };
    for (const { el, text, at } of parts) {
      const end = at + text.length;
      if (el.localName !== 't') { put(el, at, end); continue; }
      const cuts = [...new Set([at, end, ...here.flatMap((x) => [x.start, x.end])])].filter((c) => c >= at && c <= end).sort((a, b) => a - b);
      for (let i = 0; i < cuts.length - 1; i++) {
        const t = el.cloneNode(false);
        t.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
        t.textContent = text.slice(cuts[i] - at, cuts[i + 1] - at);
        put(t, cuts[i], cuts[i + 1]);
      }
    }
    const pr = kid(r, 'rPr');
    for (const { on, els } of groups) {
      const next = r.cloneNode(false);
      if (pr) next.append(pr.cloneNode(true));
      next.append(...els);
      r.before(next);
      if (!on.length) continue;
      this.look(next, on.map((x) => x.m));
      for (const { m } of on) { const e = this.ends.get(m); if (e) e.last = next; else this.ends.set(m, { first: next, last: next }); }
    }
    r.remove();
  }
}

const dirOf = (path) => path.slice(0, path.lastIndexOf('/') + 1);
const relsOf = (path) => `${dirOf(path)}_rels/${path.slice(dirOf(path).length)}.rels`;
const targetOf = (rel, base) => decodeURIComponent(new URL(rel.getAttribute('Target'), `http://x/${base}`).pathname.slice(1));
const relTo = (doc, end) => [...doc.getElementsByTagNameNS(REL, 'Relationship')].find((r) => (r.getAttribute('Type') || '').endsWith(`/${end}`));

/** file: the original .docx. Returns { blob, missed }. */
export async function highlightedDocx({ file, content, marks, JSZip }) {
  const damaged = () => { throw new Error('This Word file is damaged or password-protected'); };
  const zip = await JSZip.loadAsync(await file.arrayBuffer()).catch(damaged);
  const read = async (path) => { const f = zip.file(path); return f ? parse(await f.async('string')) : null; };
  const save = (path, doc) => zip.file(path, write(doc), { createFolders: false });

  const main = relTo((await read('_rels/.rels')) || damaged(), 'officeDocument') || damaged();
  const path = targetOf(main, ''), doc = (await read(path)) || damaged();
  const W = doc.documentElement.namespaceURI, reader = new Reader(W);
  const rels = (await read(relsOf(path))) || parse(`<Relationships xmlns="${REL}"/>`);
  reader.walk(doc.documentElement, null);

  // Footnotes and endnotes follow the text, as on the app's pages
  const noteDocs = {};
  for (const n of [...reader.notes]) {
    if (!(n.kind in noteDocs)) {
      const rel = relTo(rels, n.kind), p = rel && targetOf(rel, dirOf(path));
      noteDocs[n.kind] = { path: p, doc: p && await read(p) };
    }
    const el = noteDocs[n.kind].doc && [...noteDocs[n.kind].doc.documentElement.children].find((x) => x.getAttributeNS(W, 'id') === n.id);
    if (el) reader.walk(el, null);
    reader.text += '↑';
  }

  // Where each highlight is in the Word file
  const word = squeeze(reader.text), byPage = new Map();
  for (const m of marks) byPage.set(m.page, [...(byPage.get(m.page) || []), m]);
  const found = [];
  let book = '';
  const wanted = [];
  content.pages.forEach((html, i) => {
    const mine = byPage.get(i + 1);
    if (!mine) { book += bookText([html]); return; }
    const full = cleanPage(html).textContent;
    for (const m of mine) {
      const at = locate(full, m);
      if (!at) continue;
      const start = book.length + squeeze(full.slice(0, at.start)).out.length;
      wanted.push({ m, start, end: start + squeeze(full.slice(at.start, at.end)).out.length });
    }
    book += squeeze(full).out;
  });
  for (const { m, start, end } of wanted) {
    const i = match(book, word.out, start, end);
    if (i >= 0) found.push({ m, start: word.at[i], end: word.at[i + end - start - 1] + 1 });
  }
  found.sort((a, b) => (b.end - b.start) - (a.end - a.start)); // a small highlight inside a large one stays visible

  const w = new Writer(W);
  for (const run of reader.runs) w.paint(run, found);

  const noted = found.filter(({ m }) => m.note && w.ends.has(m)).map(({ m }) => m).sort((a, b) => a.page - b.page || a.start - b.start);
  if (noted.length) {
    let rel = relTo(rels, 'comments');
    const cpath = rel ? targetOf(rel, dirOf(path)) : `${dirOf(path)}comments.xml`;
    const comments = (await read(cpath)) || parse(`<w:comments xmlns:w="${W}"/>`);
    if (!rel) {
      rel = rels.createElementNS(REL, 'Relationship');
      const used = new Set([...rels.documentElement.children].map((r) => r.getAttribute('Id')));
      let n = 1;
      while (used.has(`rId${n}`)) n++;
      rel.setAttribute('Id', `rId${n}`);
      rel.setAttribute('Type', main.getAttribute('Type').replace(/officeDocument$/, 'comments'));
      rel.setAttribute('Target', 'comments.xml');
      rels.documentElement.append(rel);
      save(relsOf(path), rels);
      const types = await read('[Content_Types].xml'), o = types.createElementNS(TYPES, 'Override');
      o.setAttribute('PartName', `/${cpath}`);
      o.setAttribute('ContentType', 'application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml');
      types.documentElement.append(o);
      save('[Content_Types].xml', types);
    }
    let id = Math.max(-1, ...[...comments.documentElement.children].map((c) => +c.getAttributeNS(W, 'id') || 0));
    // Word allows comments only in the main text: move those in footnotes and text boxes to the place that holds them
    const anchor = (r) => {
      for (const n of reader.notes) {
        const d = noteDocs[n.kind];
        if (d.doc === r.ownerDocument && [...d.doc.documentElement.children].find((x) => x.contains(r))?.getAttributeNS(W, 'id') === n.id) { r = n.ref.parentElement; break; }
      }
      for (let p = r.parentElement; p; p = p.parentElement) {
        if (p.localName === 'txbxContent') { while (p && !(p.localName === 'r' && p.namespaceURI === W)) p = p.parentElement; if (!p) break; r = p; }
      }
      return r;
    };
    for (const m of noted) {
      const { first, last } = w.ends.get(m), key = { id: String(++id) };
      anchor(first).before(w.el(doc, 'commentRangeStart', key));
      const end = w.el(doc, 'commentRangeEnd', key);
      anchor(last).after(end);
      end.after(w.el(doc, 'r', {}, w.el(doc, 'commentReference', key)));
      const lines = m.note.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').split(/\r?\n/);
      comments.documentElement.append(w.el(comments, 'comment', { ...key, author: 'Page Repeat', date: `${new Date(m.mod || m.created || Date.now()).toISOString().slice(0, 19)}Z`, initials: 'PR' },
        ...lines.map((line, i) => {
          const t = w.el(comments, 't', {}, line);
          t.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
          return w.el(comments, 'p', {}, ...(i ? [] : [w.el(comments, 'r', {}, w.el(comments, 'annotationRef'))]), w.el(comments, 'r', {}, t));
        })));
    }
    save(cpath, comments);
  }
  save(path, doc);
  const touched = new Set([...w.ends.values()].flatMap((e) => [e.first.ownerDocument, e.last.ownerDocument]));
  for (const d of Object.values(noteDocs)) if (touched.has(d.doc)) save(d.path, d.doc);
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  return { blob, missed: marks.length - found.length };
}
