/* DouBudget service worker v1.3.0 — réseau d'abord pour le code de l'app,
   cache en secours hors-ligne. Évite de rester bloqué sur une ancienne
   version (badge périmé) tout en gardant l'ouverture hors-ligne.
   Les données locales (localStorage) ne sont jamais touchées ici. */
const CACHE = 'doubudget-v1.3.0';
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'rates.js',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if(e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if(url.origin !== self.location.origin) return; // taux/API : réseau direct, géré par l'app
  if(url.pathname.endsWith('version.json')) return; // toujours frais
  e.respondWith(
    fetch(e.request).then(res => {
      if(res.ok){
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
      }
      return res;
    }).catch(() => caches.match(e.request, {ignoreSearch: true})
      .then(hit => hit || caches.match('index.html')))
  );
});
