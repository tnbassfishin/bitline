/* Bitline market: live Kraken chart, order book, trades and price alerts. */
(function () {
  "use strict";
  var B = window.Bitline, $ = B.$, F = B.fmt;
  var msg = $("msg");

  B.thumb = function (seg) {
    var b = seg && seg.querySelector('button[aria-pressed="true"]');
    if (!b || !b.offsetWidth) { if (seg) seg.style.setProperty("--w", "0px"); return; }
    seg.style.setProperty("--x", b.offsetLeft + "px");
    seg.style.setProperty("--w", b.offsetWidth + "px");
  };
  if (B.blockedFrame && B.blockedFrame()) return;

  if (!window.LightweightCharts) {
    msg.style.display = "grid";
    msg.textContent = "The chart couldn't load. Reload to try again.";
    return;
  }

  var UP, DOWN, UPA, DOWNA, S1, S2, S3, S4, S5, ACC;
  function readColors() {
    UP = B.css("--up") || "#3fa847"; DOWN = B.css("--down") || "#e56363";
    UPA = "rgba(" + (B.css("--up-rgb") || "63, 168, 71") + ","; DOWNA = "rgba(" + (B.css("--down-rgb") || "229, 99, 99") + ",";
    ACC = B.css("--accent-stroke") || B.css("--accent") || "#f7931a";
    S1 = B.css("--series-1") || ACC;
    S2 = B.css("--series-2") || "#76a9d6";
    S3 = B.css("--series-3") || "#d4a373";
    S4 = B.css("--series-4") || "#6db87d";
    S5 = B.css("--series-5") || "#8f8a81";
  }
  readColors();

  var FONT = '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
  function baseOpts() {
    return {
      autoSize: true,
      layout: { background: { type: "solid", color: "transparent" }, fontFamily: FONT, fontSize: 11 },
      rightPriceScale: { borderVisible: false, minimumWidth: 76 },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false },
      crosshair: { mode: 0 }
    };
  }
  var chart = LightweightCharts.createChart($("chart"), baseOpts());
  var candles = chart.addCandlestickSeries({ borderVisible: false });
  var volume = chart.addHistogramSeries({ priceFormat: { type: "volume" }, priceScaleId: "vol", lastValueVisible: false, priceLineVisible: false });
  chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } });

  var oo = baseOpts(); oo.rightPriceScale.scaleMargins = { top: 0.2, bottom: 0.14 };
  var osc = LightweightCharts.createChart($("osc"), oo);
  function line(color, extra) {
    return Object.assign({ color: color, lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }, extra || {});
  }
  var sSma = chart.addLineSeries(line(S1, { visible: false }));
  var sEma = chart.addLineSeries(line(S2, { visible: false }));
  var sBbU = chart.addLineSeries(line(S5, { visible: false }));
  var sBbM = chart.addLineSeries(line(S5, { visible: false, lineStyle: 2 }));
  var sBbL = chart.addLineSeries(line(S5, { visible: false }));
  var sRsi = osc.addLineSeries(line(S3, { lineWidth: 2, autoscaleInfoProvider: function () { return { priceRange: { minValue: 0, maxValue: 100 } }; } }));
  var rsiHi = sRsi.createPriceLine({ price: 70, color: S5, lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: "" });
  var rsiLo = sRsi.createPriceLine({ price: 30, color: S5, lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: "" });
  var sHist = osc.addHistogramSeries({ priceLineVisible: false, lastValueVisible: false, visible: false });
  var sMacd = osc.addLineSeries(line(S2, { lineWidth: 2, visible: false }));
  var sSig = osc.addLineSeries(line(S1, { visible: false }));

  var sVwap = chart.addLineSeries(line(S1, { visible: false }));
  var sMa200 = chart.addLineSeries(line(DOWN, { visible: false }));
  var sO1 = osc.addLineSeries(line(S4, { lineWidth: 2, visible: false }));
  var sO2 = osc.addLineSeries(line(S1, { visible: false }));
  var stoHi = sO1.createPriceLine({ price: 80, color: S5, lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: "", lineVisible: false });
  var stoLo = sO1.createPriceLine({ price: 20, color: S5, lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: "", lineVisible: false });

  var sIt = chart.addLineSeries(line(S2, { visible: false })), sIk = chart.addLineSeries(line(DOWN, { visible: false }));
  var sIa = chart.addLineSeries(line(UP, { visible: false, lineWidth: 1 })), sIb = chart.addLineSeries(line(S1, { visible: false, lineWidth: 1 }));
  var sIc = chart.addLineSeries(line(S3, { visible: false, lineWidth: 1, lineStyle: 2 }));
  var sCmp = chart.addLineSeries({ priceScaleId: "left", color: S4, lineWidth: 2, priceLineVisible: false, lastValueVisible: true, visible: false });

  var syncing = false;
  function link(a, b) {
    a.timeScale().subscribeVisibleLogicalRangeChange(function (r) {
      if (syncing || !r) return;
      syncing = true;
      try { b.timeScale().setVisibleLogicalRange(r); } catch (x) {}
      syncing = false;
    });
  }
  link(chart, osc); link(osc, chart);

  function volColor(c) { return c.close >= c.open ? UPA + ".24)" : DOWNA + ".24)"; }
  function applyTheme() {
    readColors();
    var muted = B.css("--label-2"), grid = B.css("--grid"), cross = B.css("--label-3"), lab = B.css("--fill-2") || (B.isDark() ? "#2b2926" : "#ded9cd");
    [chart, osc].forEach(function (c) {
      c.applyOptions({
        layout: { textColor: muted },
        grid: { vertLines: { visible: false }, horzLines: { color: grid } },
        crosshair: { vertLine: { color: cross, labelBackgroundColor: lab }, horzLine: { color: cross, labelBackgroundColor: lab } }
      });
    });
    candles.applyOptions({ upColor: UP, downColor: DOWN, borderUpColor: UP, borderDownColor: DOWN, wickUpColor: UP, wickDownColor: DOWN });
    sSma.applyOptions({ color: S1 }); sEma.applyOptions({ color: S2 });
    sBbU.applyOptions({ color: S5 }); sBbM.applyOptions({ color: S5 }); sBbL.applyOptions({ color: S5 });
    sRsi.applyOptions({ color: S3 }); sMacd.applyOptions({ color: S2 }); sSig.applyOptions({ color: S1 });
    sVwap.applyOptions({ color: S1 }); sMa200.applyOptions({ color: DOWN });
    sO2.applyOptions({ color: S1 }); sCmp.applyOptions({ color: S4 });
    sIt.applyOptions({ color: S2 }); sIk.applyOptions({ color: DOWN });
    sIa.applyOptions({ color: UP }); sIb.applyOptions({ color: S1 }); sIc.applyOptions({ color: S3 });
    rsiHi.applyOptions({ color: cross }); rsiLo.applyOptions({ color: cross });
    stoHi.applyOptions({ color: cross }); stoLo.applyOptions({ color: cross });
    if (data.length) volume.setData(data.map(function (c) { return { time: c.time, value: c.volume, color: volColor(c) }; }));
    scheduleInd();
  }
  B.on("theme", applyTheme);

  var COIN = { code: "BTC", name: "Bitcoin", rest: "XBTUSD", ws: "BTC/USD" };
  var interval = 60, ws = null, retry = null, lastPrice = null, gen = 0, flash = null;
  var fmt2 = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  var fmt4 = new Intl.NumberFormat("en-US", { minimumFractionDigits: 4, maximumFractionDigits: 4 });

  function setState(live, text) {
    var cls = "dot" + (live ? " live" : "");
    $("dot").className = cls;
    $("state").textContent = text;
    if ($("tbDot")) { $("tbDot").className = cls; $("tbDot").title = text; $("tbDot").setAttribute("aria-label", text); }
    if ($("mobDot")) $("mobDot").className = cls;
    if ($("mobState")) $("mobState").textContent = text;
  }
  // Kraken serves 1,5,15,30,60,240,1440,10080,21600 minute candles. The other
  // TradingView timeframes are built here by merging those.
  var NATIVE = { 1: 1, 5: 1, 15: 1, 30: 1, 60: 1, 240: 1, 1440: 1, 10080: 1, 21600: 1 };
  var BASE = { 2: 1, 3: 1, 10: 5, 45: 15, 90: 30, 120: 60, 180: 60, 360: 60, 480: 60, 720: 60, 43200: 1440, 129600: 1440, 259200: 1440, 525600: 1440 };
  var raw = [], pendingRange = null, replay = false, replayN = 0, replayTimer = null;
  function baseOf(i) { return NATIVE[i] ? i : (BASE[i] || 60); }
  function bucket(t, i) {
    if (i >= 43200) { var d = new Date(t * 1000), n = i / 43200; return Date.UTC(d.getUTCFullYear(), Math.floor((d.getUTCFullYear() * 12 + d.getUTCMonth()) % 12 / n) * n, 1) / 1000; }
    return Math.floor(t / (i * 60)) * i * 60;
  }
  function fold(rows, i) {
    var out = [], cur = null;
    rows.forEach(function (r) {
      var b = bucket(r.time, i);
      if (cur && cur.time === b) { cur.high = Math.max(cur.high, r.high); cur.low = Math.min(cur.low, r.low); cur.close = r.close; cur.volume += r.volume; }
      else { cur = { time: b, open: r.open, high: r.high, low: r.low, close: r.close, volume: r.volume }; out.push(cur); }
    });
    return out;
  }
  function feed(c) {
    if (NATIVE[interval]) return push(c);
    var tail = raw[raw.length - 1];
    if (tail && c.time < tail.time) return;
    if (tail && tail.time === c.time) raw[raw.length - 1] = c; else raw.push(c);
    var b = bucket(c.time, interval), k = raw.length;
    while (k > 0 && bucket(raw[k - 1].time, interval) === b) k--;
    push(fold(raw.slice(k), interval)[0]);
  }
  function push(c) {
    var tail = data[data.length - 1];
    if (tail && c.time < tail.time) return; // a snapshot older than what we already have
    if (!replay) candles.update(c);
    var last = data[data.length - 1];
    if (last && last.time === c.time) data[data.length - 1] = c;
    else if (!last || c.time > last.time) data.push(c);
    scheduleInd();
    if (!replay) volume.update({ time: c.time, value: c.volume, color: volColor(c) });
  }
  function showPrice(p) {
    var el = $("price");
    if (lastPrice !== null && p !== lastPrice) {
      el.style.color = p > lastPrice ? UP : DOWN;
      clearTimeout(flash);
      flash = setTimeout(function () { el.style.color = ""; }, 500);
    }
    lastPrice = p;
    B.price = p;
    el.textContent = F.usdRaw(p);
    $("kPrice").textContent = F.usd0(p);
    $("sbPrice").textContent = F.usd0(p);
    if ($("mobPrice")) $("mobPrice").textContent = F.usd0(p);
    $("alertNow").textContent = F.usdRaw(p);
    $("spd").textContent = F.int(1e8 / p);
    if (B.updateTitle) B.updateTitle();
    checkAlerts(p);
    B.emit("price", p);
  }

  B.on("currency", function () { if (B.price) { $("kPrice").textContent = F.usd0(B.price); $("sbPrice").textContent = F.usd0(B.price); if ($("mobPrice")) $("mobPrice").textContent = F.usd0(B.price); } });

  var data = [], indDirty = false;
  var mode = { sma: false, ema: false, bb: false, vwap: false, ma200: false, osc: "rsi", type: "candle", scale: "normal", ichi: false, cmp: "" };
  var OSC = { rsi: 1, macd: 1, stoch: 1, atr: 1, obv: 1 };

  function sma(v, n) {
    var out = new Array(v.length).fill(null), s = 0;
    for (var i = 0; i < v.length; i++) {
      s += v[i];
      if (i >= n) s -= v[i - n];
      if (i >= n - 1) out[i] = s / n;
    }
    return out;
  }
  function ema(v, n) {
    var out = new Array(v.length).fill(null), k = 2 / (n + 1);
    var start = v.findIndex(function (x) { return x != null; });
    if (start < 0 || v.length - start < n) return out;
    var sum = 0, i;
    for (i = start; i < start + n; i++) sum += v[i];
    var p = sum / n;
    out[start + n - 1] = p;
    for (i = start + n; i < v.length; i++) { p = v[i] * k + p * (1 - k); out[i] = p; }
    return out;
  }
  function rsi(v, n) {
    var out = new Array(v.length).fill(null);
    if (v.length <= n) return out;
    var g = 0, l = 0, i, d;
    for (i = 1; i <= n; i++) { d = v[i] - v[i - 1]; if (d > 0) g += d; else l -= d; }
    g /= n; l /= n;
    out[n] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
    for (i = n + 1; i < v.length; i++) {
      d = v[i] - v[i - 1];
      g = (g * (n - 1) + (d > 0 ? d : 0)) / n;
      l = (l * (n - 1) + (d < 0 ? -d : 0)) / n;
      out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
    }
    return out;
  }
  function stoch(h, l, c, n, k, d) {
    var raw = c.map(function (x, i) {
      if (i < n - 1) return null;
      var hh = -Infinity, ll = Infinity;
      for (var j = i - n + 1; j <= i; j++) { if (h[j] > hh) hh = h[j]; if (l[j] < ll) ll = l[j]; }
      return hh === ll ? 50 : (x - ll) / (hh - ll) * 100;
    });
    var kk = sma(raw.map(function (x) { return x == null ? NaN : x; }), k).map(function (x) { return x == null || isNaN(x) ? null : x; });
    var dd = sma(kk.map(function (x) { return x == null ? NaN : x; }), d).map(function (x) { return x == null || isNaN(x) ? null : x; });
    return [kk, dd];
  }
  function atr(h, l, c, n) {
    var out = new Array(c.length).fill(null), p = null, i, tr;
    for (i = 1; i < c.length; i++) {
      tr = Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]));
      if (i < n) { p = (p || 0) + tr; }
      else if (i === n) { p = (p + tr) / n; out[i] = p; }
      else { p = (p * (n - 1) + tr) / n; out[i] = p; }
    }
    return out;
  }
  function obv(c, v) { var o = [0], i; for (i = 1; i < c.length; i++) o.push(o[i - 1] + (c[i] > c[i - 1] ? v[i] : c[i] < c[i - 1] ? -v[i] : 0)); return o; }
  function vwap(rows) {
    var out = [], pv = 0, vv = 0, day = -1;
    rows.forEach(function (r) {
      var d = Math.floor(r.time / 86400);
      if (interval < 1440 && d !== day) { pv = 0; vv = 0; day = d; }
      var tp = (r.high + r.low + r.close) / 3; pv += tp * r.volume; vv += r.volume;
      out.push(vv ? pv / vv : null);
    });
    return out;
  }
  function heikin(rows) {
    var out = [], po = null, pc = null;
    rows.forEach(function (r) {
      var c = (r.open + r.high + r.low + r.close) / 4, o = po == null ? (r.open + r.close) / 2 : (po + pc) / 2;
      out.push({ time: r.time, open: o, high: Math.max(r.high, o, c), low: Math.min(r.low, o, c), close: c }); po = o; pc = c;
    });
    return out;
  }
  function mid(h, l, n) {
    return h.map(function (x, i) {
      if (i < n - 1) return null;
      var hh = -Infinity, ll = Infinity;
      for (var j = i - n + 1; j <= i; j++) { if (h[j] > hh) hh = h[j]; if (l[j] < ll) ll = l[j]; }
      return (hh + ll) / 2;
    });
  }
  function renko(rows) {
    if (rows.length < 3) return [];
    var a = atr(rows.map(function (r) { return r.high; }), rows.map(function (r) { return r.low; }), rows.map(function (r) { return r.close; }), 14);
    var brick = lastOf(a) || rows[rows.length - 1].close * 0.01, base = rows[0].close, out = [], lastT = 0;
    function add(t, o, c) { lastT = Math.max(t, lastT + 1); out.push({ time: lastT, open: o, high: Math.max(o, c), low: Math.min(o, c), close: c }); }
    rows.forEach(function (r) {
      while (r.close >= base + brick) { add(r.time, base, base + brick); base += brick; }
      while (r.close <= base - brick) { add(r.time, base, base - brick); base -= brick; }
    });
    return out;
  }
  function pts(t, v) {
    var o = [];
    for (var i = 0; i < t.length; i++) if (v[i] != null) o.push({ time: t[i], value: v[i] });
    return o;
  }
  function lastOf(v) { for (var i = v.length - 1; i >= 0; i--) if (v[i] != null) return v[i]; return null; }
  function scheduleInd() {
    if (indDirty) return;
    indDirty = true;
    requestAnimationFrame(renderInd);
  }
  function renderInd() {
    indDirty = false;
    if (!replay) return renderIndOn();
    var d0 = data; data = d0.slice(0, replayN);
    try { renderIndOn(); } finally { data = d0; }
  }
  function renderIndOn() {
    indDirty = false;
    if (!data.length) return;
    var t = data.map(function (c) { return c.time; });
    var cl = data.map(function (c) { return c.close; });
    var i, j;
    if (mode.sma) sSma.setData(pts(t, sma(cl, 20)));
    if (mode.ema) sEma.setData(pts(t, ema(cl, 50)));
    if (mode.bb) {
      var m = sma(cl, 20), up = [], lo = [];
      for (i = 0; i < cl.length; i++) {
        if (m[i] == null) { up.push(null); lo.push(null); continue; }
        var ss = 0;
        for (j = i - 19; j <= i; j++) ss += (cl[j] - m[i]) * (cl[j] - m[i]);
        var sd = Math.sqrt(ss / 20);
        up.push(m[i] + 2 * sd); lo.push(m[i] - 2 * sd);
      }
      sBbU.setData(pts(t, up)); sBbM.setData(pts(t, m)); sBbL.setData(pts(t, lo));
    }
    if (mode.ichi && data.length > 60) {
      var hh0 = data.map(function (c) { return c.high; }), ll0 = data.map(function (c) { return c.low; });
      var step = t.length > 1 ? t[t.length - 1] - t[t.length - 2] : interval * 60, et = t.slice(), q;
      for (q = 1; q <= 26; q++) et.push(t[t.length - 1] + q * step);
      var tk = mid(hh0, ll0, 9), kj = mid(hh0, ll0, 26), sb = mid(hh0, ll0, 52), pa = [], pb = [], pc = [];
      for (q = 0; q < et.length; q++) {
        var src = q - 26;
        pa.push(src >= 0 && tk[src] != null && kj[src] != null ? { time: et[q], value: (tk[src] + kj[src]) / 2 } : null);
        pb.push(src >= 0 && sb[src] != null ? { time: et[q], value: sb[src] } : null);
        if (q < t.length - 26) pc.push({ time: t[q], value: cl[q + 26] });
      }
      sIt.setData(pts(t, tk)); sIk.setData(pts(t, kj));
      sIa.setData(pa.filter(Boolean)); sIb.setData(pb.filter(Boolean)); sIc.setData(pc);
    }
    if (mode.vwap) sVwap.setData(pts(t, vwap(data)));
    if (mode.ma200) sMa200.setData(pts(t, sma(cl, 200)));
    drawAlt();
    var hi = data.map(function (c) { return c.high; }), lo2 = data.map(function (c) { return c.low; });
    var lab = $("osclabel");
    if (mode.osc === "stoch") {
      var so = stoch(hi, lo2, cl, 14, 3, 3);
      sO1.setData(pts(t, so[0])); sO2.setData(pts(t, so[1]));
      lab.textContent = "Stochastic 14 3 3   %K " + (lastOf(so[0]) == null ? "—" : lastOf(so[0]).toFixed(1)) + "  %D " + (lastOf(so[1]) == null ? "—" : lastOf(so[1]).toFixed(1));
    } else if (mode.osc === "atr") {
      var at = atr(hi, lo2, cl, 14); sO1.setData(pts(t, at));
      lab.textContent = "ATR 14   " + (lastOf(at) == null ? "—" : lastOf(at).toFixed(2));
    } else if (mode.osc === "obv") {
      var ob = obv(cl, data.map(function (c) { return c.volume; })); sO1.setData(pts(t, ob));
      lab.textContent = "On-balance volume   " + (lastOf(ob) == null ? "—" : Math.round(lastOf(ob)).toLocaleString());
    } else if (mode.osc === "rsi") {
      var r = rsi(cl, 14);
      sRsi.setData(pts(t, r));
      var lr = lastOf(r);
      lab.textContent = "RSI 14   " + (lr == null ? "—" : lr.toFixed(2));
    } else if (mode.osc === "macd") {
      var f = ema(cl, 12), sl = ema(cl, 26);
      var mac = f.map(function (x, k) { return x != null && sl[k] != null ? x - sl[k] : null; });
      var sg = ema(mac, 9), hist = [];
      for (i = 0; i < t.length; i++) {
        if (mac[i] != null && sg[i] != null) {
          var h = mac[i] - sg[i];
          hist.push({ time: t[i], value: h, color: h >= 0 ? UPA + ".55)" : DOWNA + ".55)" });
        }
      }
      sHist.setData(hist); sMacd.setData(pts(t, mac)); sSig.setData(pts(t, sg));
      var lm = lastOf(mac), ls = lastOf(sg);
      lab.textContent = "MACD 12 26 9   " + (lm == null ? "—" : lm.toFixed(2)) + "  signal " + (ls == null ? "—" : ls.toFixed(2));
    }
    // keep the indicator pane lined up with the price chart
    try {
      var vr = chart.timeScale().getVisibleLogicalRange();
      if (vr) { syncing = true; osc.timeScale().setVisibleLogicalRange(vr); syncing = false; }
    } catch (x) { syncing = false; }
  }
  // ── Chart type, scale, legend and drawing tools ──
  var alt = null, altType = null;
  function drawAlt() {
    if (mode.type === "candle" || mode.type === "hollow") { if (alt) { chart.removeSeries(alt); alt = null; altType = null; } return; }
    if (altType !== mode.type) {
      if (alt) chart.removeSeries(alt);
      var o = { priceLineVisible: true, lastValueVisible: true };
      var accRgb = B.css("--accent-rgb") || "247, 147, 26";
      alt = mode.type === "bars" ? chart.addBarSeries({ upColor: UP, downColor: DOWN })
        : mode.type === "line" ? chart.addLineSeries({ color: ACC, lineWidth: 2 })
        : mode.type === "area" ? chart.addAreaSeries({ lineColor: ACC, topColor: "rgba(" + accRgb + ",.05)", bottomColor: "rgba(" + accRgb + ",.05)", lineWidth: 2 })
        : mode.type === "baseline" ? chart.addBaselineSeries({ topLineColor: UP, bottomLineColor: DOWN, topFillColor1: UPA + ".10)", topFillColor2: UPA + ".01)", bottomFillColor1: DOWNA + ".01)", bottomFillColor2: DOWNA + ".10)", baseValue: { type: "price", price: data.length ? data[0].close : 0 } })
        : chart.addCandlestickSeries({ borderVisible: false, upColor: UP, downColor: DOWN, wickUpColor: UP, wickDownColor: DOWN }); // ha and renko
      alt.applyOptions(o); altType = mode.type;
    }
    var rows = mode.type === "ha" ? heikin(data) : mode.type === "renko" ? renko(data) : mode.type === "bars" ? data : data.map(function (c) { return { time: c.time, value: c.close }; });
    alt.setData(rows);
  }
  function applyType() {
    var plain = mode.type === "candle" || mode.type === "hollow" || mode.type === "ha" && false;
    var showCandles = mode.type === "candle" || mode.type === "hollow";
    candles.applyOptions({ visible: showCandles, upColor: mode.type === "hollow" ? "rgba(0,0,0,0)" : UP, wickUpColor: UP, borderVisible: mode.type === "hollow", borderUpColor: UP, borderDownColor: DOWN });
    chart.priceScale("right").applyOptions({ mode: { normal: 0, log: 1, percent: 2 }[mode.scale] || 0 });
    if ($("ctype")) { $("ctype").value = mode.type; $("cscale").value = mode.scale; $("ccmp").value = mode.cmp || ""; }
    scheduleInd();
  }
  var leg = $("legend");
  chart.subscribeCrosshairMove(function (p) {
    if (!leg) return;
    var c = null;
    if (p && p.time) { for (var i = data.length - 1; i >= 0; i--) if (data[i].time === p.time) { c = data[i]; break; } }
    if (!c) c = data[data.length - 1];
    if (!c) { leg.textContent = ""; return; }
    var ch = (c.close - c.open) / c.open * 100, col = c.close >= c.open ? UP : DOWN;
    leg.innerHTML = "O <b>" + fmt2.format(c.open) + "</b> H <b>" + fmt2.format(c.high) + "</b> L <b>" + fmt2.format(c.low) + "</b> C <b data-s=\"color:" + col + "\">" + fmt2.format(c.close) + "</b> <span data-s=\"color:" + col + "\">" + (ch >= 0 ? "+" : "") + ch.toFixed(2) + "%</span>";
  });

  var tool = null, anchor = null, drawn = [], draws = (B.load().drawings || []);
  function fibStops() { return [[0, S5], [.236, DOWN], [.382, S1], [.5, UP], [.618, S2], [.786, S3], [1, S5]]; }
  function paintDraw(d) {
    if (d.k === "h") drawn.push({ pl: candles.createPriceLine({ price: d.p, color: ACC, lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: "" }) });
    else if (d.k === "tl") {
      var ls = chart.addLineSeries({ color: S2, lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
      var a = d.a, b = d.b; if (a[0] > b[0]) { var t = a; a = b; b = t; }
      if (a[0] !== b[0]) ls.setData([{ time: a[0], value: a[1] }, { time: b[0], value: b[1] }]);
      drawn.push({ ls: ls });
    } else if (d.k === "fib") {
      var pls = fibStops().map(function (f) { return candles.createPriceLine({ price: d.b[1] + (d.a[1] - d.b[1]) * f[0], color: f[1], lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: String(f[0]) }); });
      drawn.push({ pls: pls });
    }
  }
  function clearDraw() {
    drawn.forEach(function (d) {
      if (d.pl) candles.removePriceLine(d.pl);
      if (d.ls) chart.removeSeries(d.ls);
      if (d.pls) d.pls.forEach(function (x) { candles.removePriceLine(x); });
    });
    drawn = [];
  }
  function saveDraw() { B.save({ drawings: draws }); }
  function setTool(t) {
    tool = tool === t ? null : t; anchor = null;
    [].forEach.call(document.querySelectorAll("#dtools [data-tool]"), function (b) { b.setAttribute("aria-pressed", String(b.dataset.tool === tool)); });
    $("chart").style.cursor = tool ? "crosshair" : "";
    $("dhint").textContent = tool === "h" ? "Click to place a line" : tool === "replay" ? "Click a bar to start from" : tool === "alert" ? "Click the price to alert at" : tool ? "Click two points" : "";
  }
  chart.subscribeClick(function (p) {
    if (tool === "replay" && p.point) {
      var tm = p.time || chart.timeScale().coordinateToTime(p.point.x), ix = -1;
      for (var q = data.length - 1; q >= 0; q--) if (data[q].time <= tm) { ix = q; break; }
      if (ix >= 0) { replayStart(ix + 1); setTool(null); }
      return;
    }
    if (!tool || !p.point) return;
    if (tool === "alert") {
      var ap = candles.coordinateToPrice(p.point.y);
      if (ap > 0 && lastPrice !== null) { alerts.push({ coin: "BTC", price: Math.round(ap * 100) / 100, dir: ap > lastPrice ? "above" : "below" }); B.askNotify(); renderAlerts(); save(); }
      setTool(null); return;
    }
    var price = candles.coordinateToPrice(p.point.y), time = p.time || chart.timeScale().coordinateToTime(p.point.x);
    if (price == null) return;
    if (tool === "h") { var d = { k: "h", p: price }; draws.push(d); paintDraw(d); saveDraw(); setTool(null); return; }
    if (!time) return;
    if (!anchor) { anchor = [time, price]; $("dhint").textContent = "Click the second point"; return; }
    var dd = { k: tool, a: anchor, b: [time, price] }; draws.push(dd); paintDraw(dd); saveDraw(); setTool(null);
  });
  if ($("dtools")) $("dtools").addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b) return;
    if (b.dataset.tool) setTool(b.dataset.tool);
    else if (b.id === "dClear") { clearDraw(); draws = []; saveDraw(); setTool(null); }
  });
  if ($("dShot")) $("dShot").addEventListener("click", function () {
    chart.takeScreenshot().toBlob(function (bl) { if (!bl) return; var a = document.createElement("a"); a.href = URL.createObjectURL(bl); a.download = "bitline-btc-" + interval + "m.png"; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000); });
  });
  if ($("dFull")) $("dFull").addEventListener("click", function () {
    var el = document.querySelector(".chartcard");
    if (document.fullscreenElement) document.exitFullscreen(); else if (el.requestFullscreen) el.requestFullscreen();
  });
  if ($("ctype")) { $("ctype").addEventListener("change", function () { mode.type = this.value; save(); applyType(); }); $("cscale").addEventListener("change", function () { mode.scale = this.value; save(); applyType(); }); }
  setTimeout(function () { draws.forEach(paintDraw); }, 0);

  // ── Replay: step through history one bar at a time ──
  function replayShow() {
    var d = data.slice(0, replayN);
    candles.setData(d);
    volume.setData(d.map(function (c) { return { time: c.time, value: c.volume, color: volColor(c) }; }));
    if (d.length) showPrice(d[d.length - 1].close);
    scheduleInd();
  }
  function replayStop() { clearInterval(replayTimer); replayTimer = null; if ($("rPlay")) $("rPlay").textContent = "Play"; }
  function replayExit() {
    replayStop(); if (!replay) return; replay = false;
    $("rctl").hidden = true;
    candles.setData(data);
    volume.setData(data.map(function (c) { return { time: c.time, value: c.volume, color: volColor(c) }; }));
    scheduleInd();
  }
  function replayStart(i) {
    replay = true; replayN = Math.max(20, Math.min(data.length - 1, i)); $("rctl").hidden = false;
    replayShow();
  }
  function replayStep() { if (replayN >= data.length) { replayStop(); return; } replayN++; replayShow(); }
  if ($("rctl")) $("rctl").addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b) return;
    if (b.id === "rStep") { replayStop(); replayStep(); }
    else if (b.id === "rPlay") {
      if (replayTimer) { replayStop(); return; }
      b.textContent = "Pause"; replayTimer = setInterval(replayStep, +$("rSpeed").value);
    } else if (b.id === "rExit") replayExit();
  });
  if ($("rSpeed")) $("rSpeed").addEventListener("change", function () { if (replayTimer) { clearInterval(replayTimer); replayTimer = setInterval(replayStep, +this.value); } });

  // ── Compare with another coin (own scale on the left) ──
  var cmpGen = 0;
  function loadCmp() {
    var pair = mode.cmp, my = ++cmpGen;
    if (!pair) { sCmp.applyOptions({ visible: false }); chart.priceScale("left").applyOptions({ visible: false }); sCmp.setData([]); return; }
    B.getJSON("https://api.kraken.com/0/public/OHLC?pair=" + pair + "&interval=" + baseOf(interval)).then(function (j) {
      if (my !== cmpGen || !j.result) return;
      var key = Object.keys(j.result).filter(function (k) { return k !== "last"; })[0];
      var rows = j.result[key].map(function (r) { return { time: r[0], open: +r[1], high: +r[2], low: +r[3], close: +r[4], volume: +r[6] }; });
      if (!NATIVE[interval]) rows = fold(rows, interval);
      sCmp.setData(rows.map(function (r) { return { time: r.time, value: r.close }; }));
      sCmp.applyOptions({ visible: true, title: pair.replace("USD", "") });
      chart.priceScale("left").applyOptions({ visible: true, borderVisible: false });
    }).catch(function () {});
  }
  if ($("ccmp")) { $("ccmp").addEventListener("change", function () { mode.cmp = this.value; save(); loadCmp(); }); setInterval(function () { if (mode.cmp && B.view === "market" && !document.hidden) loadCmp(); }, 60000); }

  // ── Share links: #/market/tf=60;type=ha;scale=log;ind=sma+rsi;cmp=ETHUSD ──
  var INDS = ["sma", "ema", "bb", "vwap", "ma200", "ichi"];
  function shareLink() {
    var on = INDS.filter(function (k) { return mode[k]; }).concat(mode.osc ? [mode.osc] : []);
    var q = ["tf=" + interval, "type=" + mode.type, "scale=" + mode.scale, "ind=" + on.join("+")];
    if (mode.cmp) q.push("cmp=" + mode.cmp);
    if (pendingRange) q.push("range=" + pendingRange);
    return location.origin + location.pathname + "#/market/" + encodeURIComponent(q.join(";"));
  }
  B.routes["view:market"] = function (str) {
    var o = new Map(); str.split(";").forEach(function (kv) { var i = kv.indexOf("="); if (i > 0) o.set(kv.slice(0, i), kv.slice(i + 1)); });
    var on = (o.get("ind") || "").split("+");
    INDS.forEach(function (k) { mode[k] = on.indexOf(k) >= 0; });
    mode.osc = ["rsi", "macd", "stoch", "atr", "obv"].filter(function (k) { return on.indexOf(k) >= 0; })[0] || null;
    if (/^(candle|hollow|ha|renko|bars|line|area|baseline)$/.test(o.get("type") || "")) mode.type = o.get("type");
    if (/^(normal|log|percent)$/.test(o.get("scale") || "")) mode.scale = o.get("scale");
    mode.cmp = /^[A-Z]{3,5}USD$/.test(o.get("cmp") || "") ? o.get("cmp") : "";
    pendingRange = /^(ytd|all|\d{1,6})$/.test(o.get("range") || "") ? o.get("range") : null; markRange();
    var tf = +o.get("tf"); applyMode();
    if (tf && $("tf").querySelector('[data-i="' + tf + '"]')) setTf(tf, true);
    else loadCmp();
    B.setHash("market");
  };
  if ($("dShare")) $("dShare").addEventListener("click", function () {
    var url = shareLink();
    (navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(url) : Promise.reject()).then(function () { B.toast("Link copied"); }, function () { window.prompt("Copy this link", url); });
  });

  // ── Saved layouts: timeframe, indicators, chart type and drawings under a name ──
  var layouts = Object.assign(Object.create(null), B.load().layouts || {});
  function layOptions(sel) {
    $("clay").innerHTML = '<option value="">Layouts</option>' + Object.keys(layouts).map(function (n) { return '<option value="' + B.esc(n) + '">' + B.esc(n) + '</option>'; }).join("");
    $("clay").value = sel || "";
  }
  function layApply(n) {
    if (!Object.prototype.hasOwnProperty.call(layouts, n)) return;
    var L = layouts[n]; if (!L) return;
    Object.assign(mode, L.mode);
    clearDraw(); draws = (L.draws || []).slice(); draws.forEach(paintDraw); saveDraw();
    pendingRange = L.range || null; markRange();
    applyMode(); save();
    if (L.interval && L.interval !== interval) setTf(L.interval);
  }
  if ($("clay")) {
    layOptions();
    $("clay").addEventListener("change", function () { if (this.value) layApply(this.value); });
    $("lSave").addEventListener("click", function () {
      var n = (window.prompt("Name this layout") || "").trim().slice(0, 30);
      if (!n || n === "__proto__" || n === "constructor" || n === "prototype") return;
      layouts[n] = { interval: interval, mode: JSON.parse(JSON.stringify(mode)), draws: JSON.parse(JSON.stringify(draws)), range: pendingRange };
      B.save({ layouts: layouts }); layOptions(n); B.toast("Layout saved");
    });
    $("lDel").addEventListener("click", function () {
      var n = $("clay").value; if (!n || !Object.prototype.hasOwnProperty.call(layouts, n)) { B.toast("Pick a layout to delete."); return; }
      delete layouts[n]; B.save({ layouts: layouts }); layOptions();
    });
  }

  function applyMode() {
    sSma.applyOptions({ visible: mode.sma });
    sEma.applyOptions({ visible: mode.ema });
    [sBbU, sBbM, sBbL].forEach(function (x) { x.applyOptions({ visible: mode.bb }); });
    sRsi.applyOptions({ visible: mode.osc === "rsi" });
    [sHist, sMacd, sSig].forEach(function (x) { x.applyOptions({ visible: mode.osc === "macd" }); });
    [sIt, sIk, sIa, sIb, sIc].forEach(function (x) { x.applyOptions({ visible: !!mode.ichi }); });
    sVwap.applyOptions({ visible: !!mode.vwap });
    sMa200.applyOptions({ visible: !!mode.ma200 });
    sO1.applyOptions({ visible: mode.osc === "stoch" || mode.osc === "atr" || mode.osc === "obv", color: mode.osc === "obv" ? S4 : mode.osc === "atr" ? S1 : S4 });
    sO2.applyOptions({ visible: mode.osc === "stoch" });
    stoHi.applyOptions({ lineVisible: mode.osc === "stoch" }); stoLo.applyOptions({ lineVisible: mode.osc === "stoch" });
    $("oscbox").style.display = mode.osc ? "block" : "none";
    chart.timeScale().applyOptions({ visible: !mode.osc });
    [].forEach.call($("chips").querySelectorAll(".chip"), function (b) {
      var k = b.dataset.k;
      b.setAttribute("aria-pressed", String(OSC[k] ? mode.osc === k : mode[k]));
    });
    var on = $("chips").querySelectorAll('.chip[aria-pressed="true"]').length;
    $("indN").textContent = on ? " · " + on : "";
    $("indBtn").setAttribute("aria-pressed", String(on > 0));
    applyType();
    setTimeout(function () {
      try { var r = chart.timeScale().getVisibleLogicalRange(); if (r) osc.timeScale().setVisibleLogicalRange(r); } catch (x) {}
    }, 80);
  }
  $("chips").addEventListener("click", function (e) {
    var b = e.target.closest(".chip");
    if (!b) return;
    var k = b.dataset.k;
    if (OSC[k]) mode.osc = mode.osc === k ? null : k;
    else mode[k] = !mode[k];
    applyMode();
    save();
  });

  var VENUES = {
    kraken: { name: "Kraken", pair: "· US dollar", sub: "BTC/USD live from Kraken" },
    coinbase: { name: "Coinbase", pair: "· US dollar", sub: "BTC/USD live from Coinbase" },
    okx: { name: "OKX", pair: "· Tether USD", sub: "BTC/USDT live from OKX" }
  };
  var venue = (B.load().venue && VENUES[B.load().venue]) ? B.load().venue : "kraken";
  var venuePoll = null;

  function applyHistoryRows(rows, myGen) {
    if (myGen !== gen) return;
    raw = rows;
    if (venue === "kraken" && !NATIVE[interval]) rows = fold(rows, interval);
    else if (venue !== "kraken") rows = fold(rows, interval);
    candles.setData(rows);
    data = rows;
    scheduleInd();
    volume.setData(rows.map(function (c) { return { time: c.time, value: c.volume, color: volColor(c) }; }));
    if (pendingRange && rows.length > 1) {
      var yr = new Date().getUTCFullYear(), to = rows[rows.length - 1].time;
      var from = pendingRange === "ytd" ? Date.UTC(yr, 0, 1) / 1000 : pendingRange === "all" ? rows[0].time : to - (+pendingRange) * 365.25 * 86400;
      chart.timeScale().setVisibleRange({ from: Math.max(from, rows[0].time), to: to });
    } else chart.timeScale().fitContent();
    if (rows.length) showPrice(rows[rows.length - 1].close);
    msg.style.display = "none";
  }

  function coinbaseGran(iv) {
    var sec = iv * 60;
    var supported = [60, 300, 900, 3600, 21600, 86400];
    var best = 60;
    for (var i = 0; i < supported.length; i++) if (supported[i] <= sec) best = supported[i];
    return best;
  }
  function okxBar(iv) {
    var map = { 1: "1m", 3: "3m", 5: "5m", 15: "15m", 30: "30m", 60: "1H", 120: "2H", 240: "4H", 360: "6H", 720: "12H", 1440: "1D", 10080: "1W", 43200: "1M" };
    if (map[iv]) return map[iv];
    var keys = Object.keys(map).map(Number).sort(function (a, b) { return a - b; });
    var best = 60;
    for (var i = 0; i < keys.length; i++) if (keys[i] <= iv) best = keys[i];
    return map[best];
  }

  function loadHistory(myGen) {
    if (venue === "coinbase") {
      return B.getJSON("https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=" + coinbaseGran(interval))
        .then(function (arr) {
          if (!Array.isArray(arr) || !arr.length) throw new Error("empty");
          var rows = arr.map(function (r) {
            return { time: +r[0], low: +r[1], high: +r[2], open: +r[3], close: +r[4], volume: +r[5] };
          }).sort(function (a, b) { return a.time - b.time; });
          applyHistoryRows(rows, myGen);
        });
    }
    if (venue === "okx") {
      return B.getJSON("https://www.okx.com/api/v5/market/candles?instId=BTC-USDT&bar=" + okxBar(interval) + "&limit=300")
        .then(function (j) {
          var arr = j && j.data;
          if (!Array.isArray(arr) || !arr.length) throw new Error("empty");
          var rows = arr.map(function (r) {
            return { time: Math.floor(+r[0] / 1000), open: +r[1], high: +r[2], low: +r[3], close: +r[4], volume: +r[5] };
          }).sort(function (a, b) { return a.time - b.time; });
          applyHistoryRows(rows, myGen);
        });
    }
    return B.getJSON("https://api.kraken.com/0/public/OHLC?pair=" + COIN.rest + "&interval=" + baseOf(interval))
      .then(function (j) {
        if (myGen !== gen) return;
        if (j.error && j.error.length) throw new Error(j.error.join(", "));
        var key = Object.keys(j.result).filter(function (k) { return k !== "last"; })[0];
        var rows = j.result[key].map(function (r) {
          return { time: r[0], open: +r[1], high: +r[2], low: +r[3], close: +r[4], volume: +r[6] };
        });
        applyHistoryRows(rows, myGen);
      });
  }

  var bids = new Map(), asks = new Map(), tradeList = [], dirty = false;
  function schedule() {
    if (dirty) return;
    dirty = true;
    requestAnimationFrame(renderAll);
  }
  function applyLevels(map, lv) {
    lv.forEach(function (l) { if (l.qty === 0) map.delete(l.price); else map.set(l.price, l.qty); });
  }
  function trim(map, asc) {
    if (map.size <= 25) return;
    Array.from(map.keys()).sort(function (a, b) { return asc ? a - b : b - a; })
      .slice(25).forEach(function (k) { map.delete(k); });
  }
  function onBook(m) {
    var d = m.data[0];
    if (m.type === "snapshot") { bids.clear(); asks.clear(); }
    applyLevels(bids, d.bids || []);
    applyLevels(asks, d.asks || []);
    trim(bids, false); trim(asks, true);
    schedule();
  }
  function onTrades(m) {
    if (m.type === "snapshot") tradeList = [];
    tradeList = m.data.concat(tradeList)
      .sort(function (a, b) { return Date.parse(b.timestamp) - Date.parse(a.timestamp); })
      .slice(0, 24);
    schedule();
  }
  function bookRow(r, cls, max) {
    var w = Math.min(100, r[2] / max * 100).toFixed(1);
    var base = cls === "up" ? UPA : DOWNA;
    return '<div class="row" data-s="background:linear-gradient(to left,' + base + '.13) ' + w + '%,transparent ' + w + '%)">' +
      '<span class="' + cls + '">' + fmt2.format(r[0]) + '</span>' +
      '<span class="r">' + fmt4.format(r[1]) + '</span>' +
      '<span class="r">' + fmt4.format(r[2]) + '</span></div>';
  }
  function levels(map, asc) {
    var cum = 0;
    return Array.from(map.keys()).sort(function (a, b) { return asc ? a - b : b - a; }).slice(0, 25)
      .map(function (p) { cum += map.get(p); return [p, map.get(p), cum]; });
  }
  function bookCap(el, fallback) {
    var h = el && el.clientHeight;
    if (!h) return fallback;
    return Math.max(4, Math.min(25, Math.floor(h / 22)));
  }
  function renderAll() {
    dirty = false;
    if (document.hidden || B.view !== "market") return;
    var aEl = $("asks"), bEl = $("bids"), tEl = $("trades");
    var aCap = bookCap(aEl, 8), bCap = bookCap(bEl, 8), tCap = bookCap(tEl, 10);
    var a = levels(asks, true).slice(0, aCap), b = levels(bids, false).slice(0, bCap);
    var max = Math.max(a.length ? a[a.length - 1][2] : 0, b.length ? b[b.length - 1][2] : 0) || 1;
    aEl.innerHTML = a.map(function (r) { return bookRow(r, "down", max); }).join("");
    bEl.innerHTML = b.map(function (r) { return bookRow(r, "up", max); }).join("");
    if (a.length && b.length) $("mid").textContent = "Spread " + fmt2.format(a[0][0] - b[0][0]) + " USD";
    tEl.innerHTML = tradeList.slice(0, tCap).map(function (t) {
      var cls = t.side === "buy" ? "up" : "down";
      return '<div class="row' + (t.price * t.qty >= 50000 ? ' big' : '') + '"><span class="' + cls + '">' + fmt2.format(t.price) + '</span>' +
        '<span class="r">' + fmt4.format(t.qty) + '</span>' +
        '<span class="r">' + new Date(t.timestamp).toLocaleTimeString([], { hour12: false }) + '</span></div>';
    }).join("");
  }
  B.on("view", function (v) { if (v === "market") { schedule(); setTimeout(function () { B.thumb($("tf")); B.thumb($("tabs")); if ($("mktVenue")) B.thumb($("mktVenue")); schedule(); }, 40); pollVenueTape(); } });
  window.addEventListener("resize", function () { if (B.view === "market") schedule(); });
  document.addEventListener("visibilitychange", schedule);

  function setTickerStats(pct, high, low, vol) {
    if (isFinite(pct)) {
      B.change = pct;
      $("chg").textContent = F.pct(pct);
      $("chg").className = "chg num " + (pct >= 0 ? "pos" : "neg");
      $("kChg").textContent = F.pct(pct);
      $("kChg").style.color = pct >= 0 ? UP : DOWN;
    }
    if (high > 0) $("hi").textContent = F.usdRaw(high);
    if (low > 0) $("lo").textContent = F.usdRaw(low);
    if (vol >= 0) $("vol").textContent = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(vol) + " BTC";
    B.emit("ticker", { change_pct: pct, high: high, low: low, volume: vol });
  }

  function pollCoinbaseBook(myGen) {
    B.getJSON("https://api.exchange.coinbase.com/products/BTC-USD/book?level=2").then(function (j) {
      if (myGen !== gen) return;
      bids.clear(); asks.clear();
      (j.bids || []).slice(0, 25).forEach(function (l) { bids.set(+l[0], +l[1]); });
      (j.asks || []).slice(0, 25).forEach(function (l) { asks.set(+l[0], +l[1]); });
      schedule();
    }).catch(function () {});
  }
  function connectCoinbase(myGen) {
    pollCoinbaseBook(myGen);
    B.getJSON("https://api.exchange.coinbase.com/products/BTC-USD/ticker").then(function (j) {
      if (myGen !== gen || !j || !(+j.price > 0)) return;
      setState(true, "Live");
      showPrice(+j.price);
      if (+j.volume > 0) $("vol").textContent = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(+j.volume) + " BTC";
    }).catch(function () {});
    B.getJSON("https://api.exchange.coinbase.com/products/BTC-USD/trades?limit=24").then(function (arr) {
      if (myGen !== gen || !Array.isArray(arr)) return;
      tradeList = arr.map(function (t) {
        return { price: +t.price, qty: +t.size, side: t.side === "buy" ? "sell" : "buy", timestamp: t.time };
      }).slice(0, 24);
      schedule();
    }).catch(function () {});
    venuePoll = setInterval(function () { if (myGen === gen && !document.hidden && B.view === "market") pollCoinbaseBook(myGen); }, 5000);
    ws = new WebSocket("wss://ws-feed.exchange.coinbase.com");
    ws.onopen = function () {
      setState(true, "Live");
      ws.send(JSON.stringify({ type: "subscribe", product_ids: ["BTC-USD"], channels: ["ticker", "matches"] }));
    };
    ws.onmessage = function (e) {
      if (myGen !== gen) return;
      var m; try { m = JSON.parse(e.data); } catch (x) { return; }
      if (m.type === "ticker" && +m.price > 0) {
        var p = +m.price, op = +m.open_24h;
        showPrice(p);
        if (op > 0) setTickerStats(((p - op) / op) * 100, +m.high_24h, +m.low_24h, +m.volume_24h);
      } else if ((m.type === "match" || m.type === "last_match") && +m.price > 0) {
        var tr = { price: +m.price, qty: +m.size, side: m.side === "buy" ? "sell" : "buy", timestamp: m.time || new Date().toISOString() };
        tradeList = [tr].concat(tradeList).slice(0, 24);
        schedule();
      }
    };
    ws.onclose = function () {
      if (myGen !== gen) return;
      setState(false, "Reconnecting");
      retry = setTimeout(function () { connectCoinbase(myGen); }, 2500);
    };
    ws.onerror = function () { try { ws.close(); } catch (x) {} };
  }

  function connectOkx(myGen) {
    function tickOkx() {
      if (myGen !== gen) return;
      B.getJSON("https://www.okx.com/api/v5/market/ticker?instId=BTC-USDT").then(function (j) {
        if (myGen !== gen || !j || !j.data || !j.data[0]) return;
        var t = j.data[0], p = +t.last, op = +t.open24h;
        setState(true, "Live");
        if (p > 0) showPrice(p);
        if (op > 0) setTickerStats(((p - op) / op) * 100, +t.high24h, +t.low24h, +t.vol24h);
      }).catch(function () {});
      B.getJSON("https://www.okx.com/api/v5/market/books?instId=BTC-USDT&sz=25").then(function (j) {
        if (myGen !== gen || !j || !j.data || !j.data[0]) return;
        bids.clear(); asks.clear();
        (j.data[0].bids || []).forEach(function (l) { bids.set(+l[0], +l[1]); });
        (j.data[0].asks || []).forEach(function (l) { asks.set(+l[0], +l[1]); });
        schedule();
      }).catch(function () {});
      B.getJSON("https://www.okx.com/api/v5/market/trades?instId=BTC-USDT&limit=24").then(function (j) {
        if (myGen !== gen || !j || !Array.isArray(j.data)) return;
        tradeList = j.data.map(function (t) {
          return { price: +t.px, qty: +t.sz, side: t.side === "buy" ? "buy" : "sell", timestamp: new Date(+t.ts).toISOString() };
        }).slice(0, 24);
        schedule();
      }).catch(function () {});
    }
    tickOkx();
    venuePoll = setInterval(function () { if (!document.hidden && B.view === "market") tickOkx(); }, 4000);
  }

  function connect(myGen) {
    if (venue === "coinbase") { connectCoinbase(myGen); return; }
    if (venue === "okx") { connectOkx(myGen); return; }
    ws = new WebSocket("wss://ws.kraken.com/v2");
    ws.onopen = function () {
      setState(true, "Live");
      ["ohlc", "ticker", "book", "trade"].forEach(function (ch) {
        var p = { channel: ch, symbol: [COIN.ws] };
        if (ch === "ohlc") p.interval = baseOf(interval);
        if (ch === "book") p.depth = 25;
        if (ch === "trade") p.snapshot = true;
        ws.send(JSON.stringify({ method: "subscribe", params: p }));
      });
    };
    ws.onmessage = function (e) {
      if (myGen !== gen) return;
      var m; try { m = JSON.parse(e.data); } catch (x) { return; }
      if (!m.data || !m.data.length) return;
      if (m.channel === "ohlc") {
        m.data.forEach(function (d) {
          feed({ time: Math.floor(Date.parse(d.interval_begin) / 1000), open: d.open, high: d.high, low: d.low, close: d.close, volume: d.volume });
          showPrice(d.close);
        });
      } else if (m.channel === "book") {
        onBook(m);
      } else if (m.channel === "trade") {
        onTrades(m);
      } else if (m.channel === "ticker") {
        var t = m.data[0];
        setTickerStats(t.change_pct, t.high, t.low, t.volume);
      }
    };
    ws.onclose = function () {
      if (myGen !== gen) return;
      setState(false, "Reconnecting");
      retry = setTimeout(function () { connect(myGen); }, 2000);
    };
    ws.onerror = function () { try { ws.close(); } catch (x) {} };
  }

  function syncVenueUI() {
    var v = VENUES[venue] || VENUES.kraken;
    if ($("bookVenue")) $("bookVenue").textContent = v.name;
    if ($("mktPair")) $("mktPair").textContent = v.pair;
    if ($("mktVenue")) {
      [].forEach.call($("mktVenue").querySelectorAll("button[data-venue]"), function (b) {
        b.setAttribute("aria-pressed", String(b.dataset.venue === venue));
      });
      B.thumb($("mktVenue"));
    }
  }
  if ($("mktVenue")) {
    $("mktVenue").addEventListener("click", function (e) {
      var b = e.target.closest("button[data-venue]"); if (!b || b.dataset.venue === venue) return;
      venue = b.dataset.venue;
      B.save({ venue: venue });
      syncVenueUI();
      start();
    });
  }

  function start() {
    gen++;
    var myGen = gen;
    clearTimeout(retry);
    clearInterval(venuePoll); venuePoll = null;
    replayStop(); replay = false; if ($("rctl")) $("rctl").hidden = true;
    bids.clear(); asks.clear(); tradeList = []; data = []; raw = [];
    syncVenueUI();
    loadCmp();
    schedule();
    if (ws) { ws.onclose = null; try { ws.close(); } catch (x) {} }
    setState(false, "Waiting for data");
    loadHistory(myGen).catch(function (err) {
      msg.style.display = "grid";
      msg.textContent = "Couldn't load price history from " + (VENUES[venue] ? VENUES[venue].name : "exchange") + " (" + err.message + "). Reload to try again.";
    });
    connect(myGen);
  }

  // Live Cross-Exchange Spot & Perpetual Tape (Kraken, Coinbase, OKX, Deribit Perp)
  var vtLast = 0;
  function pollVenueTape() {
    var box = $("venueTape");
    if (!box || Date.now() - vtLast < 14000) return;
    vtLast = Date.now();
    Promise.all([
      B.getJSON("https://api.kraken.com/0/public/Ticker?pair=XBTUSD").then(function (j) { var r = j && j.result && Object.values(j.result)[0]; return r ? { p: +r.c[0], v: +(r.v && r.v[1]) || 0 } : null; }).catch(function () { return null; }),
      B.getJSON("https://api.exchange.coinbase.com/products/BTC-USD/ticker").then(function (j) { return j && +j.price > 0 ? { p: +j.price, v: +j.volume || 0 } : null; }).catch(function () { return null; }),
      B.getJSON("https://www.okx.com/api/v5/market/ticker?instId=BTC-USDT").then(function (j) { var d = j && j.data && j.data[0]; return d && +d.last > 0 ? { p: +d.last, v: +d.vol24h || 0 } : null; }).catch(function () { return null; }),
      B.getJSON("https://www.deribit.com/api/v2/public/ticker?instrument_name=BTC-PERPETUAL").then(function (j) { var r = j && j.result; return r && +r.last_price > 0 ? { p: +r.last_price, f: r.funding_8h } : null; }).catch(function () { return null; })
    ]).then(function (arr) {
      var kr = arr[0], cb = arr[1], ok = arr[2], db = arr[3];
      var spots = [kr, cb, ok].filter(Boolean).map(function (x) { return x.p; });
      if (spots.length < 2) return;
      var hi = Math.max.apply(null, spots), lo = Math.min.apply(null, spots);
      var spreadUsd = hi - lo, spreadBps = lo > 0 ? (spreadUsd / lo) * 10000 : 0;
      var cbPrem = cb && kr && kr.p > 0 ? ((cb.p - kr.p) / kr.p) * 100 : null;
      var aggVol = (kr ? kr.v : 0) + (cb ? cb.v : 0) + (ok ? ok.v : 0);
      var cells = [];
      if (kr) cells.push('<div class="vt-c"><span>Kraken BTC/USD</span><b>' + F.usdRaw(kr.p) + '</b></div>');
      if (cb) cells.push('<div class="vt-c"><span>Coinbase BTC/USD</span><b>' + F.usdRaw(cb.p) + '</b></div>');
      if (ok) cells.push('<div class="vt-c"><span>OKX BTC/USDT</span><b>' + F.usdRaw(ok.p) + '</b></div>');
      if (db) cells.push('<div class="vt-c"><span>Deribit Perp</span><b>' + F.usdRaw(db.p) + '</b></div>');
      if (cbPrem != null) cells.push('<div class="vt-c"><span>Coinbase premium</span><b class="' + (cbPrem >= 0 ? "pos" : "neg") + '">' + F.pct(cbPrem, 3) + '</b></div>');
      cells.push('<div class="vt-c"><span>Cross-venue spread</span><b>' + F.usdRaw(spreadUsd) + ' <em class="muted">(' + spreadBps.toFixed(1) + ' bps)</em></b></div>');
      if (aggVol > 0) cells.push('<div class="vt-c"><span>3-venue 24h vol</span><b>' + F.int(aggVol) + ' BTC</b></div>');
      box.innerHTML = '<div class="vt-row">' + cells.join("") + '</div>';
      box.hidden = false;
    }).catch(function () {});
  }
  setInterval(function () { if (B.view === "market" && !document.hidden) pollVenueTape(); }, 20000);
  pollVenueTape();

  function markRange() { [].forEach.call($("mr").querySelectorAll("button"), function (x) { x.setAttribute("aria-pressed", String(x.dataset.r === pendingRange)); }); B.thumb($("mr")); }
  function setTf(i, noSave) {
    interval = i; if (!noSave) save();
    [].forEach.call($("tf").querySelectorAll("button"), function (x) { x.setAttribute("aria-pressed", String(+x.dataset.i === i)); });
    B.thumb($("tf")); lastPrice = null; start();
  }
  // Range presets pick a candle size that fits (Kraken returns 720 candles) and zoom to the period
  $("mr").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-r]"); if (!b) return;
    pendingRange = b.dataset.r; markRange();
    setTf({ ytd: 1440, "1": 1440, "2": 1440, "5": 10080, "10": 10080, all: 10080 }[pendingRange]);
  });
  $("tf").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-i]");
    if (!b) return;
    pendingRange = null; markRange();
    [].forEach.call($("tf").querySelectorAll("button"), function (x) { x.setAttribute("aria-pressed", "false"); });
    b.setAttribute("aria-pressed", "true");
    interval = +b.dataset.i;
    save();
    B.thumb($("tf"));
    lastPrice = null;
    start();
  });
  $("tabs").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-t]");
    if (!b) return;
    $("grid").dataset.tab = b.dataset.t;
    [].forEach.call($("tabs").querySelectorAll("button"), function (x) { x.setAttribute("aria-pressed", String(x === b)); });
    B.thumb($("tabs"));
  });

  // ── Price alerts ──
  var saved = B.load();
  var alerts = Array.isArray(saved.alerts) ? saved.alerts : [];
  function save() { B.save({ interval: interval, mode: mode, alerts: alerts }); }
  function renderAlerts() {
    $("alertList").innerHTML = alerts.length ? alerts.map(function (a, i) {
      return '<div class="al"><span>' + (a.dir === "above" ? "Rises above " : "Falls below ") + F.usdRaw(a.price) +
        '</span><button data-i="' + i + '" type="button" aria-label="Remove alert">×</button></div>';
    }).join("") : '<div class="al empty">No alerts yet.</div>';
    B.priceAlerts = alerts.length; B.emit("alertcount");
    alertLines.forEach(function (l) { try { candles.removePriceLine(l); } catch (e) {} });
    alertLines = alerts.map(function (a) { return candles.createPriceLine({ price: a.price, color: ACC, lineWidth: 1, lineStyle: 0, axisLabelVisible: true, title: "Alert" }); });
  }
  var alertLines = [];
  function checkAlerts(p) {
    var hit = false;
    alerts = alerts.filter(function (a) {
      if ((a.dir === "above" && p >= a.price) || (a.dir === "below" && p <= a.price)) {
        var text = "Bitcoin " + (a.dir === "above" ? "rose above " : "fell below ") + F.usdRaw(a.price) + ". Now " + F.usdRaw(p) + ".";
        B.toast(text);
        B.notify("Bitline price alert", text);
        hit = true;
        return false;
      }
      return true;
    });
    if (hit) { renderAlerts(); save(); }
  }
  function addAlert() {
    var v = parseFloat($("alertIn").value);
    if (!(v > 0) || lastPrice === null) { B.toast("Wait for the price to load, then enter a price."); return; }
    alerts.push({ coin: "BTC", price: v, dir: v > lastPrice ? "above" : "below" });
    $("alertIn").value = "";
    B.askNotify();
    renderAlerts(); save();
  }
  $("alertAdd").addEventListener("click", addAlert);
  $("alertIn").addEventListener("keydown", function (e) { if (e.key === "Enter") addAlert(); });
  $("alertList").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-i]");
    if (!b) return;
    alerts.splice(+b.dataset.i, 1); renderAlerts(); save();
  });

  if (saved.interval) {
    interval = saved.interval;
    [].forEach.call($("tf").querySelectorAll("button"), function (x) { x.setAttribute("aria-pressed", String(+x.dataset.i === interval)); });
  }
  if (saved.mode) Object.assign(mode, saved.mode);
  renderAlerts();
  applyTheme();
  applyMode();
  start();

  // Indicators popover, timeframe "More", empty stats, keys
  function closeInd() { $("chips").classList.remove("open"); $("indBtn").setAttribute("aria-expanded", "false"); }
  function toggleInd() { var o = !$("chips").classList.contains("open"); $("chips").classList.toggle("open", o); $("indBtn").setAttribute("aria-expanded", String(o)); }
  $("indBtn").addEventListener("click", function (e) { e.stopPropagation(); toggleInd(); });
  document.addEventListener("click", function (e) { if (!e.target.closest(".ind")) closeInd(); });
  $("tfMore").addEventListener("click", function () {
    var o = !$("tf").classList.contains("more"); $("tf").classList.toggle("more", o); $("tfMore").setAttribute("aria-expanded", String(o)); $("tfMore").textContent = o ? "Fewer" : "More"; B.thumb($("tf"));
  });
  function stats() { [].forEach.call(document.querySelectorAll("#v-market .stat"), function (s) { s.classList.toggle("is-empty", /^\s*—\s*$/.test(s.querySelector("b").textContent)); }); }
  var statBox = document.querySelector("#v-market .stats");
  if (statBox && window.MutationObserver) new MutationObserver(stats).observe(statBox, { childList: true, characterData: true, subtree: true });
  stats();
  document.addEventListener("keydown", function (e) {
    if (e.metaKey || e.ctrlKey || e.altKey || !$("v-market") || $("v-market").hidden) return;
    var t = e.target || {};
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || "") || t.isContentEditable) return;
    if (e.key === "i" || e.key === "I") { e.preventDefault(); toggleInd(); if ($("chips").classList.contains("open")) { var f = $("chips").querySelector(".chip"); if (f) f.focus(); } }
    else if (e.key === "Escape") { closeInd(); }
  });

  // Derivatives & market microstructure strip (from daily/6h data/derivatives.json)
  function loadDerivatives() {
    var box = $("derivStrip");
    if (!box) return;
    fetch("data/derivatives.json").then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (d) {
      var s = d && d.snapshot;
      if (!s) return;
      var items = [];
      if (s.fundingAnnualized != null) {
        var fc = s.fundingAnnualized > 0 ? "pos" : s.fundingAnnualized < 0 ? "neg" : "";
        items.push('<button class="dv-item" type="button" data-dchart="btc-funding-rate"><span>Perp funding (ann.)</span><b class="' + fc + '">' + F.pct(s.fundingAnnualized, 1) + '</b><em>' + (s.fundingRate8h != null ? F.pct(s.fundingRate8h, 4) + ' / 8h' : 'Deribit/OKX') + '</em></button>');
      }
      if (s.futuresOiUsd > 0) {
        items.push('<button class="dv-item" type="button" data-dchart="btc-futures-oi"><span>Futures open interest</span><b>' + F.usd0(s.futuresOiUsd / 1e9) + 'B</b><em>OKX BTC contracts</em></button>');
      }
      if (s.futuresBasisPct != null) {
        var bc = s.futuresBasisPct > 0 ? "pos" : s.futuresBasisPct < 0 ? "neg" : "";
        items.push('<div class="dv-item"><span>Futures basis (ann.)</span><b class="' + bc + '">' + F.pct(s.futuresBasisPct, 1) + '</b><em>Deribit dated</em></div>');
      }
      if (s.dvol > 0) {
        items.push('<button class="dv-item" type="button" data-dchart="btc-dvol"><span>BTC DVOL (30D IV)</span><b>' + F.fixed(s.dvol, 1) + '</b><em>Deribit implied vol</em></button>');
      }
      if (s.optionsOiBtc > 0) {
        items.push('<div class="dv-item"><span>Options OI · P/C</span><b>' + F.int(Math.round(s.optionsOiBtc / 1000)) + 'k BTC</b><em>Put/Call ' + F.fixed(s.putCallRatio || 0, 2) + '</em></div>');
      }
      if (!items.length) return;
      box.innerHTML = '<div class="dv-head"><b>Derivatives &amp; microstructure</b><span class="muted">Updated ' + B.esc(d.updated ? new Date(d.updated).toLocaleDateString([], { month: "short", day: "numeric" }) : "recently") + '</span></div><div class="dv-row">' + items.join("") + '</div>';
      box.hidden = false;
    }).catch(function () {});
  }
  if ($("derivStrip")) {
    $("derivStrip").addEventListener("click", function (e) {
      var b = e.target.closest("[data-dchart]");
      if (b && B.routes && B.routes.chart) B.routes.chart(b.dataset.dchart, "1year");
    });
    loadDerivatives();
  }
})();
