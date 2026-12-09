/* Bitline network: mining pool share, difficulty history, mempool fee levels, top Lightning nodes, and protocol/node health. */
(function () {
  "use strict";
  var B = window.Bitline, $ = B.$, F = B.fmt, esc = B.esc;
  var root = $("netGrid");
  if (!root) return;
  function API() { return B.chainApi ? B.chainApi() : "https://mempool.space/api"; }

  function card(id, title, sub, extraHead) {
    var el = document.createElement("section");
    el.className = "card cc net"; el.id = id;
    el.innerHTML = '<div class="cc-head"><div><h3>' + esc(title) + '</h3><span class="cc-sub">' + esc(sub) + '</span></div>' + (extraHead || '') + '<span class="cc-val"><span class="cc-note"></span></span></div><div class="net-body"><div class="loading" data-s="padding:20px"><span class="spinner"></span>Loading</div></div>';
    root.appendChild(el);
    return { el: el, body: el.querySelector(".net-body"), note: el.querySelector(".cc-note"), sub: el.querySelector(".cc-sub") };
  }
  var POOL_RANGES = [["24h", "24H"], ["1w", "1W"], ["1m", "1M"], ["1y", "1Y"], ["all", "All"]];
  var POOL_LABELS = { "24h": "past 24 hours", "1w": "past week", "1m": "past month", "1y": "past year", all: "all time" };
  var poolRange = B.load().poolRange || "1w";
  if (!POOL_LABELS[poolRange]) poolRange = "1w";
  var poolSeg = '<div class="seg net-seg" id="poolRange" role="group" aria-label="Mining pool timeframe">' +
    POOL_RANGES.map(function (r) { return '<button type="button" data-pr="' + r[0] + '" aria-pressed="' + (r[0] === poolRange) + '">' + r[1] + '</button>'; }).join("") + '</div>';

  var pools = card("netPools", "Mining pools", "Share of blocks found, " + POOL_LABELS[poolRange], poolSeg);
  var diff = card("netDiff", "Difficulty adjustments", "Change at each retarget, newest on the right");
  var fee = card("netFee", "Mempool by fee rate", "Transaction weight waiting at each fee level");
  var lnRank = "connectivity";
  var lnSeg = '<div class="seg net-seg" id="lnRank" role="group" aria-label="Lightning node ranking">' +
    '<button type="button" data-lr="connectivity" aria-pressed="true">Channels</button><button type="button" data-lr="liquidity" aria-pressed="false">Capacity</button></div>';
  var nodes = card("netNodes", "Top Lightning nodes", "Tap a node to inspect capacity & open channels", lnSeg);

  function failed(c) { if (!c.has) c.body.innerHTML = '<div class="loading" data-s="padding:20px">Couldn\'t load this right now. It will retry.</div>'; }

  function loadPools() {
    var pr = poolRange;
    pools.sub.textContent = "Share of blocks found, " + POOL_LABELS[pr];
    B.getJSON(API() + "/v1/mining/pools/" + pr).then(function (j) {
      if (pr !== poolRange) return;
      var total = j.blockCount || (j.pools || []).reduce(function (s, p) { return s + p.blockCount; }, 0), top = (j.pools || []).slice(0, 10);
      if (!top.length || !total) throw 0;
      var max = top[0].blockCount / total;
      pools.body.innerHTML = '<div class="bars">' + top.map(function (p) {
        var sh = p.blockCount / total;
        return '<div class="bar-row"><span class="bn">' + esc(p.name) + '</span><i class="bt"><u data-s="width:' + (sh / max * 100).toFixed(1) + '%"></u></i><b>' + (sh * 100).toFixed(1) + '%</b><span class="bc">' + F.int(p.blockCount) + ' blocks</span></div>';
      }).join("") + '</div>';
      pools.has = true; pools.note.textContent = F.int(total) + " blocks";
    }).catch(function () { failed(pools); });
  }
  $("poolRange").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-pr]"); if (!b) return;
    poolRange = b.dataset.pr; B.save({ poolRange: poolRange });
    [].forEach.call($("poolRange").children, function (x) { x.setAttribute("aria-pressed", String(x === b)); });
    last.pools = Date.now(); loadPools();
  });

  function loadDiff() {
    B.getJSON(API() + "/v1/mining/difficulty-adjustments").then(function (j) {
      var rows = (j || []).slice(0, 24).reverse(); // [timestamp, height, difficulty, change]
      if (rows.length < 2) throw 0;
      var vals = rows.map(function (r) { return (r[3] - 1) * 100; }), m = Math.max.apply(null, vals.map(Math.abs)) || 1; // the API gives a ratio; convert to percent
      diff.body.innerHTML = '<div class="hist">' + rows.map(function (r) {
        var v = (r[3] - 1) * 100, h = Math.max(2, Math.abs(v) / m * 50);
        return '<div class="hcol" title="' + esc(new Date(r[0] * 1000).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" }) + ": " + F.pct(v)) + '"><span class="hpos">' + (v >= 0 ? '<u class="pos" data-s="height:' + h + '%"></u>' : "") + '</span><span class="hneg">' + (v < 0 ? '<u class="neg" data-s="height:' + h + '%"></u>' : "") + '</span></div>';
      }).join("") + '</div><div class="hist-foot"><span>' + esc(new Date(rows[0][0] * 1000).toLocaleDateString([], { month: "short", year: "numeric" })) + '</span><span>Last: <b class="' + (vals[vals.length - 1] >= 0 ? "pos" : "neg") + '">' + F.pct(vals[vals.length - 1]) + '</b></span><span>' + esc(new Date(rows[rows.length - 1][0] * 1000).toLocaleDateString([], { month: "short", year: "numeric" })) + '</span></div>';
      diff.has = true;
    }).catch(function () { failed(diff); });
  }

  var EDGES = [0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 30, 40, 50, 75, 100, 150, 200, 300, 500, 1000, Infinity];
  function loadFee() {
    B.getJSON(API() + "/mempool").then(function (j) {
      var h = j.fee_histogram || [];
      if (!h.length) throw 0;
      var buckets = EDGES.slice(0, -1).map(function (lo, i) { return { lo: lo, hi: EDGES[i + 1], v: 0 }; });
      h.forEach(function (p) { for (var i = buckets.length - 1; i >= 0; i--) if (p[0] >= buckets[i].lo) { buckets[i].v += p[1]; return; } buckets[0].v += p[1]; });
      var max = Math.max.apply(null, buckets.map(function (b) { return b.v; })) || 1;
      fee.body.innerHTML = '<div class="fbars">' + buckets.map(function (b) {
        var tip = (b.lo === 0 ? "under 1" : F.rate(b.lo) + (b.hi === Infinity ? "+" : "–" + F.rate(b.hi))) + " sat/vB: " + F.vb(b.v);
        return '<div class="fb" title="' + esc(tip) + '"><u data-s="height:' + Math.max(1, b.v / max * 100).toFixed(1) + '%;background:' + B.feeColor(b.lo) + '"></u></div>';
      }).join("") + '</div><div class="hist-foot"><span>under 1 sat/vB</span><span>fee rate →</span><span>1000+</span></div>';
      fee.has = true; fee.note.textContent = F.vb(j.vsize) + " · " + F.int(j.count) + " tx";
    }).catch(function () { failed(fee); });
  }

  var lnCache = [], lnQuery = "";
  function renderLnTable(list) {
    var wrap = $("lnTblWrap");
    if (!wrap) return;
    lnCache = list || [];
    if (!lnCache.length) {
      wrap.innerHTML = '<div class="empty">No matching Lightning nodes found.</div>';
      return;
    }
    wrap.innerHTML = '<div class="tbl-x"><table class="table"><thead><tr><th>Node</th><th class="r">Channels</th><th class="r">Capacity</th></tr></thead><tbody>' + lnCache.map(function (n, idx) {
      var pk = n.publicKey || n.public_key || "";
      return '<tr data-ln="' + idx + '" tabindex="0" role="button"><td>' + esc(n.alias || pk.slice(0, 12)) + '</td><td class="r">' + F.int(n.channels || 0) + '</td><td class="r">' + F.fixed((n.capacity || 0) / 1e8, 2) + ' BTC</td></tr>';
    }).join("") + '</tbody></table></div>';
  }
  function ensureLnShell() {
    if ($("lnTblWrap")) return;
    nodes.body.innerHTML = '<form class="tr-bar" id="lnSearchForm" autocomplete="off">' +
      '<input id="lnSearch" class="tr-search" type="search" placeholder="Search Lightning alias or pubkey…" value="' + esc(lnQuery) + '" aria-label="Search Lightning nodes">' +
      '<button type="submit" class="btn tr-more">Search</button></form><div id="lnTblWrap"></div>';
    $("lnSearchForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var q = ($("lnSearch").value || "").trim();
      var sec = B.looksLikeSecret && B.looksLikeSecret(q);
      if (sec) {
        $("lnSearch").value = "";
        lnQuery = "";
        B.toast(sec === "seed" ? "Refused: never paste a recovery seed phrase here." : "Refused: never paste a private key here.");
        return;
      }
      lnQuery = q;
      if (!q) { loadNodes(); return; }
      if (/^(02|03)[0-9a-fA-F]{64}$/.test(q) && B.openLnNode) { B.openLnNode(q.toLowerCase()); return; }
      var wrap = $("lnTblWrap");
      if (wrap) wrap.innerHTML = '<div class="loading" data-s="padding:14px"><span class="spinner"></span>Searching Lightning…</div>';
      B.chain.lnSearch(q).then(function (res) {
        var list = (res && Array.isArray(res.nodes) ? res.nodes : Array.isArray(res) ? res : []).slice(0, 10);
        renderLnTable(list);
      }).catch(function () {
        if (wrap) wrap.innerHTML = '<div class="empty">Lightning search unavailable right now.</div>';
      });
    });
    $("lnSearch").addEventListener("search", function () {
      if (!this.value.trim() && lnQuery) { lnQuery = ""; loadNodes(); }
    });
  }
  function loadNodes() {
    var rk = lnRank;
    B.chain.lnRankings(rk).then(function (j) {
      if (rk !== lnRank) return;
      var top = (j || []).slice(0, 10);
      if (!top.length) throw 0;
      ensureLnShell();
      renderLnTable(top);
      nodes.has = true;
    }).catch(function () { failed(nodes); });
  }
  $("lnRank").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-lr]"); if (!b) return;
    lnRank = b.dataset.lr; lnQuery = "";
    if ($("lnSearch")) $("lnSearch").value = "";
    [].forEach.call($("lnRank").children, function (x) { x.setAttribute("aria-pressed", String(x === b)); });
    last.nodes = Date.now(); loadNodes();
  });
  nodes.body.addEventListener("click", function (e) {
    var tr = e.target.closest("tr[data-ln]"); if (!tr) return;
    var n = lnCache[+tr.dataset.ln];
    if (n && B.openLnNode) B.openLnNode(n.publicKey || n.public_key, n);
  });
  nodes.body.addEventListener("keydown", function (e) {
    if (e.key !== "Enter" && e.key !== " ") return;
    var tr = e.target.closest("tr[data-ln]"); if (!tr) return;
    e.preventDefault();
    var n = lnCache[+tr.dataset.ln];
    if (n && B.openLnNode) B.openLnNode(n.publicKey || n.public_key, n);
  });

  var clients = card("netClients", "Reachable full nodes", "Bitcoin Core, Knots & Tor distribution (Bitnodes)");
  var trSeg = '<div class="seg net-seg" id="trTab" role="group" aria-label="Treasury category">' +
    '<button type="button" data-tr="companies" aria-pressed="true">Companies</button><button type="button" data-tr="sovereigns" aria-pressed="false">Sovereigns</button></div>';
  var treasuries = card("netTreasuries", "Bitcoin treasuries", "Public companies & sovereign holdings", trSeg);
  var etfCard = card("netEtfs", "US Spot Bitcoin ETFs", "Daily price, volume & expense ratio");

  function loadClients() {
    fetch("data/protocol.json").then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (j) {
      var n = j && j.nodes;
      if (!n || !n.total || !Array.isArray(n.clients) || !n.clients.length) throw 0;
      var max = n.clients[0][1] || 1;
      var torPct = (n.tor / n.total * 100).toFixed(1);
      var corePct = (n.core / n.total * 100).toFixed(1);
      var knotsPct = (n.knots / n.total * 100).toFixed(1);
      clients.body.innerHTML = '<div class="net-kpis">' +
        '<div><span>Reachable</span><b>' + F.int(n.total) + '</b></div>' +
        '<div><span>Bitcoin Core</span><b>' + corePct + '%</b></div>' +
        '<div><span>Bitcoin Knots</span><b>' + knotsPct + '%</b></div>' +
        '<div><span>Tor (.onion)</span><b>' + torPct + '%</b></div></div>' +
        '<div class="bars">' + n.clients.slice(0, 8).map(function (c) {
          return '<div class="bar-row"><span class="bn">' + esc(c[0]) + '</span><i class="bt"><u data-s="width:' + (c[1] / max * 100).toFixed(1) + '%"></u></i><b>' + c[1].toFixed(1) + '%</b><span class="bc">' + F.int(c[2]) + '</span></div>';
        }).join("") + '</div>';
      clients.has = true;
      clients.note.textContent = F.int(n.total) + " nodes";
    }).catch(function () { failed(clients); });
  }

  var trMode = "companies", trData = null, trQuery = "", trShowAll = false, etfTotalBtc = null;
  function fmtCompactUsd(val) {
    if (!(val > 0)) return "—";
    return val >= 1e9 ? F.usd0(val / 1e9) + "B" : val >= 1e6 ? F.usd0(val / 1e6) + "M" : F.usd0(val);
  }
  function renderTreasuryRows() {
    var wrap = $("trTblWrap");
    if (!wrap || !trData) return;
    var spot = B.spot();
    if (trMode === "sovereigns") {
      var sov = trData.sovereigns || [];
      wrap.innerHTML = '<div class="tbl-x"><table class="table"><thead><tr><th>Country</th><th class="r">BTC</th><th class="r">Value</th><th class="r hide-s">% 21M</th></tr></thead><tbody>' +
        sov.map(function (c) {
          var v = spot ? fmtCompactUsd(c.btc * spot) : "—";
          return '<tr><td><b>' + esc(c.name) + '</b><div class="pf-note">' + esc(c.note || "") + '</div></td><td class="r">' + F.int(c.btc) + '</td><td class="r">' + v + '</td><td class="r hide-s">' + (c.btc / 21e6 * 100).toFixed(2) + '%</td></tr>';
        }).join("") + '</tbody></table></div>';
      return;
    }
    var q = trQuery.trim().toLowerCase();
    var all = (trData.companies || []).filter(function (c) {
      if (!q) return true;
      return (c.name || "").toLowerCase().indexOf(q) >= 0 || (c.symbol || "").toLowerCase().indexOf(q) >= 0;
    });
    var list = (trShowAll || q) ? all : all.slice(0, 10);
    if (!list.length) {
      wrap.innerHTML = '<div class="empty">No matching public companies.</div>';
      return;
    }
    wrap.innerHTML = '<div class="tbl-x"><table class="table"><thead><tr><th>Company</th><th class="r">BTC</th><th class="r">Value</th><th class="r hide-s">Avg cost</th><th class="r hide-s">P&amp;L</th></tr></thead><tbody>' +
      list.map(function (c) {
        var val = spot ? c.btc * spot : c.valueUsd;
        var avg = c.entryUsd > 0 && c.btc > 0 ? c.entryUsd / c.btc : null;
        var pnl = avg && spot ? ((spot - avg) / avg) * 100 : (avg && c.valueUsd > 0 ? ((c.valueUsd - c.entryUsd) / c.entryUsd) * 100 : null);
        var pc = pnl != null ? (pnl > 0 ? "pos" : pnl < 0 ? "neg" : "") : "";
        return '<tr><td title="' + esc(c.name) + '"><b>' + esc(c.name) + '</b>' + (c.symbol ? ' <span class="muted">' + esc(c.symbol.split(".")[0]) + '</span>' : '') +
          '</td><td class="r">' + F.int(c.btc) +
          '</td><td class="r">' + fmtCompactUsd(val) +
          '</td><td class="r hide-s">' + (avg ? F.usd0(avg) : "—") +
          '</td><td class="r hide-s ' + pc + '">' + (pnl != null ? F.pct(pnl, 1) : "—") + '</td></tr>';
      }).join("") + '</tbody></table></div>';
  }
  function renderTreasuries() {
    if (!trData) return;
    var spot = B.spot();
    var sov = trData.sovereigns || [];
    var sovTot = sov.reduce(function (s, x) { return s + (x.btc || 0); }, 0);
    var mstr = (trData.companies || []).filter(function (c) { return /^MSTR\b/i.test(c.symbol || "") || /strategy/i.test(c.name || ""); })[0];
    var mstrAvg = mstr && mstr.entryUsd > 0 && mstr.btc > 0 ? mstr.entryUsd / mstr.btc : null;
    var mstrPnl = mstrAvg && spot ? ((spot - mstrAvg) / mstrAvg) * 100 : null;
    var kpis = '<div class="net-kpis">' +
      '<div><span>Public cos</span><b>' + F.int(trData.totalPublicBtc) + ' BTC</b></div>' +
      '<div><span>Sovereigns</span><b>' + F.int(sovTot) + ' BTC</b></div>' +
      '<div><span>Spot ETFs</span><b>' + (etfTotalBtc ? F.int(etfTotalBtc) + ' BTC' : "—") + '</b></div>' +
      '<div><span>MSTR avg cost</span><b>' + (mstrAvg ? F.usd0(mstrAvg) + (mstrPnl != null ? ' <small class="' + (mstrPnl >= 0 ? "pos" : "neg") + '">' + F.pct(mstrPnl, 0) + '</small>' : "") : "—") + '</b></div></div>';
    var bar = trMode === "companies"
      ? '<div class="tr-bar"><input id="trSearch" class="tr-search" type="search" placeholder="Filter 30 companies or ticker…" value="' + esc(trQuery) + '" aria-label="Filter treasury companies">' +
        '<button type="button" class="btn tr-more" id="trAll">' + (trShowAll ? "Top 10" : "Show all " + (trData.companies || []).length) + '</button></div>'
      : "";
    treasuries.body.innerHTML = kpis + bar + '<div id="trTblWrap"></div>';
    if ($("trSearch")) {
      $("trSearch").addEventListener("input", function () { trQuery = this.value; renderTreasuryRows(); });
    }
    if ($("trAll")) {
      $("trAll").addEventListener("click", function () {
        trShowAll = !trShowAll;
        this.textContent = trShowAll ? "Top 10" : "Show all " + (trData.companies || []).length;
        renderTreasuryRows();
      });
    }
    renderTreasuryRows();
    treasuries.note.textContent = trMode === "sovereigns"
      ? F.int(sovTot) + " BTC"
      : F.int(trData.totalPublicBtc) + " BTC (" + F.fixed(trData.totalPublicBtc / 21e6 * 100, 1) + "%)";
  }
  function loadTreasuries() {
    fetch("data/treasuries.json").then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (j) {
      if (!j || !Array.isArray(j.companies) || !j.companies.length) throw 0;
      trData = j; treasuries.has = true; renderTreasuries();
    }).catch(function () { failed(treasuries); });
  }
  $("trTab").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-tr]"); if (!b) return;
    trMode = b.dataset.tr;
    [].forEach.call($("trTab").children, function (x) { x.setAttribute("aria-pressed", String(x === b)); });
    renderTreasuries();
  });

  function etfFlowsHtml(agg) {
    if (!agg) return "";
    var flows = [];
    if (Array.isArray(agg.flows) && agg.flows.length >= 5) {
      flows = agg.flows.slice(-30);
    } else if (Array.isArray(agg.holdings) && agg.holdings.length >= 6) {
      var h = agg.holdings.slice(-31);
      for (var i = 1; i < h.length; i++) flows.push([h[i][0], h[i][1] - h[i - 1][1]]);
    }
    if (!flows.length) return "";
    var net30 = flows.reduce(function (s, p) { return s + p[1]; }, 0);
    var maxAbs = Math.max.apply(null, flows.map(function (p) { return Math.abs(p[1]); })) || 1;
    var subBtc = B.subsidy ? B.subsidy((B.tip && B.tip.height) || 900000) / 1e8 : 3.125;
    var mined30 = flows.length * 144 * subBtc;
    var ratio = mined30 > 0 ? net30 / mined30 : 0;
    var nc = net30 >= 0 ? "pos" : "neg";
    var sign = net30 >= 0 ? "+" : "−";
    var d0 = new Date(flows[0][0] * 1000).toLocaleDateString([], { month: "short", day: "numeric" });
    var d1 = new Date(flows[flows.length - 1][0] * 1000).toLocaleDateString([], { month: "short", day: "numeric" });
    return '<div class="etf-flow-wrap" id="etfFlowBar"><div class="etf-flow-head">' +
      '<span class="muted">30D net ETF flow</span>' +
      '<b class="' + nc + '">' + sign + F.int(Math.round(Math.abs(net30))) + ' BTC</b>' +
      '<span class="muted">' + (ratio >= 0 ? "+" : "−") + Math.abs(ratio).toFixed(1) + '× mined (' + F.int(Math.round(mined30)) + ' BTC)</span></div>' +
      '<div class="etf-bars">' + flows.map(function (p) {
        var v = p[1], pct = Math.max(4, Math.abs(v) / maxAbs * 100).toFixed(1);
        var tip = new Date(p[0] * 1000).toLocaleDateString([], { month: "short", day: "numeric" }) + ": " + (v >= 0 ? "+" : "−") + F.int(Math.round(Math.abs(v))) + " BTC";
        return '<div class="etf-col" title="' + esc(tip) + '"><span class="etf-pos">' + (v > 0 ? '<u class="pos" data-s="height:' + pct + '%"></u>' : "") + '</span><span class="etf-neg">' + (v < 0 ? '<u class="neg" data-s="height:' + pct + '%"></u>' : "") + '</span></div>';
      }).join("") + '</div><div class="etf-flow-foot"><span>' + esc(d0) + '</span><span>daily BTC flow</span><span>' + esc(d1) + '</span></div></div>';
  }

  function loadEtfs() {
    Promise.all([
      fetch("data/etf-issuers.json").then(function (r) { if (!r.ok) throw 0; return r.json(); }),
      fetch("data/etf.json").then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
    ]).then(function (arr) {
      var j = arr[0], agg = arr[1];
      var list = (j && j.issuers || []).slice(0, 10);
      if (!list.length) throw 0;
      var totalVol = list.reduce(function (s, x) { return s + (x.dollarVolUsd || 0); }, 0);
      var lastBtc = agg && Array.isArray(agg.holdings) && agg.holdings.length ? agg.holdings[agg.holdings.length - 1][1] : null;
      etfTotalBtc = lastBtc;
      if (trData) renderTreasuries();
      etfCard.body.innerHTML = etfFlowsHtml(agg) +
        '<div class="tbl-x"><table class="table"><thead><tr><th>Ticker</th><th class="r">Price</th><th class="r">1D</th><th class="r hide-s">Volume</th><th class="r hide-s">Fee</th></tr></thead><tbody>' +
        list.map(function (x) {
          var cc = x.changePct > 0 ? "pos" : x.changePct < 0 ? "neg" : "";
          var dv = x.dollarVolUsd >= 1e9 ? "$" + (x.dollarVolUsd / 1e9).toFixed(2) + "B" : x.dollarVolUsd >= 1e6 ? "$" + (x.dollarVolUsd / 1e6).toFixed(1) + "M" : "$" + F.int(x.dollarVolUsd);
          return '<tr><td><b>' + esc(x.ticker) + '</b> <span class="muted">' + esc(x.issuer) + '</span></td><td class="r">$' + F.fixed(x.price, 2) + '</td><td class="r ' + cc + '">' + (x.changePct != null ? F.pct(x.changePct, 2) : "—") + '</td><td class="r hide-s">' + dv + '</td><td class="r hide-s">' + F.fixed(x.feePct, 2) + '%</td></tr>';
        }).join("") + '</tbody></table></div>';
      etfCard.has = true;
      etfCard.note.textContent = (lastBtc ? F.int(lastBtc) + " BTC total · " : "") + (totalVol >= 1e9 ? "$" + (totalVol / 1e9).toFixed(2) + "B vol" : "$" + Math.round(totalVol / 1e6) + "M vol");
    }).catch(function () { failed(etfCard); });
  }

  var last = { pools: 0, diff: 0, fee: 0, nodes: 0, local: 0 };
  function run() {
    var now = Date.now();
    if (!fee.has || now - last.fee > 55e3) { last.fee = now; loadFee(); }
    if (!pools.has || now - last.pools > 5 * 60e3) { last.pools = now; loadPools(); }
    if (!diff.has || now - last.diff > 5 * 60e3) { last.diff = now; loadDiff(); }
    if (!nodes.has || now - last.nodes > 5 * 60e3) { last.nodes = now; loadNodes(); }
    if (!clients.has || now - last.local > 15 * 60e3) { last.local = now; loadClients(); loadTreasuries(); loadEtfs(); }
    $("netStamp").textContent = "Updated " + new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  B.on("node", function () { last = { pools: 0, diff: 0, fee: 0, nodes: 0, local: last.local }; if (B.view === "charts") run(); });
  B.on("price", function () { var inp = $("trSearch"); if (B.view === "charts" && trData && (!inp || document.activeElement !== inp)) renderTreasuryRows(); });
  B.on("view", function (v) { if (v === "charts") run(); });
  setInterval(function () { if (B.view === "charts" && !document.hidden) run(); }, 30e3);
  document.addEventListener("visibilitychange", function () { if (!document.hidden && B.view === "charts") run(); });
})();
