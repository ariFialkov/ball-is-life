/* Ball is Life service worker: app-shell precache + runtime caching so the PWA works offline. */
const VERSION = 'bil-v7';
const SHELL = ['./', './index.html', './manifest.json', './icons/icon-192.png', './icons/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(SHELL).catch(() => undefined))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Navigation requests: network first, fall back to the cached shell.
  // Only the game page itself is stored as the app shell; other pages (the asset catalog) cache as themselves.
  if (req.mode === 'navigate') {
    const scope = new URL(self.registration.scope);
    const isShell = url.pathname === scope.pathname || url.pathname === scope.pathname + 'index.html';
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(isShell ? './index.html' : req, copy));
          return res;
        })
        .catch(() => caches.match(isShell ? './index.html' : req).then((r) => r || caches.match('./index.html'))),
    );
    return;
  }
  // Video is fetched in byte ranges, which the cache cannot answer: leave it to the network.
  if (req.headers.has('range') || url.pathname.endsWith('.mp4')) return;
  // Same-origin assets and fonts: stale-while-revalidate.
  const cacheable = url.origin === location.origin || url.hostname.endsWith('gstatic.com') || url.hostname.endsWith('googleapis.com');
  if (!cacheable) return;
  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res && res.status === 200 && (res.type === 'basic' || res.type === 'cors')) {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    }),
  );
});
