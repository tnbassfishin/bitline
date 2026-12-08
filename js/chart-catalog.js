/* Bitline chart catalog: 140 Bitcoin projection, indicator, on-chain, cycle, halving, S2F, performance, mining, MA, macro, HODL, ETF and network charts. */
(function () {
  "use strict";
  var B = window.Bitline, F = B.fmt, D = B.chartData;
  var DAY = D.DAY, GENESIS = D.GENESIS, HALVINGS = D.HALVINGS;

  // ── Formatters ──
  function compact(n, pre, suf) {
    if (!isFinite(n)) return "—";
    var a = Math.abs(n), u = [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]];
    for (var i = 0; i < u.length; i++) if (a >= u[i][0]) return pre + (n / u[i][0]).toFixed(a / u[i][0] >= 100 ? 0 : 2) + u[i][1] + suf;
    return pre + (a >= 100 ? n.toFixed(0) : a >= 1 ? n.toFixed(2) : n.toFixed(4)) + suf;
  }
  var fUsd = function (v) { return compact(v * B.cur.rate, F.sym(), ""); };
  var fPrice = function (v) {
    if (!isFinite(v)) return "—";
    var x = v * B.cur.rate, a = Math.abs(x);
    if (a >= 100) return F.sym() + F.int(Math.round(x));
    if (a >= 1) return F.sym() + x.toFixed(2);
    return F.sym() + x.toFixed(4);
  };
  var fNum = function (v) { return compact(v, "", ""); };
  var fDec = function (d) { return function (v) { return isFinite(v) ? v.toFixed(d) : "—"; }; };
  var fPct = function (d) { return function (v) { return isFinite(v) ? (v >= 0 ? "+" : "") + v.toFixed(d == null ? 1 : d) + "%" : "—"; }; };
  var fPctU = function (d) { return function (v) { return isFinite(v) ? v.toFixed(d == null ? 1 : d) + "%" : "—"; }; };
  var fBtc = function (v) { return compact(v, "", " BTC"); };
  var fBtcM = function (v) { return isFinite(v) ? (v / 1e6).toFixed(3) + "M BTC" : "—"; };
  var fHash = function (v) {
    var u = ["H/s", "kH/s", "MH/s", "GH/s", "TH/s", "PH/s", "EH/s", "ZH/s"], i = 0;
    while (Math.abs(v) >= 1000 && i < u.length - 1) { v /= 1000; i++; }
    return v.toFixed(Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2) + " " + u[i];
  };
  var fMult = function (v) { return isFinite(v) ? v.toFixed(2) + "×" : "—"; };
  var fOz = function (v) { return isFinite(v) ? v.toFixed(2) + " oz" : "—"; };
  var fSats = function (v) { return isFinite(v) ? F.int(Math.round(v)) + " sats" : "—"; };

  // Dual-theme archival chart ink tokens (resolved via B.css() at render time)
  var C = {
    price: "var(--ch-price)",
    btc: "var(--ch-amber)",
    up: "var(--ch-green)",
    down: "var(--ch-red)",
    blue: "var(--ch-blue)",
    cyan: "var(--ch-teal)",
    teal: "var(--ch-teal)",
    gold: "var(--ch-ochre)",
    amber: "var(--ch-amber)",
    violet: "var(--ch-violet)",
    pink: "var(--ch-red)",
    slate: "var(--ch-slate)",
    muted: "var(--label-3)"
  };
  var RAINBOW = ["var(--ch-blue)", "var(--ch-teal)", "var(--ch-green)", "var(--ch-olive)", "var(--ch-ochre)", "var(--ch-amber)", "var(--ch-red)"];

  function modelVerdict(modelVal, spotVal, label) {
    if (!(modelVal > 0 && spotVal > 0)) return null;
    var diff = (spotVal / modelVal - 1) * 100;
    return {
      val: fPrice(modelVal),
      sub: (diff >= 0 ? "+" : "") + diff.toFixed(0) + "% vs " + (label || "model"),
      cls: diff <= 0 ? "pos" : "neg"
    };
  }
  function bandVerdict(spotVal, thresholds, names) {
    var idx = 0;
    for (var i = 0; i < thresholds.length; i++) if (spotVal >= thresholds[i]) idx = i;
    return {
      val: names[idx] || "Fair",
      sub: "Spot " + fPrice(spotVal),
      cls: idx <= 2 ? "pos" : idx >= 5 ? "neg" : ""
    };
  }

  var CATEGORIES = [
    { id: "all", label: "All" },
    { id: "projections", label: "Price Projections" },
    { id: "indicators", label: "Indicators" },
    { id: "onchain", label: "On-Chain" },
    { id: "cycles", label: "Price Over Time" },
    { id: "halving", label: "Halving" },
    { id: "s2f", label: "Stock to Flow" },
    { id: "performance", label: "Performance" },
    { id: "mining", label: "Mining" },
    { id: "ma", label: "Moving Averages" },
    { id: "macro", label: "Macro" },
    { id: "hodl", label: "HODL Waves" },
    { id: "other", label: "Market, ETF & Network" }
  ];

  // Shared helpers for models
  function cmPrices(rows) { return rows.map(function (r) { return [r.t, r.price]; }); }
  function s2fRatio(rows) {
    // 365-day rolling issuance for smooth S2F
    var out = [], sum = 0;
    for (var i = 0; i < rows.length; i++) {
      sum += rows[i].issBtc;
      if (i >= 365) sum -= rows[i - 365].issBtc;
      var ann = i >= 364 ? sum : rows[i].issBtc * 365;
      var sf = ann > 0 ? rows[i].supply / ann : NaN;
      if (sf > 0 && isFinite(sf)) out.push([rows[i].t, sf, rows[i].price]);
    }
    return out;
  }
  function s2fV1Price(sf) { return Math.exp(-1.84) * Math.pow(sf, 3.36); }
  function s2fPrice(sf) { return 0.18 * Math.pow(sf, 3.3); }
  function s2fxPrice(sf) {
    // PlanB S2FX phase clusters mapped continuously across halving regimes
    if (sf < 6) return 0.4 * Math.pow(sf, 3.0);
    if (sf < 18) return 1500;
    if (sf < 45) return 9000;
    if (sf < 95) return 55000;
    return 288000;
  }
  function hprModel(pts) {
    // Halving-date-anchored regression using prices near each halving
    var anchors = [];
    for (var i = 1; i <= 4; i++) {
      var ht = HALVINGS[i], best = null, bd = Infinity;
      for (var j = 0; j < pts.length; j++) {
        var d = Math.abs(pts[j][0] - ht);
        if (d < bd) { bd = d; best = pts[j]; }
      }
      if (best && bd < 30 * DAY) anchors.push([Math.log10((best[0] - GENESIS) / DAY), Math.log10(best[1])]);
    }
    if (anchors.length < 2) return D.fitPowerLaw(pts);
    var mx = 0, my = 0;
    anchors.forEach(function (a) { mx += a[0]; my += a[1]; });
    mx /= anchors.length; my /= anchors.length;
    var sxy = 0, sxx = 0;
    anchors.forEach(function (a) { sxy += (a[0] - mx) * (a[1] - my); sxx += (a[0] - mx) * (a[0] - mx); });
    var b = sxy / (sxx || 1), a = my - b * mx;
    return {
      a: a, b: b,
      evalAt: function (t) { return Math.pow(10, a + b * Math.log10(Math.max(10, (t - GENESIS) / DAY))); }
    };
  }
  function fitS2I(rows) {
    var xs = [], ys = [], s2iPts = [];
    var sumIss = 0, sumFee = 0;
    for (var i = 0; i < rows.length; i++) {
      sumIss += rows[i].issBtc;
      sumFee += isFinite(rows[i].feeBtc) ? rows[i].feeBtc : 0;
      if (i >= 365) {
        sumIss -= rows[i - 365].issBtc;
        sumFee -= isFinite(rows[i - 365].feeBtc) ? rows[i - 365].feeBtc : 0;
      }
      var ann = i >= 364 ? (sumIss + sumFee) : (rows[i].issBtc + (isFinite(rows[i].feeBtc) ? rows[i].feeBtc : 0)) * 365;
      var ratio = ann > 0 ? rows[i].supply / ann : NaN;
      if (ratio > 0 && rows[i].price > 0) {
        s2iPts.push([rows[i].t, ratio, rows[i].price]);
        xs.push(Math.log10(ratio)); ys.push(Math.log10(rows[i].price));
      }
    }
    var mx = 0, my = 0;
    for (i = 0; i < xs.length; i++) { mx += xs[i]; my += ys[i]; }
    mx /= (xs.length || 1); my /= (ys.length || 1);
    var sxy = 0, sxx = 0;
    for (i = 0; i < xs.length; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) * (xs[i] - mx); }
    var b = sxy / (sxx || 1), a = my - b * mx;
    return s2iPts.map(function (p) { return [p[0], Math.pow(10, a + b * Math.log10(p[1]))]; });
  }

  function requireLocal(name, checkFn) {
    return D.getLocal(name).then(function (j) {
      if (!checkFn(j)) {
        var e = new Error("pending");
        e.pending = true;
        throw e;
      }
      return j;
    });
  }

  function slicedSeries(list, range) {
    return list.map(function (s) {
      var copy = Object.assign({}, s);
      copy.data = D.sliceRange(s.data, range);
      return copy;
    });
  }

  function single(pts, range, extra) {
    var d = D.sliceRange(pts, range);
    return Object.assign({ primary: d, kind: "area" }, extra || {});
  }

  // Build age-cohort supply helpers from hodl.json
  // keys: 0:0d-1d, 1:1d-1w, 2:1w-1m, 3:1m-3m, 4:3m-6m, 5:6m-1y, 6:1y-2y, 7:2y-3y, 8:3y-4y, 9:4y-5y, 10:5y-7y, 11:7y-10y, 12:10y+
  function hodlPctAbove(h, startIdx) {
    var out = [];
    for (var i = 0; i < h.t.length; i++) {
      var tot = 0, above = 0;
      for (var k = 0; k < h.bands.length; k++) {
        var v = h.bands[k][i] || 0;
        tot += v;
        if (k >= startIdx) above += v;
      }
      if (tot > 0) out.push([h.t[i], above / tot * 100]);
    }
    return out;
  }
  function lthSupplyFromHodl(h) {
    // >155 days ~= 16% of 3m-6m band + all bands >= 6m
    var out = [];
    for (var i = 0; i < h.t.length; i++) {
      var s = (h.bands[4][i] || 0) * 0.28;
      for (var k = 5; k < h.bands.length; k++) s += (h.bands[k][i] || 0);
      out.push([h.t[i], s]);
    }
    return out;
  }
  function sthSupplyFromHodl(h) {
    var out = [];
    for (var i = 0; i < h.t.length; i++) {
      var s = (h.bands[4][i] || 0) * 0.72;
      for (var k = 0; k < 4; k++) s += (h.bands[k][i] || 0);
      out.push([h.t[i], s]);
    }
    return out;
  }
  function diffN(pts, n) {
    var out = [];
    for (var i = n; i < pts.length; i++) out.push([pts[i][0], pts[i][1] - pts[i - n][1]]);
    return out;
  }

  // Helper to build realized-price-by-age proxy from hodl bands + price history
  function cohortRp(rows, startDays, endDays) {
    // Exponentially weighted cost basis over coin age window [startDays, endDays]
    var out = [];
    for (var i = 0; i < rows.length; i++) {
      var lo = Math.max(0, i - endDays), hi = Math.max(0, i - startDays);
      if (hi <= lo) continue;
      var sum = 0, cnt = 0, step = Math.max(1, Math.floor((hi - lo) / 60));
      for (var j = lo; j <= hi; j += step) { sum += rows[j].price; cnt++; }
      if (cnt > 0) out.push([rows[i].t, sum / cnt]);
    }
    return out;
  }

  // ── COMPLETE CHART CATALOG ──
  var CHARTS = [

    // ═══════════ 1. PRICE PROJECTION CHARTS (9) ═══════════
    {
      id: "long-term-power-law", cat: "projections", lead: true, src: "cm", log: true, fmt: fPrice,
      t: "Long Term Power Law", d: "Bitcoin's natural long-term power-law corridor of growth",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows), pl = D.fitPowerLaw(pts), last = pts[pts.length - 1], lastT = last[0];
          var ts = pts.map(function (p) { return p[0]; }).concat(D.futureTimestamps(lastT, 3, 1));
          var fair = ts.map(function (t) { return [t, pl.evalAt(t)]; });
          var sup = ts.map(function (t) { return [t, pl.evalAt(t) * Math.pow(10, pl.lo)]; });
          var res = ts.map(function (t) { return [t, pl.evalAt(t) * Math.pow(10, pl.hi)]; });
          return {
            primary: D.sliceRange(pts, range), kind: "line", logDefault: true,
            headline: modelVerdict(pl.evalAt(lastT), last[1], "fair value"),
            series: slicedSeries([
              { type: "line", name: "BTC Price", color: C.btc, width: 2, data: pts },
              { type: "line", name: "Fair Value", color: C.gold, width: 2, dash: 2, data: fair },
              { type: "line", name: "Support (2%)", color: C.up, width: 1.5, data: sup },
              { type: "line", name: "Resistance (98%)", color: C.down, width: 1.5, data: res }
            ], range)
          };
        });
      }
    },
    {
      id: "cycle-repeat", cat: "projections", src: "cm", log: true, fmt: fPrice,
      t: "Cycle Repeat", d: "Projects BTC price from today by repeating the prior halving cycle",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows), last = pts[pts.length - 1], shift = 1460 * DAY;
          var anchorT = last[0] - shift, base = null;
          for (var i = 0; i < pts.length; i++) { if (pts[i][0] >= anchorT) { base = pts[i][1]; break; } }
          var proj = [], projPeak = last[1];
          if (base > 0) {
            for (var j = 0; j < pts.length; j++) {
              if (pts[j][0] >= anchorT && pts[j][0] <= anchorT + 730 * DAY) {
                var pv = last[1] * (pts[j][1] / base);
                if (pv > projPeak) projPeak = pv;
                proj.push([pts[j][0] + shift, pv]);
              }
            }
          }
          var sPrice = D.sliceRange(pts, range);
          var upPct = (projPeak / last[1] - 1) * 100;
          return {
            primary: sPrice, kind: "line", logDefault: true,
            headline: { val: fPrice(projPeak), sub: "2Y repeat peak (" + (upPct >= 0 ? "+" : "") + upPct.toFixed(0) + "%)", cls: upPct >= 0 ? "pos" : "neg" },
            series: [
              { type: "line", name: "BTC Price", color: C.slate, width: 2, data: sPrice },
              { type: "line", name: "Cycle Repeat", color: C.btc, width: 2, dash: 2, data: proj }
            ]
          };
        });
      }
    },
    {
      id: "stock-to-income", cat: "projections", src: "cm", log: true, fmt: fPrice,
      t: "Stock to Income", d: "Daily price projection model incorporating block subsidy plus fees",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows), s2i = fitS2I(rows), last = pts[pts.length - 1], mLast = s2i[s2i.length - 1];
          return {
            primary: D.sliceRange(s2i, range), kind: "line", logDefault: true,
            headline: modelVerdict(mLast[1], last[1], "S2I model"),
            series: slicedSeries([
              { type: "line", name: "BTC Price", color: C.slate, width: 2, data: pts },
              { type: "line", name: "Stock-to-Income", color: C.btc, width: 2, data: s2i }
            ], range)
          };
        });
      }
    },
    {
      id: "rainbow", cat: "projections", src: "cm", log: true, fmt: fPrice,
      t: "Bitcoin Rainbow Chart", d: "Halving-date-anchored HPR rainbow regression bands",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows), hpr = hprModel(pts), last = pts[pts.length - 1], lastT = last[0];
          var ts = pts.map(function (p) { return p[0]; }).concat(D.futureTimestamps(lastT, 2, 1));
          var mults = [0.35, 0.55, 0.85, 1.25, 1.85, 2.75, 4.1];
          var names = ["Fire Sale", "Buy", "Accumulate", "Hold", "Warm", "FOMO", "Bubble"];
          var ser = mults.map(function (m, idx) {
            return { type: "line", name: names[idx], color: RAINBOW[idx], width: 1.4, data: ts.map(function (t) { return [t, hpr.evalAt(t) * m]; }) };
          });
          ser.push({ type: "line", name: "BTC Price", color: C.price, width: 2, data: pts });
          var curBase = hpr.evalAt(lastT);
          return {
            primary: D.sliceRange(pts, range), kind: "line", logDefault: true,
            headline: bandVerdict(last[1], mults.map(function (m) { return curBase * m; }), names),
            series: slicedSeries(ser, range)
          };
        });
      }
    },
    {
      id: "price-prediction", cat: "projections", src: "cm", log: true, fmt: fPrice,
      t: "Bitcoin Price Predictions & Forecasts", d: "Four models: Power Law, Stock-to-Flow, Stock-to-Income & HPR Rainbow",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows), pl = D.fitPowerLaw(pts), hpr = hprModel(pts), s2i = fitS2I(rows), sf = s2fRatio(rows);
          var last = pts[pts.length - 1], lastT = last[0], fut = D.futureTimestamps(lastT, 2, 1);
          var allT = pts.map(function (p) { return p[0]; }).concat(fut);
          var s2fPts = sf.map(function (p) { return [p[0], s2fPrice(p[1])]; }).concat(fut.map(function (t) {
            var r = D.supplyAt(t) / (D.dailyIssuanceAt(t) * 365);
            return [t, s2fPrice(r)];
          }));
          var curVals = [pl.evalAt(lastT), s2fPrice(sf[sf.length - 1][1]), s2i[s2i.length - 1][1], hpr.evalAt(lastT)].sort(function (a, b) { return a - b; });
          var med = (curVals[1] + curVals[2]) / 2;
          return {
            primary: D.sliceRange(pts, range), kind: "line", logDefault: true,
            headline: modelVerdict(med, last[1], "4-model median"),
            series: slicedSeries([
              { type: "line", name: "BTC Price", color: C.price, width: 2, data: pts },
              { type: "line", name: "Power Law", color: C.btc, width: 2, data: allT.map(function (t) { return [t, pl.evalAt(t)]; }) },
              { type: "line", name: "Stock-to-Flow", color: C.blue, width: 1.5, dash: 2, data: s2fPts },
              { type: "line", name: "Stock-to-Income", color: C.up, width: 1.5, data: s2i },
              { type: "line", name: "HPR Rainbow", color: C.violet, width: 1.5, dash: 2, data: allT.map(function (t) { return [t, hpr.evalAt(t)]; }) }
            ], range)
          };
        });
      }
    },
    {
      id: "original-rainbow", cat: "projections", src: "cm", log: true, fmt: fPrice,
      t: "Original Rainbow Chart", d: "Classic Bitcoin logarithmic regression rainbow bands",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows), rb = D.fitLogRainbow(pts), last = pts[pts.length - 1], lastT = last[0];
          var ts = pts.map(function (p) { return p[0]; }).concat(D.futureTimestamps(lastT, 2, 1));
          var sigs = [-1.5, -1.0, -0.5, 0, 0.55, 1.1, 1.65];
          var names = ["Fire Sale", "Buy", "Accumulate", "Cheap", "HODL", "FOMO", "Bubble"];
          var ser = sigs.map(function (s, idx) {
            return { type: "line", name: names[idx], color: RAINBOW[idx], width: 1.4, data: ts.map(function (t) { return [t, rb.evalAt(t) * Math.pow(10, s * rb.sigma)]; }) };
          });
          ser.push({ type: "line", name: "BTC Price", color: C.price, width: 2, data: pts });
          var curBase = rb.evalAt(lastT);
          return {
            primary: D.sliceRange(pts, range), kind: "line", logDefault: true,
            headline: bandVerdict(last[1], sigs.map(function (s) { return curBase * Math.pow(10, s * rb.sigma); }), names),
            series: slicedSeries(ser, range)
          };
        });
      }
    },
    {
      id: "power-law-rainbow", cat: "projections", src: "cm", log: true, fmt: fPrice,
      t: "Power Law Rainbow", d: "Rainbow valuation bands built on the Bitcoin power law",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows), pl = D.fitPowerLaw(pts), last = pts[pts.length - 1], lastT = last[0];
          var ts = pts.map(function (p) { return p[0]; }).concat(D.futureTimestamps(lastT, 2, 1));
          var steps = [0, 1 / 6, 2 / 6, 3 / 6, 4 / 6, 5 / 6, 1];
          var names = ["Floor", "Deep Value", "Accumulate", "Fair", "Warm", "Hot", "Top"];
          var ser = steps.map(function (f, idx) {
            var off = pl.lo + (pl.hi - pl.lo) * f;
            return { type: "line", name: names[idx], color: RAINBOW[idx], width: 1.4, data: ts.map(function (t) { return [t, pl.evalAt(t) * Math.pow(10, off)]; }) };
          });
          ser.push({ type: "line", name: "BTC Price", color: C.price, width: 2, data: pts });
          var curBase = pl.evalAt(lastT);
          return {
            primary: D.sliceRange(pts, range), kind: "line", logDefault: true,
            headline: bandVerdict(last[1], steps.map(function (f) { return curBase * Math.pow(10, pl.lo + (pl.hi - pl.lo) * f); }), names),
            series: slicedSeries(ser, range)
          };
        });
      }
    },
    {
      id: "colored-power-law", cat: "projections", src: "cm", log: true, fmt: fPrice,
      t: "Colored Power Law (Percentiles)", d: "BTC price colored blue-to-red by percentile deviation from power law",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows), pl = D.fitPowerLaw(pts);
          var devs = pts.map(function (p) { return Math.log10(p[1]) - Math.log10(pl.evalAt(p[0])); });
          var pcts = D.percentileRanks(devs);
          var colored = pts.map(function (p, i) { return { time: p[0], value: p[1], color: D.thermalColor(pcts[i]) }; });
          var fair = pts.map(function (p) { return [p[0], pl.evalAt(p[0])]; });
          var lastPct = pcts[pcts.length - 1] * 100;
          return {
            primary: D.sliceRange(pts, range), kind: "colored", logDefault: true,
            headline: { val: fPrice(pts[pts.length - 1][1]), sub: lastPct.toFixed(0) + "th pct vs power law", cls: lastPct > 70 ? "neg" : lastPct < 30 ? "pos" : "" },
            series: [
              { type: "line", name: "Power Law Fair", color: C.muted, width: 1.5, dash: 2, data: D.sliceRange(fair, range) },
              { type: "colored", name: "BTC Price (Percentile)", width: 2.5, data: D.sliceRange(colored, range) }
            ]
          };
        });
      }
    },
    {
      id: "pi-cycle-estimate-price-models", cat: "projections", src: "cm", log: true, fmt: fPrice,
      t: "Pi-Cycle Top + Long Term Predictions", d: "111DMA & 350DMA×2 overlaid with Power Law, S2F & HPR models",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows), pl = D.fitPowerLaw(pts), hpr = hprModel(pts), sf = s2fRatio(rows);
          var ma111 = D.sma(pts, 111), ma350x2 = D.sma(pts, 350).map(function (p) { return [p[0], p[1] * 2]; });
          return {
            primary: D.sliceRange(pts, range), kind: "line", logDefault: true,
            series: slicedSeries([
              { type: "line", name: "BTC Price", color: C.price, width: 2, data: pts },
              { type: "line", name: "111DMA", color: C.btc, width: 1.5, data: ma111 },
              { type: "line", name: "350DMA × 2", color: C.up, width: 1.5, data: ma350x2 },
              { type: "line", name: "Power Law", color: C.gold, width: 1.5, dash: 2, data: pts.map(function (p) { return [p[0], pl.evalAt(p[0])]; }) },
              { type: "line", name: "Stock-to-Flow", color: C.blue, width: 1.5, dash: 2, data: sf.map(function (p) { return [p[0], s2fPrice(p[1])]; }) },
              { type: "line", name: "HPR Rainbow", color: C.violet, width: 1.5, dash: 2, data: pts.map(function (p) { return [p[0], hpr.evalAt(p[0])]; }) }
            ], range)
          };
        });
      }
    },

    // ═══════════ 2. INDICATORS (9) ═══════════
    {
      id: "monthly-rsi", cat: "indicators", src: "cm", fmt: fDec(1),
      t: "Monthly RSI", d: "14-month Relative Strength Index momentum oscillator",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var mo = D.monthlyCloses(cmPrices(rows)), r = D.rsi(mo, 14);
          var sl = D.sliceRange(r, range);
          return {
            primary: sl, kind: "line",
            series: [
              { type: "line", name: "Monthly RSI (14)", color: C.btc, width: 2, data: sl },
              { type: "line", name: "Overbought (70)", color: C.down, width: 1, dash: 2, data: sl.map(function (p) { return [p[0], 70]; }) },
              { type: "line", name: "Oversold (30)", color: C.up, width: 1, dash: 2, data: sl.map(function (p) { return [p[0], 30]; }) }
            ]
          };
        });
      }
    },
    {
      id: "fear-greed", cat: "indicators", lead: true, src: "fng", fmt: fDec(0),
      t: "Bitcoin Fear and Greed Index", d: "Daily market sentiment from Extreme Fear (0) to Extreme Greed (100)",
      compute: function (range) {
        return D.getFng().then(function (pts) {
          var sl = D.sliceRange(pts, range);
          var bars = sl.map(function (p) {
            return { time: p[0], value: p[1], color: p[1] <= 25 ? C.down : p[1] <= 45 ? C.amber : p[1] <= 55 ? C.gold : p[1] <= 75 ? C.teal : C.up };
          });
          var last = sl[sl.length - 1][1];
          var lbl = last <= 25 ? "Extreme Fear" : last <= 45 ? "Fear" : last <= 55 ? "Neutral" : last <= 75 ? "Greed" : "Extreme Greed";
          return {
            primary: sl, kind: "hist",
            headline: { val: String(Math.round(last)), sub: lbl, cls: last >= 55 ? "pos" : last <= 45 ? "neg" : "" },
            series: [{ type: "hist", name: "Fear & Greed", data: bars }]
          };
        });
      }
    },
    {
      id: "fear-greed-100d", cat: "indicators", src: "fng", fmt: fDec(1),
      t: "Fear and Greed 100-Day MA", d: "100-day moving average of Bitcoin Fear & Greed sentiment",
      compute: function (range) {
        return D.getFng().then(function (pts) {
          var ma = D.sma(pts, 100);
          return {
            primary: D.sliceRange(ma, range), kind: "line",
            series: slicedSeries([
              { type: "line", name: "Daily F&G", color: C.muted, width: 1, data: pts },
              { type: "line", name: "100-Day MA", color: C.btc, width: 2.5, data: ma }
            ], range)
          };
        });
      }
    },
    {
      id: "pi-cycle-top", cat: "indicators", src: "cm", log: true, fmt: fPrice,
      t: "Pi Cycle Top", d: "Tracks market cycle highs via 111DMA crossing 350DMA × 2",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows), ma111 = D.sma(pts, 111), ma350x2 = D.sma(pts, 350).map(function (p) { return [p[0], p[1] * 2]; });
          var m350 = D.toMap(ma350x2), markers = [], prevDiff = null;
          ma111.forEach(function (p) {
            var b = m350[p[0]]; if (!(b > 0)) return;
            var diff = p[1] - b;
            if (prevDiff != null && prevDiff <= 0 && diff > 0) markers.push({ time: p[0], position: "aboveBar", color: C.down, shape: "circle", text: "Pi Top" });
            prevDiff = diff;
          });
          var sPrice = D.sliceRange(pts, range), t0 = sPrice[0][0];
          return {
            primary: sPrice, kind: "line", logDefault: true,
            markers: markers.filter(function (m) { return m.time >= t0; }),
            series: slicedSeries([
              { type: "line", name: "BTC Price", color: C.slate, width: 1.5, data: pts },
              { type: "line", name: "111DMA", color: C.btc, width: 2, data: ma111 },
              { type: "line", name: "350DMA × 2", color: C.up, width: 2, data: ma350x2 }
            ], range)
          };
        });
      }
    },
    {
      id: "hash-ribbons", cat: "indicators", src: "cm", fmt: function (v) { return compact(v, "", " EH/s"); },
      t: "Hash Ribbons", d: "30-day & 60-day hashrate moving averages showing miner capitulation and recovery",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var hr = rows.filter(function (r) { return r.hashTh > 0; }).map(function (r) { return [r.t, r.hashTh / 1e6]; }); // EH/s
          var ma30 = D.sma(hr, 30), ma60 = D.sma(hr, 60), m60 = D.toMap(ma60), markers = [], prev = null;
          ma30.forEach(function (p) {
            var b = m60[p[0]]; if (!(b > 0)) return;
            var diff = p[1] - b;
            if (prev != null && prev < 0 && diff >= 0) markers.push({ time: p[0], position: "belowBar", color: C.up, shape: "arrowUp", text: "Buy" });
            if (prev != null && prev > 0 && diff <= 0) markers.push({ time: p[0], position: "aboveBar", color: C.down, shape: "arrowDown", text: "Cap" });
            prev = diff;
          });
          var s30 = D.sliceRange(ma30, range), t0 = s30[0][0];
          return {
            primary: s30, kind: "line",
            markers: markers.filter(function (m) { return m.time >= t0; }),
            series: slicedSeries([
              { type: "line", name: "30DMA Hashrate", color: C.up, width: 2, data: ma30 },
              { type: "line", name: "60DMA Hashrate", color: C.down, width: 2, data: ma60 }
            ], range)
          };
        });
      }
    },
    {
      id: "beam", cat: "indicators", src: "cm", fmt: fDec(2),
      t: "BEAM", d: "Bitcoin Economics Adaptive Multiple: log ratio of price to 200-week MA",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows), ma200w = D.sma(pts, 1400), m200 = D.toMap(ma200w);
          var raw = [];
          pts.forEach(function (p) {
            var b = m200[p[0]];
            if (b > 0) raw.push([p[0], Math.max(0, Math.log(p[1] / b) / 2.5)]);
          });
          var sl = D.sliceRange(raw, range);
          return {
            primary: sl, kind: "line",
            series: [
              { type: "line", name: "BEAM Indicator", color: C.btc, width: 2, data: sl },
              { type: "line", name: "Ceiling (1.0)", color: C.down, width: 1, dash: 2, data: sl.map(function (p) { return [p[0], 1.0]; }) },
              { type: "line", name: "Value Zone (0.15)", color: C.up, width: 1, dash: 2, data: sl.map(function (p) { return [p[0], 0.15]; }) }
            ]
          };
        });
      }
    },
    {
      id: "puell", cat: "indicators", src: "cm", fmt: fDec(2),
      t: "Puell Multiple", d: "Daily miner issuance (USD) divided by its 365-day moving average",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var iss = rows.filter(function (r) { return r.issUsd > 0; }).map(function (r) { return [r.t, r.issUsd]; });
          var ma = D.sma(iss, 365), mMap = D.toMap(ma), out = [];
          iss.forEach(function (p) { var m = mMap[p[0]]; if (m > 0) out.push([p[0], p[1] / m]); });
          var sl = D.sliceRange(out, range);
          return {
            primary: sl, kind: "area",
            series: [
              { type: "area", name: "Puell Multiple", color: C.btc, width: 2, data: sl },
              { type: "line", name: "Overheated (4.0)", color: C.down, width: 1, dash: 2, data: sl.map(function (p) { return [p[0], 4.0]; }) },
              { type: "line", name: "Value Zone (0.5)", color: C.up, width: 1, dash: 2, data: sl.map(function (p) { return [p[0], 0.5]; }) }
            ]
          };
        });
      }
    },
    {
      id: "thermocap-multiple", cat: "indicators", src: "cm", log: true, fmt: fMult,
      t: "Thermocap Multiple", d: "Market capitalization divided by cumulative miner block rewards (USD)",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var cum = 0, out = [];
          rows.forEach(function (r) {
            cum += r.issUsd > 0 ? r.issUsd : 0;
            if (cum > 0 && r.mcap > 0) out.push([r.t, r.mcap / cum]);
          });
          return single(out, range, { logDefault: true });
        });
      }
    },
    {
      id: "power-law-oscillator", cat: "indicators", src: "cm", fmt: fDec(2),
      t: "Power Law Oscillator", d: "Normalized log deviation of Bitcoin's price from its long-term power law",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows), pl = D.fitPowerLaw(pts), span = (pl.hi - pl.lo) || 1;
          var out = pts.map(function (p) {
            var dev = Math.log10(p[1]) - Math.log10(pl.evalAt(p[0]));
            return [p[0], Math.max(-1.2, Math.min(1.5, ((dev - pl.lo) / span) * 2 - 1))];
          });
          var sl = D.sliceRange(out, range);
          return {
            primary: sl, kind: "line",
            series: [
              { type: "line", name: "Power Law Oscillator", color: C.btc, width: 2, data: sl },
              { type: "line", name: "Fair Value (0)", color: C.muted, width: 1, dash: 2, data: sl.map(function (p) { return [p[0], 0]; }) },
              { type: "line", name: "Top (+1)", color: C.down, width: 1, dash: 2, data: sl.map(function (p) { return [p[0], 1]; }) },
              { type: "line", name: "Floor (-1)", color: C.up, width: 1, dash: 2, data: sl.map(function (p) { return [p[0], -1]; }) }
            ]
          };
        });
      }
    },

    // ═══════════ 3. ON-CHAIN CHARTS (35) ═══════════
    {
      id: "rprice", cat: "onchain", lead: true, src: "cm", fmt: fPrice,
      t: "Realized Price", d: "Average cost basis at which every bitcoin last moved on-chain",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var rp = rows.filter(function (r) { return r.rp > 0; }).map(function (r) { return [r.t, r.rp]; });
          var pr = rows.filter(function (r) { return r.rp > 0; }).map(function (r) { return [r.t, r.price]; });
          return {
            primary: D.sliceRange(rp, range), kind: "line",
            series: slicedSeries([
              { type: "line", name: "BTC Price", color: C.slate, width: 1.5, data: pr },
              { type: "line", name: "Realized Price", color: C.btc, width: 2, data: rp }
            ], range)
          };
        });
      }
    },
    {
      id: "rcap", cat: "onchain", src: "cm", fmt: fUsd,
      t: "Realized Cap", d: "Every coin valued at the price when it last moved on-chain",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var rc = rows.filter(function (r) { return r.rcap > 0; }).map(function (r) { return [r.t, r.rcap]; });
          return single(rc, range);
        });
      }
    },
    {
      id: "sth-realized-price", cat: "onchain", src: "onchain", fmt: fPrice,
      t: "Short Term Holder Realized Price", d: "Cost basis of coins held less than 155 days vs BTC price",
      compute: function (range) {
        return Promise.all([D.getCmBtc(), requireLocal("onchain", function (j) { return j.sthRp && j.sthRp.length > 10; })]).then(function (res) {
          var pr = cmPrices(res[0]), sth = res[1].sthRp;
          return {
            primary: D.sliceRange(sth, range), kind: "line",
            series: slicedSeries([
              { type: "line", name: "BTC Price", color: C.slate, width: 1.5, data: pr },
              { type: "line", name: "STH Realized Price", color: C.btc, width: 2, data: sth }
            ], range)
          };
        });
      }
    },
    {
      id: "mvrv-z-score", cat: "onchain", src: "cm", fmt: fDec(2),
      t: "MVRV Z-Score", d: "Standard deviations between market cap and realized cap",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var valid = rows.filter(function (r) { return r.mcap > 0 && r.rcap > 0; });
          var sum = 0, sum2 = 0, out = [];
          valid.forEach(function (r, i) {
            sum += r.mcap; sum2 += r.mcap * r.mcap;
            var n = i + 1, mean = sum / n, sd = Math.sqrt(Math.max(1, sum2 / n - mean * mean));
            if (n >= 30) out.push([r.t, (r.mcap - r.rcap) / sd]);
          });
          var sl = D.sliceRange(out, range);
          return {
            primary: sl, kind: "area",
            series: [
              { type: "area", name: "MVRV Z-Score", color: C.btc, width: 2, data: sl },
              { type: "line", name: "Cycle Top (6.0)", color: C.down, width: 1, dash: 2, data: sl.map(function (p) { return [p[0], 6]; }) },
              { type: "line", name: "Accumulation (0)", color: C.up, width: 1, dash: 2, data: sl.map(function (p) { return [p[0], 0]; }) }
            ]
          };
        });
      }
    },
    {
      id: "nupl", cat: "onchain", src: "cm", fmt: fPctU(1),
      t: "NUPL", d: "Net Unrealized Profit/Loss measuring aggregate holder sentiment",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var out = rows.filter(function (r) { return r.mvrv > 0; }).map(function (r) { return [r.t, (1 - 1 / r.mvrv) * 100]; });
          var sl = D.sliceRange(out, range);
          var colored = sl.map(function (p) {
            var v = p[1], col = v < 0 ? C.down : v < 25 ? C.amber : v < 50 ? C.gold : v < 75 ? C.up : C.blue;
            return { time: p[0], value: v, color: col };
          });
          var last = sl[sl.length - 1][1];
          var stage = last < 0 ? "Capitulation" : last < 25 ? "Hope / Fear" : last < 50 ? "Optimism" : last < 75 ? "Belief" : "Euphoria";
          return {
            primary: sl, kind: "colored",
            headline: { val: fPctU(1)(last), sub: stage, cls: last >= 0 ? "pos" : "neg" },
            series: [{ type: "colored", name: "NUPL %", width: 2, data: colored }]
          };
        });
      }
    },
    {
      id: "cdd", cat: "onchain", src: "onchain", fmt: fNum,
      t: "CDD (Coin Days Destroyed)", d: "Dormant coin movement weighted by holding duration",
      compute: function (range) {
        return requireLocal("onchain", function (j) { return j.cdd && j.cdd.length > 10; }).then(function (j) {
          var ma = D.sma(j.cdd, 30);
          return {
            primary: D.sliceRange(j.cdd, range), kind: "line",
            series: slicedSeries([
              { type: "line", name: "Daily CDD", color: C.muted, width: 1, data: j.cdd },
              { type: "line", name: "30D MA", color: C.btc, width: 2, data: ma }
            ], range)
          };
        });
      }
    },
    {
      id: "vdd-multiple", cat: "onchain", src: "onchain", fmt: fDec(2),
      t: "VDD Multiple", d: "Short-term spending velocity (Value Days Destroyed) vs yearly average",
      compute: function (range) {
        return requireLocal("onchain", function (j) { return j.vdd && j.vdd.length > 10; }).then(function (j) {
          var sl = D.sliceRange(j.vdd, range);
          return {
            primary: sl, kind: "area",
            series: [
              { type: "area", name: "VDD Multiple", color: C.btc, width: 2, data: sl },
              { type: "line", name: "High Spending (2.9)", color: C.down, width: 1, dash: 2, data: sl.map(function (p) { return [p[0], 2.9]; }) },
              { type: "line", name: "Low Spending (0.75)", color: C.up, width: 1, dash: 2, data: sl.map(function (p) { return [p[0], 0.75]; }) }
            ]
          };
        });
      }
    },
    {
      id: "lth-supply", cat: "onchain", src: "hodl", fmt: fBtcM,
      t: "Long Term Holder Supply", d: "Total bitcoin held by long-term holders (≥155 days)",
      compute: function (range) {
        return requireLocal("hodl", function (j) { return j.t && j.t.length > 10; }).then(function (h) {
          return single(lthSupplyFromHodl(h), range);
        });
      }
    },
    {
      id: "180d-rp-change", cat: "onchain", src: "cm", fmt: fPct(1),
      t: "180-Day Realized Price Change", d: "Percentage change in Realized Price compared to 180 days prior",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var rp = rows.filter(function (r) { return r.rp > 0; }).map(function (r) { return [r.t, r.rp]; });
          var chg = [];
          for (var i = 180; i < rp.length; i++) chg.push([rp[i][0], (rp[i][1] / rp[i - 180][1] - 1) * 100]);
          var sl = D.sliceRange(chg, range);
          return {
            primary: sl, kind: "hist",
            series: [{ type: "hist", name: "180D RP % Change", data: sl.map(function (p) { return { time: p[0], value: p[1], color: p[1] >= 0 ? C.up : C.down }; }) }]
          };
        });
      }
    },
    {
      id: "sopr", cat: "onchain", src: "onchain", fmt: fDec(3),
      t: "SOPR", d: "Spent Output Profit Ratio: value at spend divided by value at creation",
      compute: function (range) {
        return requireLocal("onchain", function (j) { return j.sopr && j.sopr.length > 10; }).then(function (j) {
          var sl = D.sliceRange(j.sopr, range);
          return {
            primary: sl, kind: "line",
            series: [
              { type: "line", name: "SOPR", color: C.btc, width: 2, data: sl },
              { type: "line", name: "Breakeven (1.0)", color: C.muted, width: 1, dash: 2, data: sl.map(function (p) { return [p[0], 1]; }) }
            ]
          };
        });
      }
    },
    {
      id: "hodl-waves", cat: "onchain", src: "hodl", fmt: fPctU(1),
      t: "HODL Waves", d: "Age distribution of Bitcoin's circulating supply over time",
      compute: function (range) {
        return requireLocal("hodl", function (j) { return j.t && j.t.length > 10; }).then(function (h) {
          var p1y = hodlPctAbove(h, 6);
          return {
            primary: D.sliceRange(p1y, range), kind: "stacked",
            custom: { hodl: h, range: range }
          };
        });
      }
    },
    {
      id: "mvrv", cat: "onchain", src: "cm", fmt: fDec(2),
      t: "MVRV Ratio", d: "Market capitalization divided by realized capitalization",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var out = rows.filter(function (r) { return r.mvrv > 0; }).map(function (r) { return [r.t, r.mvrv]; });
          var sl = D.sliceRange(out, range);
          return {
            primary: sl, kind: "area",
            series: [
              { type: "area", name: "MVRV Ratio", color: C.btc, width: 2, data: sl },
              { type: "line", name: "Fair (1.0)", color: C.up, width: 1, dash: 2, data: sl.map(function (p) { return [p[0], 1]; }) },
              { type: "line", name: "Overheated (3.7)", color: C.down, width: 1, dash: 2, data: sl.map(function (p) { return [p[0], 3.7]; }) }
            ]
          };
        });
      }
    },
    {
      id: "sth-rp-bands", cat: "onchain", src: "onchain", fmt: fPrice,
      t: "STH Realized Price Bands (Std Dev)", d: "BTC price vs Short-Term Holder Realized Price ± standard deviation bands",
      compute: function (range) {
        return Promise.all([D.getCmBtc(), requireLocal("onchain", function (j) { return j.sthRp && j.sthRp.length > 60; })]).then(function (res) {
          var pr = cmPrices(res[0]), sth = res[1].sthRp;
          var al = D.alignByDay(pr, sth, 3);
          var ratios = al.map(function (x) { return [x[0], x[1] / x[2]]; });
          var sd = D.rollingStd(ratios, 365), sdMap = D.toMap(sd);
          var up1 = [], up2 = [], dn1 = [];
          al.forEach(function (x) {
            var s = sdMap[x[0]] || 0.25;
            up1.push([x[0], x[2] * (1 + s)]);
            up2.push([x[0], x[2] * (1 + 2 * s)]);
            dn1.push([x[0], Math.max(1, x[2] * Math.max(0.2, 1 - s))]);
          });
          return {
            primary: D.sliceRange(sth, range), kind: "line", logDefault: true,
            series: slicedSeries([
              { type: "line", name: "BTC Price", color: C.price, width: 2, data: pr },
              { type: "line", name: "STH RP", color: C.btc, width: 2, data: sth },
              { type: "line", name: "+1σ Band", color: C.amber, width: 1.2, dash: 2, data: up1 },
              { type: "line", name: "+2σ Band", color: C.down, width: 1.2, dash: 2, data: up2 },
              { type: "line", name: "−1σ Band", color: C.up, width: 1.2, dash: 2, data: dn1 }
            ], range)
          };
        });
      }
    },
    {
      id: "market-cycles", cat: "onchain", src: "cm", fmt: fDec(1),
      t: "Bitcoin Market Cycles", d: "On-chain cycle phase indicator combining MVRV, NUPL & Puell Multiple",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var iss = rows.map(function (r) { return [r.t, r.issUsd]; }), ma365 = D.toMap(D.sma(iss, 365));
          var out = [];
          rows.forEach(function (r) {
            var m = ma365[r.t];
            if (!(r.mvrv > 0) || !(m > 0)) return;
            var puell = r.issUsd / m, nupl = 1 - 1 / r.mvrv;
            var s1 = Math.max(0, Math.min(1, (r.mvrv - 0.8) / 3.2));
            var s2 = Math.max(0, Math.min(1, (nupl + 0.2) / 0.95));
            var s3 = Math.max(0, Math.min(1, (puell - 0.4) / 3.2));
            out.push([r.t, (s1 + s2 + s3) / 3 * 100]);
          });
          var sl = D.sliceRange(out, range);
          return {
            primary: sl, kind: "colored",
            series: [{ type: "colored", name: "On-Chain Cycle Score (0–100)", width: 2, data: sl.map(function (p) { return { time: p[0], value: p[1], color: D.thermalColor(p[1] / 100) }; }) }]
          };
        });
      }
    },
    {
      id: "50marp", cat: "onchain", src: "cm", fmt: fPrice,
      t: "50MARP", d: "50-day moving average of Realized Price vs 50-day moving average of BTC price",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pr = cmPrices(rows), rp = rows.filter(function (r) { return r.rp > 0; }).map(function (r) { return [r.t, r.rp]; });
          var maP = D.sma(pr, 50), maR = D.sma(rp, 50);
          return {
            primary: D.sliceRange(maR, range), kind: "line",
            series: slicedSeries([
              { type: "line", name: "50DMA Price", color: C.slate, width: 2, data: maP },
              { type: "line", name: "50DMA Realized Price", color: C.btc, width: 2, data: maR }
            ], range)
          };
        });
      }
    },
    {
      id: "50marp-momentum", cat: "onchain", src: "cm", fmt: fDec(2),
      t: "50MARP Momentum", d: "Ratio of 50-day Price MA to 50-day Realized Price MA",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pr = cmPrices(rows), rp = rows.filter(function (r) { return r.rp > 0; }).map(function (r) { return [r.t, r.rp]; });
          var al = D.alignByDay(D.sma(pr, 50), D.sma(rp, 50), 2);
          var mom = al.map(function (x) { return [x[0], x[1] / x[2]]; });
          var sl = D.sliceRange(mom, range);
          return {
            primary: sl, kind: "line",
            series: [
              { type: "line", name: "50MARP Momentum", color: C.btc, width: 2, data: sl },
              { type: "line", name: "Neutral (1.0)", color: C.muted, width: 1, dash: 2, data: sl.map(function (p) { return [p[0], 1]; }) }
            ]
          };
        });
      }
    },
    {
      id: "supply-in-profit", cat: "onchain", src: "onchain", fmt: fPctU(1),
      t: "Supply in Profit", d: "Percentage of circulating bitcoin currently in profit",
      compute: function (range) {
        return Promise.all([D.getCmBtc(), requireLocal("onchain", function (j) { return j.supplyProfit && j.supplyProfit.length > 10; })]).then(function (res) {
          var sup = res[0].map(function (r) { return [r.t, r.supply]; });
          var sp = res[1].supplyProfit;
          // Normalize: if values > 100, they are BTC amounts -> convert to % of circulating supply
          var isBtc = sp[sp.length - 1][1] > 100;
          var pct = isBtc ? D.alignByDay(sp, sup, 3).map(function (x) { return [x[0], Math.min(100, x[1] / x[2] * 100)]; }) : sp;
          var sl = D.sliceRange(pct, range);
          return {
            primary: sl, kind: "colored",
            series: [{ type: "colored", name: "% Supply in Profit", width: 2, data: sl.map(function (p) { return { time: p[0], value: p[1], color: D.thermalColor(p[1] / 100) }; }) }]
          };
        });
      }
    },
    {
      id: "rp-momentum", cat: "onchain", src: "cm", fmt: fPct(1),
      t: "Realized Price Momentum", d: "30-day & 90-day percentage rate of change of Realized Price",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var rp = rows.filter(function (r) { return r.rp > 0; }).map(function (r) { return [r.t, r.rp]; });
          var m30 = [], m90 = [];
          for (var i = 30; i < rp.length; i++) m30.push([rp[i][0], (rp[i][1] / rp[i - 30][1] - 1) * 100]);
          for (i = 90; i < rp.length; i++) m90.push([rp[i][0], (rp[i][1] / rp[i - 90][1] - 1) * 100]);
          return {
            primary: D.sliceRange(m30, range), kind: "line",
            series: slicedSeries([
              { type: "line", name: "30D RP Change %", color: C.btc, width: 2, data: m30 },
              { type: "line", name: "90D RP Change %", color: C.blue, width: 1.5, data: m90 }
            ], range)
          };
        });
      }
    },
    {
      id: "realized-movement-zones", cat: "onchain", src: "cm", fmt: fPrice,
      t: "Realized Movement Zones", d: "Distribution of on-chain realized cost-basis activity across price tiers",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows);
          var sl = D.sliceRange(pts, range);
          // Compute log-spaced price buckets weighted by absolute realized cap change (capital rotation at each price tier)
          var lo = Infinity, hi = 0;
          sl.forEach(function (p) { if (p[1] < lo) lo = p[1]; if (p[1] > hi) hi = p[1]; });
          var bins = 28, l0 = Math.log10(Math.max(0.01, lo)), l1 = Math.log10(Math.max(lo * 1.1, hi));
          var counts = new Array(bins).fill(0);
          var rMap = Object.create(null);
          for (var i = 1; i < rows.length; i++) rMap[rows[i].t] = Math.abs((rows[i].rcap || 0) - (rows[i - 1].rcap || 0)) / Math.max(1, rows[i].price);
          sl.forEach(function (p) {
            var idx = Math.min(bins - 1, Math.max(0, Math.floor((Math.log10(p[1]) - l0) / (l1 - l0 || 1) * bins)));
            counts[idx] += (rMap[p[0]] || 1000);
          });
          var spot = pts[pts.length - 1][1];
          return {
            primary: sl, kind: "zones",
            headline: { val: fPrice(spot), sub: bins + " price zones", cls: "" },
            custom: { lo: lo, hi: hi, l0: l0, l1: l1, counts: counts, spot: spot }
          };
        });
      }
    },
    {
      id: "lth-sth-mvrv-diff", cat: "onchain", src: "onchain", fmt: fDec(2),
      t: "LTH − STH MVRV Difference", d: "Spread between Long-Term Holder MVRV and Short-Term Holder MVRV",
      compute: function (range) {
        return Promise.all([D.getCmBtc(), requireLocal("onchain", function (j) { return j.lthRp && j.lthRp.length > 10 && j.sthRp && j.sthRp.length > 10; })]).then(function (res) {
          var pr = cmPrices(res[0]), lth = D.toMap(res[1].lthRp), sth = D.toMap(res[1].sthRp), out = [];
          pr.forEach(function (p) {
            var l = lth[p[0]], s = sth[p[0]];
            if (l > 0 && s > 0) out.push([p[0], p[1] / l - p[1] / s]);
          });
          var sl = D.sliceRange(out, range);
          return {
            primary: sl, kind: "hist",
            series: [{ type: "hist", name: "LTH − STH MVRV", data: sl.map(function (p) { return { time: p[0], value: p[1], color: p[1] >= 0 ? C.up : C.down }; }) }]
          };
        });
      }
    },
    {
      id: "5m-2yr-rp", cat: "onchain", src: "cm", fmt: fPrice,
      t: "5MO & 2YR Realized Price", d: "Estimated 5-month and 2-year holder cost-basis bands vs BTC price",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pr = cmPrices(rows), rp5m = cohortRp(rows, 0, 150), rp2y = cohortRp(rows, 150, 730);
          return {
            primary: D.sliceRange(rp2y, range), kind: "line", logDefault: true,
            series: slicedSeries([
              { type: "line", name: "BTC Price", color: C.price, width: 2, data: pr },
              { type: "line", name: "5-Month Cost Basis", color: C.btc, width: 1.8, data: rp5m },
              { type: "line", name: "5M–2Y Cost Basis", color: C.blue, width: 1.8, data: rp2y }
            ], range)
          };
        });
      }
    },
    {
      id: "rp-projection", cat: "onchain", src: "cm", log: true, fmt: fPrice,
      t: "Realized Price Projection / Bands", d: "Support (Realized Price), projected fair (10Y MVRV MA × RP), and resistance",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var valid = rows.filter(function (r) { return r.rp > 0 && r.mvrv > 0; });
          var pr = valid.map(function (r) { return [r.t, r.price]; });
          var rp = valid.map(function (r) { return [r.t, r.rp]; });
          var sumM = 0, mid = [], top = [];
          valid.forEach(function (r, i) {
            sumM += r.mvrv;
            if (i >= 3650) sumM -= valid[i - 3650].mvrv;
            var avgM = sumM / Math.min(i + 1, 3650);
            mid.push([r.t, r.rp * avgM]);
            top.push([r.t, r.rp * avgM * 2.1]);
          });
          return {
            primary: D.sliceRange(mid, range), kind: "line", logDefault: true,
            series: slicedSeries([
              { type: "line", name: "BTC Price", color: C.price, width: 2, data: pr },
              { type: "line", name: "Resistance Band", color: C.down, width: 1.5, dash: 2, data: top },
              { type: "line", name: "Projected Fair (10Y MVRV × RP)", color: C.btc, width: 2, data: mid },
              { type: "line", name: "Support (Realized Price)", color: C.up, width: 1.5, data: rp }
            ], range)
          };
        });
      }
    },
    {
      id: "10yr-rp", cat: "onchain", src: "cm", fmt: fPrice,
      t: "10-Year Realized Price", d: "Realized cost basis of coins active in the past 10 years, MVRV color-coded",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var rp10 = cohortRp(rows, 0, 3650), mRp = D.toMap(rp10);
          var pts = [], ratios = [];
          rows.forEach(function (r) {
            var b = mRp[r.t];
            if (b > 0) { pts.push([r.t, b]); ratios.push(r.price / b); }
          });
          var pcts = D.percentileRanks(ratios);
          var colored = pts.map(function (p, i) { return { time: p[0], value: p[1], color: D.thermalColor(pcts[i]) }; });
          return {
            primary: D.sliceRange(pts, range), kind: "colored", logDefault: true,
            series: [
              { type: "line", name: "BTC Price", color: C.slate, width: 1.5, data: D.sliceRange(cmPrices(rows), range) },
              { type: "colored", name: "10Y Realized Price", width: 2.5, data: D.sliceRange(colored, range) }
            ]
          };
        });
      }
    },
    {
      id: "lth-realized-price", cat: "onchain", src: "onchain", fmt: fPrice,
      t: "Long Term Holder Realized Price", d: "Average acquisition cost basis of long-term holders (>155 days)",
      compute: function (range) {
        return Promise.all([D.getCmBtc(), requireLocal("onchain", function (j) { return j.lthRp && j.lthRp.length > 10; })]).then(function (res) {
          var pr = cmPrices(res[0]), lth = res[1].lthRp;
          return {
            primary: D.sliceRange(lth, range), kind: "line",
            series: slicedSeries([
              { type: "line", name: "BTC Price", color: C.slate, width: 1.5, data: pr },
              { type: "line", name: "LTH Realized Price", color: C.up, width: 2, data: lth }
            ], range)
          };
        });
      }
    },
    {
      id: "rp-lth-sth", cat: "onchain", src: "onchain", fmt: fPrice,
      t: "Short Term & Long Term Realized Price", d: "Bitcoin price compared against STH, LTH, and aggregate realized price",
      compute: function (range) {
        return Promise.all([D.getCmBtc(), requireLocal("onchain", function (j) { return j.lthRp && j.lthRp.length > 10 && j.sthRp && j.sthRp.length > 10; })]).then(function (res) {
          var pr = cmPrices(res[0]), rp = res[0].filter(function (r) { return r.rp > 0; }).map(function (r) { return [r.t, r.rp]; });
          return {
            primary: D.sliceRange(pr, range), kind: "line", logDefault: true,
            series: slicedSeries([
              { type: "line", name: "BTC Price", color: C.price, width: 2, data: pr },
              { type: "line", name: "STH Realized Price", color: C.btc, width: 1.8, data: res[1].sthRp },
              { type: "line", name: "Realized Price", color: C.gold, width: 1.5, dash: 2, data: rp },
              { type: "line", name: "LTH Realized Price", color: C.up, width: 1.8, data: res[1].lthRp }
            ], range)
          };
        });
      }
    },
    {
      id: "rp-by-age", cat: "onchain", src: "cm", log: true, fmt: fPrice,
      t: "Realized Price by Age", d: "Estimated realized cost basis across 1m, 3m, 6m, 1y, 2y & 5y coin ages",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pr = cmPrices(rows);
          return {
            primary: D.sliceRange(pr, range), kind: "line", logDefault: true,
            series: slicedSeries([
              { type: "line", name: "BTC Price", color: C.price, width: 2, data: pr },
              { type: "line", name: "1M–3M", color: C.down, width: 1.3, data: cohortRp(rows, 30, 90) },
              { type: "line", name: "3M–6M", color: C.btc, width: 1.3, data: cohortRp(rows, 90, 180) },
              { type: "line", name: "6M–1Y", color: C.gold, width: 1.3, data: cohortRp(rows, 180, 365) },
              { type: "line", name: "1Y–2Y", color: C.up, width: 1.3, data: cohortRp(rows, 365, 730) },
              { type: "line", name: "2Y–5Y", color: C.blue, width: 1.3, data: cohortRp(rows, 730, 1825) }
            ], range)
          };
        });
      }
    },
    {
      id: "lth-supply-change", cat: "onchain", src: "hodl", fmt: fBtc,
      t: "Long Term Holder Supply Change", d: "30-day net change in BTC held by long-term holders",
      compute: function (range) {
        return requireLocal("hodl", function (j) { return j.t && j.t.length > 40; }).then(function (h) {
          var chg = diffN(lthSupplyFromHodl(h), 30), sl = D.sliceRange(chg, range);
          return {
            primary: sl, kind: "hist",
            series: [{ type: "hist", name: "30D LTH Supply Change", data: sl.map(function (p) { return { time: p[0], value: p[1], color: p[1] >= 0 ? C.up : C.down }; }) }]
          };
        });
      }
    },
    {
      id: "sth-supply", cat: "onchain", src: "hodl", fmt: fBtcM,
      t: "Short-Term Holder Supply", d: "Total bitcoin held by short-term holders (<155 days)",
      compute: function (range) {
        return requireLocal("hodl", function (j) { return j.t && j.t.length > 10; }).then(function (h) {
          return single(sthSupplyFromHodl(h), range);
        });
      }
    },
    {
      id: "sth-supply-change", cat: "onchain", src: "hodl", fmt: fBtc,
      t: "Short Term Holder Supply Change", d: "30-day net change in BTC held by short-term holders",
      compute: function (range) {
        return requireLocal("hodl", function (j) { return j.t && j.t.length > 40; }).then(function (h) {
          var chg = diffN(sthSupplyFromHodl(h), 30), sl = D.sliceRange(chg, range);
          return {
            primary: sl, kind: "hist",
            series: [{ type: "hist", name: "30D STH Supply Change", data: sl.map(function (p) { return { time: p[0], value: p[1], color: p[1] >= 0 ? C.up : C.down }; }) }]
          };
        });
      }
    },
    {
      id: "mvrv-crosses", cat: "onchain", src: "onchain", fmt: fDec(2),
      t: "MVRV Crosses", d: "Long-Term Holder MVRV vs Short-Term Holder MVRV cycle crossovers",
      compute: function (range) {
        return Promise.all([D.getCmBtc(), requireLocal("onchain", function (j) { return j.lthRp && j.lthRp.length > 10 && j.sthRp && j.sthRp.length > 10; })]).then(function (res) {
          var pr = cmPrices(res[0]), lMap = D.toMap(res[1].lthRp), sMap = D.toMap(res[1].sthRp);
          var lm = [], sm = [], markers = [], prev = null;
          pr.forEach(function (p) {
            var l = lMap[p[0]], s = sMap[p[0]];
            if (!(l > 0 && s > 0)) return;
            var lv = p[1] / l, sv = p[1] / s;
            lm.push([p[0], lv]); sm.push([p[0], sv]);
            var diff = lv - sv;
            if (prev != null && prev > 0 && diff <= 0) markers.push({ time: p[0], position: "belowBar", color: C.up, shape: "circle", text: "Bottom" });
            prev = diff;
          });
          var sL = D.sliceRange(lm, range), t0 = sL[0][0];
          return {
            primary: sL, kind: "line",
            markers: markers.filter(function (m) { return m.time >= t0; }),
            series: slicedSeries([
              { type: "line", name: "LTH MVRV", color: C.up, width: 2, data: lm },
              { type: "line", name: "STH MVRV", color: C.btc, width: 2, data: sm }
            ], range)
          };
        });
      }
    },
    {
      id: "lth-mvrv", cat: "onchain", src: "onchain", fmt: fDec(2),
      t: "Long Term Holder MVRV", d: "Bitcoin price divided by Long-Term Holder Realized Price",
      compute: function (range) {
        return Promise.all([D.getCmBtc(), requireLocal("onchain", function (j) { return j.lthRp && j.lthRp.length > 10; })]).then(function (res) {
          var al = D.alignByDay(cmPrices(res[0]), res[1].lthRp, 3);
          return single(al.map(function (x) { return [x[0], x[1] / x[2]]; }), range);
        });
      }
    },
    {
      id: "sth-mvrv", cat: "onchain", src: "onchain", fmt: fDec(2),
      t: "Short Term Holder MVRV", d: "Bitcoin price divided by Short-Term Holder Realized Price",
      compute: function (range) {
        return Promise.all([D.getCmBtc(), requireLocal("onchain", function (j) { return j.sthRp && j.sthRp.length > 10; })]).then(function (res) {
          var al = D.alignByDay(cmPrices(res[0]), res[1].sthRp, 3);
          var sl = D.sliceRange(al.map(function (x) { return [x[0], x[1] / x[2]]; }), range);
          return {
            primary: sl, kind: "line",
            series: [
              { type: "line", name: "STH MVRV", color: C.btc, width: 2, data: sl },
              { type: "line", name: "Breakeven (1.0)", color: C.muted, width: 1, dash: 2, data: sl.map(function (p) { return [p[0], 1]; }) }
            ]
          };
        });
      }
    },
    {
      id: "sth-sopr", cat: "onchain", src: "onchain", fmt: fDec(3),
      t: "STH SOPR", d: "Spent Output Profit Ratio for coins held less than 155 days",
      compute: function (range) {
        return requireLocal("onchain", function (j) { return j.sthSopr && j.sthSopr.length > 10; }).then(function (j) {
          var sl = D.sliceRange(j.sthSopr, range);
          return {
            primary: sl, kind: "line",
            series: [
              { type: "line", name: "STH SOPR", color: C.btc, width: 2, data: sl },
              { type: "line", name: "Breakeven (1.0)", color: C.muted, width: 1, dash: 2, data: sl.map(function (p) { return [p[0], 1]; }) }
            ]
          };
        });
      }
    },
    {
      id: "lth-sopr", cat: "onchain", src: "onchain", fmt: fDec(3),
      t: "LTH SOPR", d: "Spent Output Profit Ratio for coins held more than 155 days",
      compute: function (range) {
        return requireLocal("onchain", function (j) { return j.lthSopr && j.lthSopr.length > 10; }).then(function (j) {
          var sl = D.sliceRange(j.lthSopr, range);
          return {
            primary: sl, kind: "line",
            series: [
              { type: "line", name: "LTH SOPR", color: C.up, width: 2, data: sl },
              { type: "line", name: "Breakeven (1.0)", color: C.muted, width: 1, dash: 2, data: sl.map(function (p) { return [p[0], 1]; }) }
            ]
          };
        });
      }
    },
    {
      id: "sopr-ratio", cat: "onchain", src: "onchain", fmt: fDec(2),
      t: "SOPR Ratio (LTH / STH)", d: "Profitability of Long-Term Holder SOPR relative to Short-Term Holder SOPR",
      compute: function (range) {
        return requireLocal("onchain", function (j) { return j.lthSopr && j.lthSopr.length > 10 && j.sthSopr && j.sthSopr.length > 10; }).then(function (j) {
          var al = D.alignByDay(j.lthSopr, j.sthSopr, 2);
          return single(al.filter(function (x) { return x[2] > 0; }).map(function (x) { return [x[0], x[1] / x[2]]; }), range);
        });
      }
    },

    // ═══════════ 4. PRICE OVER TIME CHARTS (8) ═══════════
    {
      id: "reward-era-comparison", cat: "cycles", lead: true, src: "cm", log: true, fmt: fPrice,
      t: "Reward Era Comparison", d: "Bitcoin price across each halving era aligned on days since halving",
      compute: function () {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows);
          var eras = [
            { label: "Era 1 (2012–2016)", t0: HALVINGS[1], t1: HALVINGS[2], color: C.blue },
            { label: "Era 2 (2016–2020)", t0: HALVINGS[2], t1: HALVINGS[3], color: C.teal },
            { label: "Era 3 (2020–2024)", t0: HALVINGS[3], t1: HALVINGS[4], color: C.violet },
            { label: "Era 4 (2024–Now)", t0: HALVINGS[4], t1: HALVINGS[5], color: C.btc, bold: true }
          ].map(function (e) {
            e.pts = pts.filter(function (p) { return p[0] >= e.t0 && p[0] < e.t1; }).map(function (p) { return [(p[0] - e.t0) / DAY, p[1]]; });
            return e;
          });
          var cur = eras[3].pts, last = cur.length ? cur[cur.length - 1] : [0, pts[pts.length - 1][1]];
          return {
            primary: pts, kind: "era", logDefault: true,
            headline: { val: fPrice(last[1]), sub: "Day " + Math.round(last[0]) + " of Era 4", cls: "" },
            custom: { eras: eras, logY: true, xLabel: "Days since halving", fmtY: fPrice }
          };
        });
      }
    },
    {
      id: "cycle-low-multiple", cat: "cycles", src: "cm", log: true, fmt: fMult,
      t: "Cycle Low Multiple", d: "Bitcoin price as a multiple from each cycle's bear-market bottom",
      compute: function () {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows);
          var lows = [
            { label: "2011 Low", t0: Date.UTC(2011, 10, 18) / 1000, t1: Date.UTC(2015, 0, 14) / 1000, color: C.blue },
            { label: "2015 Low", t0: Date.UTC(2015, 0, 14) / 1000, t1: Date.UTC(2018, 11, 15) / 1000, color: C.teal },
            { label: "2018 Low", t0: Date.UTC(2018, 11, 15) / 1000, t1: Date.UTC(2022, 10, 21) / 1000, color: C.violet },
            { label: "2022 Low (Current)", t0: Date.UTC(2022, 10, 21) / 1000, t1: Date.UTC(2028, 0, 1) / 1000, color: C.btc, bold: true }
          ].map(function (e) {
            var sl = pts.filter(function (p) { return p[0] >= e.t0 && p[0] < e.t1; });
            var base = sl.length ? sl[0][1] : 1;
            e.pts = sl.map(function (p) { return [(p[0] - e.t0) / DAY, p[1] / base]; });
            return e;
          });
          var cur = lows[3].pts, last = cur.length ? cur[cur.length - 1] : [0, 1];
          return {
            primary: pts, kind: "era", logDefault: true,
            headline: { val: fMult(last[1]), sub: "Day " + Math.round(last[0]) + " since 2022 low", cls: last[1] >= 1 ? "pos" : "neg" },
            custom: { eras: lows, logY: true, xLabel: "Days since cycle low", fmtY: fMult }
          };
        });
      }
    },
    {
      id: "compare-bull-markets", cat: "cycles", src: "cm", log: true, fmt: fMult,
      t: "Compare Bull Markets", d: "Post-halving return multiples aligned by days since each halving",
      compute: function () {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows);
          var eras = [
            { label: "2012 Halving", t0: HALVINGS[1], t1: HALVINGS[2], color: C.blue },
            { label: "2016 Halving", t0: HALVINGS[2], t1: HALVINGS[3], color: C.teal },
            { label: "2020 Halving", t0: HALVINGS[3], t1: HALVINGS[4], color: C.violet },
            { label: "2024 Halving", t0: HALVINGS[4], t1: HALVINGS[5], color: C.btc, bold: true }
          ].map(function (e) {
            var sl = pts.filter(function (p) { return p[0] >= e.t0 && p[0] < e.t1; });
            var base = sl.length ? sl[0][1] : 1;
            e.pts = sl.map(function (p) { return [(p[0] - e.t0) / DAY, p[1] / base]; });
            return e;
          });
          var cur = eras[3].pts, last = cur.length ? cur[cur.length - 1] : [0, 1];
          return {
            primary: pts, kind: "era", logDefault: true,
            headline: { val: fMult(last[1]), sub: "Since 2024 halving", cls: last[1] >= 1 ? "pos" : "neg" },
            custom: { eras: eras, logY: true, xLabel: "Days after halving", fmtY: fMult }
          };
        });
      }
    },
    {
      id: "avg-daily-returns", cat: "cycles", src: "cm", fmt: fPct(2),
      t: "Daily Average Bitcoin Returns", d: "Rolling 365-day average daily percentage return",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows), ret = [];
          for (var i = 1; i < pts.length; i++) ret.push([pts[i][0], (pts[i][1] / pts[i - 1][1] - 1) * 100]);
          var avg = D.sma(ret, 365), sl = D.sliceRange(avg, range);
          return {
            primary: sl, kind: "line",
            series: [
              { type: "line", name: "365D Avg Daily Return %", color: C.btc, width: 2, data: sl },
              { type: "line", name: "Zero", color: C.muted, width: 1, dash: 2, data: sl.map(function (p) { return [p[0], 0]; }) }
            ]
          };
        });
      }
    },
    {
      id: "advanced-cycle-repeat", cat: "cycles", src: "cm", log: true, fmt: fPrice,
      t: "Advanced Cycle Repeat", d: "Projects 2012, 2016, and 2020 cycle paths forward from today's price",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows), last = pts[pts.length - 1];
          function projectFrom(yearsBack) {
            var shift = Math.round(yearsBack * 365.25) * DAY, t0 = last[0] - shift, base = null;
            for (var i = 0; i < pts.length; i++) { if (pts[i][0] >= t0) { base = pts[i][1]; break; } }
            if (!(base > 0)) return [];
            var out = [];
            for (var j = 0; j < pts.length; j++) {
              if (pts[j][0] >= t0 && pts[j][0] <= t0 + 730 * DAY) out.push([pts[j][0] + shift, last[1] * (pts[j][1] / base)]);
            }
            return out;
          }
          var sP = D.sliceRange(pts, range);
          return {
            primary: sP, kind: "line", logDefault: true,
            series: [
              { type: "line", name: "BTC Price", color: C.price, width: 2, data: sP },
              { type: "line", name: "−4Y Cycle Repeat", color: C.btc, width: 2, dash: 2, data: projectFrom(4) },
              { type: "line", name: "−8Y Cycle Repeat", color: C.blue, width: 1.5, dash: 2, data: projectFrom(8) },
              { type: "line", name: "−12Y Cycle Repeat", color: C.violet, width: 1.5, dash: 2, data: projectFrom(12) }
            ]
          };
        });
      }
    },
    {
      id: "cycle-extremes", cat: "cycles", src: "cm", fmt: fDec(1),
      t: "Bitcoin Cycle Extremes", d: "Composite top & bottom confirmation index across 5 cycle indicators",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows), ma200 = D.toMap(D.sma(pts, 200)), ma111 = D.toMap(D.sma(pts, 111)), ma350 = D.toMap(D.sma(pts, 350));
          var iss = rows.map(function (r) { return [r.t, r.issUsd]; }), maIss = D.toMap(D.sma(iss, 365));
          var out = [];
          rows.forEach(function (r) {
            var scores = [];
            if (r.mvrv > 0) scores.push(Math.max(0, Math.min(1, (r.mvrv - 0.8) / 3.0)));
            var m2 = ma200[r.t]; if (m2 > 0) scores.push(Math.max(0, Math.min(1, (r.price / m2 - 0.6) / 2.2)));
            var a1 = ma111[r.t], a3 = ma350[r.t]; if (a1 > 0 && a3 > 0) scores.push(Math.max(0, Math.min(1, (a1 / (2 * a3) - 0.3) / 0.7)));
            var mi = maIss[r.t]; if (mi > 0 && r.issUsd > 0) scores.push(Math.max(0, Math.min(1, (r.issUsd / mi - 0.4) / 3.2)));
            if (scores.length >= 2) out.push([r.t, scores.reduce(function (a, b) { return a + b; }, 0) / scores.length * 100]);
          });
          var sl = D.sliceRange(out, range);
          return {
            primary: sl, kind: "colored",
            series: [
              { type: "colored", name: "Cycle Extremes Score", width: 2, data: sl.map(function (p) { return { time: p[0], value: p[1], color: D.thermalColor(p[1] / 100) }; }) },
              { type: "line", name: "Top Zone (80)", color: C.down, width: 1, dash: 2, data: sl.map(function (p) { return [p[0], 80]; }) },
              { type: "line", name: "Bottom Zone (20)", color: C.up, width: 1, dash: 2, data: sl.map(function (p) { return [p[0], 20]; }) }
            ]
          };
        });
      }
    },
    {
      id: "roi-from-peaks", cat: "cycles", src: "cm", fmt: fPct(1),
      t: "ROI Since Peak", d: "Percentage drawdown from all-time high over time",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var peak = 0, out = [];
          rows.forEach(function (r) {
            if (r.price > peak) peak = r.price;
            out.push([r.t, (r.price / peak - 1) * 100]);
          });
          return single(out, range);
        });
      }
    },
    {
      id: "4y-comparison", cat: "cycles", src: "cm", fmt: fPct(0),
      t: "4 Year Comparison", d: "Rolling 4-year (1,460-day) holding period return across cycles",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows), out = [];
          for (var i = 1460; i < pts.length; i++) out.push([pts[i][0], (pts[i][1] / pts[i - 1460][1] - 1) * 100]);
          var sl = D.sliceRange(out, range);
          return {
            primary: sl, kind: "hist",
            series: [{ type: "hist", name: "4-Year Return %", data: sl.map(function (p) { return { time: p[0], value: p[1], color: p[1] >= 0 ? C.up : C.down }; }) }]
          };
        });
      }
    },

    // ═══════════ 5. HALVING CHARTS (4) ═══════════
    {
      id: "halving-progress", cat: "halving", src: "cm", log: true, fmt: fMult,
      t: "Halving Progress", d: "Current cycle progress vs past cycles with all-time highs marked",
      compute: function () {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows);
          var eras = [
            { label: "2012–2016", t0: HALVINGS[1], t1: HALVINGS[2], color: C.blue },
            { label: "2016–2020", t0: HALVINGS[2], t1: HALVINGS[3], color: C.teal },
            { label: "2020–2024", t0: HALVINGS[3], t1: HALVINGS[4], color: C.violet },
            { label: "2024–2028", t0: HALVINGS[4], t1: HALVINGS[5], color: C.btc, bold: true }
          ].map(function (e) {
            var sl = pts.filter(function (p) { return p[0] >= e.t0 && p[0] < e.t1; });
            var base = sl.length ? sl[0][1] : 1, peak = 0, peakDay = 0;
            e.pts = sl.map(function (p) {
              var d = (p[0] - e.t0) / DAY, m = p[1] / base;
              if (m > peak) { peak = m; peakDay = d; }
              return [d, m];
            });
            e.peak = [peakDay, peak];
            return e;
          });
          var cur = eras[3].pts, pct = cur.length ? cur[cur.length - 1][0] / 1460 * 100 : 0;
          return {
            primary: pts, kind: "era", logDefault: true,
            headline: { val: pct.toFixed(1) + "%", sub: "Through Era 4", cls: "" },
            custom: { eras: eras, logY: true, showPeaks: true, xLabel: "Days since halving", fmtY: fMult }
          };
        });
      }
    },
    {
      id: "halving-spiral", cat: "halving", lead: true, src: "cm", fmt: fPrice,
      t: "Halving Spiral", d: "Logarithmic polar spiral of Bitcoin price across 4-year halving revolutions",
      compute: function () {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows);
          return {
            primary: pts, kind: "spiral",
            headline: { val: fPrice(pts[pts.length - 1][1]), sub: "4-year polar clock", cls: "" },
            custom: { pts: pts }
          };
        });
      }
    },
    {
      id: "with-without-halving", cat: "halving", src: "cm", log: true, fmt: fPrice,
      t: "Price With/Without Halving", d: "Compares returns inside halving windows (−6m to +18m) vs outside",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows), withH = [[pts[0][0], pts[0][1]]], withoutH = [[pts[0][0], pts[0][1]]];
          function inWindow(t) {
            for (var i = 1; i <= 4; i++) if (t >= HALVINGS[i] - 180 * DAY && t <= HALVINGS[i] + 540 * DAY) return true;
            return false;
          }
          var vW = pts[0][1], vO = pts[0][1];
          for (var i = 1; i < pts.length; i++) {
            var r = pts[i][1] / pts[i - 1][1];
            if (inWindow(pts[i][0])) vW *= r; else vO *= r;
            withH.push([pts[i][0], vW]);
            withoutH.push([pts[i][0], vO]);
          }
          return {
            primary: D.sliceRange(withH, range), kind: "line", logDefault: true,
            series: slicedSeries([
              { type: "line", name: "Halving Windows Only", color: C.up, width: 2, data: withH },
              { type: "line", name: "Non-Halving Periods Only", color: C.down, width: 2, data: withoutH }
            ], range)
          };
        });
      }
    },
    {
      id: "price-after-halving", cat: "halving", src: "cm", log: true, fmt: fPrice,
      t: "Bitcoin Price After Halvings", d: "Past post-halving price paths scaled to the 2024 halving price",
      compute: function () {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows);
          var h24 = pts.filter(function (p) { return p[0] >= HALVINGS[4]; });
          var p24 = h24.length ? h24[0][1] : 64000;
          var eras = [
            { label: "2012 (scaled)", t0: HALVINGS[1], t1: HALVINGS[2], color: C.blue },
            { label: "2016 (scaled)", t0: HALVINGS[2], t1: HALVINGS[3], color: C.teal },
            { label: "2020 (scaled)", t0: HALVINGS[3], t1: HALVINGS[4], color: C.violet },
            { label: "2024 (actual)", t0: HALVINGS[4], t1: HALVINGS[5], color: C.btc, bold: true }
          ].map(function (e) {
            var sl = pts.filter(function (p) { return p[0] >= e.t0 && p[0] < e.t1; });
            var base = sl.length ? sl[0][1] : p24;
            e.pts = sl.map(function (p) { return [(p[0] - e.t0) / DAY, p[1] / base * p24]; });
            return e;
          });
          return {
            primary: pts, kind: "era", logDefault: true,
            headline: { val: fPrice(pts[pts.length - 1][1]), sub: "Scaled to 2024 (" + fPrice(p24) + ")", cls: "" },
            custom: { eras: eras, logY: true, xLabel: "Days after halving", fmtY: fPrice }
          };
        });
      }
    },

    // ═══════════ 6. STOCK TO FLOW CHARTS (8) ═══════════
    {
      id: "stock-to-flow", cat: "s2f", lead: true, src: "cm", log: true, fmt: fPrice,
      t: "Stock to Flow", d: "Projected Bitcoin price based on the 365-day Stock-to-Flow scarcity ratio",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var sf = s2fRatio(rows), pts = cmPrices(rows), last = pts[pts.length - 1], lastT = last[0];
          var curMod = s2fPrice(sf[sf.length - 1][1]);
          var mod = sf.map(function (p) { return [p[0], s2fPrice(p[1])]; }).concat(
            D.futureTimestamps(lastT, 2, 1).map(function (t) { return [t, s2fPrice(D.supplyAt(t) / (D.dailyIssuanceAt(t) * 365))]; })
          );
          return {
            primary: D.sliceRange(mod, range), kind: "line", logDefault: true,
            headline: modelVerdict(curMod, last[1], "S2F"),
            series: slicedSeries([
              { type: "line", name: "BTC Price", color: C.slate, width: 2, data: pts },
              { type: "line", name: "Stock-to-Flow", color: C.btc, width: 2, data: mod }
            ], range)
          };
        });
      }
    },
    {
      id: "stock-to-flow-v1", cat: "s2f", src: "cm", log: true, fmt: fPrice,
      t: "Stock to Flow Version 1", d: "Original PlanB 2019 Stock-to-Flow model (exp(-1.84) × SF^3.36)",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var sf = s2fRatio(rows), pts = cmPrices(rows);
          var mod = sf.map(function (p) { return [p[0], s2fV1Price(p[1])]; });
          return {
            primary: D.sliceRange(mod, range), kind: "line", logDefault: true,
            series: slicedSeries([
              { type: "line", name: "BTC Price", color: C.slate, width: 2, data: pts },
              { type: "line", name: "S2F v1 Model", color: C.blue, width: 2, data: mod }
            ], range)
          };
        });
      }
    },
    {
      id: "s2fx", cat: "s2f", src: "cm", log: true, fmt: fPrice,
      t: "Stock to Flow Cross Asset", d: "Cross-asset S2FX phase model comparing BTC scarcity clusters",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var sf = s2fRatio(rows), pts = cmPrices(rows);
          var mod = sf.map(function (p) { return [p[0], s2fxPrice(p[1])]; });
          return {
            primary: D.sliceRange(mod, range), kind: "line", logDefault: true,
            series: slicedSeries([
              { type: "line", name: "BTC Price", color: C.slate, width: 2, data: pts },
              { type: "line", name: "S2FX Phase Model", color: C.violet, width: 2, data: mod }
            ], range)
          };
        });
      }
    },
    {
      id: "sf-v1-bands", cat: "s2f", src: "cm", log: true, fmt: fPrice,
      t: "Stock to Flow Bands", d: "463-day smoothed S2F model with ±1σ and ±2σ overbought/oversold bands",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var sf = s2fRatio(rows), pts = cmPrices(rows);
          var raw = sf.map(function (p) { return [p[0], s2fPrice(p[1])]; });
          var mod = D.sma(raw, 463), mMap = D.toMap(mod);
          var devs = [];
          pts.forEach(function (p) { var m = mMap[p[0]]; if (m > 0) devs.push(Math.log10(p[1]) - Math.log10(m)); });
          var varS = devs.reduce(function (s, x) { return s + x * x; }, 0) / (devs.length || 1), sd = Math.sqrt(varS);
          return {
            primary: D.sliceRange(mod, range), kind: "line", logDefault: true,
            series: slicedSeries([
              { type: "line", name: "BTC Price", color: C.price, width: 2, data: pts },
              { type: "line", name: "463D S2F", color: C.btc, width: 2, data: mod },
              { type: "line", name: "+1σ", color: C.amber, width: 1.2, dash: 2, data: mod.map(function (p) { return [p[0], p[1] * Math.pow(10, sd)]; }) },
              { type: "line", name: "+2σ", color: C.down, width: 1.2, dash: 2, data: mod.map(function (p) { return [p[0], p[1] * Math.pow(10, 2 * sd)]; }) },
              { type: "line", name: "−1σ", color: C.up, width: 1.2, dash: 2, data: mod.map(function (p) { return [p[0], p[1] * Math.pow(10, -sd)]; }) }
            ], range)
          };
        });
      }
    },
    {
      id: "colored-s2f", cat: "s2f", src: "cm", log: true, fmt: fPrice,
      t: "Stock to Flow Colored by Percentile", d: "BTC price colored blue-to-red by deviation from S2F projection",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var sf = s2fRatio(rows), devs = sf.map(function (p) { return Math.log10(p[2]) - Math.log10(s2fPrice(p[1])); });
          var pcts = D.percentileRanks(devs);
          var colored = sf.map(function (p, i) { return { time: p[0], value: p[2], color: D.thermalColor(pcts[i]) }; });
          var mod = sf.map(function (p) { return [p[0], s2fPrice(p[1])]; });
          return {
            primary: D.sliceRange(sf.map(function (p) { return [p[0], p[2]]; }), range), kind: "colored", logDefault: true,
            series: [
              { type: "line", name: "S2F Model", color: C.muted, width: 1.5, dash: 2, data: D.sliceRange(mod, range) },
              { type: "colored", name: "BTC Price (S2F Pct)", width: 2.5, data: D.sliceRange(colored, range) }
            ]
          };
        });
      }
    },
    {
      id: "sf-power-law", cat: "s2f", src: "cm", log: true, fmt: fPrice,
      t: "Stock to Flow / Power Law Average", d: "Blended geometric average of Stock-to-Flow and Power Law models",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows), pl = D.fitPowerLaw(pts), sf = s2fRatio(rows);
          var avg = sf.map(function (p) { return [p[0], Math.sqrt(s2fPrice(p[1]) * pl.evalAt(p[0]))]; });
          return {
            primary: D.sliceRange(avg, range), kind: "line", logDefault: true,
            series: slicedSeries([
              { type: "line", name: "BTC Price", color: C.price, width: 2, data: pts },
              { type: "line", name: "S2F / Power Law Avg", color: C.btc, width: 2.2, data: avg },
              { type: "line", name: "Power Law", color: C.up, width: 1.2, dash: 2, data: pts.map(function (p) { return [p[0], pl.evalAt(p[0])]; }) },
              { type: "line", name: "S2F", color: C.blue, width: 1.2, dash: 2, data: sf.map(function (p) { return [p[0], s2fPrice(p[1])]; }) }
            ], range)
          };
        });
      }
    },
    {
      id: "sf-rsi-ma-rp", cat: "s2f", src: "cm", log: true, fmt: fPrice,
      t: "S2F, RSI, Realized Price & 1458D MA", d: "Hybrid valuation chart combining S2F, Realized Price, 4-year SMA & RSI",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows), sf = s2fRatio(rows), ma1458 = D.sma(pts, 1458);
          var rp = rows.filter(function (r) { return r.rp > 0; }).map(function (r) { return [r.t, r.rp]; });
          var r14 = D.rsi(pts, 14), rMap = D.toMap(r14);
          var colored = pts.map(function (p) { var rv = rMap[p[0]]; return { time: p[0], value: p[1], color: D.thermalColor((isFinite(rv) ? rv : 50) / 100) }; });
          return {
            primary: D.sliceRange(pts, range), kind: "colored", logDefault: true,
            series: [
              { type: "colored", name: "BTC Price (RSI Colored)", width: 2, data: D.sliceRange(colored, range) },
              { type: "line", name: "Stock-to-Flow", color: C.blue, width: 1.5, dash: 2, data: D.sliceRange(sf.map(function (p) { return [p[0], s2fPrice(p[1])]; }), range) },
              { type: "line", name: "Realized Price", color: C.up, width: 1.8, data: D.sliceRange(rp, range) },
              { type: "line", name: "1458D SMA", color: C.gold, width: 1.8, data: D.sliceRange(ma1458, range) }
            ]
          };
        });
      }
    },
    {
      id: "sf-rainbow", cat: "s2f", src: "cm", log: true, fmt: fPrice,
      t: "S2F Rainbow", d: "Rainbow valuation bands centered on the Stock-to-Flow model",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var sf = s2fRatio(rows), pts = cmPrices(rows);
          var mults = [0.25, 0.45, 0.7, 1.0, 1.5, 2.3, 3.6];
          var names = ["Deep Value", "Cheap", "Accumulate", "S2F Fair", "Warm", "Hot", "Bubble"];
          var ser = mults.map(function (m, idx) {
            return { type: "line", name: names[idx], color: RAINBOW[idx], width: 1.4, data: sf.map(function (p) { return [p[0], s2fPrice(p[1]) * m]; }) };
          });
          ser.push({ type: "line", name: "BTC Price", color: C.price, width: 2, data: pts });
          return { primary: D.sliceRange(pts, range), kind: "line", logDefault: true, series: slicedSeries(ser, range) };
        });
      }
    },

    // ═══════════ 7. PRICE PERFORMANCE CHARTS (7) ═══════════
    {
      id: "quarterly-performance", cat: "performance", src: "cm", fmt: fPct(1),
      t: "Quarterly Price Performance", d: "Quarterly BTC percentage returns with quarter-end closing price",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var q = D.quarterlyCloses(cmPrices(rows)), ret = [];
          for (var i = 1; i < q.length; i++) ret.push([q[i][0], (q[i][1] / q[i - 1][1] - 1) * 100]);
          var sl = D.sliceRange(ret, range);
          return {
            primary: sl, kind: "hist",
            series: [{ type: "hist", name: "Quarterly Return %", data: sl.map(function (p) { return { time: p[0], value: p[1], color: p[1] >= 0 ? C.up : C.down }; }) }]
          };
        });
      }
    },
    {
      id: "yoy-change", cat: "performance", src: "cm", fmt: fPct(1),
      t: "Year-Over-Year (YoY) % Change", d: "Rolling 365-day percentage change in Bitcoin price",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows), out = [];
          for (var i = 365; i < pts.length; i++) out.push([pts[i][0], (pts[i][1] / pts[i - 365][1] - 1) * 100]);
          var sl = D.sliceRange(out, range);
          return {
            primary: sl, kind: "hist",
            series: [{ type: "hist", name: "YoY % Change", data: sl.map(function (p) { return { time: p[0], value: p[1], color: p[1] >= 0 ? C.up : C.down }; }) }]
          };
        });
      }
    },
    {
      id: "daily-performance", cat: "performance", src: "cm", fmt: fPct(2),
      t: "Bitcoin Daily Price Performance", d: "Daily percentage gain or loss across Bitcoin's price history",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows), out = [];
          for (var i = 1; i < pts.length; i++) out.push([pts[i][0], (pts[i][1] / pts[i - 1][1] - 1) * 100]);
          var sl = D.sliceRange(out, range);
          return {
            primary: sl, kind: "hist",
            series: [{ type: "hist", name: "Daily Return %", data: sl.map(function (p) { return { time: p[0], value: p[1], color: p[1] >= 0 ? C.up : C.down }; }) }]
          };
        });
      }
    },
    {
      id: "monthly-performance", cat: "performance", src: "cm", fmt: fPct(1),
      t: "Bitcoin Monthly Returns", d: "Monthly percentage return compared to prior month's close",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var m = D.monthlyCloses(cmPrices(rows)), ret = [];
          for (var i = 1; i < m.length; i++) ret.push([m[i][0], (m[i][1] / m[i - 1][1] - 1) * 100]);
          var sl = D.sliceRange(ret, range);
          return {
            primary: sl, kind: "hist",
            series: [{ type: "hist", name: "Monthly Return %", data: sl.map(function (p) { return { time: p[0], value: p[1], color: p[1] >= 0 ? C.up : C.down }; }) }]
          };
        });
      }
    },
    {
      id: "yearly-candles", cat: "performance", lead: true, src: "cm", log: true, fmt: fPrice,
      t: "Bitcoin Yearly Candles", d: "Annual OHLC candlestick chart of Bitcoin since 2010",
      compute: function () {
        return D.getCmBtc().then(function (rows) {
          var candles = D.yearlyOHLC(cmPrices(rows));
          var primary = candles.map(function (c) { return [c.time, c.close]; });
          var last = candles[candles.length - 1];
          var ytd = last && last.open > 0 ? (last.close / last.open - 1) * 100 : 0;
          return {
            primary: primary, kind: "candles", logDefault: true,
            headline: { val: fPrice(last.close), sub: "YTD " + fPct(1)(ytd), cls: ytd >= 0 ? "pos" : "neg" },
            series: [{ type: "candles", name: "Yearly OHLC", data: candles }]
          };
        });
      }
    },
    {
      id: "price-current-date", cat: "performance", src: "cm", log: true, fmt: fPrice,
      t: "Price on Current Date", d: "Bitcoin price on today's calendar day across every year since 2010",
      compute: function () {
        return D.getCmBtc().then(function (rows) {
          var now = new Date(), mo = now.getUTCMonth(), dy = now.getUTCDate();
          var byY = {};
          rows.forEach(function (r) {
            var d = new Date(r.t * 1000), y = d.getUTCFullYear();
            var target = Date.UTC(y, mo, dy) / 1000;
            var dist = Math.abs(r.t - target);
            if (!byY[y] || dist < byY[y].dist) byY[y] = { t: r.t, v: r.price, dist: dist };
          });
          var pts = Object.keys(byY).map(Number).sort(function (a, b) { return a - b; })
            .filter(function (y) { return byY[y].dist <= 5 * DAY; })
            .map(function (y) { return [byY[y].t, byY[y].v]; });
          var lbl = now.toLocaleDateString([], { month: "short", day: "numeric" });
          return {
            primary: pts, kind: "hist", logDefault: true,
            headline: { val: fPrice(pts[pts.length - 1][1]), sub: lbl + " across " + pts.length + " years", cls: "" },
            series: [{ type: "hist", name: "Price on " + lbl, data: pts.map(function (p) { return { time: p[0], value: p[1], color: C.btc }; }) }]
          };
        });
      }
    },
    {
      id: "yearly-roi", cat: "performance", src: "cm", fmt: fPct(1),
      t: "Yearly ROI", d: "Return on investment from January 1st of each calendar year",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var openByY = {}, out = [];
          rows.forEach(function (r) {
            var y = new Date(r.t * 1000).getUTCFullYear();
            if (!openByY[y]) openByY[y] = r.price;
            out.push([r.t, (r.price / openByY[y] - 1) * 100]);
          });
          var sl = D.sliceRange(out, range);
          return {
            primary: sl, kind: "hist",
            series: [{ type: "hist", name: "YTD ROI %", data: sl.map(function (p) { return { time: p[0], value: p[1], color: p[1] >= 0 ? C.up : C.down }; }) }]
          };
        });
      }
    },

    // ═══════════ 8. MINING CHARTS (9) ═══════════
    {
      id: "hash", cat: "mining", lead: true, src: "bc", fmt: fHash,
      t: "Hashrate", d: "Total computing power securing the Bitcoin network",
      compute: function (range) {
        return D.getBc("hash", "hash-rate", range, 1e12).then(function (v) { return { primary: v, kind: "area" }; });
      }
    },
    {
      id: "diff", cat: "mining", src: "bc", fmt: fNum,
      t: "Bitcoin Mining Difficulty", d: "Historical mining difficulty colored green on upward retargets, red on downward",
      compute: function (range) {
        return D.getBc("diff", "difficulty", range, 1).then(function (v) {
          var lastDir = C.up;
          var colored = v.map(function (p, i) {
            if (i > 0 && p[1] !== v[i - 1][1]) lastDir = p[1] > v[i - 1][1] ? C.up : C.down;
            return { time: p[0], value: p[1], color: lastDir };
          });
          return { primary: v, kind: "colored", series: [{ type: "colored", name: "Difficulty", width: 2, data: colored }] };
        });
      }
    },
    {
      id: "future-supply", cat: "mining", src: "cm", fmt: fUsd,
      t: "Value of Future Bitcoin Supply (USD)", d: "USD value of remaining unmined bitcoin below the 21M cap",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var out = rows.map(function (r) { return [r.t, Math.max(0, 21000000 - r.supply) * r.price]; });
          return single(out, range);
        });
      }
    },
    {
      id: "miner-monthly-revenue", cat: "mining", src: "cm", fmt: fUsd,
      t: "Bitcoin Miner Monthly Revenue", d: "Total monthly revenue (block subsidy + fees) earned by miners in USD",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var byM = {};
          rows.forEach(function (r) {
            var d = new Date(r.t * 1000), k = d.getUTCFullYear() * 12 + d.getUTCMonth();
            var rev = (r.issUsd || 0) + (isFinite(r.feeBtc) ? r.feeBtc * r.price : 0);
            if (!byM[k]) byM[k] = { t: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000, v: 0 };
            byM[k].v += rev;
          });
          var pts = Object.keys(byM).map(Number).sort(function (a, b) { return a - b; }).map(function (k) { return [byM[k].t, byM[k].v]; });
          var sl = D.sliceRange(pts, range);
          return {
            primary: sl, kind: "hist",
            series: [{ type: "hist", name: "Monthly Miner Revenue", data: sl.map(function (p) { return { time: p[0], value: p[1], color: C.btc }; }) }]
          };
        });
      }
    },
    {
      id: "miner-capitulation", cat: "mining", src: "cm", log: true, fmt: fPrice,
      t: "Bitcoin Miner Capitulation", d: "BTC price colored by days since a mining difficulty trough",
      compute: function (range) {
        return Promise.all([D.getCmBtc(), D.getDifficultyAll()]).then(function (res) {
          var pts = cmPrices(res[0]), diff = res[1], al = D.alignByDay(pts, diff, 14);
          var lastTrough = al.length ? al[0][0] : 0, minAfterDrop = Infinity, inDrop = false;
          var colored = al.map(function (x, i) {
            var prev = i > 0 ? al[i - 1][2] : x[2];
            if (x[2] < prev * 0.995) { inDrop = true; minAfterDrop = Math.min(minAfterDrop, x[2]); lastTrough = x[0]; }
            else if (inDrop && x[2] > minAfterDrop * 1.02) { inDrop = false; minAfterDrop = Infinity; }
            var daysSince = (x[0] - lastTrough) / DAY;
            return { time: x[0], value: x[1], color: D.thermalColor(Math.min(1, daysSince / 365)) };
          });
          return {
            primary: D.sliceRange(pts, range), kind: "colored", logDefault: true,
            series: [{ type: "colored", name: "BTC Price (Days Since Diff Trough)", width: 2.2, data: D.sliceRange(colored, range) }]
          };
        });
      }
    },
    {
      id: "fees-percent-of-reward", cat: "mining", src: "cm", fmt: fPctU(2),
      t: "Fees Percent of Block Reward", d: "Share of total daily miner revenue coming from transaction fees",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var out = rows.filter(function (r) { return isFinite(r.feeBtc) && r.issBtc > 0; })
            .map(function (r) { return [r.t, r.feeBtc / (r.issBtc + r.feeBtc) * 100]; });
          var ma = D.sma(out, 30);
          return {
            primary: D.sliceRange(out, range), kind: "line",
            series: slicedSeries([
              { type: "line", name: "Daily Fee Share %", color: C.muted, width: 1, data: out },
              { type: "line", name: "30D MA", color: C.btc, width: 2, data: ma }
            ], range)
          };
        });
      }
    },
    {
      id: "hash-price", cat: "mining", src: "cm", fmt: function (v) { return F.sym() + (v * B.cur.rate).toFixed(4) + "/TH"; },
      t: "Hash Price", d: "Daily miner revenue generated per terahash per second (USD / TH/s / day)",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var out = rows.filter(function (r) { return r.hashTh > 1 && r.issUsd > 0; }).map(function (r) {
            var rev = r.issUsd + (isFinite(r.feeBtc) ? r.feeBtc * r.price : 0);
            return [r.t, rev / r.hashTh];
          });
          return single(out, range, { logDefault: true });
        });
      }
    },
    {
      id: "rev", cat: "mining", src: "bc", fmt: fUsd,
      t: "Miner Revenue", d: "Total block rewards and transaction fees earned per day",
      compute: function (range) {
        return D.getBc("rev", "miners-revenue", range, 1).then(function (v) { return { primary: v, kind: "area" }; });
      }
    },
    {
      id: "fees", cat: "mining", src: "bc", fmt: fUsd,
      t: "Fees Per Day", d: "Total Bitcoin transaction fees paid per day on the network",
      compute: function (range) {
        return D.getBc("fees", "transaction-fees-usd", range, 1).then(function (v) { return { primary: v, kind: "area" }; });
      }
    },

    // ═══════════ 9. MOVING AVERAGE CHARTS (8) ═══════════
    {
      id: "sma1458", cat: "ma", src: "cm", log: true, fmt: fPrice,
      t: "1458-Day SMA Heatmap", d: "BTC price colored by monthly % growth of the 4-year (1458-day) SMA",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows), sma = D.sma(pts, 1458), rate = [];
          for (var i = 30; i < sma.length; i++) rate.push([sma[i][0], (sma[i][1] / sma[i - 30][1] - 1) * 100]);
          var rMap = D.toMap(rate), pcts = D.percentileRanks(rate.map(function (x) { return x[1]; })), pMap = Object.create(null);
          rate.forEach(function (x, i) { pMap[x[0]] = pcts[i]; });
          var colored = pts.filter(function (p) { return pMap[p[0]] != null; }).map(function (p) { return { time: p[0], value: p[1], color: D.thermalColor(pMap[p[0]]) }; });
          return {
            primary: D.sliceRange(pts, range), kind: "colored", logDefault: true,
            series: [
              { type: "line", name: "1458D SMA", color: C.muted, width: 1.5, dash: 2, data: D.sliceRange(sma, range) },
              { type: "colored", name: "BTC Price (1458D Heat)", width: 2.2, data: D.sliceRange(colored, range) }
            ]
          };
        });
      }
    },
    {
      id: "mayer-multiple", cat: "ma", src: "cm", fmt: fDec(2),
      t: "Mayer Multiple", d: "Ratio of Bitcoin's price to its 200-day simple moving average",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows), ma = D.toMap(D.sma(pts, 200)), out = [];
          pts.forEach(function (p) { var m = ma[p[0]]; if (m > 0) out.push([p[0], p[1] / m]); });
          var sl = D.sliceRange(out, range);
          return {
            primary: sl, kind: "area",
            series: [
              { type: "area", name: "Mayer Multiple", color: C.btc, width: 2, data: sl },
              { type: "line", name: "Overbought (2.4)", color: C.down, width: 1, dash: 2, data: sl.map(function (p) { return [p[0], 2.4]; }) },
              { type: "line", name: "200DMA (1.0)", color: C.muted, width: 1, dash: 2, data: sl.map(function (p) { return [p[0], 1.0]; }) }
            ]
          };
        });
      }
    },
    {
      id: "mayer-bands", cat: "ma", lead: true, src: "cm", log: true, fmt: fPrice,
      t: "Mayer Bands", d: "Price overlaid on 0.8×, 1.0×, 1.5×, 2.4× & 3.0× 200-day moving average bands",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows), ma = D.sma(pts, 200);
          return {
            primary: D.sliceRange(pts, range), kind: "line", logDefault: true,
            series: slicedSeries([
              { type: "line", name: "BTC Price", color: C.price, width: 2, data: pts },
              { type: "line", name: "0.8× (Oversold)", color: C.up, width: 1.3, data: ma.map(function (p) { return [p[0], p[1] * 0.8]; }) },
              { type: "line", name: "1.0× (200DMA)", color: C.teal, width: 1.5, data: ma },
              { type: "line", name: "1.5×", color: C.gold, width: 1.3, dash: 2, data: ma.map(function (p) { return [p[0], p[1] * 1.5]; }) },
              { type: "line", name: "2.4× (Bull)", color: C.btc, width: 1.3, dash: 2, data: ma.map(function (p) { return [p[0], p[1] * 2.4]; }) },
              { type: "line", name: "3.0× (Extreme)", color: C.down, width: 1.3, dash: 2, data: ma.map(function (p) { return [p[0], p[1] * 3.0]; }) }
            ], range)
          };
        });
      }
    },
    {
      id: "50-200-ma", cat: "ma", src: "cm", fmt: fPrice,
      t: "50/200 Day Moving Average", d: "50-day and 200-day moving averages with Golden & Death crosses",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows), ma50 = D.sma(pts, 50), ma200 = D.sma(pts, 200), m200 = D.toMap(ma200);
          var markers = [], prev = null;
          ma50.forEach(function (p) {
            var b = m200[p[0]]; if (!(b > 0)) return;
            var d = p[1] - b;
            if (prev != null && prev <= 0 && d > 0) markers.push({ time: p[0], position: "belowBar", color: C.up, shape: "arrowUp", text: "Golden" });
            if (prev != null && prev >= 0 && d < 0) markers.push({ time: p[0], position: "aboveBar", color: C.down, shape: "arrowDown", text: "Death" });
            prev = d;
          });
          var sP = D.sliceRange(pts, range), t0 = sP[0][0];
          return {
            primary: sP, kind: "line",
            markers: markers.filter(function (m) { return m.time >= t0; }),
            series: slicedSeries([
              { type: "line", name: "BTC Price", color: C.slate, width: 1.5, data: pts },
              { type: "line", name: "50DMA", color: C.btc, width: 2, data: ma50 },
              { type: "line", name: "200DMA", color: C.blue, width: 2, data: ma200 }
            ], range)
          };
        });
      }
    },
    {
      id: "50w-ma", cat: "ma", src: "cm", log: true, fmt: fPrice,
      t: "50 Week Moving Average", d: "50-week (350-day) moving average vs BTC price and prior cycle peak",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows), ma50w = D.sma(pts, 350);
          return {
            primary: D.sliceRange(ma50w, range), kind: "line", logDefault: true,
            series: slicedSeries([
              { type: "line", name: "BTC Price", color: C.slate, width: 1.5, data: pts },
              { type: "line", name: "50W MA", color: C.btc, width: 2.2, data: ma50w }
            ], range)
          };
        });
      }
    },
    {
      id: "colored-mayer-multiple", cat: "ma", src: "cm", fmt: fDec(2),
      t: "Colored Mayer Multiple", d: "Mayer Multiple colored blue-to-red by historical percentile",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows), ma = D.toMap(D.sma(pts, 200)), mm = [];
          pts.forEach(function (p) { var m = ma[p[0]]; if (m > 0) mm.push([p[0], p[1] / m]); });
          var pcts = D.percentileRanks(mm.map(function (x) { return x[1]; }));
          var colored = mm.map(function (p, i) { return { time: p[0], value: p[1], color: D.thermalColor(pcts[i]) }; });
          return {
            primary: D.sliceRange(mm, range), kind: "colored",
            series: [{ type: "colored", name: "Mayer Multiple", width: 2.2, data: D.sliceRange(colored, range) }]
          };
        });
      }
    },
    {
      id: "realized-mayer-multiple", cat: "ma", src: "cm", fmt: fDec(2),
      t: "Realized Mayer Multiple", d: "Ratio of Realized Price to its 200-day moving average",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var rp = rows.filter(function (r) { return r.rp > 0; }).map(function (r) { return [r.t, r.rp]; });
          var ma = D.toMap(D.sma(rp, 200)), out = [];
          rp.forEach(function (p) { var m = ma[p[0]]; if (m > 0) out.push([p[0], p[1] / m]); });
          var sl = D.sliceRange(out, range);
          return {
            primary: sl, kind: "line",
            series: [
              { type: "line", name: "Realized Mayer Multiple", color: C.btc, width: 2, data: sl },
              { type: "line", name: "Neutral (1.0)", color: C.muted, width: 1, dash: 2, data: sl.map(function (p) { return [p[0], 1]; }) }
            ]
          };
        });
      }
    },
    {
      id: "200w-ma", cat: "ma", src: "cm", log: true, fmt: fPrice,
      t: "200 Week Moving Average", d: "200-week (1,400-day) moving average historical cycle floor vs BTC price",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows), ma200w = D.sma(pts, 1400);
          return {
            primary: D.sliceRange(ma200w, range), kind: "line", logDefault: true,
            series: slicedSeries([
              { type: "line", name: "BTC Price", color: C.slate, width: 1.5, data: pts },
              { type: "line", name: "200W MA", color: C.up, width: 2.4, data: ma200w }
            ], range)
          };
        });
      }
    },

    // ═══════════ 10. MACRO CHARTS (6) ═══════════
    {
      id: "sp500-usd-gold-btc", cat: "macro", lead: true, src: "macro", log: true, fmt: fDec(1),
      t: "S&P 500 in USD, Gold & BTC", d: "Indexed S&P 500 performance priced in USD, Gold ounces, and Bitcoin",
      compute: function (range) {
        return Promise.all([D.getCmBtc(), requireLocal("macro", function (j) { return j.sp500 && j.sp500.length > 50 && j.gold && j.gold.length > 50; })]).then(function (res) {
          var btc = cmPrices(res[0]), sp = res[1].sp500, gold = res[1].gold;
          var al1 = D.alignByDay(sp, gold, 7), al2 = D.alignByDay(al1.map(function (x) { return [x[0], x[1]]; }), btc, 7);
          var gMap = D.toMap(gold), spUsd = [], spGold = [], spBtc = [];
          al2.forEach(function (x) {
            var g = gMap[x[0]];
            if (g > 0 && x[2] > 0) {
              spUsd.push([x[0], x[1]]);
              spGold.push([x[0], x[1] / g]);
              spBtc.push([x[0], x[1] / x[2]]);
            }
          });
          var sU = D.sliceRange(spUsd, range), sG = D.sliceRange(spGold, range), sB = D.sliceRange(spBtc, range);
          function norm(a) { var b = a.length ? a[0][1] : 1; return a.map(function (p) { return [p[0], p[1] / b * 100]; }); }
          var nU = norm(sU), nG = norm(sG), nB = norm(sB);
          return {
            primary: nB, kind: "line", logDefault: true,
            series: [
              { type: "line", name: "S&P 500 in USD (Idx=100)", color: C.blue, width: 1.8, data: nU },
              { type: "line", name: "S&P 500 in Gold (Idx=100)", color: C.gold, width: 1.8, data: nG },
              { type: "line", name: "S&P 500 in BTC (Idx=100)", color: C.btc, width: 2.2, data: nB }
            ]
          };
        });
      }
    },
    {
      id: "dxy-btc", cat: "macro", src: "macro", fmt: fDec(2),
      t: "DXY vs BTC", d: "US Dollar Index (DXY) compared alongside Bitcoin price",
      compute: function (range) {
        return Promise.all([D.getCmBtc(), requireLocal("macro", function (j) { return j.dxy && j.dxy.length > 50; })]).then(function (res) {
          var btc = cmPrices(res[0]), dxy = res[1].dxy;
          return {
            primary: D.sliceRange(dxy, range), kind: "line",
            series: slicedSeries([
              { type: "line", name: "DXY (Right)", color: C.blue, width: 2, scale: "right", data: dxy },
              { type: "line", name: "BTC Price (Left)", color: C.btc, width: 2, scale: "left", data: btc }
            ], range)
          };
        });
      }
    },
    {
      id: "sp-gold-ratio", cat: "macro", src: "macro", fmt: fDec(2),
      t: "S&P 500 / Gold Ratio", d: "Ounces of gold required to buy the S&P 500 index",
      compute: function (range) {
        return requireLocal("macro", function (j) { return j.sp500 && j.sp500.length > 50 && j.gold && j.gold.length > 50; }).then(function (j) {
          var al = D.alignByDay(j.sp500, j.gold, 7);
          return single(al.map(function (x) { return [x[0], x[1] / x[2]]; }), range);
        });
      }
    },
    {
      id: "tether-yoy", cat: "macro", src: "cm", fmt: fPct(1),
      t: "Tether BTC (YoY)", d: "Year-over-year % change in USDT supply alongside Bitcoin price",
      compute: function (range) {
        return Promise.all([D.getCmBtc(), D.getCmUsdt()]).then(function (res) {
          var btc = cmPrices(res[0]), usdt = res[1], yoy = [];
          for (var i = 365; i < usdt.length; i++) yoy.push([usdt[i][0], Math.min(500, (usdt[i][1] / usdt[i - 365][1] - 1) * 100)]);
          return {
            primary: D.sliceRange(yoy, range), kind: "line",
            series: slicedSeries([
              { type: "line", name: "USDT Supply YoY % (Right)", color: C.up, width: 2, scale: "right", data: yoy },
              { type: "line", name: "BTC Price (Left)", color: C.btc, width: 2, scale: "left", data: btc }
            ], range)
          };
        });
      }
    },
    {
      id: "tether-mom", cat: "macro", src: "cm", fmt: fPct(1),
      t: "Tether BTC Monthly", d: "30-day % change in USDT supply alongside Bitcoin price",
      compute: function (range) {
        return Promise.all([D.getCmBtc(), D.getCmUsdt()]).then(function (res) {
          var btc = cmPrices(res[0]), usdt = res[1], mom = [];
          for (var i = 30; i < usdt.length; i++) mom.push([usdt[i][0], Math.max(-50, Math.min(100, (usdt[i][1] / usdt[i - 30][1] - 1) * 100))]);
          return {
            primary: D.sliceRange(mom, range), kind: "line",
            series: slicedSeries([
              { type: "line", name: "USDT 30D Change % (Right)", color: C.teal, width: 2, scale: "right", data: mom },
              { type: "line", name: "BTC Price (Left)", color: C.btc, width: 2, scale: "left", data: btc }
            ], range)
          };
        });
      }
    },
    {
      id: "btc-gold-z-score", cat: "macro", src: "macro", fmt: fDec(2),
      t: "BTC / Gold Z-Score", d: "Rolling 365-day Z-Score measuring relative value of Bitcoin vs Gold",
      compute: function (range) {
        return Promise.all([D.getCmBtc(), requireLocal("macro", function (j) { return j.gold && j.gold.length > 60; })]).then(function (res) {
          var al = D.alignByDay(cmPrices(res[0]), res[1].gold, 7);
          var ratio = al.map(function (x) { return [x[0], x[1] / x[2]]; });
          var ma = D.toMap(D.sma(ratio, 365)), sd = D.toMap(D.rollingStd(ratio, 365)), out = [];
          ratio.forEach(function (p) {
            var m = ma[p[0]], s = sd[p[0]];
            if (m > 0 && s > 0) out.push([p[0], (p[1] - m) / s]);
          });
          var sl = D.sliceRange(out, range);
          return {
            primary: sl, kind: "line",
            series: [
              { type: "line", name: "BTC/Gold Z-Score", color: C.btc, width: 2, data: sl },
              { type: "line", name: "+2σ", color: C.down, width: 1, dash: 2, data: sl.map(function (p) { return [p[0], 2]; }) },
              { type: "line", name: "0", color: C.muted, width: 1, dash: 2, data: sl.map(function (p) { return [p[0], 0]; }) },
              { type: "line", name: "−2σ", color: C.up, width: 1, dash: 2, data: sl.map(function (p) { return [p[0], -2]; }) }
            ]
          };
        });
      }
    },

    // ═══════════ 11. HODL WAVE CHARTS (10) ═══════════
    {
      id: "1y-hodl-wave", cat: "hodl", lead: true, src: "hodl", fmt: fPctU(1),
      t: "1-Year+ HODL", d: "Percentage of bitcoin supply unmoved for more than 1 year",
      compute: function (range) { return requireLocal("hodl", function (j) { return j.t && j.t.length > 10; }).then(function (h) { return single(hodlPctAbove(h, 6), range); }); }
    },
    {
      id: "2y-hodl-wave", cat: "hodl", src: "hodl", fmt: fPctU(1),
      t: "2-Year+ HODL", d: "Percentage of bitcoin supply unmoved for more than 2 years",
      compute: function (range) { return requireLocal("hodl", function (j) { return j.t && j.t.length > 10; }).then(function (h) { return single(hodlPctAbove(h, 7), range); }); }
    },
    {
      id: "3y-hodl-wave", cat: "hodl", src: "hodl", fmt: fPctU(1),
      t: "3-Year+ HODL", d: "Percentage of bitcoin supply unmoved for more than 3 years",
      compute: function (range) { return requireLocal("hodl", function (j) { return j.t && j.t.length > 10; }).then(function (h) { return single(hodlPctAbove(h, 8), range); }); }
    },
    {
      id: "5y-hodl-wave", cat: "hodl", src: "hodl", fmt: fPctU(1),
      t: "5-Year+ HODL", d: "Percentage of bitcoin supply unmoved for more than 5 years",
      compute: function (range) { return requireLocal("hodl", function (j) { return j.t && j.t.length > 10; }).then(function (h) { return single(hodlPctAbove(h, 10), range); }); }
    },
    {
      id: "7y-hodl-wave", cat: "hodl", src: "hodl", fmt: fPctU(1),
      t: "7-Year+ HODL", d: "Percentage of bitcoin supply unmoved for more than 7 years",
      compute: function (range) { return requireLocal("hodl", function (j) { return j.t && j.t.length > 10; }).then(function (h) { return single(hodlPctAbove(h, 11), range); }); }
    },
    {
      id: "10y-hodl-wave", cat: "hodl", src: "hodl", fmt: fPctU(1),
      t: "10-Year+ HODL", d: "Percentage of bitcoin supply unmoved for more than 10 years",
      compute: function (range) { return requireLocal("hodl", function (j) { return j.t && j.t.length > 10; }).then(function (h) { return single(hodlPctAbove(h, 12), range); }); }
    },
    {
      id: "ancient-supply", cat: "hodl", src: "hodl", fmt: fBtcM,
      t: "Bitcoin Ancient Supply (10y+)", d: "Total amount of bitcoin unmoved for at least 10 years",
      compute: function (range) {
        return requireLocal("hodl", function (j) { return j.t && j.t.length > 10; }).then(function (h) {
          var pts = h.t.map(function (t, i) { return [t, h.bands[12][i] || 0]; }).filter(function (p) { return p[1] > 0; });
          return single(pts, range);
        });
      }
    },
    {
      id: "ancient-supply-growth", cat: "hodl", src: "hodl", fmt: fBtc,
      t: "Ancient Supply Growth (10y+)", d: "30-day positive growth of coins aging past 10 years dormant",
      compute: function (range) {
        return requireLocal("hodl", function (j) { return j.t && j.t.length > 40; }).then(function (h) {
          var pts = h.t.map(function (t, i) { return [t, h.bands[12][i] || 0]; });
          var g = diffN(pts, 30).map(function (p) { return [p[0], Math.max(0, p[1])]; });
          var sl = D.sliceRange(g, range);
          return { primary: sl, kind: "hist", series: [{ type: "hist", name: "30D Ancient Growth", data: sl.map(function (p) { return { time: p[0], value: p[1], color: C.up }; }) }] };
        });
      }
    },
    {
      id: "ancient-supply-decrease", cat: "hodl", src: "hodl", fmt: fBtc,
      t: "Ancient Supply Decrease (10y+)", d: "Coins dormant 10+ years that were spent/reactivated (30-day window)",
      compute: function (range) {
        return requireLocal("hodl", function (j) { return j.t && j.t.length > 40; }).then(function (h) {
          var pts = h.t.map(function (t, i) { return [t, h.bands[12][i] || 0]; });
          var dec = diffN(pts, 30).map(function (p) { return [p[0], Math.max(0, -p[1])]; });
          var sl = D.sliceRange(dec, range);
          return { primary: sl, kind: "hist", series: [{ type: "hist", name: "30D Ancient Spent", data: sl.map(function (p) { return { time: p[0], value: p[1], color: C.down }; }) }] };
        });
      }
    },
    {
      id: "ancient-supply-daily-issuance", cat: "hodl", src: "hodl", fmt: fBtc,
      t: "Ancient Supply vs Daily Issuance (10y+)", d: "Daily growth of 10y+ dormant bitcoin compared to daily newly mined BTC",
      compute: function (range) {
        return requireLocal("hodl", function (j) { return j.t && j.t.length > 40; }).then(function (h) {
          var pts = h.t.map(function (t, i) { return [t, h.bands[12][i] || 0]; });
          var anc30 = diffN(pts, 30).map(function (p) { return [p[0], p[1] / 30]; });
          var iss = anc30.map(function (p) { return [p[0], D.dailyIssuanceAt(p[0])]; });
          return {
            primary: D.sliceRange(anc30, range), kind: "line",
            series: slicedSeries([
              { type: "line", name: "10y+ Net Daily Growth", color: C.up, width: 2, data: anc30 },
              { type: "line", name: "Daily BTC Issuance", color: C.btc, width: 2, data: iss }
            ], range)
          };
        });
      }
    },

    // ═══════════ 12. MARKET, ETF & NETWORK / OTHER (27) ═══════════
    {
      id: "price", cat: "other", lead: true, src: "bc", live: true, fmt: fPrice,
      t: "Price", d: "Price of one bitcoin",
      compute: function (range) { return D.getBc("price", "market-price", range, 1).then(function (v) { return { primary: v, kind: "area" }; }); }
    },
    {
      id: "mcap", cat: "other", src: "bc", fmt: fUsd,
      t: "Market Cap", d: "Bitcoin's total market capitalization (price × circulating supply)",
      compute: function (range) { return D.getBc("mcap", "market-cap", range, 1).then(function (v) { return { primary: v, kind: "area" }; }); }
    },
    {
      id: "golden-ratio", cat: "other", src: "cm", log: true, fmt: fPrice,
      t: "Golden Ratio", d: "350-day moving average multiplied by Fibonacci / Golden Ratio multiples",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows), ma = D.sma(pts, 350);
          var mults = [[1, "350DMA", C.slate], [1.6, "×1.6 (φ)", C.up], [2, "×2", C.teal], [3, "×3", C.gold], [5, "×5", C.btc], [8, "×8", C.down]];
          var ser = [{ type: "line", name: "BTC Price", color: C.price, width: 2, data: pts }].concat(mults.map(function (m) {
            return { type: "line", name: m[1], color: m[2], width: m[0] === 1.6 ? 2 : 1.2, dash: m[0] > 1.6 ? 2 : 0, data: ma.map(function (p) { return [p[0], p[1] * m[0]]; }) };
          }));
          return { primary: D.sliceRange(pts, range), kind: "line", logDefault: true, series: slicedSeries(ser, range) };
        });
      }
    },
    {
      id: "profitable-days", cat: "other", src: "cm", log: true, fmt: fPrice,
      t: "Profitable Days", d: "Days in Bitcoin history where buying would be profitable at today's price",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows), spot = B.spot() || pts[pts.length - 1][1], prof = 0;
          var colored = pts.map(function (p) {
            var ok = p[1] <= spot;
            if (ok) prof++;
            return { time: p[0], value: p[1], color: ok ? C.up : C.down };
          });
          var pct = (prof / pts.length * 100).toFixed(1);
          return {
            primary: D.sliceRange(pts, range), kind: "colored", logDefault: true,
            headline: { val: pct + "%", sub: F.int(prof) + " of " + F.int(pts.length) + " days profitable", cls: "pos" },
            series: [{ type: "colored", name: "BTC Price (Green = Profitable)", width: 2, data: D.sliceRange(colored, range) }]
          };
        });
      }
    },
    {
      id: "inflation", cat: "other", src: "cm", fmt: fPctU(2),
      t: "Bitcoin Inflation Rate", d: "Annualized BTC monetary inflation since 2009 plus future halving schedule",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var out = [];
          rows.forEach(function (r) {
            if (r.supply > 0 && r.issBtc > 0) out.push([r.t, Math.min(120, r.issBtc * 365 / r.supply * 100)]);
          });
          var lastT = rows[rows.length - 1].t;
          D.futureTimestamps(lastT, 8, 1).forEach(function (t) {
            var sup = D.supplyAt(t);
            if (sup > 0) out.push([t, D.dailyIssuanceAt(t) * 365 / sup * 100]);
          });
          return single(out, range);
        });
      }
    },
    {
      id: "satoshi-per-dollar", cat: "other", src: "cm", log: true, fmt: fSats,
      t: "Satoshis per Dollar", d: "Number of satoshis one US dollar buys over time",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          return single(rows.map(function (r) { return [r.t, 1e8 / r.price]; }), range, { logDefault: true });
        });
      }
    },
    {
      id: "btc-gold", cat: "other", src: "macro", fmt: fOz,
      t: "Bitcoin Priced in Gold", d: "Price of one bitcoin denominated in troy ounces of gold",
      compute: function (range) {
        return Promise.all([D.getCmBtc(), requireLocal("macro", function (j) { return j.gold && j.gold.length > 30; })]).then(function (res) {
          var al = D.alignByDay(cmPrices(res[0]), res[1].gold, 7);
          return single(al.map(function (x) { return [x[0], x[1] / x[2]]; }), range);
        });
      }
    },
    {
      id: "sharpe-ratio", cat: "other", src: "cm", fmt: fDec(2),
      t: "Sharpe Ratio", d: "Rolling 365-day annualized risk-adjusted return of Bitcoin",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows), ret = [];
          for (var i = 1; i < pts.length; i++) ret.push([pts[i][0], Math.log(pts[i][1] / pts[i - 1][1])]);
          var ma = D.toMap(D.sma(ret, 365)), sd = D.toMap(D.rollingStd(ret, 365)), out = [];
          ret.forEach(function (p) {
            var m = ma[p[0]], s = sd[p[0]];
            if (s > 0) out.push([p[0], ((m * 365) - 0.03) / (s * Math.sqrt(365))]);
          });
          var sl = D.sliceRange(out, range);
          return {
            primary: sl, kind: "line",
            series: [
              { type: "line", name: "365D Sharpe Ratio", color: C.btc, width: 2, data: sl },
              { type: "line", name: "Zero", color: C.muted, width: 1, dash: 2, data: sl.map(function (p) { return [p[0], 0]; }) }
            ]
          };
        });
      }
    },
    {
      id: "ath", cat: "other", src: "cm", log: true, fmt: fPrice,
      t: "All-Time High", d: "Bitcoin price with running all-time high envelope and breakout markers",
      compute: function (range) {
        return D.getCmBtc().then(function (rows) {
          var pts = cmPrices(rows), peak = 0, athLine = [], markers = [], lastMark = 0;
          pts.forEach(function (p) {
            if (p[1] > peak) {
              peak = p[1];
              if (p[0] - lastMark > 90 * DAY) { markers.push({ time: p[0], position: "aboveBar", color: C.btc, shape: "circle", text: "ATH" }); lastMark = p[0]; }
            }
            athLine.push([p[0], peak]);
          });
          var sP = D.sliceRange(pts, range), t0 = sP[0][0];
          return {
            primary: sP, kind: "line", logDefault: true,
            markers: markers.filter(function (m) { return m.time >= t0; }),
            series: slicedSeries([
              { type: "line", name: "BTC Price", color: C.slate, width: 1.8, data: pts },
              { type: "line", name: "Running ATH", color: C.btc, width: 1.5, dash: 2, data: athLine }
            ], range)
          };
        });
      }
    },
    {
      id: "price-silver", cat: "other", src: "macro", fmt: fOz,
      t: "Price vs Silver", d: "Bitcoin priced in troy ounces of silver over time",
      compute: function (range) {
        return Promise.all([D.getCmBtc(), requireLocal("macro", function (j) { return j.silver && j.silver.length > 30; })]).then(function (res) {
          var al = D.alignByDay(cmPrices(res[0]), res[1].silver, 7);
          return single(al.map(function (x) { return [x[0], x[1] / x[2]]; }), range);
        });
      }
    },
    {
      id: "btc-vs-silver-returns", cat: "other", src: "macro", fmt: fPct(1),
      t: "BTC vs Silver Returns", d: "Cumulative percentage returns of Bitcoin vs Silver over the selected range",
      compute: function (range) {
        return Promise.all([D.getCmBtc(), requireLocal("macro", function (j) { return j.silver && j.silver.length > 30; })]).then(function (res) {
          var al = D.sliceRange(D.alignByDay(cmPrices(res[0]), res[1].silver, 7), range);
          if (al.length < 2) throw new Error("empty");
          var b0 = al[0][1], s0 = al[0][2];
          var btcR = al.map(function (x) { return [x[0], (x[1] / b0 - 1) * 100]; });
          var silR = al.map(function (x) { return [x[0], (x[2] / s0 - 1) * 100]; });
          return {
            primary: btcR, kind: "line",
            series: [
              { type: "line", name: "BTC Return %", color: C.btc, width: 2, data: btcR },
              { type: "line", name: "Silver Return %", color: C.slate, width: 2, data: silR }
            ]
          };
        });
      }
    },
    {
      id: "mstr-btc", cat: "other", src: "macro", fmt: function (v) { return isFinite(v) ? (v * 1000).toFixed(2) + " mBTC" : "—"; },
      t: "MSTR Priced in Bitcoin", d: "Strategy (MSTR) share price denominated in BTC alongside USD price",
      compute: function (range) {
        return Promise.all([D.getCmBtc(), requireLocal("macro", function (j) { return j.mstr && j.mstr.length > 30; })]).then(function (res) {
          var al = D.alignByDay(res[1].mstr, cmPrices(res[0]), 7);
          var inBtc = al.map(function (x) { return [x[0], x[1] / x[2]]; });
          var inUsd = al.map(function (x) { return [x[0], x[1]]; });
          return {
            primary: D.sliceRange(inBtc, range), kind: "line",
            series: slicedSeries([
              { type: "line", name: "MSTR in BTC (Right)", color: C.btc, width: 2, scale: "right", data: inBtc },
              { type: "line", name: "MSTR in USD (Left)", color: C.blue, width: 1.5, scale: "left", data: inUsd }
            ], range)
          };
        });
      }
    },
    {
      id: "etf-holdings-vs-new-supply", cat: "other", src: "etf", fmt: fBtc,
      t: "Bitcoin ETF Flows vs New Supply", d: "Cumulative US spot ETF BTC net inflows vs newly mined BTC since launch",
      compute: function (range) {
        return requireLocal("etf", function (j) { return j.holdings && j.holdings.length > 10; }).then(function (j) {
          var h = j.holdings, h0 = h[0][1], cumFlow = [], cumNew = [], mined = 0;
          for (var i = 0; i < h.length; i++) {
            if (i > 0) mined += D.dailyIssuanceAt(h[i][0]) * Math.max(1, (h[i][0] - h[i - 1][0]) / DAY);
            cumFlow.push([h[i][0], h[i][1] - h0]);
            cumNew.push([h[i][0], mined]);
          }
          return {
            primary: D.sliceRange(cumFlow, range), kind: "line",
            series: slicedSeries([
              { type: "line", name: "Cumulative ETF Net Flow (BTC)", color: C.btc, width: 2, data: cumFlow },
              { type: "line", name: "Cumulative New Supply (BTC)", color: C.blue, width: 2, data: cumNew }
            ], range)
          };
        });
      }
    },
    {
      id: "etf-percent-market-cap", cat: "other", src: "etf", fmt: fPctU(2),
      t: "Bitcoin ETF Market Cap", d: "Percentage of circulating Bitcoin supply held by US spot ETFs",
      compute: function (range) {
        return requireLocal("etf", function (j) { return j.holdings && j.holdings.length > 10; }).then(function (j) {
          var pts = j.holdings.map(function (p) { return [p[0], p[1] / D.supplyAt(p[0]) * 100]; });
          return single(pts, range);
        });
      }
    },
    {
      id: "etf-flows-vs-new-btc", cat: "other", src: "etf", fmt: fBtc,
      t: "ETF Flows vs New BTC (Net Change)", d: "Daily change in US spot ETF BTC holdings minus daily new BTC supply",
      compute: function (range) {
        return requireLocal("etf", function (j) { return j.holdings && j.holdings.length > 10; }).then(function (j) {
          var h = j.holdings, net = [];
          for (var i = 1; i < h.length; i++) {
            var dDays = Math.max(1, Math.round((h[i][0] - h[i - 1][0]) / DAY));
            net.push([h[i][0], (h[i][1] - h[i - 1][1]) - D.dailyIssuanceAt(h[i][0]) * dDays]);
          }
          var sl = D.sliceRange(net, range);
          return {
            primary: sl, kind: "hist",
            series: [{ type: "hist", name: "ETF Net − New Supply (BTC)", data: sl.map(function (p) { return { time: p[0], value: p[1], color: p[1] >= 0 ? C.up : C.down }; }) }]
          };
        });
      }
    },
    {
      id: "etf-flows-vs-new-btc-raw", cat: "other", src: "etf", fmt: fBtc,
      t: "ETF Flows vs New BTC (Raw)", d: "Raw daily changes in US spot ETF holdings compared to daily mined BTC",
      compute: function (range) {
        return requireLocal("etf", function (j) { return j.holdings && j.holdings.length > 10; }).then(function (j) {
          var h = j.holdings, flows = [], newBtc = [];
          for (var i = 1; i < h.length; i++) {
            flows.push([h[i][0], h[i][1] - h[i - 1][1]]);
            newBtc.push([h[i][0], D.dailyIssuanceAt(h[i][0])]);
          }
          var sF = D.sliceRange(flows, range), sN = D.sliceRange(newBtc, range);
          return {
            primary: sF, kind: "hist",
            series: [
              { type: "hist", name: "Daily ETF Flow (BTC)", data: sF.map(function (p) { return { time: p[0], value: p[1], color: p[1] >= 0 ? C.up : C.down }; }) },
              { type: "line", name: "Daily New BTC", color: C.btc, width: 2, data: sN }
            ]
          };
        });
      }
    },

    // ── Original Bitline Network & Market Charts (preserved IDs!) ──
    {
      id: "vol", cat: "other", src: "bc", fmt: fUsd,
      t: "Exchange Volume", d: "BTC volume traded per day on major exchanges",
      compute: function (range) { return D.getBc("vol", "trade-volume", range, 1).then(function (v) { return { primary: v, kind: "area" }; }); }
    },
    {
      id: "cpt", cat: "other", src: "bc", fmt: function (v) { return F.sym() + (v * B.cur.rate).toFixed(2); },
      t: "Cost per Transaction", d: "Miner revenue divided by confirmed transactions",
      compute: function (range) { return D.getBc("cpt", "cost-per-transaction", range, 1).then(function (v) { return { primary: v, kind: "area" }; }); }
    },
    {
      id: "ntx", cat: "other", src: "bc", fmt: fNum,
      t: "Transactions", d: "Confirmed transactions per day",
      compute: function (range) { return D.getBc("ntx", "n-transactions", range, 1).then(function (v) { return { primary: v, kind: "area" }; }); }
    },
    {
      id: "txv", cat: "other", src: "bc", fmt: fUsd,
      t: "Transaction Volume", d: "Estimated on-chain USD value moved per day",
      compute: function (range) { return D.getBc("txv", "estimated-transaction-volume-usd", range, 1).then(function (v) { return { primary: v, kind: "area" }; }); }
    },
    {
      id: "size", cat: "other", src: "bc", fmt: function (v) { return v.toFixed(2) + " MB"; },
      t: "Average Block Size", d: "Average size of mined blocks in megabytes",
      compute: function (range) { return D.getBc("size", "avg-block-size", range, 1).then(function (v) { return { primary: v, kind: "area" }; }); }
    },
    {
      id: "mps", cat: "other", src: "bc", fmt: function (v) { return F.bytes(Math.round(v)); },
      t: "Mempool Size", d: "Unconfirmed transaction bytes waiting to confirm",
      compute: function (range) { return D.getBc("mps", "mempool-size", range, 1).then(function (v) { return { primary: v, kind: "area" }; }); }
    },
    {
      id: "addr", cat: "other", src: "bc", fmt: fNum,
      t: "Active Addresses", d: "Unique Bitcoin addresses used per day",
      compute: function (range) { return D.getBc("addr", "n-unique-addresses", range, 1).then(function (v) { return { primary: v, kind: "area" }; }); }
    },
    {
      id: "utxo", cat: "other", src: "bc", fmt: fNum,
      t: "UTXO Set", d: "Total unspent transaction outputs existing on-chain",
      compute: function (range) {
        return D.getBc("utxo", "utxo-count", range, 1).catch(function () {
          return D.getLocal("protocol").then(function (p) { return D.sliceRange(p.utxoCount || [], range); });
        }).then(function (v) { return { primary: v, kind: "area" }; });
      }
    },
    {
      id: "segwit-witness-share", cat: "other", src: "proto", fmt: fPct,
      t: "SegWit Witness Share", d: "Share of block byte volume occupied by SegWit/Taproot witness data",
      compute: function (range) {
        return D.getLocal("protocol").then(function (p) {
          return { primary: D.sliceRange(p.segwitPct || [], range), kind: "area" };
        });
      }
    },
    {
      id: "btc-dvol", cat: "indicators", src: "deriv", fmt: fDec(1),
      t: "Bitcoin DVOL (30D IV)", d: "Deribit 30-day implied volatility index — Bitcoin's options fear gauge",
      compute: function (range) {
        return D.getLocal("derivatives").then(function (dv) {
          return { primary: D.sliceRange(dv.dvol || [], range), kind: "area" };
        });
      }
    },
    {
      id: "btc-funding-rate", cat: "other", src: "deriv", fmt: fPct,
      t: "Perpetual Funding Rate (Ann.)", d: "Annualized perpetual futures funding rate (positive = longs pay shorts)",
      compute: function (range) {
        return D.getLocal("derivatives").then(function (dv) {
          var sl = D.sliceRange(dv.funding || [], range);
          return {
            primary: sl,
            kind: "multi",
            series: [{
              type: "histogram", name: "Funding (Ann. %)", color: C.up,
              data: sl.map(function (p) { return { time: p[0], value: p[1], color: p[1] >= 0 ? C.up : C.down }; })
            }]
          };
        });
      }
    },
    {
      id: "btc-futures-oi", cat: "other", src: "deriv", fmt: fUsd,
      t: "Futures Open Interest", d: "Total USD value of open BTC perpetual and dated futures contracts (OKX)",
      compute: function (range) {
        return D.getLocal("derivatives").then(function (dv) {
          return { primary: D.sliceRange(dv.oi || [], range), kind: "area" };
        });
      }
    },
    {
      id: "supply", cat: "other", src: "bc", fmt: fBtcM,
      t: "Circulating Supply", d: "Total bitcoin mined so far",
      compute: function (range) { return D.getBc("supply", "total-bitcoins", range, 1e-8).then(function (v) { return { primary: v, kind: "area" }; }); }
    },
    {
      id: "ln", cat: "other", src: "ln", fmt: function (v) { return F.int(Math.round(v)) + " BTC"; },
      t: "Lightning Capacity", d: "Bitcoin locked in public Lightning channels",
      compute: function (range) { return D.getLn(range, "total_capacity", 1e-8).then(function (v) { return { primary: v, kind: "area" }; }); }
    },
    {
      id: "lnn", cat: "other", src: "ln", fmt: fNum,
      t: "Lightning Nodes", d: "Public nodes active on the Lightning Network",
      compute: function (range) { return D.getLn(range, "nodes", 1).then(function (v) { return { primary: v, kind: "area" }; }); }
    }
  ];

  B.chartCategories = CATEGORIES;
  B.chartCatalog = CHARTS;
  B.chartList = CHARTS.map(function (c) { return { id: c.id, title: c.t, cat: c.cat }; });
})();
