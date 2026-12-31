const CACHE_NAME = 'vvip168-shell-v1';
const APP_SHELL = ['./', './index.html', './slot-lobby.html', './Q\u7248\u8d22\u795e\u5230.html', './pharaoh-vault-cover.webp', './sugar-rush-7x7.htm', './site.webmanifest', './pwa-icon.svg'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))))
  );
  self.clients.claim();
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  event.respondWith(fetch(event.request).catch(() => caches.match(event.request)));
});
