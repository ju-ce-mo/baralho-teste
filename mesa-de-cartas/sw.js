/* Guarda o app no celular para abrir e jogar sem internet */
const V = 'mesa-v2e-1';
const FILES = ['./', 'index.html', 'core.js', 'app.js', 'games/truco.js', 'games/fodinha.js', 'games/presidente.js', 'games/piramide.js', 'games/sueca.js', 'games/papelitos.js', 'games/livre.js', 'vendor/peerjs.min.js', 'vendor/qrcode.js', 'vendor/jsqr.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // rede primeiro (pega atualizações), cache se estiver sem internet
  e.respondWith(fetch(e.request).then(r => { const cp = r.clone(); caches.open(V).then(c => c.put(e.request, cp)); return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
});
