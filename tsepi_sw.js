// Lets Tsepi open without internet. Always asks the network first, so an
// update arrives at once, and falls back to the copy of the last visit.
// Only the app's own files: calls to the bank server never pass through here.
'use strict';
const CACHE = 'tsepi-app-1';
const SLOW = 8000;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name !== CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

const own = (url) => url.startsWith(self.registration.scope);

// One entry per file: addresses after "?" (such as the return from the bank,
// which carries a one-time code) are never stored.
const keyOf = (url) => {
  const u = new URL(url);
  return u.origin + u.pathname;
};

async function store(url, response) {
  if (!response.ok || response.type !== 'basic') return;
  const cache = await caches.open(CACHE);
  await cache.put(keyOf(url), response);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !own(request.url)) return;
  event.respondWith((async () => {
    const cached = await (await caches.open(CACHE)).match(keyOf(request.url));
    const network = fetch(request).then((response) => {
      event.waitUntil(store(request.url, response.clone()));
      return response;
    });
    if (!cached) return network;
    const slow = new Promise((resolve) => setTimeout(() => resolve(cached), SLOW));
    return Promise.race([network.catch(() => cached), slow]);
  })());
});

// The first visit loads the files before this worker exists: the page then
// sends their addresses, so that the next start already works offline.
self.addEventListener('message', (event) => {
  const urls = Array.isArray(event.data?.files) ? event.data.files : [];
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    for (const url of new Set(urls.filter(own).map(keyOf))) {
      if (await cache.match(url)) continue;
      try {
        await store(url, await fetch(url));
      } catch (_) {
        // Next time.
      }
    }
  })());
});
