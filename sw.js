/**
 * Offline-Unterstützung: erst Netz, dann Cache.
 *
 * GitHub Pages erlaubt Safari, Dateien 10 Minuten ungeprüft wiederzuverwenden. Nach einem Update lägen dann
 * alte und neue Module gemischt vor. Deshalb wird hier immer beim Server nachgefragt (`no-cache` = 304, wenn
 * unverändert). Eine neue Version braucht eine neue Nummer in CACHE und VERSION (src/storage.js); offene
 * Fenster laden sich nach der Installation einmal neu.
 */
const CACHE = 'paper-io-ipad-17';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-512.png', 'vendor/peerjs.min.js',
  ...['styles.css', ...['flags', 'engine', 'ai', 'renderer', 'input', 'audio', 'platform', 'storage', 'admin', 'account', 'shop', 'ads', 'net', 'ui', 'main'].map((n) => n + '.js')].map((n) => 'src/' + n)];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  const old = (await caches.keys()).filter((k) => k.startsWith('paper-io-ipad-') && k !== CACHE);
  await Promise.all(old.map((k) => caches.delete(k)));
  await self.clients.claim();
  if (!old.length) return; // Erstinstallation: nichts zu aktualisieren
  for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(c.url).catch(() => {});
})()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(fetch(e.request.url, { cache: 'no-cache' }).then((r) => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy))); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
