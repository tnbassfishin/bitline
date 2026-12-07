/* Bitline core: shared helpers, events and formatting. Loaded first. */
(function () {
  "use strict";
  var B = window.Bitline = {
    price: null,
    change: null,
    tip: null
  };
  B.$ = function (id) { return document.getElementById(id); };

  // Tiny event bus
  var subs = {};
  B.on = function (name, fn) { (subs[name] = subs[name] || []).push(fn); };
  B.emit = function (name, data) { (subs[name] || []).forEach(function (fn) { try { fn(data); } catch (e) { console.error(e); } }); };

  // Formatting
  var nf0 = new Intl.NumberFormat("en-US");
  var usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
  var usd0 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
  B.fmt = {
    int: function (n) { return n == null || isNaN(n) ? "—" : nf0.format(Math.round(n)); },
    usd: function (n) { return n == null || isNaN(n) ? "—" : usd.format(n); },
    usd0: function (n) { return n == null || isNaN(n) ? "—" : usd0.format(n); },
    usdSmall: function (n) {
      if (n == null || isNaN(n)) return "—";
      return n < 0.995 ? "$" + n.toFixed(2) : n < 100 ? usd.format(n) : usd0.format(n);
    },
    fixed: function (n, d) { return n == null || isNaN(n) ? "—" : new Intl.NumberFormat("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }).format(n); },
    btc: function (sats, d) {
      if (sats == null || isNaN(sats)) return "—";
      return new Intl.NumberFormat("en-US", { minimumFractionDigits: d == null ? 3 : d, maximumFractionDigits: d == null ? 3 : d }).format(sats / 1e8) + " BTC";
    },
    bytes: function (b) {
      if (b == null || isNaN(b)) return "—";
      if (b >= 1e6) return (b / 1e6).toFixed(2) + " MB";
      if (b >= 1e3) return (b / 1e3).toFixed(1) + " kB";
      return b + " B";
    },
    vb: function (v) { return v == null || isNaN(v) ? "—" : (v >= 1e6 ? (v / 1e6).toFixed(1) + " MvB" : nf0.format(Math.round(v)) + " vB"); },
    rate: function (r) {
      if (r == null || isNaN(r)) return "—";
      return (r < 10 ? (Math.round(r * 10) / 10).toString() : nf0.format(Math.round(r)));
    },
    pct: function (n, d) { return n == null || isNaN(n) ? "—" : (n >= 0 ? "+" : "") + n.toFixed(d == null ? 2 : d) + "%"; },
    hash: function (h) { // hashes per second
      var u = ["H/s", "kH/s", "MH/s", "GH/s", "TH/s", "PH/s", "EH/s", "ZH/s"], i = 0;
      while (h >= 1000 && i < u.length - 1) { h /= 1000; i++; }
      return h.toFixed(h >= 100 ? 0 : 1) + " " + u[i];
    },
    big: function (n) { // 1.2 T, 3.4 B, ...
      var u = ["", "thousand", "million", "billion", "trillion", "quadrillion"], i = 0;
      while (Math.abs(n) >= 1000 && i < u.length - 1) { n /= 1000; i++; }
      return n.toFixed(2) + (u[i] ? " " + u[i] : "");
    },
    ago: function (ts) { // ts in seconds
      var s = Math.max(0, Math.floor(Date.now() / 1000 - ts));
      if (s < 60) return "just now";
      var m = Math.floor(s / 60);
      if (m < 60) return m + (m === 1 ? " minute ago" : " minutes ago");
      var h = Math.floor(m / 60);
      if (h < 24) return h + (h === 1 ? " hour ago" : " hours ago");
      var d = Math.floor(h / 24);
      if (d < 365) return d + (d === 1 ? " day ago" : " days ago");
      var y = Math.floor(d / 365);
      return y + (y === 1 ? " year ago" : " years ago");
    },
    agoShort: function (ts) {
      var s = Math.max(0, Math.floor(Date.now() / 1000 - ts));
      if (s < 60) return "now";
      var m = Math.floor(s / 60);
      if (m < 60) return m + " min";
      var h = Math.floor(m / 60);
      if (h < 48) return h + " h";
      return Math.floor(h / 24) + " d";
    },
    dur: function (sec) {
      sec = Math.max(0, Math.round(sec));
      var d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
      if (d) return d + "d " + h + "h";
      if (h) return h + "h " + m + "m";
      if (m) return m + "m " + (s < 10 ? "0" : "") + s + "s";
      return s + "s";
    },
    date: function (ts, opts) { return new Date(ts * 1000).toLocaleString([], opts || { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }); },
    time: function (ts) { return new Date(ts * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }); }
  };

  B.esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };

  B.getJSON = function (url, opts) {
    return fetch(url, opts).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    });
  };
  B.getText = function (url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.text();
    });
  };

  // Colour for a fee rate in sat/vB, from teal (cheap) through green, yellow, orange, red to purple.
  var STOPS = [[1, [48, 176, 199]], [3, [52, 199, 89]], [8, [255, 204, 0]], [20, [255, 149, 0]], [60, [255, 59, 48]], [200, [175, 82, 222]]];
  B.feeColor = function (r) {
    r = Math.max(1, r || 1);
    if (r >= STOPS[STOPS.length - 1][0]) return "rgb(" + STOPS[STOPS.length - 1][1].join(",") + ")";
    for (var i = 1; i < STOPS.length; i++) {
      if (r <= STOPS[i][0]) {
        var a = STOPS[i - 1], b = STOPS[i];
        var t = (Math.log(r) - Math.log(a[0])) / (Math.log(b[0]) - Math.log(a[0]));
        var c = a[1].map(function (x, k) { return Math.round(x + (b[1][k] - x) * t); });
        return "rgb(" + c.join(",") + ")";
      }
    }
    return "rgb(" + STOPS[0][1].join(",") + ")";
  };
  B.feeGradient = function (r) {
    var c = B.feeColor(r);
    return "linear-gradient(160deg, " + c + ", " + c.replace("rgb(", "rgba(").replace(")", ", .72)") + "), #1c1c1e";
  };

  B.css = function (name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); };

  // Settings stored in this browser (or the app)
  var KEY = "bitline";
  B.load = function () { try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { return {}; } };
  B.save = function (patch) {
    try { var s = B.load(); Object.assign(s, patch); localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {}
  };

  // Toast
  var toastT = null;
  B.toast = function (text) {
    var el = B.$("toast");
    if (!el) return;
    B.$("toastText").textContent = text;
    el.classList.remove("on"); void el.offsetWidth; el.classList.add("on");
    clearTimeout(toastT);
    toastT = setTimeout(function () { el.classList.remove("on"); }, 6000);
  };

  // Browser notifications for price alerts
  B.askNotify = function () {
    try { if (window.Notification && Notification.permission === "default") Notification.requestPermission(); } catch (e) {}
  };
  B.notify = function (title, body) {
    try { if (window.Notification && Notification.permission === "granted") new Notification(title, { body: body }); } catch (e) {}
  };

  B.copy = function (text) {
    (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject())
      .then(function () { B.toast("Copied"); })
      .catch(function () { B.toast("Couldn't copy"); });
  };

  // Browser full-screen mode
  B.fullscreen = function (el, on) {
    if (on && el.requestFullscreen) el.requestFullscreen().catch(function () {});
    if (!on && document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(function () {});
  };

  // Block subsidy and supply from height
  B.subsidy = function (h) { return Math.floor(5e9 / Math.pow(2, Math.floor(h / 210000))); }; // sats
  B.supply = function (h) {
    var sats = 0, era = Math.floor(h / 210000);
    for (var e = 0; e < era; e++) sats += 210000 * Math.floor(5e9 / Math.pow(2, e));
    sats += (h - era * 210000 + 1) * Math.floor(5e9 / Math.pow(2, era));
    return sats;
  };
})();
