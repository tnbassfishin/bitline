/* Bitline stats: long price history, valuation models, market data and Lightning. */
(function () {
  "use strict";
  var B = window.Bitline;
  var S = B.stats = {
    history: null,   // [[unixSeconds, price], ...] daily, oldest first
    gecko: null,     // CoinGecko market data
    dominance: null, // % of total crypto market cap
    bc: null,        // blockchain.info 24h stats
    ln: null,        // Lightning network stats
    hr: null,        // hashrate history [[t, h/s], ...]
    models: null     // values worked out from history
  };
  var GENESIS = Date.UTC(2009, 0, 3) / 1000;
  var HKEY = "bitline-history";

  // Remember the last good copy of slow data, so a source that is down shows old numbers instead of blanks
  var KEEP = { gecko: "gecko", dominance: "dominance", bc: "bc", ln: "ln", hr: "hr" }, SKEY = "bitline.last.";
  function changed(part) {
    if (KEEP[part] && S[part] != null) { try { localStorage.setItem(SKEY + part, JSON.stringify({ t: Date.now(), v: S[part] })); } catch (e) {} }
    B.emit("stats", part);
  }
  function restore() {
    Object.keys(KEEP).forEach(function (k) {
      try {
        var c = JSON.parse(localStorage.getItem(SKEY + k) || "null");
        if (c && c.v != null && Date.now() - c.t < 24 * 3600e3 && S[k] == null) S[k] = c.v;
      } catch (e) {}
    });
  }

  // ── Price history ──
  function fromCache() {
    try {
      var c = JSON.parse(localStorage.getItem(HKEY) || "null");
      if (c && c.v && c.v.length > 1000 && Date.now() - c.t < 3600e3) return c.v;
    } catch (e) {}
    return null;
  }
  function toCache(v) { try { localStorage.setItem(HKEY, JSON.stringify({ t: Date.now(), v: v })); } catch (e) {} }

  function fromBlockchainInfo() {
    return B.getJSON("https://api.blockchain.info/charts/market-price?timespan=all&sampled=false&format=json&cors=true")
      .then(function (j) {
        var v = (j.values || []).filter(function (p) { return p.y > 0; }).map(function (p) { return [p.x, p.y]; });
        if (v.length < 1000) throw new Error("short history");
        return v;
      });
  }
  // Kraken fallback: weekly candles back to 2013 joined to daily candles for the last two years.
  function fromKraken() {
    var url = "https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=";
    function rows(j) { var k = Object.keys(j.result).filter(function (x) { return x !== "last"; })[0]; return j.result[k].map(function (r) { return [r[0], +r[4]]; }); }
    return Promise.all([B.getJSON(url + 10080), B.getJSON(url + 1440)]).then(function (r) {
      var w = rows(r[0]), d = rows(r[1]), start = d.length ? d[0][0] : Infinity;
      return w.filter(function (p) { return p[0] < start; }).concat(d);
    });
  }
  function loadHistory() {
    var c = fromCache();
    if (c) { setHistory(c); return; }
    fromBlockchainInfo().catch(fromKraken).then(function (v) { toCache(v); setHistory(v); })
      .catch(function () { changed("history-failed"); });
  }
  function setHistory(v) { S.history = v; computeModels(); changed("history"); }

  // ── Models from history ──
  function mean(a) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return a.length ? s / a.length : null; }
  function computeModels() {
    var h = S.history;
    if (!h || !h.length) return;
    var closes = h.map(function (p) { return p[1]; });
    var m = {};
    var nowT = h[h.length - 1][0];
    function maSince(days) { // average close over the last N days, by time (history can mix daily and weekly points)
      if (h[0][0] > nowT - days * 86400) return null;
      return mean(h.filter(function (p) { return p[0] >= nowT - days * 86400; }).map(function (p) { return p[1]; }));
    }
    m.ma200d = maSince(200);
    m.ma200w = maSince(1400);
    m.ma50d = mean(closes.slice(-50));

    // Power law: log10(price) = a + b * log10(days since Genesis), least squares over the whole history
    var xs = [], ys = [];
    h.forEach(function (p) {
      var d = (p[0] - GENESIS) / 86400;
      if (d > 500 && p[1] > 0) { xs.push(Math.log10(d)); ys.push(Math.log10(p[1])); }
    });
    var mx = mean(xs), my = mean(ys), sxy = 0, sxx = 0;
    for (var i = 0; i < xs.length; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) * (xs[i] - mx); }
    var b = sxy / sxx, a = my - b * mx, res = [];
    for (i = 0; i < xs.length; i++) res.push(ys[i] - (a + b * xs[i]));
    res.sort(function (p, q) { return p - q; });
    m.pl = { a: a, b: b, lo: res[Math.floor(res.length * 0.02)], hi: res[Math.floor(res.length * 0.98)] };

    // All-time high from daily prices
    var ath = h.reduce(function (best, p) { return p[1] > best[1] ? p : best; }, h[0]);
    m.athDaily = { price: ath[1], t: ath[0] };

    // Month-end closes and monthly returns
    var months = {};
    h.forEach(function (p) { var d = new Date(p[0] * 1000); months[d.getUTCFullYear() * 12 + d.getUTCMonth()] = p[1]; });
    var keys = Object.keys(months).map(Number).sort(function (x, y) { return x - y; });
    m.monthly = {};
    for (i = 1; i < keys.length; i++) {
      if (keys[i] - keys[i - 1] !== 1) continue;
      var y = Math.floor(keys[i] / 12), mo = keys[i] % 12;
      (m.monthly[y] = m.monthly[y] || {})[mo] = months[keys[i]] / months[keys[i - 1]] - 1;
    }
    m.yearClose = {};
    keys.forEach(function (k) { m.yearClose[Math.floor(k / 12)] = months[k]; });
    S.models = m;
  }

  S.powerLaw = function (t) {
    var pl = S.models && S.models.pl;
    if (!pl) return null;
    var lx = Math.log10((t - GENESIS) / 86400), mid = pl.a + pl.b * lx;
    return { fair: Math.pow(10, mid), low: Math.pow(10, mid + pl.lo), high: Math.pow(10, mid + pl.hi) };
  };
  // Current price: the live Kraken price, or CoinGecko's when Kraken is unreachable
  B.spot = function () {
    return B.price || (S.gecko && S.gecko.current_price && S.gecko.current_price.usd) || null;
  };
  // Price closest to a moment, from daily history
  S.priceAt = function (t) {
    var h = S.history;
    if (!h || !h.length || t < h[0][0] - 86400) return null;
    if (t <= h[0][0]) return h[0][1];
    var lo = 0, hi = h.length - 1; // last point at or before t
    while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (h[mid][0] <= t) lo = mid; else hi = mid - 1; }
    return h[lo][1];
  };
  // Change from n days ago to now
  S.changeSince = function (days, now) {
    var h = S.history;
    if (!h || !now) return null;
    var p = S.priceAt(Date.now() / 1000 - days * 86400);
    return p ? (now / p - 1) * 100 : null;
  };

  // ── Live market and network data ──
  function workerProxy(feed) {
    var base = window.BITLINE_PUSH && window.BITLINE_PUSH.url;
    return base ? base.replace(/\/$/, "") + "/proxy/" + feed : null;
  }
  function loadGecko() {
    var pBtc = workerProxy("coingecko-btc"), pGlob = workerProxy("coingecko-global");
    B.getJSON("https://api.coingecko.com/api/v3/coins/bitcoin?localization=false&tickers=false&community_data=false&developer_data=false&sparkline=false")
      .catch(function (e) { if (pBtc) return B.getJSON(pBtc); throw e; })
      .then(function (j) { S.gecko = j.market_data; changed("gecko"); }).catch(function () {});
    B.getJSON("https://api.coingecko.com/api/v3/global")
      .catch(function (e) { if (pGlob) return B.getJSON(pGlob); throw e; })
      .then(function (j) { S.dominance = j.data.market_cap_percentage.btc; changed("dominance"); }).catch(function () {});
  }
  function loadBc() {
    B.getJSON("https://api.blockchain.info/stats?cors=true").then(function (j) { S.bc = j; changed("bc"); }).catch(function () {});
  }
  var lnTries = 0;
  function loadLn() {
    var api = B.chainApi();
    B.getJSON(api + "/v1/lightning/statistics/latest").then(function (j) {
      if (!j || !j.latest || !(j.latest.total_capacity > 0)) throw 0;
      lnTries = 0; S.ln = j.latest; changed("ln");
    }).catch(function () {
      return B.getJSON(api + "/v1/lightning/statistics/1y").then(function (arr) {
        var r = Array.isArray(arr) && arr.length ? arr.reduce(function (a, b) { return +b.added > +a.added ? b : a; }, arr[0]) : null;
        if (!r || !(r.total_capacity > 0)) throw 0;
        var nodes = r.node_count != null ? +r.node_count : (+r.tor_nodes || 0) + (+r.clearnet_nodes || 0) + (+r.unannounced_nodes || 0) + (+r.clearnet_tor_nodes || 0);
        lnTries = 0;
        S.ln = {
          total_capacity: +r.total_capacity,
          channel_count: +r.channel_count,
          avg_capacity: r.channel_count ? +r.total_capacity / +r.channel_count : 0,
          node_count: nodes,
          tor_nodes: +r.tor_nodes || 0,
          clearnet_nodes: +r.clearnet_nodes || 0
        };
        changed("ln");
      });
    }).catch(function () {
      if (!S.ln && ++lnTries <= 4) setTimeout(loadLn, 8000 * lnTries);
    });
  }
  function loadHr() {
    B.getJSON(B.chainApi() + "/v1/mining/hashrate/3m").then(function (j) {
      S.hr = (j.hashrates || []).map(function (p) { return [p.timestamp, p.avgHashrate]; });
      changed("hr");
    }).catch(function () {});
  }

  // Exchange rates: Kraken's bitcoin prices in each currency, relative to the dollar price
  function loadFx() {
    var cs = B.currencies.filter(function (c) { return c !== "USD"; });
    B.getJSON("https://api.kraken.com/0/public/Ticker?pair=" + ["XBTUSD"].concat(cs.map(function (c) { return "XBT" + c; })).join(","))
      .then(function (j) {
        var r = j.result || {}, last = {};
        Object.keys(r).forEach(function (k) {
          ["USD"].concat(cs).forEach(function (c) { if (k.slice(-3) === c && /XBT/.test(k)) last[c] = +r[k].c[0]; });
        });
        if (!(last.USD > 0)) return;
        cs.forEach(function (c) { if (last[c] > 0) B.fx[c] = last[c] / last.USD; });
        B.applyCurrency();
      }).catch(function () {});
  }
  if (B.blockedFrame && B.blockedFrame()) return;
  restore();
  B.curPref = B.load().cur || "USD";
  loadFx(); setInterval(loadFx, 10 * 60e3);
  loadHistory(); loadGecko(); loadBc(); loadLn(); loadHr();
  setInterval(loadGecko, 5 * 60e3);
  setInterval(loadBc, 10 * 60e3);
  setInterval(loadLn, 60 * 60e3);
  setInterval(loadHr, 30 * 60e3);
  setInterval(function () { try { localStorage.removeItem(HKEY); } catch (e) {} loadHistory(); }, 3600e3);
})();
