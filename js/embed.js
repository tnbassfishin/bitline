/* Bitline embeddable widgets (#/embed/price, #/embed/mempool, #/embed/halving, #/embed/chart/<id>) and iframe builder. */
(function () {
  "use strict";
  var B = window.Bitline, C = B.chain, $ = B.$, F = B.fmt, esc = B.esc;
  var activeEmbed = null, emChart = null;

  function ensureHost() {
    var el = $("embedRoot");
    if (!el) {
      el = document.createElement("div");
      el.id = "embedRoot";
      el.className = "embed-root";
      el.hidden = true;
      document.body.appendChild(el);
    }
    return el;
  }

  function fullAppUrl(hash) {
    var base = location.pathname.replace(/embed\.html$/i, "");
    return location.origin + base + (hash || "");
  }
  function embedPageUrl(hash) {
    var dir = location.pathname.replace(/\/[^/]*$/, "/");
    return location.origin + dir + "embed.html" + (hash || "");
  }

  function renderPrice(host) {
    var p = B.spot ? B.spot() : B.price;
    var chg = B.change;
    var tip = B.tip;
    var fee = C.fees && C.fees.fastestFee;
    var spd = p > 0 ? Math.round(1e8 / (p * B.cur.rate)) : null;
    host.innerHTML = '<div class="em-card">' +
      '<div class="em-top"><span class="em-brand">BITLINE · BITCOIN LIVE</span><a class="em-link" href="' + esc(fullAppUrl("#/overview")) + '" target="_blank" rel="noopener noreferrer">Open dashboard →</a></div>' +
      '<div class="em-price num">' + (p ? F.usd0(p) : "—") + '</div>' +
      '<div class="em-sub"><span class="' + (chg > 0 ? "pos" : chg < 0 ? "neg" : "muted") + '">' + (chg != null ? F.pct(chg, 2) : "—") + '</span><span class="muted">24h</span>' +
      (spd ? '<span class="muted">· ' + F.int(spd) + ' sats/' + esc(B.cur.code) + '</span>' : '') + '</div>' +
      '<div class="em-grid">' +
      '<div><span>Block height</span><b>' + (tip ? F.int(tip.height) : "—") + '</b></div>' +
      '<div><span>Next-block fee</span><b>' + (fee != null ? F.rate(fee) + ' sat/vB' : "—") + '</b></div>' +
      '<div><span>Mined by</span><b>' + esc(tip && tip.extras && tip.extras.pool && tip.extras.pool.name || "—") + '</b></div>' +
      '</div></div>';
  }

  function renderMempool(host) {
    var f = C.fees, m = C.mempool, mb = (C.mblocks || [])[0];
    host.innerHTML = '<div class="em-card">' +
      '<div class="em-top"><span class="em-brand">BITLINE · MEMPOOL &amp; FEES</span><a class="em-link" href="' + esc(fullAppUrl("#/mempool")) + '" target="_blank" rel="noopener noreferrer">Open mempool →</a></div>' +
      '<div class="em-fees">' +
      '<div><span>No rush</span><b>' + (f ? F.rate(f.economyFee) : "—") + '<small> sat/vB</small></b></div>' +
      '<div><span>1 hour</span><b>' + (f ? F.rate(f.hourFee) : "—") + '<small> sat/vB</small></b></div>' +
      '<div><span>30 min</span><b>' + (f ? F.rate(f.halfHourFee) : "—") + '<small> sat/vB</small></b></div>' +
      '<div class="em-hi"><span>Next block</span><b>' + (f ? F.rate(f.fastestFee) : "—") + '<small> sat/vB</small></b></div>' +
      '</div>' +
      '<div class="em-grid">' +
      '<div><span>Waiting txs</span><b>' + (m ? F.int(m.count) : "—") + '</b></div>' +
      '<div><span>Mempool size</span><b>' + (m ? F.vb(m.vsize) : "—") + '</b></div>' +
      '<div><span>Next block fill</span><b>' + (mb ? Math.min(100, (mb.blockVSize || 0) / 1e4).toFixed(0) + '%' : "—") + '</b></div>' +
      '</div></div>';
  }

  function renderHalving(host) {
    var tip = B.tip;
    var h = tip ? tip.height : null;
    var era = h != null ? Math.floor(h / 210000) : null;
    var nextH = era != null ? (era + 1) * 210000 : null;
    var left = nextH != null ? nextH - h : null;
    var pct = h != null ? ((h % 210000) / 210000 * 100) : 0;
    var sub = h != null ? B.subsidy(h) / 1e8 : null;
    var est = left != null ? new Date(Date.now() + left * 600000).toLocaleDateString([], { month: "short", year: "numeric" }) : "—";
    host.innerHTML = '<div class="em-card">' +
      '<div class="em-top"><span class="em-brand">BITLINE · HALVING CHRONOMETER</span><a class="em-link" href="' + esc(fullAppUrl("#/timechain")) + '" target="_blank" rel="noopener noreferrer">Open timechain →</a></div>' +
      '<div class="em-price num">' + (left != null ? F.int(left) : "—") + ' <small class="muted">blocks left</small></div>' +
      '<div class="em-sub"><span class="muted">Estimated ' + esc(est) + ' · Block ' + (nextH != null ? F.int(nextH) : "—") + '</span></div>' +
      '<div class="meter"><i data-s="width:' + pct.toFixed(1) + '%"></i></div>' +
      '<div class="em-grid">' +
      '<div><span>Current subsidy</span><b>' + (sub != null ? sub + ' BTC' : "—") + '</b></div>' +
      '<div><span>Era progress</span><b>' + pct.toFixed(1) + '%</b></div>' +
      '<div><span>Current block</span><b>' + (h != null ? F.int(h) : "—") + '</b></div>' +
      '</div></div>';
  }

  function renderChartEmbed(host, chartId) {
    var cat = B.chartCatalog || [];
    var c = cat.filter(function (x) { return x.id === chartId; })[0];
    if (!c) {
      host.innerHTML = '<div class="em-card"><div class="em-top"><span class="em-brand">BITLINE</span></div><div class="muted">Unknown chart: ' + esc(chartId) + '</div></div>';
      return;
    }
    if (emChart) { try { emChart.remove(); } catch (e) {} emChart = null; }
    host.innerHTML = '<div class="em-card em-card-chart">' +
      '<div class="em-top"><span class="em-brand">BITLINE · ' + esc(c.t.toUpperCase()) + '</span><a class="em-link" href="' + esc(fullAppUrl("#/chart/" + encodeURIComponent(c.id) + "/all")) + '" target="_blank" rel="noopener noreferrer">Explore →</a></div>' +
      '<div class="em-ch-head"><b id="emChVal">—</b><span class="muted">' + esc(c.d || "") + '</span></div>' +
      '<div class="em-plot" id="emPlot"><div class="loading" data-s="padding:24px"><span class="spinner"></span>Loading</div></div></div>';
    c.compute("all").then(function (res) {
      var pts = (res && res.primary || []).map(function (p) {
        return Array.isArray(p) ? { time: p[0], value: p[1] } : (p && p.close != null ? { time: p.time, value: p.close } : p);
      }).filter(function (p) { return p && isFinite(p.time) && isFinite(p.value); });
      if (!pts.length) throw 0;
      var last = pts[pts.length - 1];
      if ($("emChVal")) $("emChVal").textContent = c.fmt ? c.fmt(last.value) : F.fixed(last.value, 2);
      var box = $("emPlot");
      if (!box || !window.LightweightCharts) return;
      box.innerHTML = "";
      emChart = LightweightCharts.createChart(box, {
        autoSize: true,
        layout: { background: { type: "solid", color: "transparent" }, textColor: B.css("--label-2") || "#a39e95", fontFamily: '"IBM Plex Mono", ui-monospace, monospace', fontSize: 10 },
        rightPriceScale: { borderVisible: false, mode: c.log ? 1 : 0 },
        timeScale: { borderVisible: false },
        grid: { vertLines: { visible: false }, horzLines: { color: B.css("--grid") || "#242320" } }
      });
      var acc = B.css("--accent-stroke") || "#f7931a";
      var rgb = B.css("--accent-rgb") || "247, 147, 26";
      var s = emChart.addAreaSeries({ lineColor: acc, topColor: "rgba(" + rgb + ", .14)", bottomColor: "rgba(" + rgb + ", .01)", lineWidth: 2, priceLineVisible: false });
      s.setData(pts);
      emChart.timeScale().fitContent();
    }).catch(function () {
      if ($("emPlot")) $("emPlot").innerHTML = '<div class="loading" data-s="padding:20px">Couldn\'t load chart right now.</div>';
    });
  }

  function paintActive() {
    if (!activeEmbed) return;
    var host = ensureHost();
    if (activeEmbed.kind === "price") renderPrice(host);
    else if (activeEmbed.kind === "mempool") renderMempool(host);
    else if (activeEmbed.kind === "halving") renderHalving(host);
  }

  B.routes.embed = function (kind, arg) {
    kind = String(kind || "price").toLowerCase();
    if (["price", "mempool", "halving", "chart"].indexOf(kind) < 0) kind = "price";
    activeEmbed = { kind: kind, arg: arg || "" };
    document.documentElement.classList.add("embed-mode");
    var host = ensureHost();
    host.hidden = false;
    if (kind === "chart") renderChartEmbed(host, arg || "hash");
    else paintActive();
  };

  B.on("price", paintActive);
  B.on("chain", paintActive);
  B.on("currency", paintActive);

  // Embed code generator sheet
  B.openEmbedBuilder = function (defaultKind, defaultChart) {
    var kind = defaultKind || "price";
    var chartId = defaultChart || "power-law";
    var cat = B.chartList || [];
    $("detailTitle").textContent = "Embeddable widget";
    if ($("dPrev")) $("dPrev").hidden = true;
    if ($("dNext")) $("dNext").hidden = true;
    $("detailBody").innerHTML = '<p class="muted" data-s="margin:0 0 10px">Drop a live, ad-free Bitline widget into any blog, newsletter, or Notion page.</p>' +
      '<div class="em-form">' +
      '<label class="fld"><span>Widget</span><select id="emKind"><option value="price">Live Bitcoin price</option><option value="mempool">Mempool &amp; fees</option><option value="halving">Halving countdown</option><option value="chart">Any Bitcoin chart</option></select></label>' +
      '<label class="fld" id="emChartRow"><span>Chart</span><select id="emChart">' + cat.map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.title) + '</option>'; }).join("") + '</select></label>' +
      '</div>' +
      '<div class="txio-h">Embed HTML</div>' +
      '<textarea id="emCode" class="bc-hex" rows="3" readonly></textarea>' +
      '<div class="sheet-actions" data-s="margin-top:10px"><a class="btn" id="emPrev" href="#" target="_blank" rel="noopener noreferrer">Preview widget<svg><use href="#i-out"/></svg></a><span class="tb-space"></span><button class="btn primary" id="emCopy" type="button">Copy iframe code</button></div>';

    var KINDS = { price: "price", mempool: "mempool", halving: "halving", chart: "chart" };
    var kSel = $("emKind"), cSel = $("emChart"), cRow = $("emChartRow"), codeEl = $("emCode"), prevEl = $("emPrev");
    kSel.value = Object.prototype.hasOwnProperty.call(KINDS, kind) ? KINDS[kind] : "price";
    for (var oi = 0; oi < cSel.options.length; oi++) {
      if (cSel.options[oi].value === chartId) { cSel.value = chartId; break; }
    }
    function sync() {
      var k = Object.prototype.hasOwnProperty.call(KINDS, kSel.value) ? KINDS[kSel.value] : "price";
      cRow.hidden = k !== "chart";
      var chosenChart = null;
      if (k === "chart") {
        for (var ci = 0; ci < cat.length; ci++) {
          if (cat[ci].id === cSel.value) { chosenChart = cat[ci].id; break; }
        }
      }
      var hash = k === "chart" ? "#/embed/chart/" + encodeURIComponent(chosenChart || "power-law") : "#/embed/" + k;
      var url = embedPageUrl(hash);
      var h = k === "chart" ? 320 : 210;
      codeEl.value = '<iframe src="' + esc(url) + '" width="100%" height="' + h + '" frameborder="0" loading="lazy" title="Bitline Bitcoin widget"></iframe>';
      prevEl.setAttribute("href", "embed.html" + hash);
    }
    kSel.addEventListener("change", sync);
    cSel.addEventListener("change", sync);
    $("emCopy").addEventListener("click", function () { B.copy(codeEl.value); });
    sync();
    B.openSheet("detail");
  };

  // Standalone boot for isolated embed.html (no full app shell, portfolio, or push UI loaded).
  if (document.body && document.body.classList.contains("embed-standalone")) {
    function safeDec(s) { try { return decodeURIComponent(s); } catch (e) { return ""; } }
    function routeStandalone() {
      var parts = (location.hash || "").replace(/^#\/?/, "").split("/").map(safeDec);
      var kind = parts[0] === "embed" ? (parts[1] || "price") : (parts[0] || "price");
      var arg = parts[0] === "embed" ? parts[2] : parts[1];
      B.routes.embed(kind, arg);
    }
    function pollStandalonePrice() {
      B.getJSON("https://api.kraken.com/0/public/Ticker?pair=XBTUSD").then(function (j) {
        var tk = j && j.result && j.result[Object.keys(j.result)[0]];
        if (!tk || !tk.c) return;
        var p = +tk.c[0], o = +tk.o;
        if (isFinite(p) && p > 0) {
          B.price = p;
          if (isFinite(o) && o > 0) B.change = ((p - o) / o) * 100;
          B.emit("price", p);
        }
      }).catch(function () {});
    }
    window.addEventListener("hashchange", routeStandalone);
    window.addEventListener("popstate", routeStandalone);
    routeStandalone();
    pollStandalonePrice();
    setInterval(pollStandalonePrice, 15000);
  }
})();
