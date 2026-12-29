// Menyimpan file aplikasi supaya bisa dibuka offline. Lagu ada di IndexedDB, bukan di sini.
const CACHE = 'musik-app';
const SHELL = ['./', 'style.css', 'app.js', 'db.js', 'import.js', 'online.js', 'player.js', 'manifest.webmanifest',
  'vendor/music-metadata.js', 'icons/192.png', 'icons/512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

// Internet dulu supaya selalu versi terbaru, cache kalau offline.
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(e.request);
      if (res.ok) e.waitUntil(cache.put(e.request, res.clone()));
      return res;
    } catch (err) {
      const hit = await cache.match(e.request, { ignoreSearch: true });
      if (hit) return hit;
      throw err;
    }
  })());
});
