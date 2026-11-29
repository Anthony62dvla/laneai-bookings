// Lane AI Bookings service worker. It only exists so phones and computers can install the app.
// It never caches bookings or app files: every request goes to the network as normal, and only
// when there is no signal at all does a page open show a short "you're offline" note.
const OFFLINE = "/offline.html";
self.addEventListener("install", e => { e.waitUntil(caches.open("offline-v1").then(c => c.add(new Request(OFFLINE, { cache: "reload" })))); self.skipWaiting(); });
self.addEventListener("activate", e => { e.waitUntil(self.clients.claim()); });
self.addEventListener("fetch", e => {
  if (e.request.mode !== "navigate") return;
  e.respondWith(fetch(e.request).catch(() => caches.match(OFFLINE)));
});
