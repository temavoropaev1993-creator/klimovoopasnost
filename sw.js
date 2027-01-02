/* App-shell cache for the Klimovo danger map. Same-origin only: Yandex Maps and Metrika are never intercepted. */
const CACHE_VERSION = 'klimovo-shell-v34';
const SHELL = [
  './',
  './index.html',
  './config.js',
  './parser.js',
  './push.js',
  './data/klimovo-places.json',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-192-maskable.png',
  './icons/icon-512-maskable.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_VERSION).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

function isAppShellRequest(request) {
  if (request.method !== 'GET') return false;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return false;
  return true;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (!isAppShellRequest(request)) return;

  event.respondWith((async () => {
    try {
      const fresh = await fetch(request);
      if (fresh && fresh.ok) {
        const cache = await caches.open(CACHE_VERSION);
        cache.put(request, fresh.clone());
      }
      return fresh;
    } catch (err) {
      const cached = await caches.match(request);
      if (cached) return cached;
      if (request.mode === 'navigate') {
        const fallback = (await caches.match('./index.html')) || (await caches.match('./'));
        if (fallback) return fallback;
      }
      throw err;
    }
  })());
});

function parsePushPayload(event) {
  const fallback = {
    title: 'Карта опасности — Климово',
    body: 'Новое сообщение Центра ЕДДС',
    tag: 'klimovo-fpv',
    postId: ''
  };
  if (!event || !event.data) return fallback;
  try {
    const data = event.data.json();
    if (data && typeof data === 'object') {
      return {
        title: data.title || fallback.title,
        body: data.body || fallback.body,
        tag: data.tag || fallback.tag,
        postId: data.postId ? String(data.postId) : '',
        url: data.url || ''
      };
    }
  } catch (err) {}
  try {
    const text = event.data.text();
    if (text) fallback.body = text;
  } catch (err) {}
  return fallback;
}

self.addEventListener('push', (event) => {
  const payload = parsePushPayload(event);
  const target = './?post=' + encodeURIComponent(payload.postId || '');
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      tag: payload.tag || 'klimovo-fpv',
      renotify: true,
      vibrate: [200, 100, 200, 100, 200],
      icon: './icons/icon-192.png',
      badge: './icons/icon-192.png',
      data: {
        postId: payload.postId,
        url: target
      }
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const postId = data.postId ? String(data.postId) : '';
  const target = data.url || ('./?post=' + encodeURIComponent(postId));
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (let i = 0; i < all.length; i += 1) {
      const client = all[i];
      if (client && 'focus' in client) {
        await client.focus();
        client.postMessage({ type: 'klimovo-open-post', postId: postId });
        return;
      }
    }
    if (self.clients.openWindow) await self.clients.openWindow(target);
  })());
});
