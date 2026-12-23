// Thin promise wrapper over IndexedDB. Everything the user adds lives here, in their browser.
const STORES = {
  books: { keyPath: 'id' },    // title, type, total, pos, read[], opts
  contents: { keyPath: 'id' }, // {pages, css, toc, anchors, res} or {pdf: Blob, toc}
  cards: { keyPath: 'id' },
  log: { keyPath: 'id' },
  kv: { keyPath: 'key' },
};
export const STORE_NAMES = Object.keys(STORES);

let opening;
function open() {
  opening ??= new Promise((resolve, reject) => {
    const r = indexedDB.open('page-repeat', 1);
    r.onupgradeneeded = () => { for (const [n, o] of Object.entries(STORES)) r.result.createObjectStore(n, o); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => { opening = null; reject(r.error); };
  });
  return opening;
}

const wait = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const all = async (s) => wait((await open()).transaction(s).objectStore(s).getAll());
export const get = async (s, key) => wait((await open()).transaction(s).objectStore(s).get(key));

/** Run several writes atomically: write(['cards','log'], (tx) => tx.cards.put(x)) */
export async function write(stores, fn) {
  const tx = (await open()).transaction(stores, 'readwrite');
  const done = new Promise((res, rej) => {
    tx.oncomplete = () => res();
    tx.onabort = tx.onerror = () => rej(tx.error || new Error('Could not save'));
  });
  fn(Object.fromEntries(stores.map((s) => [s, tx.objectStore(s)])));
  return done;
}
export const put = (s, v) => write([s], (t) => t[s].put(v));
