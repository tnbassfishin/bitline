/* Bitline overview: the home dashboard of widgets. */
(function () {
  "use strict";
  var B = window.Bitline, C = B.chain, S = B.stats, $ = B.$, F = B.fmt, esc = B.esc;
  // Primary segmented bar (7 periods) + secondary overflow selector (8 periods)
  var PRIMARY_RANGES = [["1d", "1D"], ["7d", "1W"], ["30", "1M"], ["90", "3M"], ["ytd", "YTD"], ["365", "1Y"], ["all", "All"]];
  var EXTRA_RANGES = [["1h", "1H"], ["6h", "6H"], ["3d", "3D"], ["14d", "2W"], ["180", "6M"], ["730", "2Y"], ["1825", "5Y"], ["3650", "10Y"]];
  var RANGES = PRIMARY_RANGES.concat(EXTRA_RANGES);
  var LABELS = { "1h": "past hour", "6h": "past 6 hours", "3d": "past 3 days", "14d": "past 2 weeks", "1d": "past 24 hours", "7d": "past week", "30": "past month", "90": "past 3 months", "180": "past 6 months", ytd: "year to date", "365": "past year", "730": "past 2 years", "1825": "past 5 years", "3650": "past 10 years" };
  var INTRA = { "1h": { i: 1, secs: 3600 }, "6h": { i: 1, secs: 21600 }, "3d": { i: 15, secs: 3 * 86400 }, "14d": { i: 30, secs: 14 * 86400 }, "1d": { i: 5, secs: 86400 }, "7d": { i: 30, secs: 7 * 86400 } }, intra = {};
  var root = $("v-overview");
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  // ── Layout ──
  var SECTIONS = [
    { title: "Market", tiles: [
      ["mcap", "Market cap"], ["ath", "All-time high", "meter"], ["range", "24-hour range", "range"],
      ["spd", "Sats per dollar"], ["gold", "Price in gold"], ["vol", "24-hour trading volume"],
      ["dom", "Bitcoin dominance", "meter"], ["fng", "Fear and greed", "gauge"]
    ] },
    { title: "Network and mining", tiles: [
      ["hash", "Hashrate", "spark"], ["diff", "Difficulty", "meter"], ["btime", "Average block time"],
      ["tx", "Transactions, 24 hours"], ["fee", "Next-block fee"], ["mp", "Mempool", "meter"],
      ["sub", "Block subsidy"], ["fees", "Fees paid, 24 hours"], ["rev", "Miner revenue, 24 hours"], ["hp", "Hashprice"]
    ] },
    { title: "Supply", tiles: [
      ["issued", "Bitcoin issued", "meter"], ["left", "Left to mine"], ["infl", "Inflation rate"], ["era", "Halving era", "meter"]
    ] },
    { title: "Valuation", note: "Models describe the past. They don't predict the future.", tiles: [
      ["ma200", "200-day average", "range"], ["ma200w", "200-week average", "range"],
      ["mayer", "Mayer multiple", "range"], ["pl", "Power-law trend", "range"]
    ] },
    { title: "Lightning", tiles: [
      ["lncap", "Network capacity"], ["lnch", "Channels"], ["lnnodes", "Nodes"]
    ] }
  ];

  var ORDER = ["Market", "Valuation", "Network and mining", "Supply", "Lightning"], lastGroup = "";
  var GROUP = { "Market": "On the market", "Valuation": "On the market", "Network and mining": "On the chain", "Supply": "On the chain", "Lightning": "On the chain" };
  var TILE_LINK = {
    mcap: ["chart", "mcap"], vol: ["chart", "vol"], hash: ["chart", "hash"], diff: ["chart", "diff"],
    tx: ["chart", "ntx"], fees: ["chart", "fees"], rev: ["chart", "rev"], issued: ["chart", "supply"],
    lncap: ["chart", "ln"], lnnodes: ["chart", "lnn"],
    ath: ["view", "market"], range: ["view", "market"],
    fee: ["view", "mempool"], mp: ["view", "mempool"],
    era: ["view", "timechain"], left: ["view", "timechain"]
  };
  var JUMPS = [
    ["Market", "Market"], ["Valuation", "Valuation"], ["Network and mining", "Network"],
    ["Supply", "Supply"], ["Lightning", "Lightning"], ["Converter", "Converter"], ["Monthly returns", "Returns"]
  ];

  function tileHTML(t) {
    var id = t[0], extra = t[2], x = "";
    if (extra === "meter") x = '<div class="meter"><i id="ov-' + id + '-m"></i></div>';
    if (extra === "range") x = '<div class="rangebar" id="ov-' + id + '-r"><i></i><b></b></div><div class="range-l"><span id="ov-' + id + '-lo"></span><span id="ov-' + id + '-hi"></span></div>';
    if (extra === "spark") x = '<svg class="spark" id="ov-' + id + '-sp" viewBox="0 0 200 40" preserveAspectRatio="none"></svg>';
    if (extra === "gauge") x = '<svg class="gauge" id="ov-' + id + '-g" viewBox="0 0 120 66"></svg>';
    var lk = TILE_LINK[id];
    var attr = lk ? ' class="card tile clickable" tabindex="0" role="button" data-link="' + lk[0] + ':' + lk[1] + '"' : ' class="card tile"';
    return '<section' + attr + ' id="tile-' + id + '"><div class="t-label">' + esc(t[1]) + '</div>' +
      '<div class="t-big" id="ov-' + id + '">—</div><div class="t-sub" id="ov-' + id + '-s">&nbsp;</div>' + x + '</section>';
  }

  root.innerHTML =
    '<div class="stack">' +
    '<div class="hero-row">' +
      '<section class="card pricecard">' +
        '<div class="pc-top"><div><div class="asset">Bitcoin<span class="muted" id="ovCurName">· US dollar</span></div>' +
        '<div class="price num" id="ovPrice">—</div><div class="pc-sub"><span class="chg" id="ovChg">—</span><span class="muted" id="ovChgLabel">past 24 hours</span><button class="pc-alert" id="ovAlert" type="button"><svg><use href="#i-bell"/></svg>Set alert</button></div></div>' +
        '<div class="pc-ranges"><div class="seg" id="ovRange" role="group" aria-label="Chart range">' + PRIMARY_RANGES.map(function (r) { return '<button type="button" data-r="' + r[0] + '">' + r[1] + '</button>'; }).join("") + '</div>' +
        '<select id="ovRangeMore" class="pc-more" aria-label="More chart ranges"><option value="">More</option>' + EXTRA_RANGES.map(function (r) { return '<option value="' + r[0] + '">' + r[1] + '</option>'; }).join("") + '</select></div></div>' +
        '<div class="pc-chart" id="ovChart"><svg id="ovSvg" preserveAspectRatio="none"></svg><div class="pc-read" id="ovRead"></div><div class="loading pc-load" id="ovLoad"><span class="spinner"></span>Loading price history</div></div>' +
        '<div class="pc-changes" id="ovChanges"></div>' +
      '</section>' +
      '<section class="card heroblock" id="ovBlockCard">' +
        '<div class="t-label">Latest block</div>' +
        '<div class="hb-h" id="ovHeight" role="button" tabindex="0">—</div><div class="t-sub" id="ovAge">&nbsp;</div>' +
        '<div class="hb-fill"><div class="kv"><span>Block space</span><b id="ovFull">—</b></div><div class="meter"><i id="ovFullBar"></i></div></div>' +
        '<div class="t-rows"><div class="kv"><span>Mined by</span><b class="txt" id="ovPool">—</b></div><div class="kv"><span>Reward</span><b id="ovReward">—</b></div><div class="kv"><span>Transactions</span><b id="ovTx">—</b></div><div class="kv"><span>Size</span><b id="ovSize">—</b></div><div class="kv"><span>Median fee</span><b id="ovMed">—</b></div></div>' +
        '<button class="btn hb-clock" id="ovClock" type="button"><svg><use href="#i-clock"/></svg>Block Clock</button>' +
      '</section>' +
      '<section class="card heroring">' +
        '<div class="t-label">Next halving</div>' +
        '<svg class="ring" viewBox="0 0 120 120"><circle cx="60" cy="60" r="50" class="ring-bg"/><circle cx="60" cy="60" r="50" class="ring-fg" id="ovRing" pathLength="100" stroke-dasharray="0 100"/>' +
        '<text x="60" y="58" class="ring-n" id="ovRingN">—</text><text x="60" y="76" class="ring-t">blocks left</text></svg>' +
        '<div class="t-sub ctr" id="ovHalvWhen">&nbsp;</div>' +
        '<div class="t-rows hr-meta"><div class="kv"><span>Current subsidy</span><b id="ovHalvSub">—</b></div><div class="kv"><span>Era progress</span><b id="ovHalvProg">—</b></div></div>' +
      '</section>' +
    '</div>' +
    '<div class="pulse" id="ovPulse">' +
      '<section class="card pl-card clickable" tabindex="0" role="button" data-link="view:mempool" aria-label="Open the mempool"><div class="pl-head"><h2 class="t-label">Mempool</h2><span class="pl-go">Open</span></div>' +
        '<div class="pl-fees" id="plFees"></div><div class="pl-blocks" id="plBlocks" aria-label="Next blocks to be mined"></div><div class="t-sub" id="plMemSub">&nbsp;</div></section>' +
      '<section class="card pl-card" id="plRecentCard"><div class="pl-head"><h2 class="t-label">Recent blocks</h2><button class="pl-go" type="button" data-link="view:blocks">All blocks</button></div>' +
        '<div class="pl-list" id="plRecent"></div></section>' +
      '<section class="card pl-card clickable" tabindex="0" role="button" data-link="view:portfolio" aria-label="Open your portfolio"><div class="pl-head"><h2 class="t-label">Portfolio</h2><span class="pl-go">Open</span></div>' +
        '<div id="plPort"></div></section>' +
    '</div>' +
    '<div class="sec ov-pins" id="ovPins" data-sec="Pinned" hidden><div class="sec-head"><h2 class="section-title">Pinned</h2><span class="muted">Your favorites. Change them in Customize.</span></div><div class="tiles" id="ovPinTiles"></div></div>' +
    '<div class="sec ov-pins" id="ovPinChartsSec" data-sec="Pinned charts" hidden><div class="sec-head"><h2 class="section-title">Pinned charts</h2><span class="muted">Pin any chart from the Charts catalog.</span></div><div class="tiles pin-charts" id="ovPinCharts"></div></div>' +
    '<nav class="ov-jumps" id="ovJumps" aria-label="Jump to section">' + JUMPS.map(function (j) { return '<button type="button" data-jump="' + esc(j[0]) + '">' + esc(j[1]) + '</button>'; }).join("") + '</nav>' +
    ORDER.map(function (t) { return SECTIONS.filter(function (s) { return s.title === t; })[0]; }).map(function (s) {
      var g = GROUP[s.title], head = g !== lastGroup ? '<h2 class="group-title">' + esc(g) + '</h2>' : "";
      lastGroup = g;
      return head + '<div class="sec" data-sec="' + esc(s.title) + '"><div class="sec-head"><h3 class="section-title sub"><button class="sec-toggle" type="button" aria-expanded="true">' + esc(s.title) + '<svg><use href="#i-chev"/></svg></button></h3>' + (s.note ? '<span class="muted">' + esc(s.note) + '</span>' : '') + '</div>' +
        '<div class="tiles">' + s.tiles.map(tileHTML).join("") + '</div></div>';
    }).join("") +
    '<div class="sec" data-sec="Converter"><div class="sec-head"><h2 class="section-title">Converter</h2><div class="calc-presets" id="cPresets" role="group" aria-label="Quick amounts"></div></div>' +
      '<section class="card calc"><label><span>Bitcoin</span><input id="cBtc" type="text" inputmode="decimal" value="1" spellcheck="false"><em>BTC</em></label>' +
      '<label><span>Satoshis</span><input id="cSat" type="text" inputmode="numeric" spellcheck="false"><em>sats</em></label>' +
      '<label><span id="cUsdName">US dollars</span><input id="cUsd" type="text" inputmode="decimal" spellcheck="false"><em id="cUsdCode">USD</em></label></section></div>' +
    '<div class="sec" data-sec="Monthly returns"><div class="sec-head"><h2 class="section-title">Monthly returns</h2><span class="muted">Change in the Bitcoin price each month, from month-end to month-end</span></div>' +
      '<section class="card heat-wrap" tabindex="0" role="region" aria-label="Monthly returns heat map"><table class="heat" id="heat"></table></section></div>' +
    '</div>';

  function set(id, html, sub) {
    var el = $("ov-" + id);
    if (el && html != null && el.innerHTML !== html) { var fresh = el.innerHTML.length && !/^—$/.test(el.textContent); el.innerHTML = html; if (fresh) { el.classList.remove("tick"); void el.offsetWidth; el.classList.add("tick"); } }
    if (sub != null) { var s = $("ov-" + id + "-s"); if (s) s.innerHTML = sub; }
  }
  // A tile that has nothing to show says why, instead of a bare dash
  function explainEmpty() {
    [].forEach.call(document.querySelectorAll("#v-overview .tile"), function (t) {
      var v = t.querySelector(".t-big"), sub = t.querySelector(".t-sub");
      if (!v || !sub || !t.querySelector(".t-big")) return;
      var empty = /^\s*—\s*$/.test(v.textContent); t.classList.toggle("is-empty", empty);
      if (empty && !sub.textContent.trim()) sub.textContent = B.lastOk ? "Not available right now. Retrying." : "Waiting for data";
      else if (!empty && (sub.textContent === "Waiting for data" || sub.textContent === "Not available right now. Retrying.")) sub.textContent = "";
    });
  }
  setInterval(explainEmpty, 4000);
  function meter(id, pct) { var m = $("ov-" + id + "-m"); if (m) m.style.width = Math.max(0, Math.min(100, pct)) + "%"; }
  // Position marker on a bar between lo and hi (log scale optional)
  function rangebar(id, value, lo, hi, loLabel, hiLabel, log) {
    var r = $("ov-" + id + "-r");
    if (!r || value == null || lo == null || hi == null) return;
    var f = log ? (Math.log(value) - Math.log(lo)) / (Math.log(hi) - Math.log(lo)) : (value - lo) / (hi - lo);
    f = Math.max(0, Math.min(1, f));
    r.querySelector("b").style.left = (f * 100) + "%";
    r.querySelector("i").style.width = (f * 100) + "%";
    $("ov-" + id + "-lo").textContent = loLabel; $("ov-" + id + "-hi").textContent = hiLabel;
  }
  function small(v, unit) { return v + (unit ? "<small>" + unit + "</small>" : ""); }
  function pctSpan(p, d) { return p == null ? "—" : '<span class="' + (p >= 0 ? "pos" : "neg") + '">' + F.pct(p, d == null ? 1 : d) + '</span>'; }
  function usdShort(n) {
    if (n == null || isNaN(n)) return "—";
    var a = Math.abs(n * B.cur.rate), c = n * B.cur.rate, y = F.sym();
    if (a >= 1e12) return y + (c / 1e12).toFixed(2) + "<small>T</small>";
    if (a >= 1e9) return y + (c / 1e9).toFixed(2) + "<small>B</small>";
    if (a >= 1e6) return y + (c / 1e6).toFixed(2) + "<small>M</small>";
    return F.usd0(n);
  }

  // ── Price chart ──
  var range = B.load().ovRange || "365", chartPts = [];
  if (!RANGES.some(function (r) { return r[0] === range; })) range = "365";
  function loadIntra(key) {
    var cfg = INTRA[key], now = Math.floor(Date.now() / 1000);
    if (intra[key] && Date.now() - intra[key].t < 45000) return;
    intra[key] = intra[key] || { t: 0, v: null }; intra[key].t = Date.now();
    B.getJSON("https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=" + cfg.i + "&since=" + (now - cfg.secs))
      .then(function (j) {
        var k = Object.keys(j.result).filter(function (x) { return x !== "last"; })[0];
        intra[key].v = j.result[k].map(function (r) { return [r[0], +r[4]]; });
        if (range === key) queueChart();
      }).catch(function () { intra[key].t = 0; });
  }
  function renderChart() {
    var h = S.history, svg = $("ovSvg");
    if (INTRA[range]) { loadIntra(range); h = intra[range] && intra[range].v; }
    if (!h || h.length < 2) { $("ovLoad").hidden = false; return; }
    $("ovLoad").hidden = true;
    var now = Date.now() / 1000;
    var from = range === "all" ? 0 : range === "ytd" ? Date.UTC(new Date().getUTCFullYear(), 0, 1) / 1000 : INTRA[range] ? now - INTRA[range].secs : now - (+range) * 86400;
    var pts = h.filter(function (p) { return p[0] >= from; });
    if (pts.length < 2) pts = h.slice(-2);
    if (B.spot() && pts.length) pts.push([now, B.spot()]);
    if (range === "all") pts = pts.filter(function (p, i) { return i % 3 === 0 || i === pts.length - 1; });
    chartPts = pts;
    var W = svg.clientWidth || 600, H = svg.clientHeight || 200, log = range === "all";
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    var ys = pts.map(function (p) { return log ? Math.log10(p[1]) : p[1]; });
    var min = Math.min.apply(null, ys), max = Math.max.apply(null, ys), pad = (max - min) * 0.08 || 1;
    min -= pad; max += pad;
    var t0 = pts[0][0], t1 = pts[pts.length - 1][0];
    var GUT = Math.min(58, W * 0.14); // the price scale gets its own gutter, so the line never runs under its labels
    function X(t) { return (t - t0) / (t1 - t0 || 1) * (W - GUT); }
    function Y(v) { return H - (v - min) / (max - min) * H; }
    var d = pts.map(function (p, i) { return (i ? "L" : "M") + X(p[0]).toFixed(1) + " " + Y(ys[i]).toFixed(1); }).join("");
    var up = pts[pts.length - 1][1] >= pts[0][1], col = up ? "var(--up)" : "var(--down)";
    var openY = Y(ys[0]).toFixed(1), xEnd = (W - GUT).toFixed(1);
    svg.innerHTML = '<defs><linearGradient id="ovWash" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="' + col + '" stop-opacity=".11"/><stop offset="100%" stop-color="' + col + '" stop-opacity="0"/></linearGradient></defs>' +
      gridLines(min, max, log, W, H, Y) +
      '<line x1="0" x2="' + xEnd + '" y1="' + openY + '" y2="' + openY + '" class="datum"/>' +
      '<path d="' + d + "L" + xEnd + " " + H + "L0 " + H + 'Z" fill="url(#ovWash)"/>' +
      '<path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="1.75" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>' +
      '<line id="ovCross" y1="0" y2="' + H + '" class="cross" data-s="display:none"/><circle id="ovDot" r="4" class="dot-c" data-s="display:none" fill="' + col + '"/>';
    svg._map = { X: X, Y: Y, ys: ys, W: W };
    var first = pts[0][1], last = pts[pts.length - 1][1];
    var label = range === "all" ? "since " + new Date(pts[0][0] * 1000).getFullYear() : LABELS[range];
    { $("ovChgLabel").textContent = label; var c = (last / first - 1) * 100; $("ovChg").textContent = F.pct(c, c > 1000 ? 0 : 2); $("ovChg").className = "chg " + (c >= 0 ? "pos" : "neg"); }
  }
  function gridLines(min, max, log, W, H, Y) {
    var out = "", steps = log ? [] : niceTicks(min, max, 4);
    if (log) for (var e = Math.ceil(min); e <= Math.floor(max); e++) steps.push(e);
    steps.forEach(function (v) {
      var y = Y(v).toFixed(1), lab = log ? F.sym() + F.int(Math.pow(10, v) * B.cur.rate) : F.sym() + F.int(v * B.cur.rate);
      out += '<line x1="0" x2="' + W + '" y1="' + y + '" y2="' + y + '" class="gl"/><text x="' + (W - 4) + '" y="' + (y - 4) + '" class="gt">' + lab + '</text>';
    });
    return out;
  }
  function niceTicks(min, max, n) {
    var span = max - min, step = Math.pow(10, Math.floor(Math.log10(span / n))), err = span / n / step;
    if (err >= 7.5) step *= 10; else if (err >= 3.5) step *= 5; else if (err >= 1.5) step *= 2;
    var out = [];
    for (var v = Math.ceil(min / step) * step; v <= max; v += step) if (v > 0) out.push(v);
    return out;
  }
  function scrubAt(clientX) {
    var svg = $("ovSvg"), m = svg._map;
    if (!m || !chartPts.length) return;
    var r = svg.getBoundingClientRect();
    if (!r.width) return;
    var x = Math.max(0, Math.min(m.W, (clientX - r.left) / r.width * m.W));
    var lo = 0, hi = chartPts.length - 1;
    while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (m.X(chartPts[mid][0]) < x) lo = mid; else hi = mid; }
    var i = Math.abs(m.X(chartPts[lo][0]) - x) < Math.abs(m.X(chartPts[hi][0]) - x) ? lo : hi, p = chartPts[i];
    var cx = m.X(p[0]), cy = m.Y(m.ys[i]);
    var cross = $("ovCross"), dot = $("ovDot");
    cross.setAttribute("x1", cx); cross.setAttribute("x2", cx); cross.style.display = "";
    dot.setAttribute("cx", cx); dot.setAttribute("cy", cy); dot.style.display = "";
    var rd = $("ovRead");
    rd.innerHTML = "<b>" + F.usd0(p[1]) + "</b> " + esc(INTRA[range] ? new Date(p[0] * 1000).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : new Date(p[0] * 1000).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" }));
    rd.style.display = "block";
    rd.style.left = Math.max(0, Math.min(r.width - rd.offsetWidth, cx / m.W * r.width - rd.offsetWidth / 2)) + "px";
  }
  function scrubHide() {
    $("ovRead").style.display = "none";
    var c = $("ovCross"), d = $("ovDot"); if (c) c.style.display = "none"; if (d) d.style.display = "none";
  }
  var ovCh = $("ovChart");
  ovCh.addEventListener("pointerdown", function (e) {
    if (e.pointerType !== "mouse" && ovCh.setPointerCapture) { try { ovCh.setPointerCapture(e.pointerId); } catch (x) {} }
    scrubAt(e.clientX);
  });
  ovCh.addEventListener("pointermove", function (e) {
    if (e.pointerType === "mouse" || e.buttons > 0) scrubAt(e.clientX);
  });
  ovCh.addEventListener("pointerup", scrubHide);
  ovCh.addEventListener("pointercancel", scrubHide);
  ovCh.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse") scrubHide(); });
  function syncRangeUI() {
    var inPrimary = false;
    [].forEach.call($("ovRange").querySelectorAll("button"), function (b) {
      var on = b.dataset.r === range;
      if (on) inPrimary = true;
      b.setAttribute("aria-pressed", String(on));
    });
    var more = $("ovRangeMore");
    if (more) {
      more.value = inPrimary ? "" : range;
      more.classList.toggle("active", !inPrimary);
    }
    B.thumb && B.thumb($("ovRange"));
  }
  syncRangeUI();
  $("ovRange").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-r]");
    if (!b) return;
    range = b.dataset.r;
    syncRangeUI(); B.save({ ovRange: range });
    renderChart();
  });
  $("ovRangeMore").addEventListener("change", function () {
    if (!this.value) return;
    range = this.value;
    syncRangeUI(); B.save({ ovRange: range });
    renderChart();
  });


  // ── Sections fold up on phones; the choice is remembered ──
  var DEFAULT_FOLDED = ["Valuation", "Supply", "Lightning"];
  function folded() { var c = B.load().collapsed; return Array.isArray(c) ? c : DEFAULT_FOLDED; }
  function paintFolds() {
    var f = folded();
    [].forEach.call(root.querySelectorAll(".sec[data-sec]"), function (sec) {
      var b = sec.querySelector(".sec-toggle"); if (!b) return;
      var off = f.indexOf(sec.dataset.sec) >= 0;
      sec.classList.toggle("folded", off);
      b.setAttribute("aria-expanded", String(!off));
    });
  }
  root.addEventListener("click", function (e) {
    var b = e.target.closest(".sec-toggle"); if (!b) return;
    var name = b.closest(".sec").dataset.sec, f = folded().slice(), i = f.indexOf(name);
    if (i >= 0) f.splice(i, 1); else f.push(name);
    B.save({ collapsed: f }); paintFolds();
  });
  // Jumping to a section opens it
  $("ovJumps").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-jump]"); if (!b) return;
    var f = folded();
    if (f.indexOf(b.dataset.jump) >= 0) { B.save({ collapsed: f.filter(function (x) { return x !== b.dataset.jump; }) }); paintFolds(); }
  }, true);
  paintFolds();

  // Price alert shortcut
  $("ovAlert").addEventListener("click", function () { B.openSheet("alertPanel"); });

  // Placeholders until the first data lands, then a plain explanation for anything still empty
  root.classList.add("booting");
  (function () {
    var t0 = Date.now(), iv = setInterval(function () {
      if (B.lastOk || Date.now() - t0 > 9000) { root.classList.remove("booting"); clearInterval(iv); }
    }, 400);
  })();

  // ── Section jump bar, clickable blocks and clickable tiles ──
  function findSec(name) {
    if (!name) return null;
    var secs = root.querySelectorAll(".sec[data-sec]");
    for (var i = 0; i < secs.length; i++) if (secs[i].dataset.sec === name) return secs[i];
    return null;
  }
  function syncJumps() {
    var any = false;
    [].forEach.call($("ovJumps").querySelectorAll("button[data-jump]"), function (b) {
      var sec = findSec(b.dataset.jump);
      var off = !sec || sec.classList.contains("cz-off");
      b.hidden = off;
      if (!off) any = true;
    });
    $("ovJumps").hidden = !any;
  }
  $("ovJumps").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-jump]"); if (!b) return;
    var sec = findSec(b.dataset.jump);
    if (sec && !sec.classList.contains("cz-off")) sec.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  B.on("customize", syncJumps);

  function openBlockEl(el) {
    var h = el && el.dataset && el.dataset.h;
    if (h != null && /^\d+$/.test(h) && B.openHeight) B.openHeight(+h);
  }
  $("ovBlockCard").addEventListener("click", function (e) {
    var el = e.target.closest("#ovHeight[data-h], #ovRecent div[data-h]");
    if (el) openBlockEl(el);
  });
  $("ovBlockCard").addEventListener("keydown", function (e) {
    if (e.key !== "Enter" && e.key !== " ") return;
    var el = e.target.closest("#ovHeight[data-h], #ovRecent div[data-h]");
    if (el) { e.preventDefault(); openBlockEl(el); }
  });

  function followTile(el) {
    var lk = el && el.dataset && el.dataset.link; if (!lk) return;
    var p = lk.split(":");
    if (p[0] === "chart" && B.routes.chart) B.routes.chart(p[1]);
    else if (p[0] === "view" && B.go) B.go(p[1]);
  }

  // ── Live panels: mempool, recent blocks and portfolio, each one tap from its full page ──
  var FEE_TIERS = [["fastestFee", "High"], ["halfHourFee", "Medium"], ["hourFee", "Low"], ["economyFee", "Economy"]];
  function renderPulse() {
    var f = C.fees, mb = (C.mblocks || []).slice(0, 4), m = C.mempool;
    $("plFees").innerHTML = FEE_TIERS.map(function (t) {
      return '<div><span>' + t[1] + '</span><b>' + (f && f[t[0]] != null ? F.rate(f[t[0]]) : "—") + '</b><em>sat/vB</em></div>';
    }).join("");
    $("plBlocks").innerHTML = mb.map(function (b, i) {
      var fill = Math.max(6, Math.min(100, (b.blockVSize || 0) / 1e6 * 100)), col = B.feeColor ? B.feeColor(b.medianFee) : "currentColor";
      var eta = i === 0 ? "Next" : (i + 1) * 10 + "m";
      return '<div title="' + (i === 0 ? "Next block" : "In about " + (i + 1) * 10 + " minutes") + ' · ' + F.rate(b.medianFee) + ' sat/vB · ' + Math.round(fill) + '% full"><i><u data-s="height:' + fill.toFixed(0) + '%;background:' + col + '"></u></i><b>' + Math.round(fill) + '%</b><span>' + eta + '</span></div>';
    }).join("");
    $("plMemSub").textContent = m && m.count != null ? F.int(m.count) + " transactions waiting · " + (m.vsize / 1e6).toFixed(1) + " vMB" : "\u00a0";
    $("plRecent").innerHTML = C.blocks.slice(0, 6).map(function (b) {
      var x = b.extras || {};
      return '<div data-h="' + (+b.height) + '" role="button" tabindex="0"><b>' + F.int(b.height) + '</b><span>' + esc(x.pool && x.pool.name || "—") + '</span><em>' + F.int(b.tx_count) + ' tx · ' + esc(F.agoShort(b.timestamp)) + '</em></div>';
    }).join("");
    var pf = Array.isArray(B.load().portfolio) ? B.load().portfolio : [], p = B.spot();
    if (!pf.length) {
      var spd = p ? F.int(Math.round(1e8 / (p * B.cur.rate))) : "—";
      var tenth = p ? F.usd0(p * 0.1) : "—";
      $("plPort").innerHTML = '<div class="pl-empty">' +
        '<div class="t-big pl-zero">0.00000000 <small>BTC</small></div>' +
        '<p class="pl-copy">Log buys or follow an xpub locally. Zero accounts or servers.</p>' +
        '<div class="t-rows pl-bench"><div class="kv"><span>0.1 BTC today</span><b>' + tenth + '</b></div>' +
        '<div class="kv"><span>Sats per ' + esc(B.cur.code) + '</span><b>' + spd + ' sats</b></div></div>' +
        '<span class="pl-go">Add a purchase or xpub</span></div>';
      return;
    }
    var btc = 0, net = 0; pf.forEach(function (e) { btc += e.btc; net += e.btc * e.price; });
    var val = p ? btc * p : null, pl = val != null ? val - net : null;
    $("plPort").innerHTML = '<div class="t-big">' + (val != null ? F.usd0(val) : "—") + '</div><div class="t-sub">' + +btc.toFixed(8) + ' BTC</div>' +
      '<div class="t-rows"><div class="kv"><span>Net invested</span><b>' + F.usd0(net) + '</b></div><div class="kv"><span>Profit or loss</span><b class="' + (pl == null ? "" : pl >= 0 ? "pos" : "neg") + '">' + (pl == null ? "—" : (pl >= 0 ? "+" : "−") + F.usd0(Math.abs(pl)) + (net > 0 ? " · " + F.pct(pl / net * 100, 1) : "")) + '</b></div></div>';
  }
  $("ovPulse").addEventListener("click", function (e) {
    var el = e.target.closest("#plRecent div[data-h]");
    if (el) { openBlockEl(el); return; }
    var lk = e.target.closest("[data-link]");
    if (lk) followTile(lk);
  });
  $("ovPulse").addEventListener("keydown", function (e) {
    if (e.key !== "Enter" && e.key !== " ") return;
    var el = e.target.closest("#plRecent div[data-h]");
    if (el) { e.preventDefault(); openBlockEl(el); return; }
    var lk = e.target.closest(".pl-card.clickable[data-link]");
    if (lk && e.target === lk) { e.preventDefault(); followTile(lk); }
  });
  root.addEventListener("click", function (e) {
    var tl = e.target.closest(".tile.clickable[data-link]");
    if (tl) followTile(tl);
  });
  root.addEventListener("keydown", function (e) {
    if (e.key !== "Enter" && e.key !== " ") return;
    var tl = e.target.closest(".tile.clickable[data-link]");
    if (tl) { e.preventDefault(); followTile(tl); }
  });

  function renderChanges() {
    var p = B.spot() || (S.history && S.history[S.history.length - 1][1]);
    if (!p || !S.history) return;
    var ytdStart = Date.UTC(new Date().getUTCFullYear(), 0, 1) / 1000;
    var ytdBase = S.priceAt(ytdStart);
    var items = [["24 hours", B.change], ["7 days", S.changeSince(7, p)], ["30 days", S.changeSince(30, p)], ["Year to date", ytdBase ? (p / ytdBase - 1) * 100 : null], ["1 year", S.changeSince(365, p)], ["4 years", S.changeSince(1461, p)]];
    $("ovChanges").innerHTML = items.map(function (it) {
      return '<div><span>' + it[0] + '</span><b>' + pctSpan(it[1], Math.abs(it[1] || 0) >= 1000 ? 0 : 1) + '</b></div>';
    }).join("");
  }

  // ── Sparkline ──
  function spark(id, pts) {
    var svg = $("ov-" + id + "-sp");
    if (!svg || !pts || pts.length < 2) return;
    var ys = pts.map(function (p) { return p[1]; }), min = Math.min.apply(null, ys), max = Math.max.apply(null, ys);
    var t0 = pts[0][0], t1 = pts[pts.length - 1][0];
    var d = pts.map(function (p, i) { return (i ? "L" : "M") + ((p[0] - t0) / (t1 - t0) * 200).toFixed(1) + " " + (36 - (p[1] - min) / (max - min || 1) * 32).toFixed(1); }).join("");
    svg.innerHTML = '<path d="' + d + 'L200 40L0 40Z" class="sp-a"/><path d="' + d + '" class="sp-l" vector-effect="non-scaling-stroke"/>';
  }

  // ── Fear and greed gauge (horological engraved arc, no rainbow gradient) ──
  function gauge(id, v) {
    var svg = $("ov-" + id + "-g");
    if (!svg) return;
    var pct = Math.max(0, Math.min(100, +v || 0));
    var a = Math.PI * (1 - pct / 100), cx = 60, cy = 60, r = 48;
    var nx = cx + Math.cos(a) * (r - 9), ny = cy - Math.sin(a) * (r - 9);
    var ticks = [25, 50, 75].map(function (t) {
      var ta = Math.PI * (1 - t / 100);
      return '<line x1="' + (cx + Math.cos(ta) * (r - 5)).toFixed(1) + '" y1="' + (cy - Math.sin(ta) * (r - 5)).toFixed(1) +
        '" x2="' + (cx + Math.cos(ta) * (r + 5)).toFixed(1) + '" y2="' + (cy - Math.sin(ta) * (r + 5)).toFixed(1) + '" class="g-tick"/>';
    }).join("");
    svg.innerHTML = '<path d="M12 60A48 48 0 0 1 108 60" class="g-trk"/>' +
      '<path d="M12 60A48 48 0 0 1 108 60" class="g-val" pathLength="100" stroke-dasharray="' + pct.toFixed(1) + ' 100"/>' +
      ticks +
      '<line x1="60" y1="60" x2="' + nx.toFixed(1) + '" y2="' + ny.toFixed(1) + '" class="needle"/><circle cx="60" cy="60" r="3.5" class="needle-c"/>';
  }

  // ── Monthly returns heatmap ──
  function renderHeat() {
    var m = S.models;
    if (!m || !m.monthly) return;
    var years = Object.keys(m.monthly).map(Number).sort(function (a, b) { return b - a; });
    var head = "<thead><tr><th><span class=\"sr\">Year</span></th>" + MONTHS.map(function (x) { return "<th>" + x + "</th>"; }).join("") + "<th>Year</th></tr></thead>";
    var rows = years.map(function (y) {
      var cells = "";
      for (var mo = 0; mo < 12; mo++) cells += cell(m.monthly[y][mo]);
      var yc = m.yearClose[y], prev = m.yearClose[y - 1];
      if (y === new Date().getUTCFullYear() && B.spot()) yc = B.spot();
      return "<tr><th>" + y + "</th>" + cells + cell(prev ? yc / prev - 1 : null, true) + "</tr>";
    }).join("");
    $("heat").innerHTML = head + "<tbody>" + rows + "</tbody>";
  }
  function cell(r, year) {
    if (r == null) return "<td class=\"e\"></td>";
    var a = Math.min(1, Math.abs(r) / (year ? 2 : 0.4)) * 0.75 + 0.1;
    var rgb = r >= 0 ? B.css("--up-rgb") : B.css("--down-rgb");
    var pct = r * 100, txt = (pct >= 0 ? "+" : "") + (Math.abs(pct) >= 100 ? Math.round(pct) : pct.toFixed(1)) + "%";
    return '<td data-s="background:rgba(' + rgb + ',' + a.toFixed(2) + ')"' + (a > 0.55 ? ' class="strong"' : "") + '>' + txt + "</td>";
  }

  // ── Converter ──
  var lastEdited = "cBtc";
  function parse(v) { return parseFloat(String(v).replace(/[,$\s]/g, "")); }
  function convert(from) {
    var p = B.spot(); if (p) p *= B.cur.rate; // price in the display currency
    var btc = from === "cBtc" ? parse($("cBtc").value) : from === "cSat" ? parse($("cSat").value) / 1e8 : p ? parse($("cUsd").value) / p : NaN;
    if (isNaN(btc)) return;
    if (from !== "cBtc") $("cBtc").value = btc ? +btc.toFixed(8) : "0";
    if (from !== "cSat") $("cSat").value = F.int(btc * 1e8);
    if (from !== "cUsd" && p) $("cUsd").value = F.fixed(btc * p, 2);
  }
  ["cBtc", "cSat", "cUsd"].forEach(function (id) {
    $(id).addEventListener("input", function () { lastEdited = id; convert(id); });
    $(id).addEventListener("focus", function () { this.select(); });
  });
  function renderPresets() {
    var sym = F.sym(), jpy = B.cur.code === "JPY", a1 = jpy ? 10000 : 100, a2 = jpy ? 100000 : 1000;
    $("cPresets").innerHTML =
      '<button class="chip" type="button" data-btc="0.01">0.01 BTC</button>' +
      '<button class="chip" type="button" data-btc="0.1">0.1 BTC</button>' +
      '<button class="chip" type="button" data-btc="1">1 BTC</button>' +
      '<button class="chip" type="button" data-fiat="' + a1 + '">' + esc(sym + F.int(a1)) + '</button>' +
      '<button class="chip" type="button" data-fiat="' + a2 + '">' + esc(sym + F.int(a2)) + '</button>';
  }
  renderPresets();
  $("cPresets").addEventListener("click", function (e) {
    var b = e.target.closest("button"); if (!b) return;
    if (b.dataset.btc) { $("cBtc").value = b.dataset.btc; lastEdited = "cBtc"; convert("cBtc"); }
    else if (b.dataset.fiat) { $("cUsd").value = b.dataset.fiat; lastEdited = "cUsd"; convert("cUsd"); }
  });

  // ── Fill every widget ──
  function render() {
    var p = B.spot(), g = S.gecko, tip = B.tip, day = B.day ? B.day() : { blocks: [] };
    var h = tip && tip.height;

    // Price card
    if (p) { $("ovPrice").textContent = p >= 1000 ? F.usd0(p) : F.usd(p); }
    renderChanges();

    // Latest block
    if (tip) {
      $("ovHeight").textContent = F.int(h);
      $("ovHeight").dataset.h = h;
      $("ovHeight").setAttribute("aria-label", "Open block " + F.int(h) + " details");
      $("ovAge").textContent = "Found " + F.ago(tip.timestamp);
      var x = tip.extras || {};
      var fullPct = tip.weight ? Math.min(100, tip.weight / 4e6 * 100) : (tip.size ? Math.min(100, tip.size / 1.6e6 * 100) : null);
      var rewardSats = x.reward != null ? x.reward : (B.subsidy(h) + (x.totalFees || 0));
      $("ovFull").textContent = fullPct != null ? fullPct.toFixed(0) + "% full" : "—";
      $("ovFullBar").style.width = (fullPct != null ? fullPct : 0).toFixed(1) + "%";
      $("ovPool").textContent = (x.pool && x.pool.name) || "—";
      $("ovReward").textContent = F.btc(rewardSats, 3);
      $("ovTx").textContent = F.int(tip.tx_count);
      $("ovSize").textContent = tip.size != null ? F.bytes(tip.size) : "—";
      $("ovMed").textContent = x.medianFee != null ? F.rate(x.medianFee) + " sat/vB" : "—";

      var era = Math.floor(h / 210000), next = (era + 1) * 210000, left = next - h, avg = C.da && C.da.timeAvg ? C.da.timeAvg / 1000 : 600;
      var eraPct = (h % 210000) / 2100;
      $("ovRing").setAttribute("stroke-dasharray", eraPct.toFixed(2) + " 100");
      $("ovRingN").textContent = F.int(left);
      $("ovHalvWhen").textContent = "Around " + new Date(Date.now() + left * avg * 1000).toLocaleDateString([], { month: "long", day: "numeric", year: "numeric" });
      if ($("ovHalvSub")) $("ovHalvSub").textContent = F.fixed(B.subsidy(h) / 1e8, 3) + " BTC";
      if ($("ovHalvProg")) $("ovHalvProg").textContent = eraPct.toFixed(1) + "% · Era " + (era + 1);
    }

    renderPulse();

    // Market
    var supply = h ? B.supply(h) / 1e8 : (g && g.circulating_supply);
    if (p && supply) set("mcap", usdShort(p * supply), "at " + F.int(supply) + " BTC issued");
    var ath = null, athT = null;
    if (S.models) { ath = S.models.athDaily.price; athT = S.models.athDaily.t; }
    if (g && g.ath && g.ath.usd && (!ath || g.ath.usd > ath)) { ath = g.ath.usd; athT = Date.parse(g.ath_date.usd) / 1000; }
    if (p && p > (ath || 0)) { ath = p; athT = Date.now() / 1000; }
    if (ath) {
      var dd = (p ? p / ath - 1 : 0) * 100, days = Math.floor((Date.now() / 1000 - athT) / 86400);
      set("ath", F.usd0(ath), B.parts([p ? '<span class="' + (dd >= -0.5 ? "pos" : "neg") + '">' + (dd >= -0.5 ? "At the high" : F.pct(dd, 1) + " below") + "</span>" : "",
        esc(new Date(athT * 1000).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })), days > 0 ? esc(F.int(days) + " days ago") : ""]));
      meter("ath", p ? p / ath * 100 : 0);
    }
    var hi = g && g.high_24h && g.high_24h.usd, lo = g && g.low_24h && g.low_24h.usd;
    if (B.ticker) { hi = B.ticker.high; lo = B.ticker.low; }
    if (hi && lo && p) { set("range", F.usd0(hi - lo), "between low and high"); rangebar("range", p, lo, hi, F.usd0(lo), F.usd0(hi)); }
    var spdLab = document.querySelector("#tile-spd .t-label");
    if (spdLab) spdLab.textContent = "Sats per " + B.curUnit();
    if (p) { var spu = 1e8 / (p * B.cur.rate); set("spd", F.int(spu), "1 " + esc(B.curUnit()) + " buys " + F.int(spu) + " sats"); }
    if (g && g.current_price && g.current_price.xau) set("gold", small(F.fixed(g.current_price.xau, 2), "oz"), "of gold for 1 BTC");
    if (g && g.total_volume && g.total_volume.usd) set("vol", usdShort(g.total_volume.usd), "across exchanges");
    if (S.dominance) { set("dom", small(S.dominance.toFixed(1), "%"), "of the whole crypto market"); meter("dom", S.dominance); }
    if (C.fng) { set("fng", small(C.fng.value, ""), esc(C.fng.label)); gauge("fng", C.fng.value); }

    // Network and mining
    if (C.hr) set("hash", F.hash(C.hr.hashrate).replace(/ (\S+)$/, "<small>$1</small>"), "3-month trend below");
    if (S.hr) spark("hash", S.hr);
    if (C.da && C.hr) {
      set("diff", F.big(C.hr.difficulty).replace(/ (\S+)$/, "<small>$1</small>"),
        "Next change " + pctSpan(C.da.difficultyChange) + " in " + F.int(C.da.remainingBlocks) + " blocks");
      meter("diff", C.da.progressPercent);
    }
    var blocks = day.blocks || [];
    if (blocks.length > 1) {
      var span = blocks[0].timestamp - blocks[blocks.length - 1].timestamp;
      set("btime", F.dur(span / (blocks.length - 1)), F.int(blocks.length) + " blocks in 24 hours" + (day.complete ? "" : " so far"));
    } else if (S.bc) set("btime", F.dur(S.bc.minutes_between_blocks * 60), "past 24 hours");
    var txs = blocks.reduce(function (s, b) { return s + (b.tx_count || 0); }, 0);
    if (day.complete && txs) set("tx", F.int(txs), "about " + (txs / 86400).toFixed(1) + " per second");
    else if (S.bc && S.bc.n_tx) set("tx", F.int(S.bc.n_tx), "about " + (S.bc.n_tx / 86400).toFixed(1) + " per second");
    if (C.fees) set("fee", small(F.rate(C.fees.fastestFee), "sat/vB"), p ? "about " + F.usdSmall(C.fees.fastestFee * 140 / 1e8 * p) + " for a typical payment" : "");
    if (C.mempool) {
      var bl = Math.max(1, Math.ceil((C.mempool.vsize || 0) / 1e6));
      set("mp", F.int(C.mempool.count) + "<small>txs</small>", B.parts([esc(F.vb(C.mempool.vsize)), esc("about " + F.int(bl) + (bl === 1 ? " block" : " blocks") + " to clear")]));
      meter("mp", C.mempool.usage && C.mempool.max ? C.mempool.usage / C.mempool.max * 100 : bl * 2);
    }
    if (h) {
      var subsidy = B.subsidy(h + 1);
      set("sub", small(F.fixed(subsidy / 1e8, 3), "BTC"), p ? "worth " + F.usd0(subsidy / 1e8 * p) + " per block" : "per block");
    }
    var feeSats = blocks.reduce(function (s, b) { return s + ((b.extras && b.extras.totalFees) || 0); }, 0);
    if (blocks.length && feeSats) {
      var revSats = blocks.reduce(function (s, b) { var x = b.extras || {}; return s + (x.reward != null ? x.reward : B.subsidy(b.height) + (x.totalFees || 0)); }, 0);
      set("fees", small(F.fixed(feeSats / 1e8, 2), "BTC"), B.parts([p ? esc(F.usd0(feeSats / 1e8 * p)) : "", esc((feeSats / revSats * 100).toFixed(1) + "% of miner revenue")]));
      if (p) set("rev", usdShort(revSats / 1e8 * p), F.fixed(revSats / 1e8, 1) + " BTC" + (day.complete ? "" : " so far"));
      if (p && C.hr && day.complete) {
        var hp = revSats / 1e8 * p / (C.hr.hashrate / 1e15);
        set("hp", small(F.sym() + F.fixed(hp * B.cur.rate, 2), "/PH/day"), "what 1 PH/s of mining earned in the past day");
      }
    }

    // Supply
    if (h) {
      var sup = B.supply(h);
      set("issued", small(F.fixed(sup / 1e14, 4), "M BTC"), (sup / 21e14 * 100).toFixed(3) + "% of 21 million");
      meter("issued", sup / 21e14 * 100);
      set("left", small(F.int((21e14 - sup) / 1e8), "BTC"), "the last fraction is mined around the year 2140");
      var infl = B.subsidy(h + 1) * 52560 / sup * 100;
      set("infl", small(infl.toFixed(2), "%"), "new supply per year at today's block reward");
      var eraN = Math.floor(h / 210000) + 1;
      set("era", small(eraN, "of 33"), B.parts([esc(((h % 210000) / 2100).toFixed(1) + "% through"), esc("reward " + F.fixed(B.subsidy(h) / 1e8, 3) + " BTC")]));
      meter("era", (h % 210000) / 2100);
    }

    // Valuation
    var M = S.models;
    if (M && p) {
      if (M.ma200d) {
        var r1 = (p / M.ma200d - 1) * 100;
        set("ma200", F.usd0(M.ma200d), "Price is " + pctSpan(r1) + (r1 >= 0 ? " above" : " below"));
        rangebar("ma200", p, M.ma200d * 0.5, M.ma200d * 2, "½×", "2×", true);
      }
      if (M.ma200w) {
        var r2 = (p / M.ma200w - 1) * 100;
        set("ma200w", F.usd0(M.ma200w), "Price is " + pctSpan(r2) + (r2 >= 0 ? " above" : " below"));
        rangebar("ma200w", p, M.ma200w * 0.5, M.ma200w * 4, "½×", "4×", true);
      }
      if (M.ma200d) {
        var mm = p / M.ma200d;
        var what = mm < 0.8 ? "Well below its 200-day average" : mm < 1 ? "Below its 200-day average" : mm < 1.5 ? "Above its 200-day average" : mm < 2.4 ? "Far above its 200-day average" : "Above 2.4, a level seen near past peaks";
        set("mayer", small(mm.toFixed(2), "×"), what);
        rangebar("mayer", mm, 0.5, 3, "0.5", "3.0", true);
      }
      var pl = S.powerLaw(Date.now() / 1000);
      if (pl) {
        set("pl", F.usd0(pl.fair), "Price is " + (p / pl.fair).toFixed(2) + "× the trend line");
        rangebar("pl", p, pl.low, pl.high, F.usd0(pl.low), F.usd0(pl.high), true);
      }
    }

    // Lightning
    var ln = S.ln;
    if (ln) {
      set("lncap", small(F.fixed(ln.total_capacity / 1e8, 0), "BTC"), p ? "about " + usdShort(ln.total_capacity / 1e8 * p).replace(/<\/?small>/g, "") : "");
      set("lnch", F.int(ln.channel_count), "average " + F.fixed(ln.avg_capacity / 1e8, 3) + " BTC each");
      set("lnnodes", F.int(ln.node_count), B.parts([esc(F.int(ln.tor_nodes) + " on Tor"), esc(F.int(ln.clearnet_nodes) + " on the clear net")]));
    }

    if (document.activeElement && ["cSat", "cUsd", "cBtc"].indexOf(document.activeElement.id) < 0) convert(lastEdited);
  }

  // ── Scheduling ──
  var queued = false, chartQueued = false;
  function queue() { if (queued || B.view !== "overview") return; queued = true; requestAnimationFrame(function () { queued = false; render(); }); }
  function queueChart() { if (chartQueued || B.view !== "overview") return; chartQueued = true; requestAnimationFrame(function () { chartQueued = false; renderChart(); }); }
  var lastChartPrice = 0;
  B.on("price", function (p) { queue(); if (Math.abs(p - lastChartPrice) / p > 0.001) { lastChartPrice = p; queueChart(); } });
  var CURNAMES = { USD: "US dollars", EUR: "Euros", GBP: "British pounds", JPY: "Japanese yen", CAD: "Canadian dollars", AUD: "Australian dollars", CHF: "Swiss francs" };
  B.on("currency", function (c) {
    $("ovCurName").textContent = "· " + (CURNAMES[c] || c).replace(/s$/, "");
    $("cUsdName").textContent = CURNAMES[c] || c; $("cUsdCode").textContent = c;
    renderPresets();
    lastEdited = "cBtc"; convert("cBtc"); queue(); queueChart();
  });
  B.on("ticker", function (t) { B.ticker = t; queue(); });
  B.on("chain", queue);
  B.on("day", queue);
  B.on("stats", function (part) {
    if (part === "history-failed") { $("ovLoad").innerHTML = "Couldn't load the price history. It will retry later."; return; }
    queue(); if (part === "history") { queueChart(); if (B.view === "overview") renderHeat(); } });
  // ── Pinned charts from the 144-chart catalog ──
  function miniSparkSvg(pts) {
    if (!pts || pts.length < 2) return "";
    var step = Math.max(1, Math.floor(pts.length / 80)), samp = [];
    for (var i = 0; i < pts.length; i += step) {
      var v = Array.isArray(pts[i]) ? pts[i][1] : (pts[i].close != null ? pts[i].close : pts[i].value);
      if (isFinite(v)) samp.push(v);
    }
    if (samp.length < 2) return "";
    var lo = Math.min.apply(null, samp), hi = Math.max.apply(null, samp), span = (hi - lo) || 1;
    var d = samp.map(function (v, k) {
      var x = (k / (samp.length - 1)) * 200;
      var y = 36 - ((v - lo) / span) * 32;
      return (k ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1);
    }).join("");
    return '<svg class="spark" viewBox="0 0 200 40" preserveAspectRatio="none" aria-hidden="true"><path d="' + d + '" fill="none" stroke="var(--accent-stroke)" stroke-width="1.6"/></svg>';
  }
  function renderPinCharts() {
    var sec = $("ovPinChartsSec"), box = $("ovPinCharts");
    if (!sec || !box) return;
    var ids = B.load().pinCharts || [];
    var cat = B.chartCatalog || [];
    var byId = Object.create(null);
    cat.forEach(function (c) { byId[c.id] = c; });
    var valid = ids.filter(function (id) { return !!byId[id]; });
    sec.hidden = !valid.length;
    if (!valid.length) { box.innerHTML = ""; return; }
    box.innerHTML = valid.map(function (id) {
      var c = byId[id];
      return '<section class="card tile clickable" data-link="chart:' + esc(id) + '" tabindex="0" role="button">' +
        '<div class="pc-pin-head"><span class="t-label">' + esc(c.t) + '</span><button class="btn icon pc-unpin" type="button" data-unpin-chart="' + esc(id) + '" aria-label="Unpin ' + esc(c.t) + '" title="Unpin">×</button></div>' +
        '<div class="t-big" id="ovpc-v-' + esc(id) + '">—</div>' +
        '<div class="t-sub" id="ovpc-s-' + esc(id) + '">' + esc(c.d || "") + '</div>' +
        '<div id="ovpc-g-' + esc(id) + '"></div></section>';
    }).join("");
    valid.forEach(function (id) {
      var c = byId[id];
      c.compute("1year").then(function (res) {
        var pts = res && res.primary || [];
        if (!pts.length) return;
        var last = pts[pts.length - 1];
        var val = Array.isArray(last) ? last[1] : (last.close != null ? last.close : last.value);
        var vEl = $("ovpc-v-" + id), gEl = $("ovpc-g-" + id);
        if (vEl && isFinite(val)) vEl.textContent = c.fmt ? c.fmt(val) : F.fixed(val, 2);
        if (gEl) gEl.innerHTML = miniSparkSvg(pts);
      }).catch(function () {});
    });
  }
  $("ovPinCharts").addEventListener("click", function (e) {
    var u = e.target.closest("[data-unpin-chart]");
    if (!u) return;
    e.stopPropagation();
    var id = u.dataset.unpinChart;
    var next = (B.load().pinCharts || []).filter(function (x) { return x !== id; });
    B.save({ pinCharts: next });
    renderPinCharts();
    B.toast("Unpinned chart");
  });
  B.on("pincharts", renderPinCharts);
  B.on("view", function (v) {
    if (v !== "overview") return;
    setTimeout(function () { B.thumb($("ovRange")); var r = $("ovRange"), on = r.querySelector("[aria-pressed=true]"); if (on) r.scrollLeft = Math.max(0, on.offsetLeft - (r.clientWidth - on.offsetWidth) / 2); renderChart(); renderHeat(); render(); renderPinCharts(); }, 20);
  });
  window.addEventListener("resize", function () { queueChart(); });
  setInterval(function () { if (B.view === "overview" && !document.hidden) { if (INTRA[range]) loadIntra(range); else queueChart(); } }, 60000);
  setInterval(function () { if (B.view === "overview" && !document.hidden) render(); }, 15000);
})();
