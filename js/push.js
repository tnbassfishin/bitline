/* Bitline background alerts: sends your alert list to your own Worker so a push can reach you with the tab closed. */
(function () {
  "use strict";
  var B = window.Bitline, $ = B.$, cfg = window.BITLINE_PUSH || {};
  if ((B.blockedFrame && B.blockedFrame()) || (B.isFramed && B.isFramed())) return;
  var ready = cfg.url && cfg.publicKey && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && location.protocol === "https:";
  if (!ready) return;
  $("bgBox").hidden = false; $("noBg").hidden = true;

  function key(b64) { var p = "=".repeat((4 - b64.length % 4) % 4), s = atob((b64 + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(s, function (c) { return c.charCodeAt(0); }); }
  function rules() {
    var st = B.load(), r = [];
    (st.alerts || []).forEach(function (a) { if (a.price > 0) r.push({ t: "price", dir: a.dir, v: a.price }); });
    (st.netAlerts || []).forEach(function (a) {
      if (a.kind === "feeBelow" || a.kind === "feeAbove" || a.kind === "feeCheap" || a.kind === "height") r.push({ t: a.kind, v: a.v });
      else if (a.kind === "tx") r.push({ t: "tx", v: a.v });
      else if (a.kind === "addr") r.push({ t: "addr", v: a.v, n: a.n || 0 });
    });
    if (st.blockNotify) r.push({ t: "block" });
    return r;
  }
  function post(path, body, token) {
    var headers = { "content-type": "application/json" };
    if (token) headers.authorization = "Bearer " + token;
    return fetch(cfg.url.replace(/\/$/, "") + path, { method: "POST", headers: headers, body: JSON.stringify(body) });
  }
  function tellSw(reg, p) { var w = reg.active || navigator.serviceWorker.controller; if (w && p && p.id && p.token) w.postMessage({ type: "push-config", url: cfg.url, id: p.id, token: p.token }); }

  var timer = null;
  function sync() {
    clearTimeout(timer);
    timer = setTimeout(function () {
      var p = B.load().push;
      if (!p || !p.token) return;
      navigator.serviceWorker.ready.then(function (reg) { return reg.pushManager.getSubscription(); }).then(function (sub) {
        if (sub) return post("/subscribe", { subscription: sub.toJSON(), rules: rules() }, p.token);
      }).catch(function () {});
    }, 1500);
  }
  function note(t) { $("bgNote").textContent = t; }
  function show() { var on = !!B.load().push; $("bgOn").checked = on; note(on ? "On. Your alerts are checked every minute, even with Bitline closed." : "Sends your alert list (not your portfolio or anything else) to the alert service."); }

  $("bgOn").addEventListener("change", function () {
    var box = this;
    if (!box.checked) {
      var st = B.load().push;
      if (window.caches) caches.delete("bitline-push").catch(function () {});
      navigator.serviceWorker.ready.then(function (reg) {
        var w = reg.active || navigator.serviceWorker.controller;
        if (w) w.postMessage({ type: "push-clear" });
        return reg.pushManager.getSubscription();
      }).then(function (sub) { if (sub) sub.unsubscribe(); if (st) post("/unsubscribe", { id: st.id }, st.token); }).catch(function () {});
      B.save({ push: null }); show(); return;
    }
    Notification.requestPermission().then(function (perm) {
      if (perm !== "granted") { box.checked = false; note("Notifications are blocked for this site. Allow them in your browser's settings."); return; }
      return navigator.serviceWorker.ready.then(function (reg) {
        function register(sub, retried) {
          var prev = B.load().push;
          return post("/subscribe", { subscription: sub.toJSON(), rules: rules() }, prev && prev.token).then(function (r) {
            if (r.status === 401 && !(prev && prev.token) && !retried) {
              return sub.unsubscribe().catch(function () {}).then(function () {
                return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key(cfg.publicKey) });
              }).then(function (fresh) { return register(fresh, true); });
            }
            if (!r.ok) throw new Error("HTTP " + r.status);
            return r.json();
          }).then(function (j) {
            var next = { id: j.id, token: j.token || (prev && prev.token) };
            if (!next.token) throw new Error("Missing push token");
            B.save({ push: next }); tellSw(reg, next); show(); B.toast("Background alerts are on");
          });
        }
        return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key(cfg.publicKey) }).then(function (sub) {
          return register(sub, false);
        });
      });
    }).catch(function () { box.checked = false; note("Couldn't turn that on. Check the alert service and try again."); });
  });
  B.on("alertcount", sync); B.on("netalerts", sync);
  show();
  if (B.load().push) navigator.serviceWorker.ready.then(function (reg) { tellSw(reg, B.load().push); });
})();
