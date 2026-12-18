/* Guarda o app no celular para abrir e jogar sem internet.
   Abre SEMPRE pelo que está guardado (não espera a rede). Atualiza em segundo plano,
   e só aceita resposta "de verdade" do site: ignora página de login de Wi-Fi (navio, hotel, aeroporto). */
const V = 'mesa-v2f-1';
const FILES = ['./', 'index.html', 'core.js', 'app.js', 'games/truco.js', 'games/fodinha.js', 'games/presidente.js', 'games/piramide.js', 'games/sueca.js', 'games/papelitos.js', 'games/livre.js', 'vendor/peerjs.min.js', 'vendor/qrcode.js', 'vendor/jsqr.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

const good = r => r && r.ok && r.type === 'basic' && !r.redirected;

// confere se é mesmo o arquivo do app (e não uma página de login do Wi-Fi)
async function legit(r, key) {
  if (!good(r)) return false;
  const ct = r.headers.get('content-type') || '';
  const path = typeof key === 'string' ? key : new URL(key.url).pathname;
  if (path.endsWith('.js')) return /javascript/.test(ct);
  if (path.endsWith('.png')) return /image/.test(ct);
  if (path === 'index.html' || path.endsWith('/') || path.endsWith('.html')) return (await r.clone().text()).includes('id="bOff"');
  return true;
}
function refresh(req, key) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 8000);
  return fetch(req, { signal: ctl.signal }).then(async r => {
    clearTimeout(t);
    if (await legit(r, key)) { const c = await caches.open(V); await c.put(key, r.clone()); r.__ok = true; }
    return r;
  });
}

self.addEventListener('fetch', e => {
  const req = e.request, u = new URL(req.url);
  if (req.method !== 'GET' || u.origin !== location.origin) return;
  const nav = req.mode === 'navigate';
  const key = nav ? 'index.html' : req;
  e.respondWith(caches.open(V).then(c => c.match(key, { ignoreSearch: true })).then(hit => {
    if (hit) { e.waitUntil(refresh(req, key).catch(() => {})); return hit; }
    // não está guardado: tenta a rede; se vier página estranha ou falhar, cai no app guardado
    return refresh(req, key).then(r => r.__ok ? r : caches.match('index.html').then(i => i || r))
      .catch(() => caches.match('index.html'));
  }));
});
