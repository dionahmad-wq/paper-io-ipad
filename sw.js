/** Offline-Unterstützung: erst Netz, dann Cache. So sieht man Änderungen sofort und kann trotzdem ohne Netz spielen. */
const CACHE = 'paper-io-ipad-5';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-512.png', 'vendor/peerjs.min.js',
  ...['styles.css', ...['flags', 'engine', 'ai', 'renderer', 'input', 'audio', 'storage', 'net', 'ui', 'main'].map((n) => n + '.js')].map((n) => 'src/' + n)];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('paper-io-ipad-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
