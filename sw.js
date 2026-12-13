const V = 'pfms-v11';
const BERKAS = ['./', 'index.html', 'style.css', 'core.js', 'pfms-sync.js', 'sinkron.js', 'struk.js', 'ai.js', 'app.js', 'manifest.json', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(V).then((c) => c.addAll(BERKAS)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
// Hanya berkas aplikasi statis dari origin sendiri; jawaban Apps Script tidak pernah di-cache.
self.addEventListener('fetch', (e) => { const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return; e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request))); });
