/* Bitline mempool history: how the fee to get into the next block, and the size of the mempool, moved over time. */
(function () {
  "use strict";
  var B = window.Bitline, $ = B.$, F = B.fmt, esc = B.esc, host = $("v-mempool");
  if (!host || !window.LightweightCharts) return;

  var RANGES = [["2h", "2H"], ["24h", "24H"], ["1w", "1W"]];
  var METRICS = [
    ["fee1", "Fee for the next block", function (v) { return F.rate(v) + " sat/vB"; }],
    ["fee3", "Fee within 3 blocks", function (v) { return F.rate(v) + " sat/vB"; }],
    ["size", "Mempool size", function (v) { return F.bytes(Math.round(v)); }],
    ["count", "Waiting transactions", function (v) { return F.int(Math.round(v)); }],
    ["rate", "Incoming", function (v) { return F.int(Math.round(v)) + " vB/s"; }]
  ];
  var st = B.load(), range = st.hsRange || "24h", metric = st.hsMetric || "fee1";
  if (!RANGES.some(function (r) { return r[0] === range; })) range = "24h";
  if (!METRICS.some(function (m) { return m[0] === metric; })) metric = "fee1";

  var card = document.createElement("section");
  card.className = "card hist-card"; card.id = "histCard";
  card.innerHTML = '<div class="card-head"><h2>Fee and mempool history</h2><span class="muted" id="hsNote"></span>' +
    '<div class="seg" id="hsRange" role="group" aria-label="History range">' + RANGES.map(function (r) { return '<button type="button" data-r="' + r[0] + '" aria-pressed="' + (r[0] === range) + '">' + r[1] + '</button>'; }).join("") + '</div></div>' +
    '<div class="chips" id="hsMetric" role="group" aria-label="What to chart">' + METRICS.map(function (m) { return '<button class="chip" type="button" data-m="' + m[0] + '" aria-pressed="' + (m[0] === metric) + '">' + esc(m[1]) + '</button>'; }).join("") + '</div>' +
    '<div class="hs-read" id="hsRead" aria-live="off"></div><div class="hs-chart" id="hsChart"><div class="loading" id="hsMsg"><span class="spinner"></span>Loading</div></div>';
  var stack = host.querySelector(".stack"), mining = $("mining");
  stack.insertBefore(card, mining && mining.nextSibling);

  var chart = LightweightCharts.createChart($("hsChart"), {
    autoSize: true, layout: { background: { type: "solid", color: "transparent" }, fontFamily: '"IBM Plex Mono", ui-monospace, monospace', fontSize: 11 },
    rightPriceScale: { borderVisible: false, minimumWidth: 80, scaleMargins: { top: 0.14, bottom: 0.14 } },
    timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 3, fixLeftEdge: true },
    grid: { vertLines: { visible: false } }, crosshair: { mode: 0 }
  });
  var series = chart.addAreaSeries({ lineWidth: 2, priceLineVisible: true, lastValueVisible: true });
  function theme() {
    var sig = B.css("--accent-stroke") || B.css("--accent") || "#f7931a";
    var ink = B.css("--ch-price") || B.css("--meter-ink") || "#e6e3db";
    var dark = B.isDark();
    var wash = dark ? "rgba(230, 227, 219, .06)" : "rgba(28, 27, 25, .055)";
    chart.applyOptions({ layout: { textColor: B.css("--label-2") }, grid: { horzLines: { color: B.css("--grid") } } });
    series.applyOptions({ lineColor: ink, topColor: wash, bottomColor: "rgba(0, 0, 0, 0)", priceLineColor: sig, priceLineStyle: 2 });
  }
  theme();
  B.on("theme", theme);

  var cache = {}, rows = [];
  var feeFor = B.feeFor;
  function value(r, m) {
    if (m === "fee1") return feeFor(r.vsizes, 1);
    if (m === "fee3") return feeFor(r.vsizes, 3);
    if (m === "size") return r.mempool_byte_weight ? r.mempool_byte_weight / 4 : r.vsizes.reduce(function (a, b) { return a + b; }, 0);
    if (m === "count") return r.count;
    return r.vbytes_per_second;
  }
  function fmtOf() { return METRICS.filter(function (m) { return m[0] === metric; })[0][2]; }
  function draw() {
    if (!rows.length) return;
    var data = [], last = 0;
    rows.forEach(function (r) { var v = value(r, metric); if (r.added > last && isFinite(v)) { data.push({ time: r.added, value: v }); last = r.added; } });
    series.setData(data);
    series.applyOptions({ priceFormat: { type: "custom", formatter: fmtOf(), minMove: 0.01 } });
    chart.timeScale().fitContent();
    var l = data[data.length - 1];
    $("hsRead").innerHTML = l ? '<b>' + esc(fmtOf()(l.value)) + '</b> now' + (data.length > 1 ? ' · low ' + esc(fmtOf()(Math.min.apply(null, data.map(function (d) { return d.value; })))) + ' · high ' + esc(fmtOf()(Math.max.apply(null, data.map(function (d) { return d.value; })))) : "") : "";
    // Is now a good time? Compare the latest fee with the rest of the chosen range.
    if (l && data.length > 8 && (metric === "fee1" || metric === "fee3")) {
      var cheaper = data.filter(function (d) { return d.value > l.value; }).length, pct = Math.round(cheaper / data.length * 100), span = { "2h": "2 hours", "24h": "24 hours", "1w": "week" }[range];
      var tip = pct >= 75 ? "Cheap right now: fees were higher " + pct + "% of the last " + span + "." : pct <= 25 ? "Expensive right now: fees were lower " + (100 - pct) + "% of the last " + span + ". If it can wait, waiting may save money." : "About typical for the last " + span + ".";
      $("hsRead").innerHTML += '<br><span class="muted">' + esc(tip) + '</span>';
    }
    $("hsMsg").style.display = "none";
  }
  function load(force) {
    var hit = cache[range];
    if (!force && hit && Date.now() - hit.t < 60000) { rows = hit.v; draw(); return; }
    B.getJSON(B.chainApi() + "/v1/statistics/" + range).then(function (j) {
      if (!Array.isArray(j) || !j.length) throw new Error("empty");
      var v = j.filter(function (r) { return r && r.vsizes && r.added; }).sort(function (a, b) { return a.added - b.added; });
      cache[range] = { t: Date.now(), v: v }; rows = v; draw(); $("hsNote").textContent = "";
    }).catch(function () { if (!rows.length) { $("hsMsg").style.display = "flex"; $("hsMsg").textContent = "Couldn't load this right now. It will retry."; } });
  }
  B.on("node", function () { cache = {}; if (B.view === "mempool") load(true); });
  $("hsRange").addEventListener("click", function (e) {
    var b = e.target.closest("[data-r]"); if (!b) return;
    range = b.dataset.r; rows = []; B.save({ hsRange: range });
    [].forEach.call($("hsRange").children, function (x) { x.setAttribute("aria-pressed", String(x === b)); });
    $("hsMsg").style.display = "flex"; $("hsMsg").innerHTML = '<span class="spinner"></span>Loading'; load(true);
  });
  $("hsMetric").addEventListener("click", function (e) {
    var b = e.target.closest("[data-m]"); if (!b) return;
    metric = b.dataset.m; B.save({ hsMetric: metric });
    [].forEach.call($("hsMetric").children, function (x) { x.setAttribute("aria-pressed", String(x === b)); });
    draw();
  });
  B.on("view", function (v) { if (v === "mempool") { load(false); setTimeout(function () { B.thumb($("hsRange")); }, 30); } });
  setInterval(function () { if (B.view === "mempool" && !document.hidden) load(false); }, 60000);
})();
