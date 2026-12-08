/* Bitline charts: every Bitcoin chart in one place, with a shared time range, kept fresh while open. */
(function () {
  "use strict";
  var B = window.Bitline, $ = B.$, F = B.fmt, esc = B.esc;
  var root = $("chartGrid");
  if (!root || !window.LightweightCharts) { if (root) root.innerHTML = '<div class="loading" data-s="padding:20px">The charts couldn\'t load. Reload to try again.</div>'; return; }

  var RANGES = [["7days", "1W", "1w"], ["30days", "1M", "1m"], ["90days", "3M", "3m"], ["180days", "6M", "6m"], ["1year", "1Y", "1y"], ["2years", "2Y", "2y"], ["5years", "5Y", "3y"], ["10years", "10Y", "3y"], ["all", "All", "3y"]];
  var range = B.load().chRange || "1year";
  if (!RANGES.some(function (r) { return r[0] === range; })) range = "1year";
  var STALE = 5 * 60e3;

  function compact(n, pre, suf) {
    var a = Math.abs(n), u = [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]], s = "";
    for (var i = 0; i < u.length; i++) if (a >= u[i][0]) { return pre + (n / u[i][0]).toFixed(a / u[i][0] >= 100 ? 0 : 2) + u[i][1] + suf; }
    return pre + (a >= 100 ? n.toFixed(0) : n.toFixed(2)) + suf;
  }
  var usd = function (v) { return compact(v * B.cur.rate, F.sym(), ""); };
  var num = function (v) { return compact(v, "", ""); };
  var price = function (v) { return F.sym() + F.int(Math.round(v * B.cur.rate)); };
  var bc = function (name, mul) { return { src: "bc", name: name, mul: mul || 1 }; };

  var CHARTS = [
    { id: "price", t: "Price", d: "Price of one bitcoin", fmt: price, live: true, s: bc("market-price") },
    { id: "mcap", t: "Market cap", d: "All bitcoin at the current price", fmt: usd, s: bc("market-cap") },
    { id: "vol", t: "Exchange volume", d: "Traded per day", fmt: usd, s: bc("trade-volume") },
    { id: "hash", t: "Hashrate", d: "Computing power securing the network", fmt: function (v) { var u = ["H/s", "kH/s", "MH/s", "GH/s", "TH/s", "PH/s", "EH/s", "ZH/s"], i = 0; while (v >= 1000 && i < u.length - 1) { v /= 1000; i++; } return v.toFixed(v >= 100 ? 0 : v >= 10 ? 1 : 2) + " " + u[i]; }, s: bc("hash-rate", 1e12) },
    { id: "diff", t: "Difficulty", d: "How hard it is to find a block", fmt: num, s: bc("difficulty") },
    { id: "rev", t: "Miner revenue", d: "Rewards and fees per day", fmt: usd, s: bc("miners-revenue") },
    { id: "fees", t: "Transaction fees", d: "Total fees paid per day", fmt: usd, s: bc("transaction-fees-usd") },
    { id: "cpt", t: "Cost per transaction", d: "Miner revenue divided by transactions", fmt: function (v) { return F.sym() + (v * B.cur.rate).toFixed(2); }, s: bc("cost-per-transaction") },
    { id: "ntx", t: "Transactions", d: "Confirmed per day", fmt: num, s: bc("n-transactions") },
    { id: "txv", t: "Transaction volume", d: "Value moved per day", fmt: usd, s: bc("estimated-transaction-volume-usd") },
    { id: "size", t: "Average block size", d: "Megabytes", fmt: function (v) { return v.toFixed(2) + " MB"; }, s: bc("avg-block-size") },
    { id: "mps", t: "Mempool size", d: "Bytes waiting to confirm", fmt: function (v) { return F.bytes(Math.round(v)); }, s: bc("mempool-size") },
    { id: "addr", t: "Active addresses", d: "Unique addresses used per day", fmt: num, s: bc("n-unique-addresses") },
    { id: "utxo", t: "UTXO set", d: "Unspent coins that exist", fmt: num, s: bc("utxo-count") },
    { id: "supply", t: "Circulating supply", d: "Bitcoin mined so far", fmt: function (v) { return F.fixed(v / 1e6, 3) + "M BTC"; }, s: bc("total-bitcoins", 1e-8) },
    { id: "mvrv", t: "MVRV ratio", d: "Market cap divided by realized cap", fmt: function (v) { return v.toFixed(2); }, s: { src: "cm", kind: "mvrv" } },
    { id: "rprice", t: "Realized price", d: "Average price at which every coin last moved", fmt: price, s: { src: "cm", kind: "rprice" } },
    { id: "rcap", t: "Realized cap", d: "Every coin valued at the price it last moved", fmt: usd, s: { src: "cm", kind: "rcap" } },
    { id: "puell", t: "Puell multiple", d: "Daily miner issuance against its one-year average", fmt: function (v) { return v.toFixed(2); }, s: { src: "cm", kind: "puell" } },
    { id: "ln", t: "Lightning capacity", d: "Bitcoin locked in Lightning channels", fmt: function (v) { return F.int(Math.round(v)) + " BTC"; }, s: { src: "ln", key: "total_capacity", mul: 1e-8 } },
    { id: "lnn", t: "Lightning nodes", d: "Public nodes on the network", fmt: num, s: { src: "ln", key: "nodes", mul: 1 } }
  ];

  B.chartList = CHARTS.map(function (c) { return { id: c.id, title: c.t }; });
  var cache = {}, cards = {}, queue = [], busy = 0, lastOk = 0;

  // CoinMetrics community data: free, no key. Realized price is realized cap per coin; Puell needs a year of lead-in.
  // CapRealUSD isn't in the free tier, so realized values come from price and MVRV (MVRV = price / realized price)
  var CM = { mvrv: ["CapMVRVCur"], rprice: ["PriceUSD", "CapMVRVCur"], rcap: ["PriceUSD", "SplyCur", "CapMVRVCur"], puell: ["IssTotUSD"] };
  var RDAYS = { "7days": 7, "30days": 30, "90days": 90, "180days": 180, "1year": 365, "2years": 730, "5years": 1825, "10years": 3650, all: 0 };
  function fetchCm(kind) {
    var days = RDAYS[range], lead = kind === "puell" ? 365 : 0, since = days ? Date.now() / 1000 - (days + lead) * 86400 : Date.UTC(2010, 6, 18) / 1000;
    var url = "https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=" + CM[kind].join(",") + "&frequency=1d&page_size=10000&start_time=" + new Date(since * 1000).toISOString().slice(0, 10);
    return B.getJSON(url).then(function (j) {
      var rows = (j.data || []).map(function (d) {
        var t = Date.parse(d.time) / 1000, m = +d.CapMVRVCur, v;
        if (kind === "rprice") v = m > 0 ? +d.PriceUSD / m : NaN;
        else if (kind === "rcap") v = m > 0 ? +d.PriceUSD * +d.SplyCur / m : NaN;
        else v = +d[CM[kind][0]];
        return [t, v];
      }).filter(function (p) { return isFinite(p[1]); });
      if (kind === "puell") {
        var out = [], sum = 0;
        rows.forEach(function (p, i) { sum += p[1]; if (i >= 365) sum -= rows[i - 365][1]; if (i >= 364) out.push([p[0], p[1] / (sum / 365)]); });
        rows = out;
      }
      var from = days ? Date.now() / 1000 - days * 86400 : 0;
      rows = rows.filter(function (p) { return p[0] >= from; });
      if (rows.length < 2) throw new Error("empty");
      return rows;
    });
  }
  var lnMemo = {};
  function fetchLn(iv) {
    var hit = lnMemo[iv];
    if (hit && Date.now() - hit.t < 5 * 60e3) return hit.p;
    var p = B.getJSON("https://mempool.space/api/v1/lightning/statistics/" + iv).then(function (j) {
      if (!Array.isArray(j) || j.length < 2) throw new Error("empty");
      return j;
    });
    lnMemo[iv] = { t: Date.now(), p: p };
    p.catch(function () { delete lnMemo[iv]; });
    return p;
  }
  function fetchSeries(c) {
    var r = RANGES.filter(function (x) { return x[0] === range; })[0];
    if (c.s.src === "ln") { // share one fetch across capacity & nodes, and anchor window to the newest available snapshot
      var DAYS = { "7days": 7, "30days": 30, "90days": 90, "180days": 180, "1year": 365, "2years": 730, "5years": 1825, "10years": 3650 }[range];
      var order = DAYS && DAYS <= 365 ? ["1y", "2y", "3y", "all"] : DAYS && DAYS <= 730 ? ["2y", "3y", "all"] : ["all", "3y", "2y"];
      return order.reduce(function (p, iv) {
        return p.then(function (got) {
          if (got && got.length > 1) return got;
          return fetchLn(iv).catch(function () { return got; });
        });
      }, Promise.resolve(null)).then(function (j) {
        var rows = (j || []).filter(function (p) { return p && +p.added > 0; }).sort(function (a, b) { return +a.added - +b.added; });
        if (rows.length < 2) return [];
        if (DAYS) {
          var anchor = Math.min(Date.now() / 1000, +rows[rows.length - 1].added);
          var trimmed = rows.filter(function (q) { return +q.added >= anchor - DAYS * 86400; });
          rows = trimmed.length >= 2 ? trimmed : rows.slice(-Math.min(rows.length, 7));
        }
        return rows.map(function (p) {
          var v = c.s.key === "nodes" ? (p.node_count != null ? +p.node_count : (+p.tor_nodes || 0) + (+p.clearnet_nodes || 0) + (+p.unannounced_nodes || 0) + (+p.clearnet_tor_nodes || 0)) : +p[c.s.key];
          return [+p.added, v * c.s.mul];
        });
      });
    }
    if (c.s.src === "cm") return fetchCm(c.s.kind);
    var url = "https://api.blockchain.info/charts/" + c.s.name + "?timespan=" + r[0] + "&sampled=true&format=json&cors=true";
    return B.getJSON(url).then(function (j) {
      var v = (j.values || []).map(function (p) { return [p.x, p.y * c.s.mul]; });
      if (v.length < 2) throw new Error("empty");
      return v;
    }).catch(function (e) {
      if (!ALT[c.id]) throw e;
      var iv = { "7days": "1m", "30days": "1m", "90days": "3m", "180days": "6m", "1year": "1y", "2years": "2y", "5years": "3y", "10years": "3y", all: "3y" }[range];
      return ALT[c.id](iv);
    });
  }

  // When blockchain.info is down or limited, rebuild what we can from mempool.space
  var memo = {};
  function ms(path, iv) {
    var k = path + iv, hit = memo[k];
    if (hit && Date.now() - hit.t < 60e3) return hit.p;
    var p = B.getJSON("https://mempool.space/api/v1/mining/" + path + "/" + iv);
    memo[k] = { t: Date.now(), p: p };
    p.catch(function () { delete memo[k]; });
    return p;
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
  function clean(pts) {
    var out = [], last = -1;
    pts.sort(function (a, b) { return a[0] - b[0]; }).forEach(function (p) {
      if (isFinite(p[1]) && p[0] > last) { out.push({ time: p[0], value: p[1] }); last = p[0]; }
    });
    return out;
  }

  function build(c) {
    var el = document.createElement("section");
    el.className = "card cc"; el.dataset.id = c.id;
    el.innerHTML = '<div class="cc-head"><div><h3 aria-level="2">' + esc(c.t) + '</h3><span class="cc-sub">' + esc(c.d) + '</span></div>' +
      '<div class="cc-val"><b>—</b><span>—</span></div></div><div class="cc-plot"></div><div class="cc-msg"><span class="spinner"></span>Loading</div>';
    root.appendChild(el);
    el.querySelector(".cc-head").insertAdjacentHTML("beforeend", '<button class="cc-exp" type="button" aria-label="Expand ' + esc(c.t) + '"><svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9"/></svg></button>');
    el.querySelector(".cc-exp").addEventListener("click", function () { expand(c.id); });
    var plot = el.querySelector(".cc-plot");
    var chart = LightweightCharts.createChart(plot, {
      autoSize: true,
      layout: { background: { type: "solid", color: "transparent" }, fontFamily: '"IBM Plex Mono", ui-monospace, monospace', fontSize: 11 },
      rightPriceScale: { borderVisible: false, minimumWidth: 64 },
      timeScale: { borderVisible: false, timeVisible: false },
      handleScroll: false, handleScale: false,
      localization: { priceFormatter: c.fmt },
      crosshair: { mode: 0 }
    });
    var series = chart.addAreaSeries({ lineWidth: 2, priceLineVisible: false, lastValueVisible: false, priceFormat: { type: "custom", formatter: c.fmt, minMove: 0.0001 } });
    var st = { c: c, el: el, chart: chart, series: series, val: el.querySelector(".cc-val b"), chg: el.querySelector(".cc-val span"), msg: el.querySelector(".cc-msg"), data: [], t: 0, range: null };
    chart.subscribeCrosshairMove(function (p) {
      if (!p.time || !p.seriesData || !p.seriesData.get(series)) { showLatest(st); return; }
      st.val.textContent = c.fmt(p.seriesData.get(series).value);
      st.chg.textContent = new Date(p.time * 1000).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
      st.chg.className = "";
    });
    st.plot = plot; plot.setAttribute("role", "img");
    cards[c.id] = st;
    return st;
  }
  function showLatest(st) {
    var d = st.data; if (!d.length) return;
    var last = d[d.length - 1].value, first = d[0].value;
    st.val.textContent = st.c.fmt(last);
    var ch = first ? (last / first - 1) * 100 : null;
    st.chg.textContent = ch == null ? "" : F.pct(ch, Math.abs(ch) >= 1000 ? 0 : 1);
    st.chg.className = ch == null ? "" : ch >= 0 ? "pos" : "neg";
    if (st.plot) st.plot.setAttribute("aria-label", st.c.t + " chart. Latest " + st.val.textContent + (ch == null ? "" : ", " + st.chg.textContent + " over the selected range") + ".");
  }
  function paint(st) {
    var up = st.data.length > 1 && st.data[st.data.length - 1].value >= st.data[0].value;
    var rgb = B.css(up ? "--up-rgb" : "--down-rgb"), col = B.css(up ? "--up" : "--down");
    st.series.applyOptions({ lineColor: col, topColor: "rgba(" + rgb + ",.045)", bottomColor: "rgba(" + rgb + ",.045)" });
    st.chart.applyOptions({
      layout: { textColor: B.css("--label-2") },
      grid: { vertLines: { visible: false }, horzLines: { color: B.css("--grid") },},
      crosshair: { vertLine: { color: B.css("--label-3") }, horzLine: { color: B.css("--label-3") } }
    });
  }
  function apply(st, pts) {
    st.data = clean(pts);
    st.series.setData(st.data);
    st.chart.timeScale().fitContent();
    paint(st); showLatest(st);
    st.msg.style.display = "none"; st.t = Date.now(); st.range = range;
  }

  function load(c, force) {
    var st = cards[c.id] || build(c), key = c.id + "|" + range, hit = cache[key];
    if (!force && hit && Date.now() - hit.t < STALE) { if (st.range !== range || st.t < hit.t) apply(st, hit.v); return Promise.resolve(); }
    if (st.range !== range) { st.msg.style.display = "flex"; st.msg.innerHTML = '<span class="spinner"></span>Loading'; }
    return fetchSeries(c).then(function (v) {
      if (v.length < 2) throw new Error("empty");
      cache[key] = { t: Date.now(), v: v };
      if (key === c.id + "|" + range) { apply(st, v); lastOk = Date.now(); stamp(); }
    }).catch(function () {
      if (!st.data.length || st.range !== range) { st.msg.style.display = "flex"; st.msg.textContent = "Couldn't load this chart right now. It will retry."; }
    });
  }

  // Load per provider so slow/down providers never starve Lightning or CoinMetrics charts
  var runGen = 0;
  function run(force) {
    var g = ++runGen;
    var lanes = { bc: [], cm: [], ln: [] };
    CHARTS.forEach(function (c) { (lanes[c.s.src] || lanes.bc).push(c); });
    [["ln", 2], ["cm", 2], ["bc", 3]].forEach(function (cfg) {
      var list = lanes[cfg[0]], cap = cfg[1], active = 0;
      (function next() {
        while (active < cap && list.length && g === runGen) {
          active++;
          load(list.shift(), force).then(function () { active--; next(); });
        }
      })();
    });
  }
  function stamp() { var e = $("chStamp"); if (e) e.textContent = lastOk ? "Updated " + new Date(lastOk).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : ""; }

  // Range buttons
  var seg = $("chRange");
  seg.innerHTML = RANGES.map(function (r) { return '<button type="button" data-r="' + r[0] + '" aria-pressed="' + (r[0] === range) + '">' + r[1] + '</button>'; }).join("");
  seg.addEventListener("click", function (e) {
    var b = e.target.closest("button[data-r]"); if (!b) return;
    range = b.dataset.r; B.save({ chRange: range });
    [].forEach.call(seg.querySelectorAll("button"), function (x) { x.setAttribute("aria-pressed", String(x === b)); });
    B.thumb(seg); run(false);
  });

  // Keep the price chart's last point moving with the live price
  var lastPush = 0;
  B.on("price", function (p) {
    var st = cards.price;
    if (B.view !== "charts" || !st || !st.data.length || Date.now() - lastPush < 2000) return;
    lastPush = Date.now();
    var t = Math.floor(Date.now() / 1000), last = st.data[st.data.length - 1];
    if (t <= last.time) return;
    if (t - last.time < 3600 * 6 && st.data.length > 1) { last = { time: last.time, value: p }; st.data[st.data.length - 1] = last; st.series.update(last); }
    else { var pt = { time: t, value: p }; st.data.push(pt); st.series.update(pt); }
    showLatest(st);
  });

  B.on("view", function (v) {
    if (v !== "charts") return;
    setTimeout(function () { B.thumb(seg); Object.keys(cards).forEach(function (k) { if (cards[k].data.length) cards[k].chart.timeScale().fitContent(); }); }, 60);
    run(false);
  });
  setInterval(function () { if (B.view === "charts" && !document.hidden) run(false); }, 60e3); // reloads whatever is older than 5 minutes
  document.addEventListener("visibilitychange", function () { if (!document.hidden && B.view === "charts") run(false); });
  B.on("theme", function () { Object.keys(cards).forEach(function (k) { paint(cards[k]); }); });
  // ── Expanded chart: bigger, log scale, and compare with a second series ──
  var big = null, bigId = null, cmpId = "";
  function ensureBig() {
    if (big) return big;
    var chart = LightweightCharts.createChart($("cbPlot"), {
      autoSize: true, layout: { background: { type: "solid", color: "transparent" }, fontSize: 11 },
      rightPriceScale: { borderVisible: false, minimumWidth: 70 }, leftPriceScale: { borderVisible: false, visible: false, minimumWidth: 70 },
      timeScale: { borderVisible: false }, crosshair: { mode: 0 }
    });
    big = { chart: chart, main: chart.addAreaSeries({ lineWidth: 2, priceLineVisible: false }), cmp: chart.addLineSeries({ lineWidth: 2, priceScaleId: "left", color: B.css("--accent-stroke") || "#f7931a", priceLineVisible: false, visible: false }) };
    return big;
  }
  function paintBig() {
    var st = cards[bigId], b = ensureBig();
    var up = st.data.length > 1 && st.data[st.data.length - 1].value >= st.data[0].value;
    b.main.applyOptions({ lineColor: B.css(up ? "--up" : "--down"), topColor: "rgba(" + B.css(up ? "--up-rgb" : "--down-rgb") + ",.045)", bottomColor: "rgba(" + B.css(up ? "--up-rgb" : "--down-rgb") + ",.045)", priceFormat: { type: "custom", formatter: st.c.fmt, minMove: 0.0001 } });
    b.cmp.applyOptions({ color: B.css("--accent-stroke") || "#f7931a" });
    b.chart.applyOptions({
      layout: { textColor: B.css("--label-2") },
      grid: { vertLines: { visible: false }, horzLines: { color: B.css("--grid") } },
      rightPriceScale: { mode: $("cbLog").checked ? 1 : 0 }, leftPriceScale: { mode: $("cbLog").checked ? 1 : 0, visible: !!cmpId }
    });
  }
  function legend() {
    var a = cards[bigId].c, c = cmpId && CHARTS.filter(function (x) { return x.id === cmpId; })[0];
    $("cbLegend").innerHTML = '<span><i data-s="background:var(--up)"></i>' + esc(a.t) + ' (right axis)</span>' + (c ? '<span><i data-s="background:var(--accent-stroke)"></i>' + esc(c.t) + ' (left axis)</span>' : "");
  }
  function showCmp() {
    var b = ensureBig();
    if (!cmpId) { b.cmp.applyOptions({ visible: false }); paintBig(); legend(); return; }
    var c = CHARTS.filter(function (x) { return x.id === cmpId; })[0], key = cmpId + "|" + range;
    function go(v) {
      b.cmp.setData(clean(v)); b.cmp.applyOptions({ visible: true, priceFormat: { type: "custom", formatter: c.fmt, minMove: 0.0001 } });
      paintBig(); legend(); b.chart.timeScale().fitContent();
    }
    if (cache[key]) go(cache[key].v); else fetchSeries(c).then(function (v) { cache[key] = { t: Date.now(), v: v }; if (cmpId === c.id) go(v); }).catch(function () { B.toast("Couldn't load that chart."); });
  }
  function expand(id) {
    bigId = id; cmpId = ""; B.setHash("chart/" + id + "/" + range);
    var st = cards[id], b = ensureBig();
    $("cbTitle").textContent = st.c.t + " · " + RANGES.filter(function (r) { return r[0] === range; })[0][1];
    $("cbCmp").innerHTML = '<option value="">None</option>' + CHARTS.filter(function (c) { return c.id !== id; }).map(function (c) { return '<option value="' + c.id + '">' + esc(c.t) + '</option>'; }).join("");
    $("cbLog").checked = false;
    B.openSheet("chartBig");
    b.main.setData(st.data); paintBig(); showCmp(); legend();
    setTimeout(function () { b.chart.timeScale().fitContent(); }, 50);
  }
  B.routes.chart = function (id, r) {
    var c = CHARTS.filter(function (x) { return x.id === id; })[0];
    if (!c) return;
    if (r && r !== range && RANGES.some(function (x) { return x[0] === r; })) {
      range = r; B.save({ chRange: range });
      [].forEach.call(seg.querySelectorAll("button"), function (x) { x.setAttribute("aria-pressed", String(x.dataset.r === range)); });
    }
    B.go("charts", true);
    load(c).then(function () { if (cards[id].data.length) expand(id); });
  };
  function download(name, blob) {
    var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }
  $("cbCsv").addEventListener("click", function () {
    var st = cards[bigId]; if (!st) return;
    var rows = ["date,value"].concat(st.data.map(function (p) { return new Date(p.time * 1000).toISOString() + "," + p.value; }));
    download("bitline-" + bigId + "-" + range + ".csv", new Blob([rows.join("\n")], { type: "text/csv" }));
  });
  $("cbPng").addEventListener("click", function () {
    if (!big) return;
    big.chart.takeScreenshot().toBlob(function (b) { if (b) download("bitline-" + bigId + "-" + range + ".png", b); });
  });
  $("cbLog").addEventListener("change", paintBig);
  $("cbCmp").addEventListener("change", function () { cmpId = this.value; showCmp(); });

  B.on("currency", function () {
    Object.keys(cards).forEach(function (k) {
      var st = cards[k]; st.series.applyOptions({ priceFormat: { type: "custom", formatter: st.c.fmt, minMove: 0.0001 } });
      st.chart.applyOptions({ localization: { priceFormatter: st.c.fmt } }); showLatest(st);
    });
  });
  CHARTS.forEach(build);
})();
