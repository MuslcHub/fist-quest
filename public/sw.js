// Service worker: приложение открывается и без сети (оболочка), игра по WebSocket работает как обычно.
const V = "fq-v2";
const SHELL = ["/", "/index.html", "/style.css", "/common.js", "/art.js", "/ui.js", "/game.js", "/manifest.json", "/icon-192.png", "/icon-512.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.startsWith("/api") || u.pathname === "/ws") return;
  // сначала сеть (чтобы получать обновления), при отсутствии сети — кэш
  e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const c = r.clone(); caches.open(V).then((ch) => ch.put(e.request, c)); } return r; }).catch(() => caches.match(e.request).then((r) => r || caches.match("/"))));
});
