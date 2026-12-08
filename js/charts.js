/* Bitline charts: Financial Broadsheet Plate Index — 140 lazy-rendered Bitcoin charts, dual-theme archival inks, custom canvas renderers, and interactive expand sheet. */
(function () {
  "use strict";
  var B = window.Bitline, $ = B.$, F = B.fmt, esc = B.esc;
  var root = $("chartGrid");
  if (!root || !window.LightweightCharts || !B.chartCatalog) {
    if (root) root.innerHTML = '<div class="loading" data-s="padding:20px">The charts couldn\'t load. Reload to try again.</div>';
    return;
  }

  var CHARTS = B.chartCatalog;
  var CATS = B.chartCategories || [];
  var BY_ID = Object.create(null);
  var CAT_LABEL = Object.create(null);
  CHARTS.forEach(function (c) { BY_ID[c.id] = c; });
  CATS.forEach(function (cat) { CAT_LABEL[cat.id] = cat.label; });

  var RANGES = [
    ["7days", "1W"], ["30days", "1M"], ["90days", "3M"], ["180days", "6M"],
    ["1year", "1Y"], ["2years", "2Y"], ["5years", "5Y"], ["10years", "10Y"], ["all", "All"]
  ];
  var saved = B.load();
  var range = saved.chRange || "all";
  if (!RANGES.some(function (r) { return r[0] === range; })) range = "all";
  var activeCat = saved.chCat || "all";
  if (!CATS.some(function (c) { return c.id === activeCat; })) activeCat = "all";
  var searchQuery = "";
  var STALE = 5 * 60e3;

  var cache = Object.create(null); // key: id|range -> { t, res }
  var cards = Object.create(null); // id -> state
  var lastOk = 0;

  function resolveColor(col, fallback) {
    if (!col) return fallback || B.css("--accent") || "#f7931a";
    var m = /^var\(\s*(--[a-z0-9-]+)\s*\)$/i.exec(col);
    if (m) return B.css(m[1]) || fallback || "#8f8a81";
    return col;
  }

  function cleanPts(pts) {
    var out = [], last = -1;
    (pts || []).slice().sort(function (a, b) {
      var ta = Array.isArray(a) ? a[0] : a.time;
      var tb = Array.isArray(b) ? b[0] : b.time;
      return ta - tb;
    }).forEach(function (p) {
      if (Array.isArray(p)) {
        if (isFinite(p[1]) && p[0] > last) { out.push({ time: p[0], value: p[1] }); last = p[0]; }
      } else if (p && isFinite(p.time) && p.time > last) {
        if ("open" in p) {
          if (isFinite(p.open) && isFinite(p.close)) { out.push(p); last = p.time; }
        } else if (isFinite(p.value)) {
          var copy = Object.assign({}, p);
          if (copy.color) copy.color = resolveColor(copy.color);
          out.push(copy); last = p.time;
        }
      }
    });
    return out;
  }

  function isCustomKind(kind) {
    return kind === "spiral" || kind === "stacked" || kind === "era" || kind === "zones";
  }

  // ── Custom High-DPI Canvas Renderers (Spiral, HODL Waves, Era Overlays, Movement Zones) ──
  function prepCanvas(container) {
    var cv = container.querySelector("canvas.cc-cv");
    if (!cv) {
      container.innerHTML = "";
      cv = document.createElement("canvas");
      cv.className = "cc-cv";
      container.appendChild(cv);
    }
    var rect = container.getBoundingClientRect();
    var w = Math.max(240, Math.round(rect.width || 420));
    var h = Math.max(180, Math.round(rect.height || 215));
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== w * dpr || cv.height !== h * dpr) {
      cv.width = w * dpr;
      cv.height = h * dpr;
    }
    var g = cv.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    return { cv: cv, g: g, w: w, h: h };
  }

  function drawSpiral(container, res, isBig) {
    var p = prepCanvas(container), g = p.g, w = p.w, h = p.h;
    var pts = res.custom && res.custom.pts || [];
    if (pts.length < 10) return;
    var ink = B.css("--label-2") || "#a39e95";
    var ringCol = B.css("--rule") || "#34322e";
    var accent = B.css("--accent-stroke") || "#f7931a";
    var cx = w / 2, cy = h / 2 + (isBig ? 4 : 2);
    var R = Math.min(w, h) * (isBig ? 0.38 : 0.36);
    var lMin = -1, lMax = 6; // $0.1 to $1,000,000
    var halving0 = Date.UTC(2012, 10, 28) / 1000;
    var period = 1460 * 86400;

    // Concentric log-price circles with crisp horological contrast
    g.font = (isBig ? "10.5px" : "9px") + ' "IBM Plex Mono", ui-monospace, monospace';
    g.textAlign = "left"; g.textBaseline = "middle";
    for (var exp = 0; exp <= 6; exp++) {
      var r = ((exp - lMin) / (lMax - lMin)) * R;
      g.save();
      g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2);
      g.strokeStyle = ringCol; g.globalAlpha = exp === 6 ? 0.7 : 0.42; g.lineWidth = exp === 6 ? 1.1 : 0.85; g.stroke();
      g.restore();
      if (isBig || exp % 2 === 0) {
        var lbl = exp >= 6 ? "$1M" : exp >= 3 ? "$" + Math.pow(10, exp - 3) + "K" : "$" + Math.pow(10, exp);
        g.fillStyle = ink;
        g.fillText(lbl, cx + 5, cy - r + (exp === 6 ? 9 : 4));
      }
    }

    // Halving rays (top = Halving, right = +1Y, bottom = +2Y, left = +3Y)
    var rayLabels = ["Halving", "+1Y", "+2Y", "+3Y"];
    for (var q = 0; q < 4; q++) {
      var ang = -Math.PI / 2 + q * Math.PI / 2;
      g.save();
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(ang) * R, cy + Math.sin(ang) * R);
      g.strokeStyle = q === 0 ? accent : ringCol;
      g.globalAlpha = q === 0 ? 0.85 : 0.4;
      g.lineWidth = q === 0 ? 1.2 : 0.85;
      g.stroke();
      g.restore();
      g.fillStyle = q === 0 ? accent : ink;
      g.textAlign = q === 1 ? "left" : q === 3 ? "right" : "center";
      g.textBaseline = q === 0 ? "bottom" : q === 2 ? "top" : "middle";
      g.fillText(rayLabels[q], cx + Math.cos(ang) * (R + 10), cy + Math.sin(ang) * (R + 10));
    }

    // Spiral trajectory colored by dual-theme archival era inks
    var eraCols = [
      resolveColor("var(--ch-slate)"),
      resolveColor("var(--ch-blue)"),
      resolveColor("var(--ch-teal)"),
      resolveColor("var(--ch-violet)"),
      accent
    ];
    var step = Math.max(1, Math.floor(pts.length / (isBig ? 1600 : 700)));
    var prevX = null, prevY = null, lastX = cx, lastY = cy;
    for (var i = 0; i < pts.length; i += step) {
      var t = pts[i][0], v = pts[i][1];
      if (!(v > 0)) continue;
      var cyc = (t - halving0) / period;
      var theta = -Math.PI / 2 + cyc * Math.PI * 2;
      var rad = Math.max(2, Math.min(R, ((Math.log10(v) - lMin) / (lMax - lMin)) * R));
      var x = cx + Math.cos(theta) * rad, y = cy + Math.sin(theta) * rad;
      var eraIdx = Math.max(0, Math.min(eraCols.length - 1, Math.floor(cyc) + 1));
      if (prevX != null) {
        g.beginPath(); g.moveTo(prevX, prevY); g.lineTo(x, y);
        g.strokeStyle = eraCols[eraIdx]; g.lineWidth = isBig ? 2.0 : 1.5; g.stroke();
      }
      prevX = x; prevY = y; lastX = x; lastY = y;
    }
    // Live Bitcoin-orange tip dot
    g.beginPath(); g.arc(lastX, lastY, isBig ? 5 : 4, 0, Math.PI * 2);
    g.fillStyle = B.css("--accent") || "#f7931a"; g.fill();
  }

  var HODL_PALETTE_DARK = [
    "#c94a3f", "#d66832", "#e28329", "#de9e36", "#ccb446",
    "#96b54b", "#52a866", "#399e8e", "#3d93a8", "#4881ba",
    "#5770bd", "#6a62b5", "#825aa8"
  ];
  var HODL_PALETTE_LIGHT = [
    "#b02d28", "#bf4e22", "#cc6b1a", "#c4841c", "#ab9420",
    "#758f28", "#358049", "#247d72", "#267287", "#2b6296",
    "#3a5299", "#4f468f", "#643f85"
  ];
  var HODL_LABELS = ["<1d", "1d–1w", "1w–1m", "1m–3m", "3m–6m", "6m–1y", "1y–2y", "2y–3y", "3y–4y", "4y–5y", "5y–7y", "7y–10y", "10y+"];

  function hodlPalette() {
    return document.documentElement.getAttribute("data-resolved-theme") === "dark" ? HODL_PALETTE_DARK : HODL_PALETTE_LIGHT;
  }

  function drawStackedHodl(container, res, isBig, st) {
    var p = prepCanvas(container), g = p.g, w = p.w, h = p.h;
    var hd = res.custom && res.custom.hodl;
    if (!hd || !hd.t || hd.t.length < 2) return;
    var days = B.chartData.RDAYS[res.custom.range];
    var fromT = days ? hd.t[hd.t.length - 1] - days * 86400 : 0;
    var idxs = [];
    for (var i = 0; i < hd.t.length; i++) if (hd.t[i] >= fromT) idxs.push(i);
    if (idxs.length < 2) idxs = hd.t.map(function (_, k) { return k; });
    var step = Math.max(1, Math.floor(idxs.length / (isBig ? 400 : 180)));
    var samp = [];
    for (i = 0; i < idxs.length; i += step) samp.push(idxs[i]);
    if (samp[samp.length - 1] !== idxs[idxs.length - 1]) samp.push(idxs[idxs.length - 1]);

    var padL = 38, padR = 14, padT = 10, padB = isBig ? 26 : 20;
    var pw = w - padL - padR, ph = h - padT - padB;
    var t0 = hd.t[samp[0]], t1 = hd.t[samp[samp.length - 1]], span = (t1 - t0) || 1;
    var X = function (t) { return padL + (t - t0) / span * pw; };
    var Y = function (pct) { return padT + (1 - pct) * ph; };

    var totals = samp.map(function (idx) {
      var s = 0;
      for (var b = 0; b < hd.bands.length; b++) s += (hd.bands[b][idx] || 0);
      return s || 1;
    });
    var prevTop = samp.map(function () { return 0; });
    var pal = hodlPalette();

    for (var b = 0; b < hd.bands.length; b++) {
      var nextTop = samp.map(function (idx, k) { return Math.min(1, prevTop[k] + (hd.bands[b][idx] || 0) / totals[k]); });
      g.beginPath();
      for (var k = 0; k < samp.length; k++) {
        var x = X(hd.t[samp[k]]), y = Y(nextTop[k]);
        if (k === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      for (k = samp.length - 1; k >= 0; k--) g.lineTo(X(hd.t[samp[k]]), Y(prevTop[k]));
      g.closePath();
      g.fillStyle = pal[b % pal.length];
      g.globalAlpha = 0.88;
      g.fill();
      prevTop = nextTop;
    }
    g.globalAlpha = 1;
    var ink = B.css("--label-2") || "#a39e95";
    g.fillStyle = ink; g.font = '10px "IBM Plex Mono", ui-monospace, monospace';
    g.textAlign = "right"; g.textBaseline = "middle";
    [0, 25, 50, 75, 100].forEach(function (pct) { g.fillText(pct + "%", padL - 6, Y(pct / 100)); });
    g.textAlign = "center"; g.textBaseline = "top";
    for (var m = 0; m <= 3; m++) {
      var tt = t0 + span * m / 3;
      g.fillText(String(new Date(tt * 1000).getUTCFullYear()), X(tt), h - padB + 4);
    }

    if (st && !isBig) {
      p.cv.onpointermove = function (ev) {
        var r = p.cv.getBoundingClientRect(), frac = (ev.clientX - r.left - padL) / pw;
        if (frac < 0 || frac > 1) { showLatest(st); return; }
        var si = Math.min(samp.length - 1, Math.max(0, Math.round(frac * (samp.length - 1))));
        var idx = samp[si], above = 0;
        for (var j = 6; j < hd.bands.length; j++) above += (hd.bands[j][idx] || 0);
        st.val.textContent = (above / totals[si] * 100).toFixed(1) + "%";
        st.chg.textContent = "1Y+ · " + new Date(hd.t[idx] * 1000).toLocaleDateString([], { month: "short", year: "numeric" });
        st.chg.className = "";
      };
      p.cv.onpointerleave = function () { showLatest(st); };
    }
  }

  function drawEraOverlay(container, res, isBig, st) {
    var p = prepCanvas(container), g = p.g, w = p.w, h = p.h;
    var cfg = res.custom || {}, eras = cfg.eras || [];
    if (!eras.length) return;
    var ink = B.css("--label-2") || "#a39e95";
    var grid = B.css("--grid") || "rgba(255,255,255,.08)";
    var padL = isBig ? 68 : 56, padR = 26, padT = isBig ? 34 : 30, padB = isBig ? 28 : 22;
    var pw = w - padL - padR, ph = h - padT - padB;
    var maxX = 1460, minY = Infinity, maxY = -Infinity;
    eras.forEach(function (e) {
      e.pts.forEach(function (pt) {
        if (pt[0] > maxX) maxX = pt[0];
        var yv = cfg.logY ? Math.log10(Math.max(1e-6, pt[1])) : pt[1];
        if (yv < minY) minY = yv;
        if (yv > maxY) maxY = yv;
      });
    });
    if (!isFinite(minY) || !isFinite(maxY)) return;
    var ySpan = (maxY - minY) || 1;
    minY -= ySpan * 0.06; maxY += ySpan * 0.08; ySpan = maxY - minY;
    var X = function (d) { return padL + Math.min(1, Math.max(0, d / maxX)) * pw; };
    var Y = function (v) {
      var yv = cfg.logY ? Math.log10(Math.max(1e-6, v)) : v;
      return padT + (1 - (yv - minY) / ySpan) * ph;
    };

    // Grid & Y labels
    g.font = '10px "IBM Plex Mono", ui-monospace, monospace';
    g.strokeStyle = grid; g.lineWidth = 1;
    var ticks = 4;
    for (var i = 0; i <= ticks; i++) {
      var frac = i / ticks, y = padT + (1 - frac) * ph;
      var rawY = minY + frac * ySpan, val = cfg.logY ? Math.pow(10, rawY) : rawY;
      g.beginPath(); g.moveTo(padL, y); g.lineTo(w - padR, y); g.stroke();
      g.fillStyle = ink; g.textAlign = "right"; g.textBaseline = "middle";
      g.fillText(cfg.fmtY ? cfg.fmtY(val) : val.toFixed(1), padL - 7, y);
    }
    // X ticks (right-align final tick so D1460 never clips)
    g.textBaseline = "top";
    [0, 365, 730, 1095, 1460].forEach(function (d, idx, arr) {
      if (d > maxX) return;
      g.fillStyle = ink;
      g.textAlign = idx === 0 ? "left" : idx === arr.length - 1 ? "right" : "center";
      g.fillText("D" + d, X(d), h - padB + 5);
    });

    // Era curves with dual-theme resolved inks
    eras.forEach(function (e) {
      if (e.pts.length < 2) return;
      var col = resolveColor(e.color);
      g.beginPath();
      e.pts.forEach(function (pt, idx) {
        var x = X(pt[0]), y = Y(pt[1]);
        if (idx === 0) g.moveTo(x, y); else g.lineTo(x, y);
      });
      g.strokeStyle = col; g.lineWidth = e.bold ? 2.4 : 1.5; g.stroke();
      if (cfg.showPeaks && e.peak) {
        g.beginPath(); g.arc(X(e.peak[0]), Y(e.peak[1]), 3.5, 0, Math.PI * 2);
        g.fillStyle = resolveColor("var(--ch-red)"); g.fill();
      }
    });

    // Top legend placed cleanly in its own dedicated padT gutter
    var lx = padL;
    g.textAlign = "left"; g.textBaseline = "middle";
    eras.forEach(function (e) {
      if (lx > w - 70) return;
      g.fillStyle = resolveColor(e.color); g.fillRect(lx, 10, 9, 2.5);
      g.fillStyle = ink; g.fillText(e.label, lx + 13, 11);
      lx += g.measureText(e.label).width + 22;
    });

    if (st && !isBig) {
      var activeEra = eras[eras.length - 1];
      p.cv.onpointermove = function (ev) {
        var r = p.cv.getBoundingClientRect(), frac = (ev.clientX - r.left - padL) / pw;
        if (frac < 0 || frac > 1 || !activeEra || !activeEra.pts.length) { showLatest(st); return; }
        var day = frac * maxX, best = null, bd = Infinity;
        for (var j = 0; j < activeEra.pts.length; j++) {
          var d = Math.abs(activeEra.pts[j][0] - day);
          if (d < bd) { bd = d; best = activeEra.pts[j]; }
        }
        if (best && bd < 40) {
          st.val.textContent = cfg.fmtY ? cfg.fmtY(best[1]) : best[1].toFixed(2);
          st.chg.textContent = "Day " + Math.round(best[0]) + " · " + activeEra.label;
          st.chg.className = "";
        }
      };
      p.cv.onpointerleave = function () { showLatest(st); };
    }
  }

  function drawZones(container, res, isBig, st) {
    var p = prepCanvas(container), g = p.g, w = p.w, h = p.h;
    var cfg = res.custom || {}, counts = cfg.counts || [];
    if (!counts.length) return;
    var ink = B.css("--label-2") || "#a39e95";
    var accent = B.css("--accent-stroke") || "#f7931a";
    var belowCol = resolveColor("var(--ch-blue)");
    var aboveCol = resolveColor("var(--ch-slate)");
    var padL = isBig ? 68 : 56, padR = 16, padT = 12, padB = 18;
    var pw = w - padL - padR, ph = h - padT - padB;
    var maxC = Math.max.apply(null, counts) || 1;
    var rowH = ph / counts.length;
    g.font = '10px "IBM Plex Mono", ui-monospace, monospace';

    for (var i = 0; i < counts.length; i++) {
      var y = padT + ph - (i + 1) * rowH;
      var bw = (counts[i] / maxC) * pw;
      var tierPrice = Math.pow(10, cfg.l0 + (i + 0.5) / counts.length * (cfg.l1 - cfg.l0));
      g.fillStyle = tierPrice <= cfg.spot ? belowCol : aboveCol;
      g.globalAlpha = 0.8;
      g.fillRect(padL, y + 1, Math.max(1, bw), Math.max(2, rowH - 2));
      g.globalAlpha = 1;
      if (i % Math.max(1, Math.floor(counts.length / 5)) === 0) {
        g.fillStyle = ink; g.textAlign = "right"; g.textBaseline = "middle";
        g.fillText(F.sym() + (tierPrice >= 1000 ? (tierPrice / 1000).toFixed(0) + "K" : tierPrice.toFixed(0)), padL - 7, y + rowH / 2);
      }
    }
    var spotFrac = (Math.log10(Math.max(0.01, cfg.spot)) - cfg.l0) / ((cfg.l1 - cfg.l0) || 1);
    var sy = padT + ph - Math.max(0, Math.min(1, spotFrac)) * ph;
    g.setLineDash([4, 3]); g.strokeStyle = accent; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(padL, sy); g.lineTo(w - padR, sy); g.stroke();
    g.setLineDash([]);
    g.fillStyle = accent; g.textAlign = "right"; g.textBaseline = "bottom";
    g.fillText("Spot", w - padR, sy - 3);

    if (st && !isBig) {
      p.cv.onpointermove = function (ev) {
        var r = p.cv.getBoundingClientRect(), frac = 1 - (ev.clientY - r.top - padT) / ph;
        if (frac < 0 || frac > 1) { showLatest(st); return; }
        var idx = Math.min(counts.length - 1, Math.max(0, Math.floor(frac * counts.length)));
        var tp = Math.pow(10, cfg.l0 + (idx + 0.5) / counts.length * (cfg.l1 - cfg.l0));
        st.val.textContent = F.usd0(tp);
        st.chg.textContent = (counts[idx] / maxC * 100).toFixed(0) + "% relative weight";
        st.chg.className = "";
      };
      p.cv.onpointerleave = function () { showLatest(st); };
    }
  }

  function renderCustom(container, res, isBig, st) {
    if (res.kind === "spiral") drawSpiral(container, res, isBig);
    else if (res.kind === "stacked") drawStackedHodl(container, res, isBig, st);
    else if (res.kind === "era") drawEraOverlay(container, res, isBig, st);
    else if (res.kind === "zones") drawZones(container, res, isBig, st);
  }

  // ── Mount Lightweight Charts series for a chart payload ──
  function addPayloadToChart(chart, c, res, forceLog) {
    var created = [];
    var hasLeft = false;
    var seriesDefs = res.series && res.series.length ? res.series : [{ type: res.kind || "area", name: c.t, data: res.primary }];
    var up = res.primary.length > 1 && res.primary[res.primary.length - 1][1] >= res.primary[0][1];
    var defCol = B.css(up ? "--up" : "--down");
    var defRgb = B.css(up ? "--up-rgb" : "--down-rgb");
    var useLog = forceLog != null ? forceLog : !!res.logDefault;

    seriesDefs.forEach(function (sd, idx) {
      var scaleId = sd.scale === "left" ? "left" : "right";
      if (scaleId === "left") hasLeft = true;
      var pf = scaleId === "left"
        ? { type: "price", precision: 2, minMove: 0.01 }
        : { type: "custom", formatter: c.fmt, minMove: 0.0001 };
      var s;
      var col = resolveColor(sd.color, defCol);

      if (sd.type === "hist") {
        s = chart.addHistogramSeries({ priceScaleId: scaleId, priceLineVisible: false, lastValueVisible: false, priceFormat: pf });
        s.setData(cleanPts(sd.data));
      } else if (sd.type === "candles") {
        s = chart.addCandlestickSeries({
          priceScaleId: scaleId, priceLineVisible: false, lastValueVisible: false, priceFormat: pf,
          upColor: B.css("--up") || "#3fa847", downColor: B.css("--down") || "#e56363",
          borderUpColor: B.css("--up") || "#3fa847", borderDownColor: B.css("--down") || "#e56363",
          wickUpColor: B.css("--up") || "#3fa847", wickDownColor: B.css("--down") || "#e56363"
        });
        s.setData(cleanPts(sd.data));
      } else if (sd.type === "area") {
        s = chart.addAreaSeries({
          priceScaleId: scaleId, lineWidth: sd.width || 2, lineColor: col,
          topColor: sd.color ? "rgba(" + (B.css("--accent-rgb") || "247,147,26") + ",.065)" : "rgba(" + defRgb + ",.05)",
          bottomColor: sd.color ? "rgba(" + (B.css("--accent-rgb") || "247,147,26") + ",.005)" : "rgba(" + defRgb + ",.005)",
          priceLineVisible: false, lastValueVisible: false, priceFormat: pf
        });
        s.setData(cleanPts(sd.data));
      } else {
        s = chart.addLineSeries({
          priceScaleId: scaleId, lineWidth: sd.width || 2, color: col,
          lineStyle: sd.dash ? sd.dash : 0,
          priceLineVisible: false, lastValueVisible: false, priceFormat: pf
        });
        s.setData(cleanPts(sd.data));
      }
      if (idx === 0 && res.markers && res.markers.length && s.setMarkers) {
        s.setMarkers(res.markers.map(function (m) { return Object.assign({}, m, { color: resolveColor(m.color) }); }));
      }
      created.push({ series: s, def: sd, color: col });
    });

    chart.applyOptions({
      layout: { textColor: B.css("--label-2") },
      grid: { vertLines: { visible: false }, horzLines: { color: B.css("--grid") } },
      crosshair: { vertLine: { color: B.css("--label-3") }, horzLine: { color: B.css("--label-3") } },
      rightPriceScale: { mode: useLog ? 1 : 0, borderVisible: false, scaleMargins: { top: 0.18, bottom: 0.1 } },
      leftPriceScale: { visible: hasLeft, mode: 0, borderVisible: false, scaleMargins: { top: 0.18, bottom: 0.1 } },
      timeScale: { minBarSpacing: 0.05 }
    });
    chart.timeScale().fitContent();
    return created;
  }

  // ── Card UI & Lazy Mounting ──
  function createCardShell(c) {
    var el = document.createElement("section");
    el.className = "card cc"; el.dataset.id = c.id; el.dataset.cat = c.cat;
    var catName = CAT_LABEL[c.cat] || c.cat;
    el.innerHTML =
      '<div class="cc-head"><div><span class="cc-kicker">' + esc(catName) + '</span><h3 aria-level="2">' + esc(c.t) + '</h3><span class="cc-sub">' + esc(c.d) + '</span></div>' +
      '<div class="cc-val"><b>—</b><span>—</span></div>' +
      '<button class="cc-exp" type="button" aria-label="Expand ' + esc(c.t) + '">' +
      '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9"/></svg></button></div>' +
      '<div class="cc-leg" hidden></div>' +
      '<div class="cc-plot" role="img"></div><div class="cc-msg"><span class="spinner"></span>Loading</div>';
    el.querySelector(".cc-exp").addEventListener("click", function () { expand(c.id); });
    el.querySelector(".cc-head h3").addEventListener("click", function () { expand(c.id); });
    return {
      c: c, el: el, plot: el.querySelector(".cc-plot"), leg: el.querySelector(".cc-leg"),
      kicker: el.querySelector(".cc-kicker"),
      val: el.querySelector(".cc-val b"), chg: el.querySelector(".cc-val span"),
      msg: el.querySelector(".cc-msg"),
      chart: null, seriesList: [], res: null, data: [], range: null, t: 0, loading: false, mounted: false
    };
  }

  function renderCardLegend(st, res) {
    if (!st.leg) return;
    if (isCustomKind(res.kind) || !res.series || res.series.length < 2 || res.series.length > 6) {
      st.leg.hidden = true;
      st.leg.innerHTML = "";
      return;
    }
    st.leg.hidden = false;
    st.leg.innerHTML = res.series.map(function (sd) {
      var col = resolveColor(sd.color, B.css("--accent"));
      return '<span><i data-s="background:' + esc(col) + '"></i>' + esc(sd.name || "") + '</span>';
    }).join("");
  }

  function showLatest(st) {
    if (!st.res) return;
    if (st.res.headline) {
      st.val.textContent = st.res.headline.val;
      st.chg.textContent = st.res.headline.sub || "";
      st.chg.className = st.res.headline.cls || "";
    } else if (st.data.length) {
      var last = st.data[st.data.length - 1].value, first = st.data[0].value;
      st.val.textContent = st.c.fmt(last);
      var ch = first && Math.abs(first) > 1e-9 ? (last / first - 1) * 100 : null;
      st.chg.textContent = ch == null || !isFinite(ch) ? "" : F.pct(ch, Math.abs(ch) >= 1000 ? 0 : 1);
      st.chg.className = ch == null ? "" : ch >= 0 ? "pos" : "neg";
    }
    st.plot.setAttribute("aria-label", st.c.t + " chart. Latest " + st.val.textContent + ".");
  }

  function destroyCardChart(st) {
    if (st.chart) { try { st.chart.remove(); } catch (e) {} st.chart = null; st.seriesList = []; }
    st.mounted = false;
  }

  function applyCard(st, res) {
    st.res = res;
    st.data = cleanPts(res.primary);
    st.range = range;
    st.t = Date.now();
    st.msg.style.display = "none";
    showLatest(st);
    renderCardLegend(st, res);

    if (isCustomKind(res.kind)) {
      destroyCardChart(st);
      st.mounted = true;
      renderCustom(st.plot, res, false, st);
      return;
    }

    destroyCardChart(st);
    st.plot.innerHTML = "";
    var chart = LightweightCharts.createChart(st.plot, {
      autoSize: true,
      layout: { background: { type: "solid", color: "transparent" }, fontFamily: '"IBM Plex Mono", ui-monospace, monospace', fontSize: 11 },
      rightPriceScale: { borderVisible: false, minimumWidth: 66, scaleMargins: { top: 0.18, bottom: 0.1 } },
      leftPriceScale: { borderVisible: false, visible: false, minimumWidth: 56, scaleMargins: { top: 0.18, bottom: 0.1 } },
      timeScale: { borderVisible: false, timeVisible: false, minBarSpacing: 0.05 },
      handleScroll: false, handleScale: false,
      localization: { priceFormatter: st.c.fmt },
      crosshair: { mode: 0 }
    });
    st.chart = chart;
    st.mounted = true;
    st.seriesList = addPayloadToChart(chart, st.c, res, null);
    var firstSer = st.seriesList[0] && st.seriesList[0].series;
    chart.subscribeCrosshairMove(function (p) {
      if (!p.time || !p.seriesData || !firstSer || !p.seriesData.get(firstSer)) { showLatest(st); return; }
      var pt = p.seriesData.get(firstSer);
      var val = pt.value != null ? pt.value : pt.close;
      if (!isFinite(val)) { showLatest(st); return; }
      st.val.textContent = st.c.fmt(val);
      st.chg.textContent = new Date(p.time * 1000).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
      st.chg.className = "";
    });
  }

  function fetchChart(c, targetRange, force) {
    var key = c.id + "|" + targetRange, hit = cache[key];
    if (!force && hit && Date.now() - hit.t < STALE) return Promise.resolve(hit.res);
    return Promise.resolve().then(function () { return c.compute(targetRange); }).then(function (res) {
      if (!res || (!isCustomKind(res.kind) && (!res.primary || res.primary.length < 2))) throw new Error("empty");
      cache[key] = { t: Date.now(), res: res };
      lastOk = Date.now();
      stamp();
      return res;
    });
  }

  function loadCard(st, force) {
    if (!st || st.loading) return Promise.resolve();
    var targetRange = range, key = st.c.id + "|" + targetRange, hit = cache[key];
    if (!force && hit && Date.now() - hit.t < STALE) {
      if (!st.mounted || st.range !== targetRange || st.t < hit.t) applyCard(st, hit.res);
      return Promise.resolve();
    }
    st.loading = true;
    if (st.range !== targetRange || !st.mounted) {
      st.msg.style.display = "flex";
      st.msg.innerHTML = '<span class="spinner"></span>Loading';
    }
    return fetchChart(st.c, targetRange, force).then(function (res) {
      st.loading = false;
      if (targetRange === range && st.el.parentNode) applyCard(st, res);
    }).catch(function (err) {
      st.loading = false;
      if (!st.mounted || st.range !== targetRange) {
        st.msg.style.display = "flex";
        st.msg.textContent = err && err.pending ? "Awaiting daily dataset sync." : "Couldn't load right now. Will retry.";
      }
    });
  }

  // Lazy IntersectionObserver so only visible/nearby charts mount canvases & fetch data
  var observer = null;
  var visibleIds = Object.create(null);
  function setupObserver() {
    if (observer) observer.disconnect();
    visibleIds = Object.create(null);
    if (typeof IntersectionObserver !== "function") return;
    observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        var id = entry.target.dataset.id;
        if (entry.isIntersecting) {
          visibleIds[id] = true;
          if (B.view === "charts" && cards[id]) loadCard(cards[id], false);
        } else {
          delete visibleIds[id];
        }
      });
    }, { rootMargin: "320px 0px" });
  }

  // ── Directory Filtering & Broadsheet Plate Rendering ──
  function matchesFilter(c) {
    if (activeCat !== "all" && c.cat !== activeCat) return false;
    if (!searchQuery) return true;
    var hay = (c.t + " " + c.d + " " + c.cat + " " + c.id).toLowerCase();
    return searchQuery.split(/\s+/).every(function (w) { return !w || hay.indexOf(w) >= 0; });
  }

  function renderDirectory() {
    Object.keys(cards).forEach(function (id) { destroyCardChart(cards[id]); });
    root.innerHTML = "";
    setupObserver();

    var list = CHARTS.filter(matchesFilter);
    var isCatView = activeCat !== "all" && !searchQuery;
    if (isCatView) {
      // Promote category lead plate to the top of the broadsheet
      list.sort(function (a, b) { return (b.lead ? 1 : 0) - (a.lead ? 1 : 0); });
    }

    var countEl = $("chCount");
    if (countEl) countEl.textContent = list.length + " / " + CHARTS.length;

    if (!list.length) {
      root.innerHTML = '<div class="ch-empty">No charts match "' + esc(searchQuery) + '". Try another term or switch to All.</div>';
      return;
    }

    var frag = document.createDocumentFragment();
    list.forEach(function (c, idx) {
      var st = cards[c.id] || (cards[c.id] = createCardShell(c));
      st.el.classList.toggle("cc-lead", isCatView && idx === 0 && !!c.lead);
      if (st.kicker) st.kicker.hidden = isCatView;
      st.mounted = false;
      st.msg.style.display = "flex";
      st.msg.innerHTML = '<span class="spinner"></span>Loading';
      frag.appendChild(st.el);
      if (observer) observer.observe(st.el);
    });
    root.appendChild(frag);

    if (B.view === "charts") {
      list.slice(0, 8).forEach(function (c) { loadCard(cards[c.id], false); });
    }
  }

  function refreshVisible(force) {
    if (B.view !== "charts") return;
    var ids = Object.keys(visibleIds);
    if (!ids.length) {
      [].slice.call(root.querySelectorAll(".cc"), 0, 8).forEach(function (el) { ids.push(el.dataset.id); });
    }
    ids.forEach(function (id) { if (cards[id]) loadCard(cards[id], force); });
  }

  function stamp() {
    var e = $("chStamp");
    if (e) e.textContent = lastOk ? "Updated " + new Date(lastOk).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "";
  }

  // ── Category Tabs & Search Controls ──
  var catsEl = $("chCats");
  if (catsEl) {
    var counts = Object.create(null);
    counts.all = CHARTS.length;
    CHARTS.forEach(function (c) { counts[c.cat] = (counts[c.cat] || 0) + 1; });
    catsEl.innerHTML = CATS.map(function (cat) {
      return '<button type="button" data-cat="' + esc(cat.id) + '" aria-pressed="' + (cat.id === activeCat) + '">' +
        esc(cat.label) + '<em>' + (counts[cat.id] || 0) + '</em></button>';
    }).join("");
    catsEl.addEventListener("click", function (e) {
      var b = e.target.closest("button[data-cat]");
      if (!b) return;
      activeCat = b.dataset.cat;
      B.save({ chCat: activeCat });
      [].forEach.call(catsEl.querySelectorAll("button"), function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      renderDirectory();
    });
  }

  var searchEl = $("chSearch");
  if (searchEl) {
    var searchTimer = null;
    searchEl.addEventListener("input", function () {
      var v = searchEl.value.trim().toLowerCase();
      clearTimeout(searchTimer);
      searchTimer = setTimeout(function () {
        if (v !== searchQuery) { searchQuery = v; renderDirectory(); }
      }, 120);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key !== "/" || B.view !== "charts" || document.querySelector(".scrim.on")) return;
      var tag = (e.target || {}).tagName || "";
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag) || (e.target && e.target.isContentEditable)) return;
      e.preventDefault();
      searchEl.focus();
      searchEl.select();
    });
  }

  // ── Range Buttons ──
  var seg = $("chRange");
  if (seg) {
    seg.innerHTML = RANGES.map(function (r) { return '<button type="button" data-r="' + r[0] + '" aria-pressed="' + (r[0] === range) + '">' + r[1] + '</button>'; }).join("");
    seg.addEventListener("click", function (e) {
      var b = e.target.closest("button[data-r]"); if (!b) return;
      range = b.dataset.r; B.save({ chRange: range });
      [].forEach.call(seg.querySelectorAll("button"), function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      B.thumb && B.thumb(seg);
      refreshVisible(false);
    });
  }

  // Keep live price chart ticking
  var lastPush = 0;
  B.on("price", function (p) {
    var st = cards.price;
    if (B.view !== "charts" || !st || !st.mounted || !st.data.length || !st.seriesList.length || Date.now() - lastPush < 2000) return;
    lastPush = Date.now();
    var t = Math.floor(Date.now() / 1000), last = st.data[st.data.length - 1];
    if (t <= last.time) return;
    var s0 = st.seriesList[0].series;
    if (t - last.time < 3600 * 6 && st.data.length > 1) { last = { time: last.time, value: p }; st.data[st.data.length - 1] = last; s0.update(last); }
    else { var pt = { time: t, value: p }; st.data.push(pt); s0.update(pt); }
    showLatest(st);
  });

  B.on("view", function (v) {
    if (v !== "charts") return;
    setTimeout(function () {
      B.thumb && seg && B.thumb(seg);
      refreshVisible(false);
    }, 60);
  });
  setInterval(function () { if (B.view === "charts" && !document.hidden) refreshVisible(false); }, 60e3);
  document.addEventListener("visibilitychange", function () { if (!document.hidden && B.view === "charts") refreshVisible(false); });
  B.on("theme", function () {
    // Thermal colored series recompute on theme switch; standard series re-resolve CSS ink tokens
    Object.keys(cards).forEach(function (k) {
      var st = cards[k];
      if (!st.mounted || !st.res) return;
      if (st.res.kind === "colored") loadCard(st, true);
      else applyCard(st, st.res);
    });
    if (bigId && $("chartBig").classList.contains("on")) renderBig();
  });
  B.on("currency", function () {
    Object.keys(cards).forEach(function (k) {
      var st = cards[k];
      if (st.mounted && st.res) applyCard(st, st.res);
    });
    if (bigId && $("chartBig").classList.contains("on")) renderBig();
  });

  // ── Expanded Chart Sheet ──
  var bigChart = null, bigId = null, bigRes = null, cmpId = "", cmpSeries = null;

  function destroyBig() {
    if (bigChart) { try { bigChart.remove(); } catch (e) {} bigChart = null; cmpSeries = null; }
  }

  function renderBigLegend(c, res, cmpChart) {
    var items = [];
    if (isCustomKind(res.kind)) {
      if (res.kind === "stacked") {
        var pal = hodlPalette();
        HODL_LABELS.forEach(function (lbl, i) { items.push({ name: lbl, color: pal[i] }); });
      } else if (res.kind === "era" && res.custom && res.custom.eras) {
        res.custom.eras.forEach(function (e) { items.push({ name: e.label, color: resolveColor(e.color) }); });
      } else if (res.kind === "spiral") {
        [["Era 1", "var(--ch-blue)"], ["Era 2", "var(--ch-teal)"], ["Era 3", "var(--ch-violet)"], ["Era 4 (Current)", "var(--accent-stroke)"]].forEach(function (x) {
          items.push({ name: x[0], color: resolveColor(x[1]) });
        });
      } else {
        items.push({ name: c.t, color: B.css("--accent-stroke") || "#f7931a" });
      }
    } else {
      var sdefs = res.series && res.series.length ? res.series : [{ name: c.t, color: B.css("--up") }];
      sdefs.forEach(function (s) {
        items.push({ name: s.name || c.t, color: resolveColor(s.color, B.css("--up")) });
      });
      if (cmpChart) items.push({ name: cmpChart.t + " (left axis)", color: B.css("--accent-stroke") || "#f7931a" });
    }
    $("cbLegend").innerHTML = items.map(function (it) {
      return '<span><i data-s="background:' + esc(it.color) + '"></i>' + esc(it.name) + '</span>';
    }).join("");
  }

  function renderBig() {
    if (!bigId || !bigRes) return;
    var c = BY_ID[bigId], plot = $("cbPlot");
    destroyBig();
    plot.innerHTML = "";
    var isCustom = isCustomKind(bigRes.kind);
    var cmpWrap = $("cbCmp").closest(".cb-cmp"), logWrap = $("cbLog").closest(".cb-log");
    if (cmpWrap) cmpWrap.hidden = isCustom;
    if (logWrap) logWrap.hidden = isCustom;

    if (isCustom) {
      renderBigLegend(c, bigRes, null);
      renderCustom(plot, bigRes, true);
      return;
    }

    bigChart = LightweightCharts.createChart(plot, {
      autoSize: true,
      layout: { background: { type: "solid", color: "transparent" }, fontFamily: '"IBM Plex Mono", ui-monospace, monospace', fontSize: 11 },
      rightPriceScale: { borderVisible: false, minimumWidth: 72, scaleMargins: { top: 0.16, bottom: 0.08 } },
      leftPriceScale: { borderVisible: false, visible: false, minimumWidth: 72, scaleMargins: { top: 0.16, bottom: 0.08 } },
      timeScale: { borderVisible: false, minBarSpacing: 0.05 },
      localization: { priceFormatter: c.fmt },
      crosshair: { mode: 0 }
    });
    addPayloadToChart(bigChart, c, bigRes, $("cbLog").checked);

    if (cmpId && BY_ID[cmpId]) {
      var cmpC = BY_ID[cmpId];
      fetchChart(cmpC, range, false).then(function (cres) {
        if (!bigChart || cmpId !== cmpC.id) return;
        cmpSeries = bigChart.addLineSeries({
          lineWidth: 2, priceScaleId: "left",
          color: B.css("--accent-stroke") || "#f7931a",
          priceLineVisible: false,
          priceFormat: { type: "custom", formatter: cmpC.fmt, minMove: 0.0001 }
        });
        cmpSeries.setData(cleanPts(cres.primary));
        bigChart.applyOptions({ leftPriceScale: { visible: true, mode: $("cbLog").checked ? 1 : 0, borderVisible: false, scaleMargins: { top: 0.14, bottom: 0.08 } } });
        bigChart.timeScale().fitContent();
        renderBigLegend(c, bigRes, cmpC);
      }).catch(function () { B.toast("Couldn't load comparison chart."); });
    } else {
      renderBigLegend(c, bigRes, null);
    }
  }

  function syncPinBtn(id) {
    var b = $("cbPin"); if (!b) return;
    var list = B.load().pinCharts || [], on = list.indexOf(id) >= 0;
    b.setAttribute("aria-pressed", String(on));
    b.textContent = on ? "Pinned" : "Pin";
  }

  function expand(id) {
    var c = BY_ID[id]; if (!c) return;
    bigId = id; cmpId = "";
    B.setHash("chart/" + id + "/" + range);
    var rObj = RANGES.filter(function (r) { return r[0] === range; })[0];
    $("cbTitle").textContent = c.t + " · " + (rObj ? rObj[1] : range);
    $("cbCmp").innerHTML = '<option value="">None</option>' + CHARTS.filter(function (x) { return x.id !== id; }).map(function (x) {
      return '<option value="' + esc(x.id) + '">' + esc(x.t) + '</option>';
    }).join("");
    $("cbLog").checked = !!c.log;
    syncPinBtn(id);
    $("cbPlot").innerHTML = '<div class="loading" data-s="padding:40px"><span class="spinner"></span>Loading</div>';
    $("cbLegend").innerHTML = "";
    B.openSheet("chartBig");

    fetchChart(c, range, false).then(function (res) {
      if (bigId !== id) return;
      bigRes = res;
      if (res.logDefault != null) $("cbLog").checked = !!res.logDefault;
      setTimeout(renderBig, 40);
    }).catch(function (err) {
      if (bigId !== id) return;
      $("cbPlot").innerHTML = '<div class="loading" data-s="padding:40px">' + (err && err.pending ? "Awaiting daily dataset sync." : "Couldn't load this chart right now.") + '</div>';
    });
  }

  B.routes.chart = function (id, r) {
    var c = BY_ID[id];
    if (!c) return;
    if (r && r !== range && RANGES.some(function (x) { return x[0] === r; })) {
      range = r; B.save({ chRange: range });
      if (seg) [].forEach.call(seg.querySelectorAll("button"), function (x) { x.setAttribute("aria-pressed", String(x.dataset.r === range)); });
    }
    B.go("charts", true);
    expand(id);
  };

  function download(name, blob) {
    var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }
  if ($("cbPin")) $("cbPin").addEventListener("click", function () {
    if (!bigId) return;
    var list = (B.load().pinCharts || []).slice();
    var idx = list.indexOf(bigId);
    if (idx >= 0) {
      list.splice(idx, 1);
      B.toast("Removed chart from Dashboard");
    } else {
      if (list.length >= 6) { B.toast("You can pin up to 6 charts to Dashboard."); return; }
      list.push(bigId);
      B.toast("Pinned chart to Dashboard");
    }
    B.save({ pinCharts: list });
    syncPinBtn(bigId);
    B.emit("pincharts", list);
  });
  if ($("cbEmbed")) $("cbEmbed").addEventListener("click", function () {
    if (!bigId || !B.openEmbedBuilder) return;
    B.openEmbedBuilder("chart", bigId);
  });
  $("cbCsv").addEventListener("click", function () {
    if (!bigId || !bigRes) return;
    var pts = cleanPts(bigRes.primary);
    var rows = ["date,value"].concat(pts.map(function (p) { return new Date(p.time * 1000).toISOString() + "," + (p.value != null ? p.value : p.close); }));
    download("bitline-" + bigId + "-" + range + ".csv", new Blob([rows.join("\n")], { type: "text/csv" }));
  });
  $("cbPng").addEventListener("click", function () {
    if (!bigId) return;
    if (bigChart) {
      bigChart.takeScreenshot().toBlob(function (b) { if (b) download("bitline-" + bigId + "-" + range + ".png", b); });
    } else {
      var cv = $("cbPlot").querySelector("canvas");
      if (cv) cv.toBlob(function (b) { if (b) download("bitline-" + bigId + "-" + range + ".png", b); });
    }
  });
  $("cbLog").addEventListener("change", renderBig);
  $("cbCmp").addEventListener("change", function () { cmpId = this.value; renderBig(); });
  window.addEventListener("resize", function () {
    if (bigId && bigRes && isCustomKind(bigRes.kind) && $("chartBig").classList.contains("on")) renderBig();
  });

  renderDirectory();
})();
