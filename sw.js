const CACHE_NAME = 'vvip168-shell-v21';
const APP_SHELL = ['./', './index.html', './macau-lottery.html', './slot-lobby.html', './assets/images/lobby-slide-1.jpg', './assets/images/lobby-slide-2.jpg', './assets/images/lobby-slide-3.jpg', './assets/images/lobby-slide-4.jpg', './assets/images/lobby-slide-5.jpg', './%E6%B5%B7%E7%9B%97%E4%BC%81%E9%B9%85%E8%80%81%E8%99%8E%E6%9C%BA.html', './pirate-penguin-cover.webp', './%E9%87%91%E9%92%B1%E7%BE%8A%E8%80%81%E8%99%8E%E6%9C%BA.html', './money-sheep-cover.webp', './%E6%B0%B4%E6%9E%9C%E4%B8%9B%E6%9E%97.html', './fruit-jungle-cover.webp', './Q\u7248\u8d22\u795e\u5230.html', './%E8%A5%BF%E9%83%A8%E7%89%9B%E4%BB%94.html', './%E5%86%B0%E5%A4%A9%E9%9B%AA%E5%9C%B0%E8%80%81%E8%99%8E%E6%9C%BA.html', './ice-world-cover.webp', './western-cowboy-cover.webp', './pharaoh-vault-cover.webp', './sugar-rush-7x7.htm', './site.webmanifest', './pwa-icon.svg'];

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
