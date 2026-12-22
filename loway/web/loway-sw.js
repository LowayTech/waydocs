// Waydocs service worker: the app shell (page, wasm, fonts, panel) is kept so the PWA opens
// at once and offline; Firebase (firebase.googleapis.com, gstatic, firestore) is never touched here.
// Bump VERSION on every build so a new one replaces the old copy.
const VERSION = "waydocs-15";
self.addEventListener("install", (event) => {
  event.waitUntil(Promise.all([
    self.skipWaiting(),
    rememberHome(),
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

// Safari can get an empty 421 before any script in the page runs.
async function retryFetch(request, options) {
  try {
    const response = await fetch(request, options);
    if (response.status !== 421) return response;
    console.warn("Waydocs HTTP 421, retrying");
  } catch (error) {
    if (request.signal?.aborted || !navigator.onLine) throw error;
    console.warn("Waydocs network interruption, retrying");
  }
  await new Promise(resolve => setTimeout(resolve, 650));
  return fetch(request, { cache: "no-store" });
}

// The editor's page (app.html, served at /app); / is the landing (index.html), left to the network.
const HOME = "/app";

// Only save the public shell for this exact build, never a library URL.
async function rememberHome(response) {
  try {
    response ??= await retryFetch(HOME, { cache: "no-store" });
    if (response.status !== 200 || response.redirected) return;
    const html = await response.clone().text();
    if (html.includes(`href="./quiet_md.js?v=${VERSION.slice("waydocs-".length)}"`)) {
      await (await caches.open(VERSION)).put(HOME, response);
    }
  } catch (error) { console.warn("Waydocs offline page unavailable", error); }
}

async function home(event, url) {
  try {
    const response = await retryFetch(event.request);
    if (response.status !== 421) {
      // Repair a missing shell after an interrupted install or a rolling deploy.
      if (url.pathname === HOME && !url.search && response.status === 200) {
        event.waitUntil(rememberHome(response.clone()));
      }
      return response;
    }
  } catch (error) { console.warn("Waydocs network unavailable", error); }
  try {
    const cached = await (await caches.open(VERSION)).match(HOME);
    if (cached?.status === 200) return cached;
  } catch (error) { console.warn("Waydocs cache unavailable", error); }
  return new Response(`<!doctype html><html lang="pt-BR"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Waydocs · Conexão indisponível</title>
    <style>body{color-scheme:light dark;background:Canvas;color:CanvasText;font:16px/1.5 system-ui;max-width:28rem;margin:20vh auto;padding:1.5rem}h1{font-size:1.5rem}a{display:block;margin:1rem 0}</style>
    <h1>Não foi possível abrir o Waydocs</h1>
    <p>Verifique sua conexão e tente novamente. No endereço alternativo, talvez seja necessário entrar de novo.</p>
    <a href="">Tentar novamente</a>
    <a href="https://waydocs-41m.pages.dev/app" rel="noreferrer">Abrir pelo Cloudflare Pages</a></html>`,
    { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

// A landing (/) vem da rede, com a mesma recuperação de 421 do editor. Sem rede, ou se o 421 continuar,
// segue para o editor guardado com os mesmos parâmetros (o navegador mantém o #).
async function landing(request, url) {
  try {
    const response = await retryFetch(request);
    if (response.status !== 421) return response;
  } catch (error) { console.warn("Waydocs network unavailable", error); }
  return Response.redirect(HOME + url.search);
}

async function asset(request) {
  let cache;
  try {
    cache = await caches.open(VERSION);
    const hit = await cache.match(request);
    if (hit && hit.ok && hit.status !== 204) return hit;
  } catch (error) { console.warn("Waydocs cache unavailable", error); }
  const response = await retryFetch(request);
  if (cache && response.status === 200) {
    cache.put(request, response.clone()).catch(error => console.warn("Waydocs cache write", error));
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin || request.headers.has("range")) return;
  if (request.mode === "navigate") {
    if (url.pathname === "/" || url.pathname === "/index.html") {
      event.respondWith(landing(request, url));
      return;
    }
    if (url.pathname !== HOME && url.pathname !== HOME + ".html") return;
    event.respondWith(home(event, url));
    return;
  }
  if (/\.(wasm|bin|ttf|qmdb)$/.test(url.pathname) || url.searchParams.has("v")) {
    event.respondWith(asset(request));
  }
});
