// Service worker : l'application s'ouvre même sans réseau (les fonds de carte, eux, demandent une connexion).
const CACHE = 'vtt-gps-v60';
const SHELL = ['./', 'index.html', 'app.css', 'manifest.webmanifest',
  'js/app.js', 'js/geo.js', 'js/gpx.js', 'js/db.js', 'js/sync.js', 'js/network.js', 'js/regions.js', 'js/segments.js', 'js/spurs.js', 'js/edit.js', 'js/zone.js', 'js/live.js', 'js/note.js', 'js/slope.js', 'js/arrows.js', 'js/prefs.js', 'js/dfci.js', 'js/trainer.js', 'js/run.js', 'js/fit.js', 'js/help.js', 'js/news.js', 'js/asks.js', 'js/charte.js', 'js/ready.js', 'data/regions.json', 'data/massifs-13.json', 'profiles/mtb.brf', 'profiles/gravel.brf', 'profiles/hiking-mountain.brf',
  'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css',
  'icons/icon-192.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Réseau d'abord (pour toujours avoir la dernière version), cache en secours hors ligne.
// Réseau trop faible, comme en forêt : si la page n'arrive pas en 4 s, tout le lancement se fait depuis le cache.
const WAIT = 4000; let weakUntil = 0;
const cached = req => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('index.html'));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.includes('/kit/')) return;      // guide d'installation : page à part, jamais remplacée par l'application
  if (Date.now() < weakUntil) return e.respondWith(cached(e.request));
  const net =
    // « no-cache » : toujours revalider auprès du serveur, pour qu'une mise à jour apparaisse dès le premier rechargement.
    fetch(e.request, { cache: 'no-cache' }).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => cached(e.request));
  if (e.request.mode !== 'navigate') return e.respondWith(net);
  const slow = new Promise(res => setTimeout(res, WAIT)).then(() => caches.match('index.html')).then(r => { if (!r) return net; weakUntil = Date.now() + 30000; return r; });
  let done = false; net.then(() => { done = true; });
  e.respondWith(Promise.race([net, slow.then(r => { if (done) weakUntil = 0; return r; })]));
});
