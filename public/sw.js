/* RakshaVaani service worker — offline app shell only.
   Privacy rules (do not weaken):
   - /api/* is network-only and NEVER cached: check payloads, verdicts and
     history must not be stored by the service worker.
   - Non-GET requests are network-only.
   - Only the static page shells/assets below are precached. A cached page
     is the empty shell for that route — results live in sessionStorage,
     never in this cache, and share-target query strings are never cached. */
'use strict';
const VERSION = '4.1.2';
const CACHE = `rakshavaani-shell-v${VERSION}`;
const PAGES = [
  '/', '/dashboard', '/check', '/result', '/history', '/family',
  '/help', '/settings', '/install', '/about', '/privacy', '/terms',
  '/contact', '/profile', '/notifications', '/offline',
];
const SHELL = [
  ...PAGES,
  '/manifest.webmanifest', '/icon.svg',
  '/assets/app.css', '/assets/app.js', '/assets/install-logic.js',
  '/assets/check.js', '/assets/result.js',
  '/assets/dashboard.js', '/assets/history.js', '/assets/family.js',
  '/assets/help.js', '/assets/settings.js', '/assets/offline.js',
  '/assets/profile.js', '/assets/notifications.js', '/assets/contact.js',
  '/icons/icon-192.png', '/icons/icon-512.png',
  '/icons/icon-maskable-512.png', '/icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      // cache:'reload' bypasses the HTTP cache: a new shell version must
      // never precache stale assets an older deploy left in HTTP cache.
      .then((cache) => cache.addAll(
        SHELL.map((url) => new Request(url, { cache: 'reload' }))))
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

  // Navigations: network-first so updates land fast. Only known page shells
  // are refreshed in cache, keyed by pathname alone (a share-target query
  // string carrying message text is never used as a cache key or stored).
  // Offline falls back to that route's cached shell, then /offline.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok && PAGES.includes(url.pathname)) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(url.pathname, copy));
          }
          return res;
        })
        .catch(async () => (await caches.match(url.pathname))
          || caches.match('/offline')),
    );
    return;
  }

  // Static shell assets: cache-first, refreshed in the background.
  if (SHELL.includes(url.pathname)) {
    event.respondWith(
      caches.match(url.pathname).then((cached) => {
        const refresh = fetch(request, { cache: 'no-cache' }).then((res) => {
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
