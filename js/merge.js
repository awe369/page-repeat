// Merges two copies of the library. Pure functions — see test/merge.test.js.
// Every record carries `mod` (when it was last changed); the newer one wins.
// Deleted records leave a tombstone {key: 'cards/<id>', mod} so they stay deleted.

export const SYNCED = ['decks', 'books', 'cards', 'log', 'marks', 'flash'];
export const SHARED_SETTINGS = ['steps', 'after', 'growth', 'rollover', 'pageChars', 'flash', 'newCards']; // theme and font size stay per device

export function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join()}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join()}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/** Same winner on every device, even when the times are equal. */
const newer = (a, b, key = 'mod') => {
  const d = (a[key] || 0) - (b[key] || 0);
  return d > 0 || (d === 0 && canonical(a) >= canonical(b)) ? a : b;
};

function mergeRecord(store, a, b) {
  if (!a || !b) return a || b;
  const win = newer(a, b);
  if (store !== 'books') return win;
  const place = newer(a, b, 'posMod'); // the reading position is newest-wins on its own
  return { ...win, pos: place.pos, ...(place.posMod && { posMod: place.posMod }) };
}

const index = (list, key = 'id') => new Map((list || []).map((x) => [x[key], x]));

export function merge(a, b) {
  const tomb = index(a.tomb, 'key');
  for (const t of b.tomb || []) if (!(tomb.get(t.key)?.mod >= t.mod)) tomb.set(t.key, t);

  const out = {};
  for (const store of SYNCED) {
    const left = index(a[store]), right = index(b[store]);
    out[store] = [];
    for (const id of new Set([...left.keys(), ...right.keys()])) {
      const rec = mergeRecord(store, left.get(id), right.get(id));
      const dead = tomb.get(`${store}/${id}`);
      if (!dead || dead.mod < (rec.mod || 0)) out[store].push(rec);
    }
    out[store].sort((x, y) => (x.id < y.id ? -1 : 1));
  }
  const books = new Set(out.books.map((x) => x.id));
  out.cards = out.cards.filter((c) => books.has(c.bookId)); // added on one device, book deleted on another
  out.marks = out.marks.filter((m) => books.has(m.bookId));
  const marks = new Set(out.marks.map((x) => x.id));
  out.flash = out.flash.filter((c) => marks.has(c.id));
  for (const store of SYNCED) for (const { id } of out[store]) tomb.delete(`${store}/${id}`); // changed after it was deleted, so it lives on
  out.tomb = [...tomb.values()].sort((x, y) => (x.key < y.key ? -1 : 1));
  out.settings = newer(a.settings || {}, b.settings || {});
  return out;
}

/** The part of the settings record that travels. */
export function sharedSettings(s) {
  if (!s?.sharedMod) return {};
  return { ...Object.fromEntries(SHARED_SETTINGS.filter((k) => k in s).map((k) => [k, s[k]])), mod: s.sharedMod };
}
