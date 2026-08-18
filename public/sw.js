// CrediConfianza Service Worker
// Estrategia:
//  - NetworkFirst para navegaciones HTML (timeout 3s) → cae a cache si offline
//  - CacheFirst para estáticos (assets, iconos, manifest)
//  - Nunca cachea POST/PUT/DELETE ni endpoints de Supabase
//  - Las mutaciones offline se manejan en el hilo principal (IndexedDB queue)

const VERSION = "v1.0.0";
const HTML_CACHE = `cc-html-${VERSION}`;
const ASSET_CACHE = `cc-assets-${VERSION}`;

const STATIC_ASSETS = [
  "/",
  "/manifest.json",
  "/favicon.png",
  "/icon-192.png",
  "/icon-512.png",
  "/logo-crediconfianza.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(ASSET_CACHE).then((c) => c.addAll(STATIC_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k !== HTML_CACHE && k !== ASSET_CACHE)
          .map((k) => caches.delete(k))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});

function isSupabaseRequest(url) {
  return url.hostname.endsWith(".supabase.co");
}

async function networkFirstHTML(request) {
  const cache = await caches.open(HTML_CACHE);
  try {
    const fresh = await Promise.race([
      fetch(request),
      new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 3000)),
    ]);
    if (fresh && fresh.ok) cache.put(request, fresh.clone());
    return fresh;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    const fallback = await cache.match("/");
    if (fallback) return fallback;
    return new Response("Offline", { status: 503, statusText: "Offline" });
  }
}

async function cacheFirstAsset(request) {
  const cache = await caches.open(ASSET_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  try {
    const fresh = await fetch(request);
    if (fresh && fresh.ok) cache.put(request, fresh.clone());
    return fresh;
  } catch {
    return new Response("", { status: 504 });
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return; // mutaciones no se cachean
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // ignora externos (Supabase)
  if (isSupabaseRequest(url)) return;

  // Navegaciones HTML
  if (request.mode === "navigate" || (request.headers.get("accept") || "").includes("text/html")) {
    event.respondWith(networkFirstHTML(request));
    return;
  }

  // Assets estáticos (js/css/img/font)
  const dest = request.destination;
  if (["style", "script", "image", "font", "manifest"].includes(dest)) {
    event.respondWith(cacheFirstAsset(request));
  }
});
