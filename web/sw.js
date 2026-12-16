// Network-only Service Worker: no app, API, or dynamic response is cached.
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  event.respondWith(fetch(event.request));
});
