// Writes highlights into a copy of a PDF as standard annotations, which other PDF apps can show and edit.
import { boxRects, colorOf, lineRects, locate } from './marks.js';
import { openPdf, getPdfjs, loadPdfLib } from './importers.js';

const num = (n) => +n.toFixed(2);
const rgb = (hex) => [1, 3, 5].map((i) => num(parseInt(hex.slice(i, i + 2), 16) / 255));
const pdfDate = (t) => `D:${new Date(t || Date.now()).toISOString().slice(0, 19).replace(/[-T:]/g, '')}Z`;

/** Where each highlight sits, in the PDF's own coordinates: Map(mark -> [[TL, TR, BL, BR], …]) */
async function measure(doc, marks) {
  const out = new Map();
  const holder = document.createElement('div');
  holder.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;z-index:-1;';
  document.body.append(holder);
  try {
    for (const n of new Set(marks.map((m) => m.page))) {
      const page = await doc.getPage(n), viewport = page.getViewport({ scale: 1 });
      const words = document.createElement('div');
      words.className = 'textLayer';
      holder.style.width = `${viewport.width}px`; holder.style.height = `${viewport.height}px`;
      holder.style.setProperty('--total-scale-factor', '1');
      holder.replaceChildren(words);
      const mine = marks.filter((m) => m.page === n);
      if (mine.some((m) => !m.box && !m.boxes)) await new (getPdfjs().TextLayer)({ textContentSource: page.streamTextContent(), container: words, viewport }).render();
      const box = holder.getBoundingClientRect(), full = words.textContent;
      for (const m of mine) {
        let rects = [];
        if (m.box) { const [x, y, w, h] = m.box; rects = [{ x: x * viewport.width, y: y * viewport.height, w: w * viewport.width, h: h * viewport.height }]; }
        else if (m.boxes) rects = boxRects(m.boxes, viewport.width, viewport.height);
        else { const at = locate(full, m); if (at) rects = lineRects(words, at, box); }
        if (rects.length) out.set(m, rects.map((r) => [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]].map(([x, y]) => viewport.convertToPdfPoint(x, y))));
      }
      page.cleanup();
    }
  } finally { holder.remove(); }
  return out;
}

function annotation(pdf, L, m, quads) {
  const xs = quads.flat().map((p) => p[0]), ys = quads.flat().map((p) => p[1]);
  const rect = [Math.min(...xs) - 2, Math.min(...ys) - 2, Math.max(...xs) + 2, Math.max(...ys) + 2].map(num);
  const color = rgb(colorOf(m)), p = ([x, y]) => `${num(x)} ${num(y)}`;
  const kind = m.box ? 'Square' : m.style === 'line' ? 'Underline' : 'Highlight';
  // The drawing itself, so that every viewer shows the same thing
  const draw = quads.map(([tl, tr, bl, br]) => (kind === 'Highlight' ? `${p(tl)} m ${p(tr)} l ${p(br)} l ${p(bl)} l h f`
    : kind === 'Underline' ? `${p(bl)} m ${p(br)} l S` : `${p(tl)} m ${p(tr)} l ${p(br)} l ${p(bl)} l h S`)).join('\n');
  const look = pdf.context.register(pdf.context.stream(`/G gs ${color.join(' ')} ${kind === 'Highlight' ? 'rg' : 'RG 2 w'}\n${draw}`, {
    Type: 'XObject', Subtype: 'Form', BBox: rect,
    Resources: { ExtGState: { G: kind === 'Highlight' ? { Type: 'ExtGState', ca: 0.6, BM: 'Multiply' } : { Type: 'ExtGState' } } },
  }));
  const text = (s) => L.PDFHexString.fromText(s);
  return pdf.context.register(pdf.context.obj({
    Type: 'Annot', Subtype: kind, Rect: rect, C: color, F: 4, AP: { N: look },
    ...(kind === 'Square' ? { BS: { W: 2 } } : { QuadPoints: quads.flat(2).map(num) }),
    ...(kind === 'Highlight' && { CA: 0.6 }),
    T: text('Page Repeat'), Contents: text(m.note || ''), NM: text(m.id), M: L.PDFString.of(pdfDate(m.mod || m.created)), CreationDate: L.PDFString.of(pdfDate(m.created)),
  }));
}

/** Returns { bytes, missed }: missed counts highlights whose words were not found on the page. */
export async function annotate(blob, marks) {
  const L = await loadPdfLib();
  let pdf;
  try { pdf = await L.PDFDocument.load(await blob.arrayBuffer(), { updateMetadata: false }); } catch (e) {
    throw new Error(/encrypt|password/i.test(`${e?.name} ${e?.message}`) ? 'This PDF is protected against changes. Export as EPUB or Web page instead'
      : 'This PDF could not be changed. Export as EPUB or Web page instead');
  }
  const doc = await openPdf(blob);
  let places;
  try { places = await measure(doc, marks); } finally { doc.loadingTask.destroy(); }
  const pages = pdf.getPages();
  for (const [m, quads] of places) pages[m.page - 1].node.addAnnot(annotation(pdf, L, m, quads));
  return { bytes: await pdf.save(), missed: marks.length - places.size };
}
