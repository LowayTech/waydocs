// Waydocs service worker: the app shell (page, wasm, fonts, panel) is kept so the PWA opens
// at once and offline; Firebase (firebase.googleapis.com, gstatic, firestore) is never touched here.
// Bump VERSION on every build so a new one replaces the old copy.
const VERSION = "waydocs-14";
self.addEventListener("install", (event) => {
  event.waitUntil(Promise.all([
    self.skipWaiting(),
    caches.open(VERSION).then(cache => cache.add("/")).catch(() => {}),
  ]));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    await self.clients.claim();
    try {
      const keys = await caches.keys();
      await Promise.all(keys.filter(k => k.startsWith("waydocs-") && k !== VERSION).map(k => caches.delete(k)));
    } catch (error) { console.warn("Waydocs cache cleanup", error); }
  })());
});

async function asset(request) {
  let cache;
  try {
    cache = await caches.open(VERSION);
    const hit = await cache.match(request);
    if (hit && hit.ok && hit.status !== 204) return hit;
  } catch (error) { console.warn("Waydocs cache unavailable", error); }
  const response = await fetch(request);
  if (cache && response.status === 200) {
    cache.put(request, response.clone()).catch(error => console.warn("Waydocs cache write", error));
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin || request.headers.has("range")) return;
  // Let Safari load HTML directly. A failed CacheStorage operation must never block navigation.
  if (request.mode === "navigate") {
    if (url.pathname !== "/" && url.pathname !== "/index.html") return;
    if (self.navigator.onLine === false) {
      event.respondWith(asset(new Request(new URL("/", location.origin))));
    }
    return;
  }
  if (/\.(wasm|bin|ttf|qmdb)$/.test(url.pathname) || url.searchParams.has("v")) {
    event.respondWith(asset(request));
  }
});
