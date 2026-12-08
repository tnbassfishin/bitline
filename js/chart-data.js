/* Bitline chart data & quantitative math engine: batched live feeds, static datasets, and indicator primitives. */
(function () {
  "use strict";
  var B = window.Bitline;
  var DAY = 86400;
  var GENESIS = Date.UTC(2009, 0, 3) / 1000;
  var HALVINGS = [
    Date.UTC(2009, 0, 3) / 1000,   // Era 0: 50 BTC
    Date.UTC(2012, 10, 28) / 1000, // Era 1: 25 BTC
    Date.UTC(2016, 6, 9) / 1000,   // Era 2: 12.5 BTC
    Date.UTC(2020, 4, 11) / 1000,  // Era 3: 6.25 BTC
    Date.UTC(2024, 3, 20) / 1000,  // Era 4: 3.125 BTC
    Date.UTC(2028, 3, 17) / 1000,  // Era 5 (est): 1.5625 BTC
    Date.UTC(2032, 3, 15) / 1000,  // Era 6 (est): 0.78125 BTC
    Date.UTC(2036, 3, 12) / 1000   // Era 7 (est): 0.390625 BTC
  ];
  var RDAYS = { "7days": 7, "30days": 30, "90days": 90, "180days": 180, "1year": 365, "2years": 730, "5years": 1825, "10years": 3650, all: 0 };
  var STALE = 5 * 60e3;

  function dayTs(t) { return Math.floor(t / DAY) * DAY; }

  // Deterministic Bitcoin protocol supply & daily issuance schedule (for future projections & fallbacks)
  function eraAt(t) {
    for (var i = HALVINGS.length - 1; i >= 0; i--) if (t >= HALVINGS[i]) return i;
    return 0;
  }
  function dailyIssuanceAt(t) {
    if (t < GENESIS) return 0;
    var e = eraAt(t);
    return 144 * 50 / Math.pow(2, e);
  }
  function supplyAt(t) {
    if (t <= GENESIS) return 0;
    var total = 0;
    for (var i = 0; i < HALVINGS.length; i++) {
      var t0 = HALVINGS[i], t1 = i + 1 < HALVINGS.length ? HALVINGS[i + 1] : t0 + 1460 * DAY;
      var eraMax = 210000 * (50 / Math.pow(2, i));
      if (t >= t1) { total += eraMax; }
      else {
        var frac = Math.max(0, Math.min(1, (t - t0) / (t1 - t0)));
        total += eraMax * frac;
        break;
      }
    }
    return Math.min(21000000, total);
  }

  // ── Cached data fetchers ──
  var memo = {};
  function cached(key, ttl, fn) {
    var hit = memo[key];
    if (hit && Date.now() - hit.t < ttl) return hit.p;
    var p = Promise.resolve().then(fn);
    memo[key] = { t: Date.now(), p: p };
    p.catch(function () { if (memo[key] && memo[key].p === p) delete memo[key]; });
    return p;
  }

  // Single batched CoinMetrics BTC fetch powering ~75 charts at once
  function getCmBtc() {
    return cached("cm_btc", STALE, function () {
      var metrics = "PriceUSD,CapMrktCurUSD,CapMVRVCur,SplyCur,IssTotNtv,IssTotUSD,FeeTotNtv,HashRate";
      var url = "https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=" + metrics + "&frequency=1d&page_size=10000&start_time=2010-07-18";
      return B.getJSON(url).then(function (j) {
        var rows = [];
        (j && j.data || []).forEach(function (d) {
          var t = Date.parse(d.time) / 1000;
          var price = +d.PriceUSD;
          if (!isFinite(t) || !(price > 0)) return;
          var mvrv = d.CapMVRVCur != null ? +d.CapMVRVCur : NaN;
          var supply = d.SplyCur != null ? +d.SplyCur : supplyAt(t);
          var mcap = d.CapMrktCurUSD != null ? +d.CapMrktCurUSD : price * supply;
          var rp = mvrv > 0 ? price / mvrv : NaN;
          var rcap = mvrv > 0 ? mcap / mvrv : NaN;
          var issBtc = d.IssTotNtv != null ? +d.IssTotNtv : dailyIssuanceAt(t);
          var issUsd = d.IssTotUSD != null ? +d.IssTotUSD : issBtc * price;
          var feeBtc = d.FeeTotNtv != null ? +d.FeeTotNtv : NaN;
          var hashTh = d.HashRate != null ? +d.HashRate : NaN;
          rows.push({
            t: dayTs(t), price: price, mcap: mcap, mvrv: mvrv, supply: supply,
            issBtc: issBtc, issUsd: issUsd, feeBtc: feeBtc, hashTh: hashTh, rp: rp, rcap: rcap
          });
        });
        rows.sort(function (a, b) { return a.t - b.t; });
        if (rows.length < 10) throw new Error("empty cm");
        // Forward-fill trailing null mvrv/supply (CoinMetrics EOD lag on today's row)
        for (var i = 1; i < rows.length; i++) {
          if (!isFinite(rows[i].mvrv) && isFinite(rows[i - 1].rp) && rows[i - 1].rp > 0) {
            rows[i].rp = rows[i - 1].rp;
            rows[i].mvrv = rows[i].price / rows[i].rp;
            rows[i].rcap = rows[i].rp * rows[i].supply;
          }
          if (!isFinite(rows[i].hashTh) && isFinite(rows[i - 1].hashTh)) rows[i].hashTh = rows[i - 1].hashTh;
          if (!isFinite(rows[i].feeBtc) && isFinite(rows[i - 1].feeBtc)) rows[i].feeBtc = rows[i - 1].feeBtc;
        }
        return rows;
      }).catch(function () {
        // Fallback to Bitline's cached daily price history if CoinMetrics is unavailable
        return getDailyPriceFallback().then(function (pts) {
          return pts.map(function (p) {
            var t = dayTs(p[0]), price = p[1], sup = supplyAt(t), iss = dailyIssuanceAt(t);
            return { t: t, price: price, mcap: price * sup, mvrv: NaN, supply: sup, issBtc: iss, issUsd: iss * price, feeBtc: NaN, hashTh: NaN, rp: NaN, rcap: NaN };
          });
        });
      });
    });
  }

  function getDailyPriceFallback() {
    if (B.stats && B.stats.history && B.stats.history.length > 50) {
      return Promise.resolve(B.stats.history.slice());
    }
    return B.getJSON("https://api.blockchain.info/charts/market-price?timespan=all&sampled=false&format=json&cors=true").then(function (j) {
      var v = (j.values || []).filter(function (p) { return p.y > 0; }).map(function (p) { return [dayTs(p.x), p.y]; });
      if (v.length < 10) throw new Error("empty");
      return v;
    });
  }

  function getCmUsdt() {
    return cached("cm_usdt", STALE, function () {
      var url = "https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=usdt&metrics=SplyCur,CapMrktCurUSD&frequency=1d&page_size=10000&start_time=2015-01-01";
      return B.getJSON(url).then(function (j) {
        var rows = (j && j.data || []).map(function (d) {
          var t = Date.parse(d.time) / 1000, v = +(d.SplyCur || d.CapMrktCurUSD);
          return [dayTs(t), v];
        }).filter(function (p) { return isFinite(p[0]) && p[1] > 0; }).sort(function (a, b) { return a[0] - b[0]; });
        if (rows.length < 10) throw new Error("empty usdt");
        return rows;
      });
    });
  }

  function getFng() {
    return cached("fng_all", STALE, function () {
      return B.getJSON("https://api.alternative.me/fng/?limit=0").then(function (j) {
        var rows = (j && j.data || []).map(function (d) {
          return [dayTs(+d.timestamp), +d.value];
        }).filter(function (p) { return isFinite(p[0]) && isFinite(p[1]); }).sort(function (a, b) { return a[0] - b[0]; });
        if (rows.length < 2) throw new Error("empty fng");
        return rows;
      });
    });
  }

  function getDifficultyAll() {
    return cached("bc_diff_all", STALE, function () {
      return B.getJSON("https://api.blockchain.info/charts/difficulty?timespan=all&sampled=false&format=json&cors=true").then(function (j) {
        var v = (j.values || []).filter(function (p) { return p.y > 0; }).map(function (p) { return [dayTs(p.x), p.y]; });
        if (v.length < 5) throw new Error("empty diff");
        return v;
      }).catch(function () {
        return B.getJSON("https://mempool.space/api/v1/mining/hashrate/3y").then(function (j) {
          return (j.difficulty || []).map(function (p) { return [dayTs(p.time), p.difficulty]; });
        });
      });
    });
  }

  // Local static JSON datasets refreshed daily by GitHub Actions (data/macro.json, onchain.json, hodl.json, etf.json)
  function getLocal(name) {
    return cached("local_" + name, 60 * 60e3, function () {
      return fetch("data/" + name + ".json").then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      });
    });
  }

  // Blockchain.info + mempool.space fallback (for existing network charts)
  function ms(path, iv) {
    return cached("ms_" + path + "_" + iv, 60e3, function () {
      return B.getJSON("https://mempool.space/api/v1/mining/" + path + "/" + iv);
    });
  }
  var BLOCKS_DAY = 144;
  var ALT = {
    hash: function (iv) { return ms("hashrate", iv).then(function (j) { return (j.hashrates || []).map(function (p) { return [p.timestamp, p.avgHashrate]; }); }); },
    diff: function (iv) { return ms("hashrate", iv).then(function (j) { return (j.difficulty || []).map(function (p) { return [p.time, p.difficulty]; }); }); },
    price: function (iv) { return ms("blocks/rewards", iv).then(function (j) { return j.map(function (p) { return [p.timestamp, p.USD]; }); }); },
    mcap: function (iv) { return ms("blocks/rewards", iv).then(function (j) { return j.map(function (p) { return [p.timestamp, p.USD * B.supply(p.avgHeight) / 1e8]; }); }); },
    supply: function (iv) { return ms("blocks/rewards", iv).then(function (j) { return j.map(function (p) { return [p.timestamp, B.supply(p.avgHeight) / 1e8]; }); }); },
    rev: function (iv) { return ms("blocks/rewards", iv).then(function (j) { return j.map(function (p) { return [p.timestamp, p.avgRewards / 1e8 * p.USD * BLOCKS_DAY]; }); }); },
    fees: function (iv) { return ms("blocks/fees", iv).then(function (j) { return j.map(function (p) { return [p.timestamp, p.avgFees / 1e8 * p.USD * BLOCKS_DAY]; }); }); },
    size: function (iv) { return ms("blocks/sizes-weights", iv).then(function (j) { return (j.sizes || []).map(function (p) { return [p.timestamp, p.avgSize / 1e6]; }); }); }
  };

  function getBc(id, name, range, mul) {
    var key = "bc_" + name + "_" + range;
    return cached(key, STALE, function () {
      var url = "https://api.blockchain.info/charts/" + name + "?timespan=" + range + "&sampled=true&format=json&cors=true";
      return B.getJSON(url).then(function (j) {
        var v = (j.values || []).map(function (p) { return [p.x, p.y * (mul || 1)]; });
        if (v.length < 2) throw new Error("empty");
        return v;
      }).catch(function (e) {
        if (!ALT[id]) throw e;
        var iv = { "7days": "1m", "30days": "1m", "90days": "3m", "180days": "6m", "1year": "1y", "2years": "2y", "5years": "3y", "10years": "3y", all: "3y" }[range] || "1y";
        return ALT[id](iv);
      });
    });
  }

  function getLn(range, key, mul) {
    var DAYS = RDAYS[range];
    var order = DAYS && DAYS <= 365 ? ["1y", "2y", "3y", "all"] : DAYS && DAYS <= 730 ? ["2y", "3y", "all"] : ["all", "3y", "2y"];
    function fetchIv(iv) {
      return cached("ln_" + iv, STALE, function () {
        return B.getJSON("https://mempool.space/api/v1/lightning/statistics/" + iv).then(function (j) {
          if (!Array.isArray(j) || j.length < 2) throw new Error("empty");
          return j;
        });
      });
    }
    return order.reduce(function (p, iv) {
      return p.then(function (got) {
        if (got && got.length > 1) return got;
        return fetchIv(iv).catch(function () { return got; });
      });
    }, Promise.resolve(null)).then(function (j) {
      var rows = (j || []).filter(function (p) { return p && +p.added > 0; }).sort(function (a, b) { return +a.added - +b.added; });
      if (rows.length < 2) throw new Error("empty");
      if (DAYS) {
        var anchor = Math.min(Date.now() / 1000, +rows[rows.length - 1].added);
        var trimmed = rows.filter(function (q) { return +q.added >= anchor - DAYS * DAY; });
        rows = trimmed.length >= 2 ? trimmed : rows.slice(-Math.min(rows.length, 7));
      }
      return rows.map(function (p) {
        var v = key === "nodes" ? (p.node_count != null ? +p.node_count : (+p.tor_nodes || 0) + (+p.clearnet_nodes || 0) + (+p.unannounced_nodes || 0) + (+p.clearnet_tor_nodes || 0)) : +p[key];
        return [+p.added, v * (mul || 1)];
      });
    });
  }

  // ── Math & indicator primitives ──
  function sma(pts, n) {
    var out = [], sum = 0;
    for (var i = 0; i < pts.length; i++) {
      sum += pts[i][1];
      if (i >= n) sum -= pts[i - n][1];
      if (i >= n - 1) out.push([pts[i][0], sum / n]);
    }
    return out;
  }

  function rollingStd(pts, n) {
    var out = [], sum = 0, sum2 = 0;
    for (var i = 0; i < pts.length; i++) {
      var v = pts[i][1];
      sum += v; sum2 += v * v;
      if (i >= n) { var old = pts[i - n][1]; sum -= old; sum2 -= old * old; }
      if (i >= n - 1) {
        var mean = sum / n;
        out.push([pts[i][0], Math.sqrt(Math.max(0, sum2 / n - mean * mean))]);
      }
    }
    return out;
  }

  function rsi(pts, period) {
    period = period || 14;
    if (pts.length <= period) return [];
    var out = [], avgGain = 0, avgLoss = 0;
    for (var i = 1; i <= period; i++) {
      var d = pts[i][1] - pts[i - 1][1];
      if (d > 0) avgGain += d; else avgLoss -= d;
    }
    avgGain /= period; avgLoss /= period;
    out.push([pts[period][0], avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss)]);
    for (i = period + 1; i < pts.length; i++) {
      var ch = pts[i][1] - pts[i - 1][1];
      avgGain = (avgGain * (period - 1) + (ch > 0 ? ch : 0)) / period;
      avgLoss = (avgLoss * (period - 1) + (ch < 0 ? -ch : 0)) / period;
      out.push([pts[i][0], avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss)]);
    }
    return out;
  }

  function monthlyCloses(pts) {
    var map = {};
    pts.forEach(function (p) {
      var d = new Date(p[0] * 1000);
      var k = d.getUTCFullYear() * 12 + d.getUTCMonth();
      map[k] = p;
    });
    return Object.keys(map).map(Number).sort(function (a, b) { return a - b; }).map(function (k) { return map[k]; });
  }

  function quarterlyCloses(pts) {
    var map = {};
    pts.forEach(function (p) {
      var d = new Date(p[0] * 1000);
      var k = d.getUTCFullYear() * 4 + Math.floor(d.getUTCMonth() / 3);
      map[k] = p;
    });
    return Object.keys(map).map(Number).sort(function (a, b) { return a - b; }).map(function (k) { return map[k]; });
  }

  function yearlyOHLC(pts) {
    var map = {};
    pts.forEach(function (p) {
      var y = new Date(p[0] * 1000).getUTCFullYear();
      var b = map[y];
      if (!b) map[y] = { time: Date.UTC(y, 0, 1) / 1000, open: p[1], high: p[1], low: p[1], close: p[1] };
      else { if (p[1] > b.high) b.high = p[1]; if (p[1] < b.low) b.low = p[1]; b.close = p[1]; }
    });
    return Object.keys(map).map(Number).sort(function (a, b) { return a - b; }).map(function (y) { return map[y]; });
  }

  // Power law fit: log10(price) = a + b * log10(days since Genesis)
  function fitPowerLaw(pts) {
    var xs = [], ys = [];
    pts.forEach(function (p) {
      var d = (p[0] - GENESIS) / DAY;
      if (d > 500 && p[1] > 0) { xs.push(Math.log10(d)); ys.push(Math.log10(p[1])); }
    });
    if (xs.length < 30) return { a: -17.01, b: 5.82, lo: -0.45, hi: 0.72, sigma: 0.25 };
    var mx = 0, my = 0;
    for (var i = 0; i < xs.length; i++) { mx += xs[i]; my += ys[i]; }
    mx /= xs.length; my /= xs.length;
    var sxy = 0, sxx = 0;
    for (i = 0; i < xs.length; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) * (xs[i] - mx); }
    var b = sxy / (sxx || 1), a = my - b * mx, res = [], varSum = 0;
    for (i = 0; i < xs.length; i++) { var r = ys[i] - (a + b * xs[i]); res.push(r); varSum += r * r; }
    res.sort(function (p, q) { return p - q; });
    return {
      a: a, b: b,
      lo: res[Math.floor(res.length * 0.02)],
      hi: res[Math.floor(res.length * 0.98)],
      sigma: Math.sqrt(varSum / xs.length),
      evalAt: function (t) {
        var d = Math.max(10, (t - GENESIS) / DAY);
        return Math.pow(10, a + b * Math.log10(d));
      }
    };
  }

  // Original Rainbow log-regression fit: log10(price) = a * ln(days) + b
  function fitLogRainbow(pts) {
    var xs = [], ys = [];
    pts.forEach(function (p) {
      var d = (p[0] - GENESIS) / DAY;
      if (d > 500 && p[1] > 0) { xs.push(Math.log(d)); ys.push(Math.log10(p[1])); }
    });
    if (xs.length < 30) return { a: 2.53, b: -17.0, sigma: 0.28, evalAt: function (t) { return Math.pow(10, 2.53 * Math.log(Math.max(10, (t - GENESIS) / DAY)) - 17); } };
    var mx = 0, my = 0;
    for (var i = 0; i < xs.length; i++) { mx += xs[i]; my += ys[i]; }
    mx /= xs.length; my /= xs.length;
    var sxy = 0, sxx = 0;
    for (i = 0; i < xs.length; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) * (xs[i] - mx); }
    var a = sxy / (sxx || 1), b = my - a * mx, varSum = 0;
    for (i = 0; i < xs.length; i++) { var r = ys[i] - (a * xs[i] + b); varSum += r * r; }
    var sigma = Math.sqrt(varSum / xs.length);
    return {
      a: a, b: b, sigma: sigma,
      evalAt: function (t) { return Math.pow(10, a * Math.log(Math.max(10, (t - GENESIS) / DAY)) + b); }
    };
  }

  // Percentile rank [0..1] of each value in array
  function percentileRanks(vals) {
    var indexed = vals.map(function (v, i) { return [v, i]; }).filter(function (x) { return isFinite(x[0]); });
    indexed.sort(function (a, b) { return a[0] - b[0]; });
    var out = new Array(vals.length);
    var n = Math.max(1, indexed.length - 1);
    for (var i = 0; i < indexed.length; i++) out[indexed[i][1]] = i / n;
    return out;
  }

  // Align two [[t,v]] series by day, forward-filling B up to maxGapDays (handles market weekends/holidays)
  function alignByDay(a, b, maxGapDays) {
    maxGapDays = maxGapDays == null ? 7 : maxGapDays;
    if (!a.length || !b.length) return [];
    var out = [], j = 0, maxGap = maxGapDays * DAY;
    for (var i = 0; i < a.length; i++) {
      var ta = dayTs(a[i][0]);
      while (j + 1 < b.length && dayTs(b[j + 1][0]) <= ta) j++;
      var tb = dayTs(b[j][0]);
      if (tb <= ta && ta - tb <= maxGap && isFinite(b[j][1])) {
        out.push([ta, a[i][1], b[j][1]]);
      }
    }
    return out;
  }

  // Slice any [[t,v]] or [{time,...}] array by Bitline range key; preserves future points (t > now)
  function sliceRange(arr, range) {
    var days = RDAYS[range];
    if (!days || !arr || !arr.length) return arr || [];
    var now = Date.now() / 1000;
    var anchor = now;
    for (var i = arr.length - 1; i >= 0; i--) {
      var t = Array.isArray(arr[i]) ? arr[i][0] : arr[i].time;
      if (t <= now + DAY) { anchor = t; break; }
    }
    var from = anchor - days * DAY;
    var sliced = arr.filter(function (p) { return (Array.isArray(p) ? p[0] : p.time) >= from; });
    return sliced.length >= 2 ? sliced : arr.slice(-Math.min(arr.length, 30));
  }

  // Dual-theme perceptual ramp: deep printed mineral inks on light archival paper, luminous inks on warm obsidian
  var RAMP_DARK = [
    [74, 144, 217],   // 0.00 Cold Steel Blue
    [64, 178, 176],   // 0.20 Verdigris Teal
    [79, 184, 98],    // 0.40 Sage Green
    [217, 176, 74],   // 0.60 Ochre Gold
    [247, 147, 26],   // 0.80 Bitcoin Amber
    [224, 93, 82]     // 1.00 Vermilion Red
  ];
  var RAMP_LIGHT = [
    [36, 87, 138],    // 0.00 Prussian Blue
    [27, 110, 104],   // 0.20 Mineral Teal
    [38, 107, 58],    // 0.40 Pine Green
    [154, 107, 20],   // 0.60 Dark Ochre
    [196, 98, 0],     // 0.80 Burnt Amber
    [181, 43, 39]     // 1.00 Archival Vermilion
  ];
  function thermalColor(p) {
    p = Math.max(0, Math.min(1, isFinite(p) ? p : 0.5));
    var isDark = document.documentElement.getAttribute("data-resolved-theme") === "dark";
    var ramp = isDark ? RAMP_DARK : RAMP_LIGHT;
    var x = p * (ramp.length - 1), i = Math.min(ramp.length - 2, Math.floor(x)), f = x - i;
    var a = ramp[i], b = ramp[i + 1];
    var r = Math.round(a[0] + (b[0] - a[0]) * f);
    var g = Math.round(a[1] + (b[1] - a[1]) * f);
    var bl = Math.round(a[2] + (b[2] - a[2]) * f);
    return "#" + ((1 << 24) + (r << 16) + (g << 8) + bl).toString(16).slice(1);
  }

  // Build future timestamps matching daily bar spacing (prevents Lightweight Charts index-axis kink at present boundary)
  function futureTimestamps(lastT, years, stepDays) {
    stepDays = stepDays || 1;
    var out = [], endT = lastT + years * 365.25 * DAY;
    for (var t = lastT + stepDays * DAY; t <= endT; t += stepDays * DAY) out.push(dayTs(t));
    return out;
  }

  // Lookup map from [[t, v]]
  function toMap(pts) {
    var m = Object.create(null);
    for (var i = 0; i < pts.length; i++) m[dayTs(pts[i][0])] = pts[i][1];
    return m;
  }

  B.chartData = {
    DAY: DAY, GENESIS: GENESIS, HALVINGS: HALVINGS, RDAYS: RDAYS,
    dayTs: dayTs, eraAt: eraAt, dailyIssuanceAt: dailyIssuanceAt, supplyAt: supplyAt,
    getCmBtc: getCmBtc, getCmUsdt: getCmUsdt, getFng: getFng,
    getDifficultyAll: getDifficultyAll, getLocal: getLocal,
    getBc: getBc, getLn: getLn,
    sma: sma, rollingStd: rollingStd, rsi: rsi,
    monthlyCloses: monthlyCloses, quarterlyCloses: quarterlyCloses, yearlyOHLC: yearlyOHLC,
    fitPowerLaw: fitPowerLaw, fitLogRainbow: fitLogRainbow,
    percentileRanks: percentileRanks, alignByDay: alignByDay,
    sliceRange: sliceRange, thermalColor: thermalColor,
    futureTimestamps: futureTimestamps, toMap: toMap
  };
})();
