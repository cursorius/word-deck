// WordDeck service worker
// Caches the "app shell" (HTML, CSS, JS, icons) so the app opens offline.
//
// IMPORTANT: bump CACHE_VERSION on every release, or phones will keep
// showing the old version.

const CACHE_VERSION = 'worddeck-v11';

const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './css/styles.css',
  './js/app.js',
  './js/backup.js',
  './js/prefs.js',
  './js/settings.js',
  './js/db.js',
  './js/deck.js',
  './js/srs.js',
  './js/dictionary.js',
  './js/merriam.js',
  './js/lookup.js',
  './js/review.js',
  './js/sheet.js',
  './js/stats.js',
  './js/ui.js',
  './js/word.js',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

// Install: download and store the app shell.
// cache: 'reload' skips the browser's own HTTP cache, so a new version never
// gets filled with stale copies of the previous version's files.
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => cache.addAll(APP_SHELL.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

// Activate: delete caches from older versions.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE_VERSION).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

// Fetch: serve our own files from the cache first; let everything else
// (e.g. dictionary API calls) go straight to the network.
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(request).catch(() => {
        // Offline and not cached: fall back to the app page for navigations.
        if (request.mode === 'navigate') return caches.match('./index.html');
        return Response.error();
      });
    })
  );
});
