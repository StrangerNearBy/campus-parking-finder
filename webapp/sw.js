// Offline copy. Network first, so parking rules are never old while there is a signal; the saved copy is the fallback.
// Map pictures are not saved: OpenStreetMap's tile policy does not allow offline downloads.
// Files with ?v= never change, so the saved copy is used only for that exact version. This keeps page and code in step.
// shortcut: with no signal at all right after an update, an older saved file can fill in; download all files with the page if that matters.
const CACHE = "terppark-5";
const LIBS = ["https://unpkg.com/leaflet@1.9.4/dist/leaflet.css", "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"];
const OWN = ["./", "style.css", "app.js", "engine.js", "data.js", "paths.js", "walk.js", "manifest.webmanifest", "icon-96.png", "icon-180.png"];

self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(OWN.map(u => new Request(u, { cache: "reload" })).concat(LIBS))).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url), own = url.origin === location.origin;
  if (e.request.method !== "GET" || !(own || url.hostname === "unpkg.com")) return;
  e.respondWith(url.searchParams.has("v") ? sameVersion(e.request) : own ? networkFirst(e) : cacheFirst(e.request));
});
async function save(req, res) {
  if (res.ok || res.type === "opaque") await (await caches.open(CACHE)).put(req.url.split("?")[0], res); // one copy per file, whatever its ?v= is
}
async function networkFirst(e) {
  const saved = await caches.match(e.request, { ignoreSearch: true });
  const fresh = fetch(e.request, { cache: "no-cache" }).then(res => { e.waitUntil(save(e.request, res.clone())); return res; });
  if (!saved) return fresh;
  e.waitUntil(fresh.catch(() => {}));
  return Promise.race([fresh.catch(() => saved), new Promise(r => setTimeout(r, 4000, saved))]);
}
async function sameVersion(req) {
  const saved = await caches.match(req);
  if (saved) return saved;
  try {
    const res = await fetch(req, { cache: "no-cache" });
    if (res.ok) { const c = await caches.open(CACHE); await c.delete(req, { ignoreSearch: true }); await c.put(req, res.clone()); }
    return res;
  } catch (err) { return await caches.match(req, { ignoreSearch: true }) || Promise.reject(err); }
}
async function cacheFirst(req) {
  const saved = await caches.match(req);
  if (saved) return saved;
  const res = await fetch(req); await save(req, res.clone()); return res;
}
