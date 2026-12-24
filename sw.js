const CACHE = 'dotc-2026-v6';
const ASSETS = ['/', '/index.html', '/manifest.json', '/src/style.css', '/src/main.js', '/src/audio.js', '/src/state.js', '/src/stage.js', '/src/cine.js', '/src/figures.js', '/src/map.js', '/src/joust.js', '/src/sword.js', '/src/siege.js', '/src/battle.js', '/src/data/amiga.js'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request).then(res => {
      if (res && res.status === 200 && res.type === 'basic') {
        const cp = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, cp));
      }
      return res;
    }).catch(() => caches.match(e.request).then(r => r || caches.match('/index.html')))
  );
});
