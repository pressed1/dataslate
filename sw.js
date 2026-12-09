/* Offline support: cache the app shell; datasheets live in IndexedDB. */
const CACHE = 'dataslate-v25';
const MAPS = 'dataslate-maps';
const SHELL = ['./', './index.html', './battle.html', './calc.html', './builder.html', './builder.js', './keywords.js', './lists.js', './listparse.js', './qr.js', './notes.html', './notes.js', './datagen.js', './tracker.js', './calc.js', './engine.js', './data.js', './nav.css',
  './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== MAPS).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    // network first, always revalidating with GitHub (so updates show at once); cache fallback offline
    e.respondWith(fetch(req.url, {cache: 'no-cache', credentials: 'same-origin'}).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return r; })
      .catch(() => caches.match(req, {ignoreSearch: true}).then((r) => r || caches.match('./index.html'))));
  } else if (url.hostname === 'cdn.jsdelivr.net' && /\/maps\//.test(url.pathname)) {
    // deployment maps: keep a copy on the device so they work offline
    e.respondWith(caches.open(MAPS).then((c) => c.match(req).then((r) => r || fetch(req).then((res) => { if (res.ok) c.put(req, res.clone()); return res; }))));
  } else if (/fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) {
    e.respondWith(caches.match(req).then((r) => r || fetch(req).then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); return res; }).catch(() => new Response('', {status: 504}))));
  }
});
