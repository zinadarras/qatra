/* Service worker Qatra : l'appli s'ouvre même avec un réseau faible.
   - pages et fichiers de l'appli : réseau d'abord, copie locale si le réseau manque ;
   - appels à l'API : jamais mis en cache (les données doivent rester à jour). */
const CACHE = "qatra-v2";
const COQUILLE = ["/", "/index.html", "/manifest.webmanifest", "/icons/icon-192.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(COQUILLE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((cles) => Promise.all(cles.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return; // API sur un autre port/domaine : non géré
  if (url.pathname.startsWith("/api/")) return; // en production l'API est sous /api : jamais mise en cache
  e.respondWith(
    fetch(req)
      .then((rep) => {
        if (rep.ok) caches.open(CACHE).then((c) => c.put(req, rep.clone()));
        return rep;
      })
      .catch(() => caches.match(req).then((m) => m || (req.mode === "navigate" ? caches.match("/index.html") : undefined)))
  );
});
