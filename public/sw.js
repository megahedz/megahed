// Service worker. __VERSION__ is replaced by the server with a hash of the app files,
// so every deploy that changes a file gives the phone a new worker and a fresh cache.
const VERSION = '__VERSION__';
const CACHE = 'mh-shell-' + VERSION;
const SHELL = ['/', '/index.html', '/app.js', '/icons.js', '/style.css', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/badge-96.png', '/icon.svg', '/apple-touch-icon.png',
  '/js/core.js', '/js/router.js', '/js/auth.js', '/js/push.js',
  '/js/screens/today.js', '/js/screens/media.js', '/js/screens/appointments.js', '/js/screens/wants.js', '/js/screens/money.js',
  '/js/screens/news.js', '/js/screens/prayer.js', '/js/screens/server.js', '/js/screens/control.js', '/js/screens/chat.js', '/js/screens/adhkar.js', '/js/screens/account.js',
  '/js/screens/bills.js', '/js/screens/docs.js', '/js/screens/rotations.js', '/js/screens/car.js', '/js/screens/meals.js', '/js/screens/recipes.js', '/js/screens/reports.js'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  // نسخة جديدة = مفيش حاجة من القديمة تفضل: الـshell القديم **وكاش البيانات** (mh-data) بيتشالوا
  // كلهم. قبل كده mh-data كانت بتفضل، فالصفحة الجديدة كانت تقرا ردود قديمة (زي كارت الدهب
  // اللي فضل «مش متاح» بعد ما الداتا رجعت). الردود دي شبكة-أول أصلاً، فبترجع تتعبى في أول طلب.
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request; const url = new URL(req.url);
  if (url.origin !== location.origin || req.method !== 'GET') return;
  // binary bodies (media, downloaded papers) and range requests go straight to the network: caching
  // them would fill the phone with videos, and a partial (206) answer cannot be cached at all
  if (req.headers.get('range') || url.pathname.startsWith('/api/media/file/') || url.pathname.startsWith('/api/files/')) return;
  if (url.pathname.startsWith('/api/')) {
    // بيانات الحساب (فلوس، شات، احتياجات، أجهزة) مابتتخزّنش خالص: كانت بتفضل في الكاش بعد الخروج
    // وبعد انتهاء الجلسة، فأي حد يفتح البرنامج من غير نت كان ممكن يشوف شاشة اللي قبله.
    // اللي بيتخزّن هو الحاجات اللي مش خاصة بحد وبس: المواقيت والشريط والأخبار والأذكار.
    const PUBLIC_API = new Set(['/api/prayer', '/api/live', '/api/news', '/api/adhkar']);
    if (!PUBLIC_API.has(url.pathname)) return;    e.respondWith(fetch(req).then((r) => { if (r.ok) { const c = r.clone(); caches.open('mh-data').then((d) => d.put(req, c)); } return r; })
      .catch(() => caches.open('mh-data').then((d) => d.match(req)).then((m) => m || new Response(JSON.stringify({ error: 'مفيش نت' }), { status: 503, headers: { 'Content-Type': 'application/json' } }))));
    return;
  }
  // The page itself and the app's own script and stylesheet ask the network first: a git pull on the
  // server has to show on the next launch, not whenever the worker happens to update. Everything
  // else (icons, the manifest) stays cache first, and the offline fallback is unchanged.
  const FRESH = new Set(['/', '/index.html', '/app.js', '/icons.js', '/style.css']);
  // الموديولات بتتسأل من الشبكة زي app.js بالظبط، وإلا تعديل في موديول بيستنى دورة الكاش
  if (req.mode === 'navigate' || FRESH.has(url.pathname) || url.pathname.startsWith('/js/')) {
    e.respondWith(fetch(req)
      .then((r) => { if (r && r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return r; })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((m) => m || caches.match('/index.html'))));
    return;
  }
  e.respondWith(caches.match(req).then((m) => m || fetch(req).catch(() => caches.match('/index.html'))));
});

// reminders arrive here even when the app is closed
self.addEventListener('push', (e) => {
  let d = { title: "Megahed's Home", body: 'تذكير', url: '/' };
  try { d = Object.assign(d, e.data.json()); } catch (err) { /* keep the default text */ }
  e.waitUntil(self.registration.showNotification(d.title, {
    // Android draws the small icon from badge's alpha only, so a colour icon there turns into a white square.
    // badge-96.png is the roof on transparent; icon stays the full app icon for the large picture.
    body: d.body, icon: '/icon-192.png', badge: '/badge-96.png', dir: 'rtl', lang: 'ar',
    tag: d.tag || d.url || 'mh', data: { url: d.url || '/' },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil((async () => {
    const list = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    const mine = list.find((c) => { try { return new URL(c.url).origin === self.location.origin; } catch (err) { return false; } });
    if (!mine) { await clients.openWindow(url); return; }   // app closed: open straight on that screen
    // app already open: move it to the screen the notification is about, then bring it forward
    try { mine.postMessage({ type: 'route', url }); } catch (err) { /* older worker in that tab */ }
    try { await mine.navigate(url); } catch (err) { /* not controlled by this worker; the message did it */ }
    try { await mine.focus(); } catch (err) { /* nothing else to do */ }
  })());
});
