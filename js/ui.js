// Small DOM helpers shared by every screen.

/** h('button', {class:'x', onclick}, 'text', child) — text is always inserted as text, never HTML. */
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter((x) => x != null && x !== false));
  return el;
}
export const uid = () => crypto.randomUUID();
export const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

let toastTimer;
export function toast(msg, ms = 3500) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'on';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = ''; }, ms);
}
export const fail = (e) => { console.error(e); toast(e?.name === 'QuotaExceededError' ? 'Storage is full. Delete a file and try again' : e?.message || String(e), 7000); };
/** Wrap async handlers so errors reach the user. */
export const safe = (fn) => (...a) => Promise.resolve().then(() => fn(...a)).catch(fail);

export function dialog(title, ...kids) {
  const d = h('dialog', { 'aria-label': title }, h('h2', {}, title), ...kids);
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();
  return d;
}
export const confirmBox = (title, body, action) => new Promise((resolve) => {
  let ok = false;
  const d = dialog(title, h('p', {}, body), h('div', { class: 'row' },
    h('button', { onclick: () => d.close() }, 'Cancel'),
    h('button', { class: 'danger', onclick: () => { ok = true; d.close(); } }, action)));
  d.addEventListener('close', () => resolve(ok));
});
export function download(blob, name) {
  const url = URL.createObjectURL(blob);
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

const PATHS = {
  menu: 'M4 6h16M4 12h16M4 18h10',
  note: 'M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19l-4 1zM14.5 6.5l3 3',
  copy: 'M9 9h10v11H9zM5 15V4h10',
  speak: 'M4 9.5v5h3.5L12 19V5L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11',
  translate: 'M3 6h10M8 4v2M11 6c-.8 4-3.6 7-7 8.500M5.500 9c1.200 2.500 3.500 4.500 6 5.500M12.500 20l4.250-10L21 20M14 17h5.500',
  card: 'M4 5h16v14H4zM4 16l5-5 4 4 2.500-2.500L20 17M15.500 9h.01',
  trash: 'M5 7h14M10 7V4.500h4V7M7 7l1 13h8l1-13M10.500 11v5M13.500 11v5',
  open: 'M13 5h6v6M19 5l-9 9M17 14v5H5V7h5',
  area: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M8 12h8M12 8v8',
  eye: 'M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12zM12 9.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5z',
  hide: 'M4 4l16 16M9.500 5.900A9.500 9.500 0 0 1 12 5.500c6 0 9.500 6.500 9.500 6.500a17 17 0 0 1-3 3.700M6 7.600A16.500 16.500 0 0 0 2.500 12S6 18.500 12 18.500c1.600 0 3-.4 4.200-1',
  line: 'M7 4v7a5 5 0 0 0 10 0V4M5 20h14',
  export: 'M12 15V4M7.500 8L12 3.500 16.500 8M5 13v7h14v-7',
};
/** Line icons, drawn in the current text colour. */
export function icon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  p.setAttribute('d', PATHS[name]);
  svg.append(p);
  return svg;
}
export const iconButton = (name, label, onclick, props = {}) =>
  h('button', { class: 'plain ibtn', type: 'button', title: label, 'aria-label': label, onclick, ...props }, icon(name));

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('Copied', 1500); } catch { toast('This browser did not allow copying'); }
}
