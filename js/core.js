/* Bitline core: shared helpers, events and formatting. Loaded first. */
(function () {
  "use strict";
  // Clickjacking defense-in-depth for static hosts (e.g. GitHub Pages) that cannot send frame-ancestors/X-Frame-Options headers.
  // Only exact read-only #/embed/... widget routes are permitted inside iframes; malformed or navigated hashes fail closed.
  var EMBED_HASH_RE = /^#\/embed\/(?:price|mempool|halving|chart\/[a-z0-9-]+)$/i;
  var IS_EMBED_PAGE = /(?:^|\/)embed\.html$/i.test(location.pathname || "");
  function isFramed() {
    try { return window.self !== window.top; } catch (e) { return true; }
  }
  var blockedFrame = false;
  function enforceFrameGuard() {
    if (!isFramed()) return true;
    if (IS_EMBED_PAGE) return true;
    var h = location.hash || "";
    if (EMBED_HASH_RE.test(h)) return true;
    blockedFrame = true;
    document.documentElement.style.display = "none";
    try { window.top.location = window.self.location.href; } catch (e) {}
    return false;
  }
  enforceFrameGuard();
  window.addEventListener("hashchange", enforceFrameGuard);
  window.addEventListener("popstate", enforceFrameGuard);
  var B = window.Bitline = {
    price: null,
    change: null,
    tip: null,
    isFramed: isFramed,
    blockedFrame: function () { return blockedFrame; },
    enforceFrameGuard: enforceFrameGuard
  };
  B.routes = {}; // link handlers, e.g. B.routes.block(height), registered by each module
  B.$ = function (id) { return document.getElementById(id); };

  // Inline styles without 'unsafe-inline': markup carries data-s="..." and this applies only allowlisted
  // CSS properties through the CSSOM, blocking url(), fixed overlays, and arbitrary CSS injection.
  var SAFE_STYLE = { "--c": 1, background: 1, color: 1, display: 1, "flex-wrap": 1, "font-size": 1, gap: 1, height: 1, left: 1, margin: 1, "margin-top": 1, padding: 1, position: 1, width: 1 };
  function applyS(el) {
    var v = el.getAttribute && el.getAttribute("data-s");
    if (v == null) return;
    v.split(";").forEach(function (part) {
      var i = part.indexOf(":"); if (i < 1) return;
      var prop = part.slice(0, i).trim().toLowerCase(), val = part.slice(i + 1).trim();
      if (!Object.prototype.hasOwnProperty.call(SAFE_STYLE, prop) || !val) return;
      if (/url\s*\(|image-set\s*\(|cross-fade\s*\(|src\s*\(|expression\s*\(|@import|[\\"']/i.test(val)) return;
      if (prop === "position" && val !== "absolute") return;
      el.style.setProperty(prop, val);
    });
  }
  function applyTree(n) { if (n.nodeType !== 1) return; applyS(n); [].forEach.call(n.querySelectorAll("[data-s]"), applyS); }
  B.applyStyles = function (root) { applyTree(root || document.documentElement); };
  B.applyStyles(); document.addEventListener("DOMContentLoaded", function () { B.applyStyles(); });
  new MutationObserver(function (list) {
    list.forEach(function (m) { if (m.type === "attributes") applyS(m.target); else [].forEach.call(m.addedNodes, applyTree); });
  }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-s"] });

  // Tiny event bus
  var subs = {};
  B.on = function (name, fn) { (subs[name] = subs[name] || []).push(fn); };
  B.emit = function (name, data) { (subs[name] || []).forEach(function (fn) { try { fn(data); } catch (e) { console.error(e); } }); };

  // Formatting
  var nf0 = new Intl.NumberFormat("en-US");
  // Display currency: amounts are held in USD and converted when shown
  var SYMS = { USD: "$", EUR: "€", GBP: "£", JPY: "¥", CAD: "CA$", AUD: "A$", CHF: "CHF " };
  var UNITS = { USD: "dollar", EUR: "euro", GBP: "pound", JPY: "yen", CAD: "Canadian dollar", AUD: "Australian dollar", CHF: "Swiss franc" };
  B.currencies = Object.keys(SYMS);
  B.cur = { code: "USD", rate: 1 };
  B.curUnit = function (code) { var c = code || B.cur.code; return Object.prototype.hasOwnProperty.call(UNITS, c) ? UNITS[c] : c; };
  var usdN = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
  var usdN0 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
  var curN, curN0;
  function mkCur() {
    var c = B.cur.code;
    curN = new Intl.NumberFormat("en-US", { style: "currency", currency: c });
    curN0 = new Intl.NumberFormat("en-US", { style: "currency", currency: c, maximumFractionDigits: 0 });
  }
  mkCur();
  B.fx = {}; // currency code -> units per US dollar
  B.curPref = "USD";
  B.applyCurrency = function () { // use the chosen currency once its exchange rate is known
    var code = B.curPref, ok = code === "USD" || B.fx[code];
    var next = ok ? code : "USD", rate = ok && code !== "USD" ? B.fx[code] : 1;
    if (next === B.cur.code && rate === B.cur.rate) return;
    B.cur.code = next; B.cur.rate = rate; mkCur(); B.emit("currency", next);
  };
  B.setCurrency = function (code) {
    if (!Object.prototype.hasOwnProperty.call(SYMS, code)) code = "USD";
    B.curPref = code; B.save({ cur: code }); B.applyCurrency();
  };
  B.fmt = {
    sym: function () { return SYMS[B.cur.code]; },
    cur: function (n) { return n * B.cur.rate; },
    usdRaw: function (n) { return n == null || isNaN(n) ? "—" : usdN.format(n); },
    usdRaw0: function (n) { return n == null || isNaN(n) ? "—" : usdN0.format(n); },
    int: function (n) { return n == null || isNaN(n) ? "—" : nf0.format(Math.round(n)); },
    usd: function (n) { return n == null || isNaN(n) ? "—" : curN.format(n * B.cur.rate); },
    usd0: function (n) { return n == null || isNaN(n) ? "—" : curN0.format(n * B.cur.rate); },
    usdSmall: function (n) {
      if (n == null || isNaN(n)) return "—";
      n *= B.cur.rate;
      var big = B.cur.code === "JPY" ? 1 : 0.005;
      if (n > 0 && n < big) return "<" + SYMS[B.cur.code] + (B.cur.code === "JPY" ? "1" : "0.01");
      return n < 0.995 ? SYMS[B.cur.code] + n.toFixed(2) : n < 100 ? curN.format(n) : curN0.format(n);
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
      return r < 1 ? (Math.round(r * 100) / 100).toString() : r < 10 ? (Math.round(r * 10) / 10).toString() : nf0.format(Math.round(r));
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

  // Join already-escaped fragments as separate parts divided by a hairline (no middle dots)
  B.parts = function (a) { return a.filter(Boolean).map(function (x) { return '<span class="pt">' + x + '</span>'; }).join(""); };
  B.esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };

  // One quiet retry for rate limits, server errors and dropped connections
  B.getJSON = function (url, opts) {
    function once() {
      return fetch(url, opts).then(function (r) {
        if (!r.ok) { var e = new Error("HTTP " + r.status); e.status = r.status; throw e; }
        B.lastOk = Date.now();
        return r.json();
      });
    }
    return once().catch(function (e) {
      if (e.status && e.status < 429 && e.status !== 408) throw e; // 4xx other than 408/429: retrying won't help
      return new Promise(function (res) { setTimeout(res, 1500); }).then(once);
    });
  };
  B.getText = function (url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.text();
    });
  };

  // Fee colours: the same levels and palette mempool.space uses, so colours mean the same thing on both.
  var FEE_LEVELS = [0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 30, 40, 50, 60, 70, 80, 90, 100, 125, 150, 175, 200, 250, 300, 350, 400, 500, 600, 700, 800, 900, 1000, 1200, 1400, 1600, 1800, 2000];
  B.feeLevels = FEE_LEVELS;
  // Fee that gets into the first n blocks, from a statistics row's vsizes (one entry per fee level)
  B.feeFor = function (vsizes, blocks) {
    var need = blocks * 1e6, sum = 0;
    for (var i = vsizes.length - 1; i >= 0; i--) { sum += vsizes[i]; if (sum >= need) return Math.max(FEE_LEVELS[i], 1); }
    return 1;
  };
  // Latest next-block fee against the rest of the rows: pct is the share of the window that cost more
  B.cheapness = function (rows) {
    var vals = (rows || []).filter(function (r) { return r && r.vsizes && r.vsizes.length === FEE_LEVELS.length && r.added; })
      .sort(function (a, b) { return a.added - b.added; }).map(function (r) { return B.feeFor(r.vsizes, 1); });
    if (vals.length < 8) return null;
    var fee = vals[vals.length - 1];
    return { fee: fee, pct: Math.round(vals.filter(function (v) { return v > fee; }).length / vals.length * 100), n: vals.length };
  };
  // Perceptually uniform 5-zone thermal-ledger fee ramp: Slate Ash -> Pewter-Sage -> Ochre Brass -> Signal Amber -> Burnt Vermilion
  var FEE_COLORS = ["4d5d6b", "506270", "536774", "576d77", "5b7379", "5f7c73", "65846e", "6e8b69", "799262", "899758", "9e9649", "b4943b", "c78e2d", "d68422", "df791c", "e4711b", "e5691c", "e3621d", "df5b1f", "da5421", "d54d23", "d04725", "cb4227", "c73d28", "c33829", "bf342a", "bc302b", "b82d2c", "b52a2c", "b2272d", "af252d", "ac232d", "a9212d", "a61f2d", "a31e2d", "a01c2d", "9d1b2d", "9a192d", "97182d"];
  B.feeColor = function (r) {
    r = r == null || isNaN(r) ? 0 : r;
    var i = 0;
    while (i < FEE_LEVELS.length - 1 && r >= FEE_LEVELS[i + 1]) i++;
    return "#" + FEE_COLORS[i];
  };
  // Colors across a block's fee range, lowest fee first, as a comma list for a CSS gradient
  B.feeStops = function (range, fallback) {
    var cols = (range && range.length ? range : [fallback]).map(B.feeColor);
    if (cols.length === 1) cols.push(cols[0]);
    return cols.join(", ");
  };
  // Left-to-right gradient across a block's fee range, like the blocks on mempool.space
  B.feeGradient = function (range, fallback) {
    var cols = (range && range.length ? range : [fallback]).map(B.feeColor);
    if (cols.length === 1) return cols[0];
    return "linear-gradient(90deg, " + cols.join(", ") + ")";
  };
  B.feeLegendHTML = function () {
    var stops = [[1, "1"], [5, "5"], [15, "15"], [40, "40"], [100, "100"], [300, "300+"]];
    return '<span class="fee-leg-t">Fee rate</span>' + stops.map(function (s) {
      return '<span class="fee-leg-i"><i data-s="background:' + B.feeColor(s[0]) + '"></i>' + s[1] + '</span>';
    }).join("") + '<span class="fee-leg-u">sat/vB</span>';
  };
  B.css = function (name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); };

  // Settings stored in this browser (or the app)
  var KEY = "bitline";
  // Settings come from storage or from a restored file, so check their shape before any module trusts them.
  // Anything of the wrong type is dropped, which means the app falls back to its default instead of failing to start.
  var isObj = function (x) { return x && typeof x === "object" && !Array.isArray(x); };
  var str = function (max) { return function (x) { return typeof x === "string" && x.length <= max; }; };
  var num = function (x) { return typeof x === "number" && isFinite(x); };
  var listOf = function (ok, max) { return function (x) { return Array.isArray(x) ? x.filter(ok).slice(0, max) : undefined; }; };
  var DATE = /^\d{4}-\d{2}-\d{2}$/, TYPES = ["", "p2pkh", "p2wpkh", "p2sh-p2wpkh", "p2tr"];
  // Market chart settings, checked field by field: a backup or old storage can't hand the chart values it doesn't know.
  var TIMEFRAMES = [1, 2, 3, 5, 10, 15, 30, 45, 60, 90, 120, 180, 240, 360, 480, 720, 1440, 10080, 21600, 43200, 129600, 259200, 525600];
  var tf = function (x) { return TIMEFRAMES.indexOf(x) >= 0; };
  var bool = function (x) { return typeof x === "boolean"; };
  var point = function (p) { return Array.isArray(p) && p.length === 2 && num(p[0]) && num(p[1]); };
  var drawing = function (d) { return isObj(d) && (d.k === "h" ? num(d.p) : (d.k === "tl" || d.k === "fib") && point(d.a) && point(d.b)); };
  var cleanDraw = function (d) { return d.k === "h" ? { k: "h", p: d.p } : { k: d.k, a: d.a.slice(), b: d.b.slice() }; };
  var chartMode = function (m) {
    if (!isObj(m)) return undefined;
    var out = {};
    ["sma", "ema", "bb", "vwap", "ma200", "ichi"].forEach(function (k) { if (bool(m[k])) out[k] = m[k]; });
    if (m.osc === null || ["rsi", "macd", "stoch", "atr", "obv"].indexOf(m.osc) >= 0) out.osc = m.osc;
    if (["candle", "hollow", "ha", "renko", "bars", "line", "area", "baseline"].indexOf(m.type) >= 0) out.type = m.type;
    if (["normal", "log", "percent"].indexOf(m.scale) >= 0) out.scale = m.scale;
    if (m.cmp === "" || (typeof m.cmp === "string" && /^[A-Z]{3,5}USD$/.test(m.cmp))) out.cmp = m.cmp;
    return out;
  };
  var chartLayouts = function (x) {
    if (!isObj(x)) return undefined;
    var out = {};
    Object.keys(x).slice(0, 50).forEach(function (n) {
      var L = x[n];
      if (n === "__proto__" || n === "constructor" || n === "prototype" || !str(30)(n) || !isObj(L)) return;
      var c = { mode: chartMode(L.mode) || {}, draws: Array.isArray(L.draws) ? L.draws.filter(drawing).slice(0, 500).map(cleanDraw) : [] };
      if (tf(L.interval)) c.interval = L.interval;
      if (typeof L.range === "string" && /^(ytd|all|\d{1,6})$/.test(L.range)) c.range = L.range;
      out[n] = c;
    });
    return out;
  };
  // Validate user-configured Esplora / mempool.space backend URL: HTTPS anywhere, or HTTP on localhost/LAN/.local only.
  function isLocalHost(h) {
    h = String(h || "").toLowerCase().replace(/^\[|\]$/g, "");
    if (h === "localhost" || h === "127.0.0.1" || h === "::1" || /\.local$/.test(h)) return true;
    if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
    if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
    var m172 = /^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(h);
    if (m172 && +m172[1] >= 16 && +m172[1] <= 31) return true;
    return false;
  }
  B.validateNodeUrl = function (raw) {
    if (raw == null) return "";
    var s = String(raw).trim();
    if (!s) return "";
    if (s.length > 200) return null;
    try {
      var u = new URL(s);
      if (u.username || u.password || u.search || u.hash) return null;
      if (u.protocol !== "https:" && !(u.protocol === "http:" && isLocalHost(u.hostname))) return null;
      var p = u.pathname.replace(/\/+$/, "").replace(/\/api(?:\/v1)?$/i, "");
      return u.origin + p;
    } catch (e) { return null; }
  };
  var VIEW_NAMES = ["overview", "timechain", "market", "blocks", "mempool", "charts", "portfolio", "calc"];
  function isValidAddr(s) {
    if (typeof s !== "string" || s.length < 14 || s.length > 90) return false;
    if (window.BitlineXpub && window.BitlineXpub.normalizeAddress) return !!window.BitlineXpub.normalizeAddress(s);
    return /^(?:bc1[0-9a-z]{11,87}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/i.test(s);
  }
  var SCHEMA = {
    accent: str(20), chCat: str(20), chRange: str(20), hsMetric: str(10), hsRange: str(5), ovRange: str(10), theme: str(5),
    cur: function (x) { return typeof x === "string" && Object.prototype.hasOwnProperty.call(SYMS, x); },
    view: function (x) { return VIEW_NAMES.indexOf(x) >= 0; },
    poolRange: function (x) { return ["24h", "1w", "1m", "1y", "all"].indexOf(x) >= 0; },
    costBasis: function (x) { return ["fifo", "lifo", "hifo", "avg"].indexOf(x) >= 0; },
    venue: function (x) { return ["kraken", "coinbase", "okx"].indexOf(x) >= 0; },
    nodeUrl: function (x) { if (typeof x !== "string") return undefined; var v = B.validateNodeUrl(x); return v === null ? undefined : v; },
    interval: tf, rail: bool, blockNotify: bool, clockOled: bool, tabTicker: bool, satsFirst: bool,
    hidden: listOf(str(60), 200),
    alerts: listOf(function (a) { return isObj(a) && num(a.price) && a.price > 0 && (a.dir === "above" || a.dir === "below"); }, 100),
    netAlerts: listOf(function (a) {
      if (!isObj(a) || (a.n != null && !num(a.n))) return false;
      if (a.kind === "feeBelow" || a.kind === "feeAbove" || a.kind === "feeCheap" || a.kind === "height") return num(a.v);
      if (a.kind === "tx") return typeof a.v === "string" && /^[0-9a-f]{64}$/i.test(a.v);
      if (a.kind === "addr") return isValidAddr(a.v) && !B.looksLikeSecret(a.v);
      return false;
    }, 200),
    portfolio: function (x) {
      if (!Array.isArray(x)) return undefined;
      return x.filter(function (e) {
        return isObj(e) && str(40)(e.id) && DATE.test(e.date) && num(e.btc) && num(e.price) && e.price > 0 && (e.note == null || str(60)(e.note));
      }).slice(0, 2000).map(function (e) {
        var o = { id: e.id, date: e.date, btc: e.btc, price: e.price };
        if (e.note) o.note = e.note;
        return o;
      });
    },
    watchlist: function (x) {
      if (!Array.isArray(x)) return undefined;
      return x.filter(function (w) {
        return isObj(w) && (w.n == null || str(30)(w.n)) && (w.al == null || (Array.isArray(w.al) && w.al.every(function (s) { return str(120)(s) && !B.looksLikeSecret(s); }))) && (w.t == null || TYPES.indexOf(w.t) >= 0) &&
          ((isValidAddr(w.a) && !B.looksLikeSecret(w.a)) || (str(2000)(w.x) && w.x.length > 20 && (/^[xyztuvXYZTUV]pub|^(sh|wsh)\(/i.test(w.x.trim())) && !B.looksLikeSecret(w.x)));
      }).slice(0, 25).map(function (w) {
        var o = {};
        if (w.n != null) o.n = w.n;
        if (isValidAddr(w.a)) o.a = w.a;
        else if (str(2000)(w.x)) o.x = w.x;
        if (w.t) o.t = w.t;
        if (Array.isArray(w.al)) o.al = w.al.slice(0, 30);
        return o;
      });
    },
    drawings: function (x) { return Array.isArray(x) ? x.filter(drawing).slice(0, 500).map(cleanDraw) : undefined; },
    layouts: chartLayouts,
    mode: chartMode,
    collapsed: function (x) { return Array.isArray(x) ? x.filter(function (v) { return typeof v === "string" && v.length <= 40; }).slice(0, 12) : undefined; },
    pins: function (x) { return Array.isArray(x) ? x.filter(function (v) { return typeof v === "string" && /^tile-[a-z0-9]+$/i.test(v); }).slice(0, 12) : undefined; },
    pinCharts: function (x) { return Array.isArray(x) ? x.filter(function (v) { return typeof v === "string" && /^[a-z0-9-]{1,50}$/i.test(v); }).slice(0, 6) : undefined; },
    hubView: function (x) {
      if (!isObj(x)) return undefined;
      var ok = { overview: 1, market: 1, charts: 1, blocks: 1, mempool: 1, timechain: 1, portfolio: 1, calc: 1 }, out = {};
      ["overview", "markets", "network", "wallet"].forEach(function (h) { if (typeof x[h] === "string" && ok[x[h]] === 1) out[h] = x[h]; });
      return out;
    },
    push: function (x) {
      if (x === null) return null;
      if (isObj(x) && /^[0-9a-f]{32}$/.test(x.id) && /^[0-9a-f]{64}$/.test(x.token)) return { id: x.id, token: x.token };
      return undefined;
    }
  };
  // Detect private keys (extended, WIF, BIP38, standalone or embedded inside descriptors) and BIP39-shaped seed phrases.
  var B58_ALPHA = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  function b58DecodeLite(s) {
    if (window.BitlineXpub && window.BitlineXpub.b58decode) return window.BitlineXpub.b58decode(s);
    var n = 0n, i;
    for (i = 0; i < s.length; i++) { var d = B58_ALPHA.indexOf(s[i]); if (d < 0) return null; n = n * 58n + BigInt(d); }
    var bytes = []; while (n > 0n) { bytes.unshift(Number(n & 255n)); n >>= 8n; }
    for (i = 0; i < s.length && s[i] === "1"; i++) bytes.unshift(0);
    return new Uint8Array(bytes);
  }
  B.looksLikeSecret = function (raw) {
    var s = String(raw || "").trim();
    if (!s) return false;
    if (/(?:^|[^1-9A-HJ-NP-Za-km-z])[xyztuvXYZTUV]prv[1-9A-HJ-NP-Za-km-z]{20,}/.test(s)) return "key";
    if (/(?:^|[^1-9A-HJ-NP-Za-km-z])[5KL9c][1-9A-HJ-NP-Za-km-z]{50,51}(?:$|[^1-9A-HJ-NP-Za-km-z])/.test(s)) return "key";
    if (/(?:^|[^1-9A-HJ-NP-Za-km-z])6P[1-9A-HJ-NP-Za-km-z]{56}(?:$|[^1-9A-HJ-NP-Za-km-z])/.test(s)) return "key";
    var cleanedSeed = s.replace(/(?:^|[\s,;]+)\d{1,2}[.):\-]\s*/g, " ").replace(/[,;]+/g, " ").trim();
    var words = cleanedSeed ? cleanedSeed.split(/\s+/) : [];
    var isSeedWords = function (arr) { return arr.every(function (w) { return /^[a-z]{3,8}$/i.test(w); }); };
    if ((words.length === 12 || words.length === 15 || words.length === 18 || words.length === 21 || words.length === 24) && isSeedWords(words)) return "seed";
    if ((words.length === 13 && isSeedWords(words.slice(0, 12))) || (words.length === 25 && isSeedWords(words.slice(0, 24)))) return "seed";
    var tokens = s.match(/[1-9A-HJ-NP-Za-km-z]{100,120}/g) || [];
    for (var i = 0; i < tokens.length; i++) {
      try { var b = b58DecodeLite(tokens[i]); if (b && b.length === 82 && b[45] === 0) return "key"; } catch (e) {}
    }
    return false;
  };
  B.normalizeAddress = function (raw) {
    if (typeof raw !== "string") return null;
    if (window.BitlineXpub && window.BitlineXpub.normalizeAddress) return window.BitlineXpub.normalizeAddress(raw);
    if (/^(bc1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{11,87}|BC1[QPZRY9X8GF2TVDW0S3JN54KHCE6MUA7L]{11,87})$/.test(raw)) return raw.toLowerCase();
    if (/^[13][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(raw)) return raw;
    return null;
  };
  B.sanitize = function (o) {
    var out = {};
    if (!isObj(o)) return out;
    Object.keys(o).forEach(function (k) {
      if (k === "__proto__" || k === "constructor" || k === "prototype" || !Object.prototype.hasOwnProperty.call(SCHEMA, k)) return; // unknown keys are not kept
      var r = SCHEMA[k](o[k]);
      if (r === true) out[k] = o[k]; else if (r !== false && r !== undefined) out[k] = r;
    });
    return out;
  };
  B.load = function () { try { return B.sanitize(JSON.parse(localStorage.getItem(KEY) || "{}")); } catch (e) { return {}; } };
  B.save = function (patch) {
    try { var s = B.load(); Object.assign(s, patch); localStorage.setItem(KEY, JSON.stringify(B.sanitize(s))); } catch (e) {}
  };

  // Chain backend (mempool.space by default, or a user-configured self-hosted Esplora / mempool instance)
  var DEFAULT_NODE = "https://mempool.space";
  var customNode = B.load().nodeUrl || "";
  B.chainBase = function () { return customNode || DEFAULT_NODE; };
  B.chainApi = function () { return B.chainBase() + "/api"; };
  B.chainWs = function () { return B.chainBase().replace(/^http/i, "ws") + "/api/v1/ws"; };
  B.chainWeb = function () { return B.chainBase(); };
  B.isCustomNode = function () { return !!customNode; };
  B.nodeLabel = function () {
    if (!customNode) return "mempool.space";
    try { return new URL(customNode).host; } catch (e) { return customNode; }
  };
  B.setNodeUrl = function (raw) {
    var v = B.validateNodeUrl(raw);
    if (v === null) return false;
    customNode = v;
    B.save({ nodeUrl: v });
    B.emit("node", v);
    return true;
  };

  // Theme: "auto" follows the device, "light" and "dark" override it
  var darkMq = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : { matches: false };
  B.themePref = B.load().theme === "light" || B.load().theme === "dark" ? B.load().theme : "auto";
  B.isDark = function () { return B.themePref === "dark" || (B.themePref === "auto" && darkMq.matches); };
  function paintTheme() {
    var root = document.documentElement;
    if (B.themePref === "auto") root.removeAttribute("data-theme"); else root.setAttribute("data-theme", B.themePref);
    root.setAttribute("data-resolved-theme", B.isDark() ? "dark" : "light");
    var m = document.querySelector('meta[name="color-scheme"]');
    if (m) m.setAttribute("content", B.themePref === "auto" ? "light dark" : B.themePref);
    var tc = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < tc.length; i++) {
      var dark = /dark/.test(tc[i].getAttribute("media") || "");
      if (B.themePref === "auto") tc[i].setAttribute("media", dark ? "(prefers-color-scheme: dark)" : "(prefers-color-scheme: light)");
      else tc[i].setAttribute("media", (dark === (B.themePref === "dark")) ? "all" : "not all");
    }
  }
  paintTheme();
  B.setTheme = function (t) {
    B.themePref = t === "light" || t === "dark" ? t : "auto";
    B.save({ theme: B.themePref }); paintTheme(); B.emit("theme", B.themePref);
  };
  if (darkMq.addEventListener) darkMq.addEventListener("change", function () { if (B.themePref === "auto") { paintTheme(); B.emit("theme", "auto"); } });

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

  B.download = function (name, text, type) {
    var a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: type || "text/plain" })); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  };
  // One CSV cell: quote when needed, and defuse a leading = + - @ so spreadsheets don't run it as a formula
  B.csv = function (rows) {
    return rows.map(function (r) {
      return r.map(function (c) {
        c = c == null ? "" : String(c);
        if ((/^[\t\r]/.test(c) || /^\s*[=+\-@|]/.test(c)) && !/^-\d+(?:\.\d+)?$/.test(c)) c = "'" + c;
        return /[",\n\r]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c;
      }).join(",");
    }).join("\r\n") + "\r\n";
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
  B.health = {};
  B.markHealth = function (key, ok, detail) {
    B.health[key] = { ok: !!ok, ts: Date.now(), detail: detail || "" };
  };

  // Display preferences: live browser tab title ticker & sats-first unit formatting
  B.isTabTicker = function () { return B.load().tabTicker !== false; };
  B.updateTitle = function () {
    if (!B.isTabTicker()) { document.title = "Bitline — Bitcoin"; return; }
    var p = B.spot ? B.spot() : B.price;
    var fee = B.chain && B.chain.fees && B.chain.fees.fastestFee;
    if (!(p > 0)) { document.title = "Bitline — Bitcoin"; return; }
    document.title = B.fmt.usd0(p) + (fee != null ? " · " + B.fmt.rate(fee) + " sat/vB" : "") + " · Bitline";
  };
  B.setTabTicker = function (on) {
    B.save({ tabTicker: !!on });
    B.updateTitle();
    B.emit("prefs", "tabTicker");
  };
  B.isSatsFirst = function () { return !!B.load().satsFirst; };
  B.setSatsFirst = function (on) {
    B.save({ satsFirst: !!on });
    B.emit("units", !!on);
  };
  B.fmtAmt = function (btc, dec) {
    var d = dec != null ? dec : 6;
    if (B.isSatsFirst()) return B.fmt.int(Math.round(btc * 1e8)) + " sats";
    return B.fmt.fixed(btc, d) + " BTC";
  };
  B.fmtAmtSub = function (btc, dec) {
    var d = dec != null ? dec : 6;
    if (B.isSatsFirst()) return B.fmt.fixed(btc, d) + " BTC";
    return B.fmt.int(Math.round(btc * 1e8)) + " sats";
  };
  B.on("chain", function (p) { if (p === "fees") B.updateTitle(); });
  B.on("currency", B.updateTitle);

  // BIP125 RBF & CPFP fee-bump calculator (pure consensus/relay math)
  B.calcFeeBump = function (parentVb, parentFeeSats, targetRate, childVb) {
    var pVb = Math.max(1, Number(parentVb) || 0);
    var pFee = Math.max(0, Number(parentFeeSats) || 0);
    var tRate = Math.max(1, Number(targetRate) || 1);
    var cVb = Math.max(60, Number(childVb) || 110);
    var curRate = pFee / pVb;
    // BIP125 Rule 4: replacement must pay >= 1 sat/vB * replacement_vsize more than original
    var rbfTotal = Math.max(Math.ceil(pVb * tRate), pFee + Math.ceil(pVb));
    var rbfExtra = Math.max(0, rbfTotal - pFee);
    var rbfRate = rbfTotal / pVb;
    // CPFP: package (parent + child) must achieve targetRate
    var pkgVb = pVb + cVb;
    var pkgTotal = Math.ceil(pkgVb * tRate);
    var cpfpChildFee = Math.max(Math.ceil(cVb * tRate), pkgTotal - pFee);
    var cpfpChildRate = cpfpChildFee / cVb;
    var cpfpPkgRate = (pFee + cpfpChildFee) / pkgVb;
    return {
      curRate: curRate,
      alreadyFast: curRate >= tRate,
      rbfTotal: rbfTotal,
      rbfExtra: rbfExtra,
      rbfRate: rbfRate,
      childVb: cVb,
      cpfpChildFee: cpfpChildFee,
      cpfpChildRate: cpfpChildRate,
      cpfpPkgRate: cpfpPkgRate
    };
  };
})();
