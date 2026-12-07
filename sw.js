/* Bitline service worker: lets the app install and open offline. Network first, so updates always win. */
const CACHE = "bitline-shell-v1";
self.addEventListener("install", function (e) { self.skipWaiting(); });
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener("fetch", function (e) {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return; // never touch live data requests
  e.respondWith(fetch(req).then(function (res) {
    if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(req, copy); }); }
    return res;
  }).catch(function () { return caches.match(req).then(function (hit) { return hit || caches.match("index.html"); }); }));
});

// Background alerts: the push carries no text, so ask the alert service what to show.
self.addEventListener("message", function (e) {
  if (e.data && e.data.type === "push-config") e.waitUntil(caches.open("bitline-push").then(function (c) { return c.put("config", new Response(JSON.stringify({ url: e.data.url, id: e.data.id }))); }));
});
self.addEventListener("push", function (e) {
  e.waitUntil(caches.open("bitline-push").then(function (c) { return c.match("config"); }).then(function (r) { return r ? r.json() : null; }).then(function (cfg) {
    if (!cfg) return [{ title: "Bitline", body: "You have an alert." }];
    return fetch(cfg.url.replace(/\/$/, "") + "/pending?id=" + encodeURIComponent(cfg.id)).then(function (res) { return res.json(); }).then(function (j) { return j.items && j.items.length ? j.items : [{ title: "Bitline", body: "You have an alert." }]; }).catch(function () { return [{ title: "Bitline", body: "You have an alert." }]; });
  }).then(function (items) {
    return Promise.all(items.slice(0, 5).map(function (it) { return self.registration.showNotification(it.title || "Bitline", { body: it.body || "", icon: "icon-192.png", badge: "icon-192.png", tag: it.title + it.body }); }));
  }));
});
self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) { return list.length ? list[0].focus() : self.clients.openWindow("./"); }));
});
