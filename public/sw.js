// Service worker. __VERSION__ is replaced by the server with a hash of the app files,
// so every deploy that changes a file gives the phone a new worker and a fresh cache.
const VERSION = '__VERSION__';
const CACHE = 'mh-shell-' + VERSION;
const SHELL = ['/', '/index.html', '/app.js', '/style.css', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== 'mh-data').map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request; const url = new URL(req.url);
  if (url.origin !== location.origin || req.method !== 'GET') return;
  if (url.pathname.startsWith('/api/')) {
    // data: network first, last good answer when offline (read only). Never cache login state endpoints.
    if (url.pathname === '/api/status' || url.pathname === '/api/export') return; // never cache login state or the backup file
    e.respondWith(fetch(req).then((r) => { if (r.ok) { const c = r.clone(); caches.open('mh-data').then((d) => d.put(req, c)); } return r; })
      .catch(() => caches.open('mh-data').then((d) => d.match(req)).then((m) => m || new Response(JSON.stringify({ error: 'مفيش نت' }), { status: 503, headers: { 'Content-Type': 'application/json' } }))));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then((m) => m || fetch(req).catch(() => caches.match('/index.html'))));
});
