// Splits a document into fixed "pages" by text length, so page 12 stays page 12
// whatever the screen size or font size. Splits only between blocks, never mid-paragraph.

const ATOMIC = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'pre', 'svg', 'math', 'figure', 'details', 'tr', 'img', 'picture']);
const HEADING = /^h[1-6]$/;
const PICTURE_WEIGHT = 400;

const name = (n) => (n.localName || '').toLowerCase();

function weight(node) {
  if (node.nodeType === 3) return node.data.trim().length;
  if (node.nodeType !== 1) return 0;
  const isPic = (n) => ['img', 'svg'].includes(name(n));
  const pics = isPic(node) ? 1 : [...node.getElementsByTagName('*')].filter(isPic).length;
  return node.textContent.trim().length + pics * PICTURE_WEIGHT;
}

function collect(node, path, limit, out) {
  for (const child of node.childNodes) {
    const w = weight(child);
    if (child.nodeType !== 1 && child.nodeType !== 3) continue;
    if (w > limit && child.nodeType === 1 && !ATOMIC.has(name(child))) collect(child, [...path, child], limit, out);
    else out.push({ node: child, path, w });
  }
}

/** body: element belonging to an HTML document. Returns [{html, ids}]. */
export function paginate(body, limit) {
  for (const ol of body.querySelectorAll('ol')) { // keep numbering when a list is split
    let n = parseInt(ol.getAttribute('start') || '1', 10);
    for (const li of ol.children) {
      if (name(li) !== 'li') continue;
      if (li.hasAttribute('value')) n = parseInt(li.getAttribute('value'), 10) || n;
      else li.setAttribute('value', n);
      n++;
    }
  }
  const units = [];
  collect(body, [], limit, units);

  const groups = [];
  let cur = [], size = 0;
  for (const u of units) {
    if (size && u.w && size + u.w > limit) {
      const carry = []; // a heading belongs with the text after it
      while (cur.length > 1 && (HEADING.test(name(cur.at(-1).node)) || !cur.at(-1).w)) carry.unshift(cur.pop());
      if (cur.some((x) => x.w)) groups.push(cur); else carry.unshift(...cur);
      cur = carry;
      size = carry.reduce((s, x) => s + x.w, 0);
    }
    cur.push(u);
    size += u.w;
  }
  if (cur.some((x) => x.w)) groups.push(cur);

  const doc = body.ownerDocument;
  return groups.map((group) => {
    const root = doc.createElement('div');
    root.className = `body ${body.getAttribute('class') || ''}`.trim();
    let stack = [];
    for (const u of group) {
      let k = 0;
      while (k < stack.length && k < u.path.length && stack[k].orig === u.path[k]) k++;
      stack = stack.slice(0, k);
      for (; k < u.path.length; k++) {
        const clone = u.path[k].cloneNode(false);
        (stack.at(-1)?.clone || root).append(clone);
        stack.push({ orig: u.path[k], clone });
      }
      (stack.at(-1)?.clone || root).append(u.node.cloneNode(true));
    }
    const ids = [...root.querySelectorAll('[id], a[name]')].map((e) => e.id || e.getAttribute('name'));
    return { html: root.outerHTML, ids };
  });
}
