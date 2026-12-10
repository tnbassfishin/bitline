/* Bitline service worker: lets the app install and open offline. */
const CACHE = "bitline-shell-v27";
// On install, save the page and everything it loads, so the app opens offline even for views never visited.
self.addEventListener("install", function (e) {
  self.skipWaiting();
  e.waitUntil(fetch("index.html", { cache: "reload" }).then(function (res) {
    if (!res || !res.ok || res.status !== 200) throw new Error("install fetch failed");
    const copy = res.clone();
    return res.text().then(function (html) {
      const urls = ["index.html", "./", "fonts/ibm-plex-sans-400.woff2", "fonts/ibm-plex-sans-500.woff2", "fonts/ibm-plex-sans-600.woff2", "fonts/ibm-plex-sans-700.woff2", "fonts/ibm-plex-mono-400.woff2", "fonts/ibm-plex-mono-600.woff2", "fonts/ibm-plex-mono-700.woff2"], re = /(?:src|href)="([^"#]+)"/g;
      let m;
      while ((m = re.exec(html))) { try { const u = new URL(m[1], location.href); if (u.origin === location.origin && !/^\/?$/.test(u.pathname)) urls.push(u.href); } catch (x) {} }
      return caches.open(CACHE).then(function (c) { return c.put("index.html", copy).then(function () { return Promise.all(urls.map(function (u) { return c.add(u).catch(function () {}); })); }); });
    });
  }).catch(function () {}));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE && k !== "bitline-push"; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
function cacheableResponse(res) {
  return !!(res && res.status === 200 && res.type === "basic");
}
function putShell(req, res) {
  if (!cacheableResponse(res)) return;
  const copy = res.clone();
  caches.open(CACHE).then(function (c) { return c.put(req, copy); }).catch(function () {});
}
self.addEventListener("fetch", function (e) {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return; // never touch live data requests
  const scope = self.registration && self.registration.scope;
  if (scope && !url.href.startsWith(scope)) return;
  const path = url.pathname;
  if (req.headers.has("range") || /\.(?:mp4|webm|m4v|mov)$/i.test(path)) return; // let browser stream video range requests natively
  const isHtml = req.mode === "navigate" || /\/$|\.html$/i.test(path);
  const isImmutable = path.indexOf("/fonts/") >= 0 || path.indexOf("/js/vendor/") >= 0 || /\.(?:woff2|png|svg|ico)$/i.test(path);
  const isAsset = /\.(?:css|js|webmanifest)$/i.test(path);
  const isData = path.indexOf("/data/") >= 0 && /\.json$/i.test(path);

  if (isImmutable) {
    e.respondWith(caches.match(req, { cacheName: CACHE }).then(function (hit) {
      return hit || fetch(req).then(function (res) {
        putShell(req, res);
        return res;
      });
    }));
    return;
  }
  if (isAsset && !isHtml) {
    e.respondWith(caches.match(req, { cacheName: CACHE }).then(function (hit) {
      const net = fetch(req).then(function (res) {
        putShell(req, res);
        return res;
      }).catch(function () { return hit; });
      return hit || net;
    }));
    return;
  }
  if (!isHtml && !isData) return;
  e.respondWith(fetch(req).then(function (res) {
    putShell(req, res);
    return res;
  }).catch(function () {
    return caches.match(req, { cacheName: CACHE }).then(function (hit) {
      return hit || (isHtml ? caches.match("index.html", { cacheName: CACHE }) : new Response("", { status: 503 }));
    });
  }));
});

// Background alerts: the push carries no text, so ask the alert service what to show via authenticated POST /pending.
try { importScripts("js/push-config.js"); } catch (e) {}
function allowedPushOrigin() {
  try {
    const raw = self.BITLINE_PUSH && self.BITLINE_PUSH.url;
    if (!raw) return null;
    const u = new URL(raw);
    return u.protocol === "https:" ? u.origin : null;
  } catch (e) { return null; }
}
function pushUrlAllowed(raw) {
  try {
    const want = allowedPushOrigin();
    if (!want) return false;
    const u = new URL(String(raw));
    return u.protocol === "https:" && !u.username && !u.password && u.origin === want;
  } catch (e) { return false; }
}
self.addEventListener("message", function (e) {
  if (e.origin !== location.origin) return;
  if (!e.data || !e.source || !e.source.url) return;
  try {
    const src = new URL(e.source.url);
    if (src.origin !== location.origin) return;
    const scope = self.registration && self.registration.scope;
    if (scope && !src.href.startsWith(scope)) return;
  } catch (x) { return; }
  if (e.data.type === "push-clear") {
    e.waitUntil(caches.delete("bitline-push"));
    return;
  }
  if (e.data.type === "push-config" && pushUrlAllowed(e.data.url) && /^[0-9a-f]{32}$/.test(String(e.data.id)) && /^[0-9a-f]{64}$/.test(String(e.data.token))) {
    e.waitUntil(caches.open("bitline-push").then(function (c) { return c.put("config", new Response(JSON.stringify({ url: e.data.url, id: e.data.id, token: e.data.token }))); }));
  }
});
function readPushConfig() {
  return caches.open("bitline-push").then(function (c) { return c.match("config"); }).then(function (r) { return r ? r.json() : null; }).catch(function () { return null; });
}
self.addEventListener("push", function (e) {
  e.waitUntil(readPushConfig().then(function (cfg) {
    // On initial subscribe, the confirmation push can arrive slightly before push-config is posted; retry once after a brief delay.
    if (cfg && cfg.id && cfg.token) return cfg;
    return new Promise(function (res) { setTimeout(res, 800); }).then(readPushConfig);
  }).then(function (cfg) {
    if (!cfg || !cfg.id || !cfg.token || !pushUrlAllowed(cfg.url)) return [{ title: "Bitline", body: "You have an alert." }];
    return fetch(cfg.url.replace(/\/$/, "") + "/pending", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + cfg.token },
      body: JSON.stringify({ id: cfg.id })
    }).then(function (res) { return res.ok ? res.json() : null; }).then(function (j) { return j && Array.isArray(j.items) && j.items.length ? j.items : [{ title: "Bitline", body: "You have an alert." }]; }).catch(function () { return [{ title: "Bitline", body: "You have an alert." }]; });
  }).then(function (items) {
    return Promise.all(items.slice(0, 10).map(function (it) {
      const title = String(it && it.title || "Bitline").slice(0, 120);
      const body = String(it && it.body || "").slice(0, 300);
      return self.registration.showNotification(title, { body: body, icon: "icon-192.png", badge: "icon-192.png", tag: (title + body).slice(0, 128) });
    }));
  }));
});
self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) { return list.length ? list[0].focus() : self.clients.openWindow("./"); }));
});
