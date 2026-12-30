// Network first, cache as fallback: updates arrive at once, and the app still opens offline.
const CACHE = 'page-repeat-v12';
const SHELL = ['./', 'style.css', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png',
  'js/app.js', 'js/db.js', 'js/scheduler.js', 'js/importers.js', 'js/paginate.js', 'js/merge.js', 'js/sync.js', 'js/ui.js', 'js/marks.js', 'js/highlights.js', 'js/flashcards.js', 'js/flashview.js', 'js/context.js', 'js/hindi.js', 'js/pdftext.js', 'js/ocr.js', 'js/scan.js', 'js/export.js', 'js/pdfmarks.js', 'js/bookepub.js', 'js/bookdocx.js', 'js/bookhtml.js', 'js/booktxt.js', 'js/place.js', 'js/epubfile.js', 'js/pages.js', 'js/card.js',
  'vendor/purify.min.js', 'vendor/jszip.min.js', 'vendor/pdf-lib.min.js', 'vendor/mammoth.browser.min.js', 'vendor/legacy-font-converter.js',
  'vendor/pdfjs/pdf.min.mjs', 'vendor/pdfjs/pdf.worker.min.mjs'];

self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('page-repeat-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(e.request, { cache: 'no-cache' }); // never mix files of two versions from the browser cache
      if (res.status === 200) await cache.put(e.request, res.clone());
      return res;
    } catch (err) {
      const hit = await cache.match(e.request, { ignoreSearch: true });
      if (hit) return hit;
      throw err;
    }
  })());
});
