// Service worker: precaches the complete app shell and serves it cache-first.
// It never touches IndexedDB, so updating caches cannot delete training data.
// Release checklist: bump VERSION (keep in sync with js/version.js) and update ASSETS
// when files are added or renamed.

const VERSION = '1.0.0';
const CACHE_PREFIX = 'bjjp-shell-';
const CACHE_NAME = `${CACHE_PREFIX}v${VERSION}`;

const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/backup.js',
  './js/charts.js',
  './js/db.js',
  './js/dom.js',
  './js/events.js',
  './js/hiit.js',
  './js/program-data.js',
  './js/program.js',
  './js/progress-calc.js',
  './js/progression.js',
  './js/seed.js',
  './js/sound.js',
  './js/store.js',
  './js/timer-engine.js',
  './js/util.js',
  './js/version.js',
  './js/workout.js',
  './js/views/program.js',
  './js/views/progress.js',
  './js/views/settings.js',
  './js/views/shared.js',
  './js/views/timer.js',
  './js/views/today.js',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  // Fetch fresh copies (bypass HTTP cache) so a new version never caches stale files.
  // No skipWaiting here: the page asks the user before activating an update.
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' })))),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (data.type === 'GET_STATUS' && event.ports[0]) {
    event.waitUntil((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cachedRequests = await cache.keys();
      event.ports[0].postMessage({ version: VERSION, cached: Math.min(cachedRequests.length, ASSETS.length), total: ASSETS.length });
    })());
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    // App shell: always answer navigations with the cached index.html.
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match('./index.html');
      if (cached) return cached;
      try {
        return await fetch(request);
      } catch {
        return new Response('<!DOCTYPE html><title>Offline</title><p>BJJ Performance is not cached yet. Open it once while online.</p>', {
          status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    try {
      return await fetch(request);
    } catch {
      return new Response('', { status: 504, statusText: 'Offline' });
    }
  })());
});
