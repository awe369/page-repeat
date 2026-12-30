// Thin promise wrapper over IndexedDB. Everything the user adds lives here, in their browser.
import { merge, canonical, sharedSettings, SYNCED } from './merge.js';

const STORES = {
  decks: { keyPath: 'id' },    // name, opts
  books: { keyPath: 'id' },    // title, type, total, pos, read[], opts, deckId (absent = on its own)
  contents: { keyPath: 'id' }, // {pages, css, toc, anchors, res, docx?, html? or txt?: the original file as a data URL} or {pdf: Blob, toc}; never changes once added
  cards: { keyPath: 'id' },
  log: { keyPath: 'id' },
  marks: { keyPath: 'id' },    // highlights: page, start/end/text or box/img, color, style, note; for flashcards: pre, post, blanks, look, skip
  flash: { keyPath: 'id' },    // schedule of a highlight's flashcard, from its first answer on; same id as the highlight
  scans: { keyPath: 'id' },    // this device only: the words read from a scanned page, id 'book id/page', see scan.js
  kv: { keyPath: 'key' },      // 'settings', and for this device only 'sync' and 'contexts'
  tomb: { keyPath: 'key' },    // deleted records, so sync can delete them elsewhere
};
/** blocked: another tab holds the old version. changed: something that sync carries was written. */
export const events = { blocked() {}, changed() {} };

let opening;
function open() {
  opening ??= new Promise((resolve, reject) => {
    const r = indexedDB.open('page-repeat', 6); // 1: first release, 2: decks, 3: sync, 4: highlights, 5: flashcards, 6: scans
    r.onupgradeneeded = () => {
      for (const [n, o] of Object.entries(STORES)) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, o);
    };
    r.onblocked = () => events.blocked(); // continues by itself once the other tab closes
    r.onsuccess = () => {
      r.result.onversionchange = () => { r.result.close(); opening = null; }; // let a newer version upgrade
      resolve(r.result);
    };
    r.onerror = () => { opening = null; reject(r.error); };
  });
  return opening;
}

const wait = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const all = async (s) => wait((await open()).transaction(s).objectStore(s).getAll());
export const get = async (s, key) => wait((await open()).transaction(s).objectStore(s).get(key));
export const keys = async (s) => wait((await open()).transaction(s).objectStore(s).getAllKeys());

const finished = (tx) => new Promise((res, rej) => {
  tx.oncomplete = () => res();
  tx.onabort = tx.onerror = () => rej(tx.error || new Error('Could not save'));
});

/**
 * Run several writes atomically: write(['cards','log'], (tx) => tx.cards.put(x)).
 * Synced records are stamped with the time, and deletes leave a tombstone.
 */
export async function write(stores, fn) {
  const tx = (await open()).transaction([...new Set([...stores, 'tomb'])], 'readwrite');
  const done = finished(tx);
  const mod = Date.now(), tomb = tx.objectStore('tomb');
  fn(Object.fromEntries(stores.map((name) => {
    const s = tx.objectStore(name);
    if (!SYNCED.includes(name)) return [name, s];
    return [name, {
      put(v) { s.put({ ...v, mod }); tomb.delete(`${name}/${v.id}`); },
      delete(id) { s.delete(id); tomb.put({ key: `${name}/${id}`, mod }); },
    }];
  })));
  await done;
  if (stores.some((s) => s !== 'contents')) events.changed();
}
/** Corrects a highlight without counting as an edit: any change the user made, here or on another device, stays newer. change(mark): the new one, or a false value. */
export async function mend(id, change) {
  const tx = (await open()).transaction('marks', 'readwrite'), done = finished(tx), s = tx.objectStore('marks');
  let next = null;
  s.get(id).onsuccess = (e) => { const m = e.target.result; next = (m && change(m)) || null; if (next) { next.mod = (m.mod || 0) + 1; s.put(next); } };
  await done;
  if (next) events.changed();
  return next;
}
export const put = (s, v) => write([s], (t) => t[s].put(v));

/** For this device's own notes: does not count as a change to sync. */
export async function putLocal(s, v) {
  const tx = (await open()).transaction(s, 'readwrite');
  const done = finished(tx);
  tx.objectStore(s).put(v);
  return done;
}
export async function removeLocal(s, key) {
  const tx = (await open()).transaction(s, 'readwrite');
  const done = finished(tx);
  tx.objectStore(s).delete(key);
  return done;
}

/** Forgets the scanned pages of files that are gone. */
export async function pruneScans(bookIds) {
  const alive = new Set(bookIds), old = (await keys('scans')).filter((k) => !alive.has(k.split('/')[0]));
  if (!old.length) return;
  const tx = (await open()).transaction('scans', 'readwrite'), done = finished(tx);
  old.forEach((k) => tx.objectStore('scans').delete(k));
  await done;
}

/** Merge a remote copy into this one in a single transaction. Returns {merged, changed}. */
export async function mergeIn(remote) {
  const names = [...SYNCED, 'tomb'];
  const tx = (await open()).transaction([...names, 'kv', 'contents'], 'readwrite');
  const done = finished(tx);
  const local = {};
  let merged, changed = false, error;
  const apply = () => {
    const settings = local.settings;
    merged = merge({ ...local, settings: sharedSettings(settings) }, remote);
    for (const name of names) {
      const id = name === 'tomb' ? 'key' : 'id', store = tx.objectStore(name);
      const before = new Map(local[name].map((x) => [x[id], x]));
      for (const rec of merged[name]) {
        const old = before.get(rec[id]);
        before.delete(rec[id]);
        if (old && canonical(old) === canonical(rec)) continue;
        store.put(rec);
        if (name !== 'tomb') changed = true;
      }
      for (const gone of before.keys()) {
        store.delete(gone);
        if (name === 'books') tx.objectStore('contents').delete(gone);
        if (name !== 'tomb') changed = true;
      }
    }
    const { mod, ...shared } = merged.settings;
    if (mod && mod !== settings?.sharedMod) {
      tx.objectStore('kv').put({ ...settings, ...shared, key: 'settings', sharedMod: mod });
      changed = true;
    }
  };
  const reads = [...names.map((n) => [n, tx.objectStore(n).getAll()]), ['settings', tx.objectStore('kv').get('settings')]];
  let left = reads.length;
  for (const [n, r] of reads) {
    r.onsuccess = () => {
      local[n] = r.result;
      if (--left) return;
      try { apply(); } catch (e) { error = e; tx.abort(); }
    };
  }
  await done.catch((e) => { throw error || e; });
  return { merged, changed };
}
