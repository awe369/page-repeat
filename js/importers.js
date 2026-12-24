// Turns an uploaded file into { type, title, total, content }.
import { paginate } from './paginate.js';

const VENDOR = new URL('../vendor/', import.meta.url).href;
const loaded = {};
function script(file) {
  loaded[file] ??= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = VENDOR + file;
    s.onload = res;
    s.onerror = () => { delete loaded[file]; rej(new Error(`Could not load ${file}`)); };
    document.head.append(s);
  });
  return loaded[file];
}
export const loadZip = async () => { await script('jszip.min.js'); return window.JSZip; };
export const loadPdfLib = async () => { await script('pdf-lib.min.js'); return window.PDFLib; };

let pdfjs;
export async function openPdf(blob) {
  if (!pdfjs) {
    pdfjs = await import(`${VENDOR}pdfjs/pdf.min.mjs`);
    pdfjs.GlobalWorkerOptions.workerSrc = `${VENDOR}pdfjs/pdf.worker.min.mjs`;
  }
  return pdfjs.getDocument({
    data: await blob.arrayBuffer(),
    fontExtraProperties: true, // font names, to recognise old Hindi fonts
    cMapUrl: `${VENDOR}pdfjs/cmaps/`, cMapPacked: true,
    standardFontDataUrl: `${VENDOR}pdfjs/standard_fonts/`,
    wasmUrl: `${VENDOR}pdfjs/wasm/`,
  }).promise;
}

export const getPdfjs = () => pdfjs;

const text = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim();
const byName = (root, n) => [...root.getElementsByTagName('*')].filter((e) => e.localName === n);

/** Collects paginated sections into one book. */
class Builder {
  constructor(limit) { this.limit = limit; this.pages = []; this.anchors = {}; this.css = ''; this.toc = []; this.res = {}; }
  section(body, key) {
    const start = this.pages.length + 1;
    for (const p of paginate(body, this.limit)) {
      this.pages.push(p.html);
      for (const id of p.ids) this.anchors[id] ??= this.pages.length;
    }
    if (key != null) this.anchors[key] = Math.min(start, Math.max(1, this.pages.length));
  }
  headings(body) {
    const hs = [...body.querySelectorAll('h1,h2,h3')];
    hs.forEach((h, i) => { h.id ||= `pr-h${i}`; });
    return () => {
      for (const h of hs) if (text(h) && this.anchors[h.id]) this.toc.push({ label: text(h), page: this.anchors[h.id], depth: +h.localName[1] - 1 });
    };
  }
  finish(type, title) {
    if (!this.pages.length) throw new Error('No readable text found in this file');
    const { pages, anchors, css, toc, res } = this;
    return { type, title, total: pages.length, content: { pages, anchors, css, toc, res } };
  }
}

const dataUrl = (blob) => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(r.result);
  r.onerror = () => rej(r.error);
  r.readAsDataURL(blob);
});

export function decode(buf) {
  const head = new TextDecoder('latin1').decode(buf.slice(0, 2048));
  const bytes = new Uint8Array(buf);
  let enc = /charset\s*=\s*["']?([\w-]+)/i.exec(head)?.[1] || 'utf-8';
  if (bytes[0] === 0xff && bytes[1] === 0xfe) enc = 'utf-16le';
  if (bytes[0] === 0xfe && bytes[1] === 0xff) enc = 'utf-16be';
  try { return new TextDecoder(enc).decode(buf); } catch { return new TextDecoder().decode(buf); }
}

function fromHtml(html, limit, type, title) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const b = new Builder(limit);
  b.css = [...doc.querySelectorAll('style')].map((s) => s.textContent).join('\n');
  doc.querySelectorAll('script,style,noscript,template,iframe').forEach((e) => e.remove());
  const addToc = b.headings(doc.body);
  b.section(doc.body);
  addToc();
  return b.finish(type, text(doc.querySelector('title')) || title);
}

async function epub(file, limit, fallbackTitle) {
  const JSZip = await loadZip();
  const zip = await JSZip.loadAsync(file).catch(() => { throw new Error('This EPUB is damaged or not an EPUB'); });
  if (zip.file('META-INF/rights.xml')) throw new Error('This EPUB is DRM-protected and cannot be opened');
  const lower = {};
  zip.forEach((p, f) => { lower[p.toLowerCase()] = f; });
  const entry = (p) => zip.file(p) || lower[p.toLowerCase()];
  const read = async (p) => { const f = entry(p); return f ? f.async('string') : null; };
  const resolve = (href, base) => {
    const u = new URL(href, `http://x/${base.split('/').map(encodeURIComponent).join('/')}`);
    if (u.host !== 'x') return null;
    let path = u.pathname.slice(1), hash = u.hash.slice(1);
    try { path = decodeURIComponent(path); hash = decodeURIComponent(hash); } catch { /* keep raw */ }
    return { path, hash };
  };
  const xml = (s, type = 'application/xml') => new DOMParser().parseFromString(s, type);

  const container = await read('META-INF/container.xml');
  const opfPath = container && byName(xml(container), 'rootfile')[0]?.getAttribute('full-path');
  const opfText = opfPath && await read(opfPath);
  if (!opfText) throw new Error('This EPUB is damaged (no contents file)');
  const opf = xml(opfText);

  const manifest = {};
  for (const i of byName(opf, 'item')) {
    const r = resolve(i.getAttribute('href') || '', opfPath);
    if (r) manifest[i.getAttribute('id')] = { path: r.path, type: i.getAttribute('media-type') || '', props: i.getAttribute('properties') || '' };
  }
  const items = Object.values(manifest);
  const typeOf = Object.fromEntries(items.map((i) => [i.path, i.type]));
  const spine = byName(opf, 'itemref').map((r) => manifest[r.getAttribute('idref')]).filter(Boolean);
  const chapter = new Map(spine.map((s, i) => [s.path, `c${i}`]));

  const b = new Builder(limit);
  for (const i of items.filter((x) => x.type === 'text/css')) b.css += `${(await read(i.path)) || ''}\n`;

  const ids = new Map();
  const resource = async (path) => {
    if (ids.has(path)) return ids.get(path);
    const f = entry(path);
    if (!f) return null;
    const ext = path.split('.').pop().toLowerCase();
    const mime = typeOf[path] || { jpg: 'image/jpeg', svg: 'image/svg+xml' }[ext] || `image/${ext}`;
    const id = `r${ids.size}`;
    ids.set(path, id);
    b.res[id] = await dataUrl(new Blob([await f.async('arraybuffer')], { type: mime }));
    return id;
  };

  const htmlDoc = document.implementation.createHTMLDocument('');
  for (const [i, s] of spine.entries()) {
    const src = await read(s.path);
    if (src == null) continue;
    let doc = xml(src, 'application/xhtml+xml');
    if (doc.getElementsByTagName('parsererror').length || !byName(doc, 'body')[0]) doc = xml(src, 'text/html');
    const body = htmlDoc.importNode(byName(doc, 'body')[0], true);
    b.css += [...doc.getElementsByTagName('style')].map((e) => e.textContent).join('\n');
    const key = `c${i}`;
    for (const el of [...body.getElementsByTagName('*')]) {
      if (['script', 'style'].includes(el.localName)) { el.remove(); continue; }
      if (el.id) el.id = `${key}-${el.id}`;
      if (el.localName === 'a' && el.getAttribute('name')) el.setAttribute('name', `${key}-${el.getAttribute('name')}`);
      if (el.localName === 'img' || el.localName === 'image') {
        const attr = el.localName === 'img' ? 'src' : el.hasAttribute('href') ? 'href' : 'xlink:href';
        const href = el.getAttribute(attr);
        if (href && !href.startsWith('data:')) {
          const r = resolve(href, s.path);
          const id = r && await resource(r.path);
          el.removeAttribute(attr);
          if (id) el.setAttribute('data-res', id);
        }
      } else if (el.localName === 'a' && el.hasAttribute('href')) {
        const href = el.getAttribute('href');
        if (!/^[a-z][a-z\d+.-]*:/i.test(href)) {
          const r = resolve(href, s.path);
          const target = r && chapter.get(r.path);
          if (target) el.setAttribute('href', `#${target}-${r.hash}`); else el.removeAttribute('href');
        }
      }
    }
    b.section(body, `${key}-`);
  }

  const point = (label, href, base, depth) => {
    const r = href && resolve(href, base);
    const c = r && chapter.get(r.path);
    const page = c && (b.anchors[`${c}-${r.hash}`] || b.anchors[`${c}-`]);
    if (label && page) b.toc.push({ label, page, depth });
  };
  const depthOf = (el, tag) => { let d = -1; for (let p = el; p; p = p.parentElement) if (p.localName === tag) d++; return Math.max(0, d); };
  const nav = items.find((i) => /\bnav\b/.test(i.props));
  const navText = nav && await read(nav.path);
  if (navText) {
    const navs = byName(xml(navText, 'application/xhtml+xml'), 'nav');
    const toc = navs.find((n) => (n.getAttribute('epub:type') || '').includes('toc')) || navs[0];
    if (toc) for (const a of byName(toc, 'a')) point(text(a), a.getAttribute('href'), nav.path, depthOf(a, 'ol'));
  }
  const ncx = items.find((i) => i.type === 'application/x-dtbncx+xml');
  const ncxText = !b.toc.length && ncx && await read(ncx.path);
  if (ncxText) {
    for (const p of byName(xml(ncxText), 'navPoint')) {
      point(text(byName(p, 'navLabel')[0]), byName(p, 'content')[0]?.getAttribute('src'), ncx.path, depthOf(p, 'navPoint'));
    }
  }
  return b.finish('epub', text(byName(opf, 'title')[0]) || fallbackTitle);
}

async function docx(file, limit, title) {
  await script('mammoth.browser.min.js');
  const out = await window.mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() })
    .catch(() => { throw new Error('This Word file is damaged or password-protected'); });
  const book = fromHtml(out.value, limit, 'docx', title);
  book.content.docx = await dataUrl(file); // the file itself, so highlights can be written into it later
  return book;
}

async function pdf(file, title) {
  let doc;
  try { doc = await openPdf(file); } catch (e) {
    throw new Error(e?.name === 'PasswordException' ? 'This PDF is password-protected. Remove the password and add it again' : `Could not open this PDF (${e?.message || e})`);
  }
  const toc = [];
  try {
    const walk = async (nodes, depth) => {
      for (const n of nodes || []) {
        if (toc.length >= 500) return;
        try {
          const dest = typeof n.dest === 'string' ? await doc.getDestination(n.dest) : n.dest;
          if (dest) {
            const page = typeof dest[0] === 'number' ? dest[0] + 1 : (await doc.getPageIndex(dest[0])) + 1;
            toc.push({ label: n.title, page, depth });
          }
        } catch { /* broken bookmark: skip it */ }
        await walk(n.items, depth + 1);
      }
    };
    await walk(await doc.getOutline(), 0);
    const total = doc.numPages;
    return { type: 'pdf', title, total, content: { pdf: new Blob([await file.arrayBuffer()], { type: 'application/pdf' }), toc } };
  } finally { doc.loadingTask.destroy(); }
}

export const ACCEPT = '.pdf,.epub,.docx,.html,.htm,.xhtml,.txt';

export async function importFile(file, limit) {
  const title = file.name.replace(/\.[^.]+$/, '');
  const ext = file.name.split('.').pop().toLowerCase();
  switch (ext) {
    case 'pdf': return pdf(file, title);
    case 'epub': return epub(file, limit, title);
    case 'docx': return docx(file, limit, title);
    case 'html': case 'htm': case 'xhtml': {
      const book = fromHtml(decode(await file.arrayBuffer()), limit, 'html', title);
      book.content.html = await dataUrl(file); // the file itself, so highlights can be written into it later
      return book;
    }
    case 'txt': {
      const doc = document.implementation.createHTMLDocument('');
      for (const line of decode(await file.arrayBuffer()).split(/\r?\n/)) {
        if (line.trim()) doc.body.append(Object.assign(doc.createElement('p'), { textContent: line }));
      }
      const book = fromHtml(doc.documentElement.outerHTML, limit, 'txt', title);
      book.content.txt = await dataUrl(file);
      return book;
    }
    case 'doc': throw new Error('Old .doc files are not supported. Open it in Word or Google Docs and save as .docx');
    default: throw new Error('Use a PDF, EPUB, DOCX, HTML or TXT file');
  }
}
