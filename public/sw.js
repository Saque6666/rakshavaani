/* RakshaVaani service worker — offline app shell only.
   Privacy rules (do not weaken):
   - /api/* is network-only and NEVER cached: check payloads, verdicts and
     history must not be stored by the service worker.
   - Non-GET requests are network-only.
   - Only the static shell below is precached. */
'use strict';
const VERSION = '2.0.0';
const CACHE = `rakshavaani-shell-v${VERSION}`;
const SHELL = [
  '/', '/index.html', '/offline.html', '/manifest.webmanifest', '/icon.svg',
  '/icons/icon-192.png', '/icons/icon-512.png',
  '/icons/icon-maskable-512.png', '/icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k.startsWith('rakshavaani-') && k !== CACHE)
          .map((k) => caches.delete(k)),
      ))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Network-only: API (sensitive check payloads/history), writes, cross-origin.
  if (request.method !== 'GET' || url.origin !== self.location.origin
      || url.pathname.startsWith('/api/')) {
    event.respondWith(fetch(request));
    return;
  }

  // Navigations: network-first so updates land fast; offline falls back to
  // the cached shell, then the offline guidance page.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put('/index.html', copy));
          return res;
        })
        .catch(async () => (await caches.match('/index.html'))
          || caches.match('/offline.html')),
    );
    return;
  }

  // Static shell assets: cache-first, refreshed in the background.
  if (SHELL.includes(url.pathname)) {
    event.respondWith(
      caches.match(url.pathname).then((cached) => {
        const refresh = fetch(request).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(url.pathname, copy));
          }
          return res;
        }).catch(() => cached);
        return cached || refresh;
      }),
    );
    return;
  }

  // Anything else same-origin: network, no caching.
  event.respondWith(fetch(request));
});
