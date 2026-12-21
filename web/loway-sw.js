// Waydocs service worker: the app shell (page, wasm, fonts, panel) is kept so the PWA opens
// at once and offline; Firebase (firebase.googleapis.com, gstatic, firestore) is never touched here.
// Bump VERSION on every build so a new one replaces the old copy.
const VERSION = "waydocs-14";
self.addEventListener("install", (e) => { self.skipWaiting(); });
self.addEventListener("activate", (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  // pages: network first (a new build shows at once), the kept copy offline; the rest: kept first
  const page = e.request.mode === "navigate";
  e.respondWith((async () => {
    const c = await caches.open(VERSION);
    if (page) {
      try { const r = await fetch(e.request); if (r.ok) c.put(e.request, r.clone()); return r; }
      catch { return (await c.match(e.request, { ignoreSearch: true })) || Response.error(); }
    }
    const hit = await c.match(e.request);
    // big immutable files (wasm, bundles) are never refetched until VERSION changes
    const heavy = /\.(wasm|bin|ttf|qmdb)$/.test(u.pathname);
    if (hit) { if (!heavy) fetch(e.request).then((r) => r.ok && c.put(e.request, r)).catch(() => {}); return hit; }
    const r = await fetch(e.request); if (r.ok) c.put(e.request, r.clone()); return r;
  })());
});





