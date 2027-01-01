// Opens Tsepi at once from the copy kept on the device, also without internet.
// A new version is downloaded in the background while the app is used and
// opens the next time. Only the app's own files: calls to the bank server
// never pass through here.
//
// tsepi_files.json (made by scripts/web-files.mjs after the build) lists every
// file with its SHA-256. A version is used only when all its files arrived and
// match, so files of two versions never run together.
'use strict';
const FILES = 'tsepi-files-'; // + version: the files of one version
const META = 'tsepi-meta'; // which version is in use, and which is ready
const LIST = 'tsepi_files.json';

const scope = self.registration.scope;
const own = (url) => url.startsWith(scope);

// One entry per file: addresses after "?" (such as the return from the bank,
// which carries a one-time code) are never stored.
const keyOf = (url) => {
  const u = new URL(url);
  return u.origin + u.pathname;
};
const pathOf = (key) => key.slice(scope.length) || 'index.html';

async function getMeta(name) {
  const found = await (await caches.open(META)).match(scope + name);
  return found ? found.text() : null;
}
async function setMeta(name, value) {
  await (await caches.open(META)).put(scope + name, new Response(value));
}

/** The published list, or null without internet. Missing on the server: {}. */
async function published() {
  try {
    const answer = await fetch(scope + LIST, { cache: 'no-store' });
    if (answer.ok) return await answer.json();
    return answer.status === 404 ? {} : null;
  } catch (_) {
    return null;
  }
}

async function sha256(buffer) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer));
  return Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Puts [keys] of the published version in its own cache. True when all of
 * them are there and correct. Files that did not change are copied. */
async function collect(list, keys, from) {
  const cache = await caches.open(FILES + list.version);
  for (const key of keys) {
    const hash = list.files[pathOf(key)];
    if (!hash) continue; // not a file of this version any more
    if (await cache.match(key)) continue;
    const old = from && (await from.match(key));
    let good = null;
    if (old && (await sha256(await old.clone().arrayBuffer())) === hash) {
      good = old;
    } else {
      const answer = await fetch(key, { cache: 'no-cache' });
      if (!answer.ok || answer.type !== 'basic') return false;
      if ((await sha256(await answer.clone().arrayBuffer())) !== hash) return false;
      good = answer;
    }
    await cache.put(key, good);
  }
  return true;
}

let working = Promise.resolve();
/** One at a time; an error only means "try again next time". */
const queue = (job) => (working = working.then(job).catch(() => {}));

async function update() {
  const current = await getMeta('current');
  if (!current) return;
  const list = await published();
  if (!list) return;
  if (!list.version) {
    // Published without a list: never stay on an old copy for ever.
    await caches.delete(META);
    return;
  }
  if (list.version === current || list.version === (await getMeta('next'))) return;
  const from = await caches.open(FILES + current);
  const keys = (await from.keys()).map((r) => r.url);
  if (await collect(list, keys, from)) await setMeta('next', list.version);
}

/** The first visit loads the files before this worker exists: the page then
 * sends their addresses, so that the next start already uses the copy. */
async function remember(urls) {
  const current = await getMeta('current');
  const list = await published();
  if (!list || !list.version || (current && current !== list.version)) return;
  const keys = [...new Set([scope, ...urls.filter(own).map(keyOf)])];
  if (await collect(list, keys, null)) await setMeta('current', list.version);
}

/** A version that is ready takes over when the app is opened. */
async function open() {
  const next = await getMeta('next');
  if (next) {
    await setMeta('current', next);
    await (await caches.open(META)).delete(scope + 'next');
  }
  const current = next || (await getMeta('current'));
  const keep = current ? FILES + current : null;
  if (next) {
    for (const name of await caches.keys()) {
      if (name.startsWith(FILES) && name !== keep) await caches.delete(name);
    }
  }
}

/** Only once a version is in use; before that the page sends the list. */
function keepLater(url) {
  queue(async () => {
    if (await getMeta('current')) await remember([url]);
  });
}

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // The copy of the earlier worker, which mixed files of any version.
    await caches.delete('tsepi-app-1');
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !own(request.url)) return;
  if (pathOf(keyOf(request.url)) === LIST) return;
  const start = request.mode === 'navigate';
  event.respondWith((async () => {
    try {
      if (start) await open();
      const current = await getMeta('current');
      if (current) {
        const cache = await caches.open(FILES + current);
        const cached = await cache.match(keyOf(request.url));
        if (cached) return cached;
      }
    } catch (_) {
      // Storage does not answer: use the network.
    }
    // The browser may keep an old first page for minutes; ask the server.
    const answer = await (start ? fetch(request, { cache: 'no-cache' }) : fetch(request));
    // Loaded later than the start (a font, a picture): keep it too.
    if (!start && answer.ok) keepLater(request.url);
    return answer;
  })());
  if (start) event.waitUntil(queue(update));
});

self.addEventListener('message', (event) => {
  // A page of the version before this worker sends no number: it did not load
  // the files (WebAssembly) that the new version needs to start.
  if (event.data?.format !== 2) return;
  const urls = Array.isArray(event.data.files) ? event.data.files : [];
  event.waitUntil(queue(() => remember(urls)));
});
