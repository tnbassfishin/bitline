/* Bitline tools: portfolio (kept only in this browser) and calculators: what-if, fees, mining and a share card. */
(function () {
  "use strict";
  var B = window.Bitline, C = B.chain, S = B.stats, $ = B.$, F = B.fmt, esc = B.esc;
  function num(id) { var v = parseFloat(String(($(id) || {}).value || "").replace(/,/g, "")); return isNaN(v) ? NaN : v; }
  function today() { return new Date().toISOString().slice(0, 10); }
  function ts(d) { return Date.parse(d + "T12:00:00Z") / 1000; }
  function money(usd) { return F.usd(usd); }              // converted to the display currency
  function cls(n) { return n > 0 ? "pos" : n < 0 ? "neg" : ""; }
  function sgn(n, f) { return (n > 0 ? "+" : n < 0 ? "−" : "") + f(Math.abs(n)); }
  function lineChart(series, w, h) { // series: [{pts:[[t,v]], color, area}] → svg string
    var all = [].concat.apply([], series.map(function (s) { return s.pts; }));
    if (all.length < 2) return "";
    var t0 = Math.min.apply(null, all.map(function (p) { return p[0]; })), t1 = Math.max.apply(null, all.map(function (p) { return p[0]; }));
    var v1 = Math.max.apply(null, all.map(function (p) { return p[1]; })) * 1.05 || 1;
    function X(t) { return (t - t0) / (t1 - t0 || 1) * w; } function Y(v) { return h - v / v1 * h; }
    return '<svg viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none" class="tl-svg" aria-hidden="true">' + series.map(function (s) {
      var d = s.pts.map(function (p, i) { return (i ? "L" : "M") + X(p[0]).toFixed(1) + " " + Y(p[1]).toFixed(1); }).join("");
      return (s.area ? '<path d="' + d + "L" + w + " " + h + "L0 " + h + 'Z" fill="' + s.color + '" opacity=".14"/>' : "") + '<path d="' + d + '" fill="none" stroke="' + s.color + '" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>';
    }).join("") + '</svg>';
  }
  function field(id, label, extra) { return '<label class="fld"><span>' + label + '</span>' + extra.replace("ID", id) + '</label>'; }
  function stat(label, value, sub, c) { return '<div class="stat2"><span>' + label + '</span><b class="' + (c || "") + '">' + value + '</b>' + (sub ? '<em>' + sub + '</em>' : "") + '</div>'; }

  /* ───────────── Portfolio ───────────── */
  var pf = Array.isArray(B.load().portfolio) ? B.load().portfolio : [], editId = null, pfBench = false;
  function pfSave() { B.save({ portfolio: pf }); }
  var vp = $("v-portfolio");
  vp.innerHTML = '<div class="stack"><div class="pf-print-hdr" id="pfPrintMeta"></div>' +
    '<section class="card"><div class="card-head"><h2>Your holdings</h2><div class="pf-tools"><button class="btn" id="pfBenchBtn" type="button" aria-pressed="false">Compare vs weekly DCA</button></div></div><div class="stat-row" id="pfStats"></div><div class="tl" id="pfChart"></div></section>' +
    '<section class="card"><div class="card-head"><h2 id="pfFormTitle">Add a transaction</h2><span class="muted" id="pfHint"></span></div><form class="form" id="pfForm" autocomplete="off">' +
    field("pfType", "Type", '<select id="ID"><option value="buy">Bought</option><option value="sell">Sold</option></select>') +
    field("pfDate", "Date", '<input id="ID" type="date" max="' + today() + '" value="' + today() + '">') +
    field("pfAmt", "Amount", '<input id="ID" type="text" inputmode="decimal" placeholder="0.01" aria-describedby="pfHint">') +
    field("pfUnit", "Unit", '<select id="ID"><option value="btc">BTC</option><option value="sat">sats</option></select>') +
    field("pfPrice", "Price per bitcoin (USD)", '<input id="ID" type="text" inputmode="decimal" placeholder="Filled in from history">') +
    field("pfNote", "Note (optional)", '<input id="ID" type="text" maxlength="60" placeholder="e.g. Monthly DCA">') +
    '<button class="btn primary" id="pfSubmit" type="submit">Add</button><button class="btn" id="pfCancel" type="button" hidden>Cancel</button></form></section>' +
    '<section class="card"><div class="card-head"><h2>Transactions</h2><div class="pf-tools"><button class="btn" id="pfPrint" type="button">Print / PDF audit</button><button class="btn" id="pfExport" type="button">Export</button><label class="btn" for="pfImport">Import JSON</label><input id="pfImport" type="file" accept="application/json" hidden><label class="btn" for="pfCsvIn">Import CSV</label><input id="pfCsvIn" type="file" accept=".csv,text/csv" hidden></div></div><div id="pfList"></div></section>' +
    '<section class="card"><div class="card-head"><h2>Watchlist</h2><span class="muted">Addresses and wallets you follow, read only</span></div><form class="form" id="wlForm" autocomplete="off"><label class="fld"><span>Address, wallet key or multisig descriptor</span><input id="wlAddr" type="text" spellcheck="false" placeholder="bc1…, zpub… or wsh(sortedmulti(…))"></label><label class="fld"><span>Label (optional)</span><input id="wlName" type="text" maxlength="30"></label><label class="fld"><span>Address type (plain xpub only)</span><select id="wlType"><option value="">Legacy (1…)</option><option value="p2wpkh">Native SegWit (bc1q…)</option><option value="p2sh-p2wpkh">Wrapped SegWit (3…)</option><option value="p2tr">Taproot (bc1p…)</option></select></label><button class="btn primary" type="submit">Add</button></form><div id="wlList"></div><h3 class="wl-h">Recent activity</h3><div id="wlAct"></div><p class="muted" id="wlPrivacy" data-s="margin:10px 0 0;font-size:12px"></p></section></div>';

  function holdings() {
    var btc = 0, spent = 0, bought = 0, boughtBtc = 0;
    pf.forEach(function (e) { btc += e.btc; if (e.btc > 0) { bought += e.btc * e.price; boughtBtc += e.btc; } spent += e.btc * e.price; });
    return { btc: btc, net: spent, avg: boughtBtc ? bought / boughtBtc : null };
  }
  function pfRenderChart() {
    var el = $("pfChart"), hist = S.history;
    if (!el) return;
    if (!pf.length || !hist || hist.length < 2) { el.innerHTML = ""; return; }
    var sorted = pf.slice().sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    var t0 = ts(sorted[0].date), now = Math.floor(Date.now() / 1000), tEnd = Math.max(now, t0);
    var spot = B.spot() || hist[hist.length - 1][1];
    var times = [];
    hist.forEach(function (p) { if (p[0] >= t0) times.push([p[0], p[1]]); });
    if (!times.length || times[0][0] > t0) times.unshift([t0, S.priceAt(t0) || sorted[0].price]);
    if (times[times.length - 1][0] < tEnd) times.push([tEnd, spot]);
    else times[times.length - 1] = [times[times.length - 1][0], spot];
    if (times.length < 2) times.unshift([t0 - 86400, times[0][1]]);
    var pts = [], invPts = [], btc = 0, net = 0, j = 0;
    for (var i = 0; i < times.length; i++) {
      var t = times[i][0], pr = times[i][1];
      while (j < sorted.length && (ts(sorted[j].date) <= t || i === times.length - 1)) {
        btc += sorted[j].btc; net += sorted[j].btc * sorted[j].price; j++;
      }
      pts.push([t, Math.max(0, btc * pr)]);
      invPts.push([t, Math.max(0, net)]);
    }
    var series = [{ pts: pts, color: "var(--up)", area: true }, { pts: invPts, color: "var(--label-3)" }];
    var benchKey = "";
    if (pfBench && net > 0) {
      // Simulate investing the exact same net USD in equal weekly buys from t0 to tEnd
      var weeks = Math.max(1, Math.floor((tEnd - t0) / (7 * 86400)) + 1);
      var perWk = net / weeks, dcaBtc = 0, nextW = t0, benchPts = [];
      for (var k = 0; k < times.length; k++) {
        var tk = times[k][0], pk = times[k][1];
        while (nextW <= tk && nextW <= tEnd && dcaBtc * 0 === 0) {
          var wp = S.priceAt(nextW) || pk;
          if (wp > 0) dcaBtc += perWk / wp;
          nextW += 7 * 86400;
        }
        benchPts.push([tk, Math.max(0, dcaBtc * pk)]);
      }
      series.push({ pts: benchPts, color: "var(--accent)" });
      var endPort = pts[pts.length - 1][1], endBench = benchPts[benchPts.length - 1][1];
      var diff = endPort - endBench, diffPct = endBench > 0 ? (diff / endBench) * 100 : 0;
      benchKey = '<span><i data-s="background:var(--accent)"></i>Weekly DCA benchmark (' + money(endBench) + ' · <b class="' + cls(diff) + '">' + sgn(diff, money) + ' / ' + F.pct(diffPct, 1) + '</b>)</span>';
    }
    var svg = lineChart(series, 800, 160);
    el.innerHTML = svg ? svg + '<div class="tl-key"><span><i data-s="background:var(--up)"></i>Value</span><span><i data-s="background:var(--label-3)"></i>Net invested</span>' + benchKey + '</div>' : "";
  }
  $("pfBenchBtn").addEventListener("click", function () {
    pfBench = !pfBench;
    this.setAttribute("aria-pressed", String(pfBench));
    pfRenderChart();
  });
  $("pfPrint").addEventListener("click", function () {
    var pm = $("pfPrintMeta"), p = B.spot();
    if (pm) pm.innerHTML = '<b>Bitline Cold-Storage &amp; Holdings Audit</b> · Generated ' + esc(new Date().toLocaleString()) + (p ? ' · Spot ' + F.usd0(p) : '') + ' · Public balances only (no private keys)';
    window.print();
  });
  function pfRender() {
    var h = holdings(), p = B.spot(), val = p ? h.btc * p : null, pl = val != null ? val - h.net : null;
    var satsFirst = B.isSatsFirst && B.isSatsFirst();
    var holdMain = satsFirst ? F.int(Math.round(h.btc * 1e8)) + " sats" : (+h.btc.toFixed(8)) + " BTC";
    var holdSub = satsFirst ? (+h.btc.toFixed(8)) + " BTC" : F.int(Math.round(h.btc * 1e8)) + " sats";
    $("pfStats").innerHTML = pf.length ? stat("Holdings", holdMain, holdSub) +
      stat("Value today", val != null ? money(val) : "—", p ? "at " + F.usd0(p) + " per bitcoin" : "") +
      stat("Net invested", money(h.net), "bought minus sold") +
      stat("Profit or loss", pl != null ? sgn(pl, money) : "—", pl != null && h.net > 0 ? F.pct(pl / h.net * 100, 1) : "", cls(pl)) +
      stat("Average buy price", h.avg ? F.usd0(h.avg) : "—", "per bitcoin") : '<div class="empty">Add what you bought or sold below to see its value, profit and average price.</div>';
    pfRenderChart();
    $("pfList").innerHTML = pf.length ? '<div class="tbl-x"><table class="table"><thead><tr><th>Date</th><th>Type</th><th class="r">Amount</th><th class="r hide-s">Price</th><th class="r hide-s">Now</th><th><span class="sr-only">Actions</span></th></tr></thead><tbody>' +
      pf.slice().sort(function (a, b) { return b.date < a.date ? -1 : 1; }).map(function (e) {
        var now = p ? (p / e.price - 1) * 100 * (e.btc > 0 ? 1 : -1) : null;
        var amtTxt = satsFirst ? F.int(Math.round(Math.abs(e.btc) * 1e8)) + ' sats' : F.fixed(Math.abs(e.btc), 8) + ' BTC';
        return '<tr><td>' + esc(e.date) + '</td><td>' + (e.btc > 0 ? "Bought" : "Sold") + (e.note ? '<div class="pf-note">' + esc(e.note) + '</div>' : '') + '</td><td class="r">' + amtTxt + '</td><td class="r hide-s">' + F.usd0(e.price) + '</td><td class="r hide-s ' + cls(now) + '">' + (now != null ? F.pct(now, 1) : "—") + '</td><td class="r"><span class="pf-act"><button class="btn icon" data-edit="' + esc(e.id) + '" type="button" aria-label="Edit this transaction" title="Edit"><svg aria-hidden="true"><use href="#i-edit"/></svg></button><button class="btn icon" data-del="' + esc(e.id) + '" type="button" aria-label="Remove this transaction" title="Remove">×</button></span></td></tr>';
      }).join("") + '</tbody></table></div>' : "";
    lotsRender();
    $("pfHint").textContent = "Prices are in US dollars, as that is what history is recorded in.";
  }
  // Tax-lot accounting: FIFO (default), LIFO, HIFO, or Average Cost
  var BASIS_NAMES = { fifo: "first in, first out", lifo: "last in, first out", hifo: "highest cost first", avg: "average cost" };
  var costBasis = B.load().costBasis || "fifo";
  if (!BASIS_NAMES[costBasis]) costBasis = "fifo";
  function lots(method) {
    method = method || costBasis;
    var open = [], sales = [], realized = { short: 0, long: 0 }, sorted = pf.slice().sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (b.btc > 0) - (a.btc > 0); });
    sorted.forEach(function (e) {
      if (e.btc > 0) { open.push({ date: e.date, btc: e.btc, price: e.price }); return; }
      var left = -e.btc;
      if (method === "avg") {
        var totBtc = open.reduce(function (s, l) { return s + l.btc; }, 0);
        if (totBtc <= 1e-12) return;
        var avgP = open.reduce(function (s, l) { return s + l.btc * l.price; }, 0) / totBtc;
        var q = Math.min(totBtc, left), ratio = q / totBtc;
        var oldest = open[0] ? open[0].date : e.date;
        var days = (ts(e.date) - ts(oldest)) / 86400, gain = q * (e.price - avgP);
        realized[days > 365 ? "long" : "short"] += gain;
        sales.push({ acquired: oldest, sold: e.date, btc: q, proceeds: q * e.price, basis: q * avgP, gain: gain, term: days > 365 ? "Long" : "Short" });
        open.forEach(function (l) { l.btc *= (1 - ratio); });
        open = open.filter(function (l) { return l.btc > 1e-12; });
        return;
      }
      while (left > 1e-12 && open.length) {
        var idx = 0;
        if (method === "lifo") idx = open.length - 1;
        else if (method === "hifo") {
          for (var k = 1; k < open.length; k++) if (open[k].price > open[idx].price) idx = k;
        }
        var l = open[idx], q2 = Math.min(l.btc, left), days2 = (ts(e.date) - ts(l.date)) / 86400, gain2 = q2 * (e.price - l.price);
        realized[days2 > 365 ? "long" : "short"] += gain2; l.btc -= q2; left -= q2;
        sales.push({ acquired: l.date, sold: e.date, btc: q2, proceeds: q2 * e.price, basis: q2 * l.price, gain: gain2, term: days2 > 365 ? "Long" : "Short" });
        if (l.btc <= 1e-12) open.splice(idx, 1);
      }
    });
    return { open: open, realized: realized, sales: sales };
  }
  function lotsRender() {
    var el = $("pfLots"), p = B.spot();
    if (!el) { el = document.createElement("div"); el.id = "pfLots"; $("pfList").parentNode.insertBefore(el, $("pfList").nextSibling); }
    if (!pf.length) { el.innerHTML = ""; return; }
    var L = lots(costBasis), now = Date.now() / 1000, unreal = 0;
    var rows = L.open.map(function (l) {
      var u = p ? l.btc * (p - l.price) : null, long = (now - ts(l.date)) / 86400 > 365; if (u != null) unreal += u;
      return '<tr><td>' + esc(l.date) + '</td><td class="r">' + F.fixed(l.btc, 8) + '</td><td class="r hide-s">' + F.usd0(l.price) + '</td><td class="r ' + cls(u) + '">' + (u != null ? sgn(u, money) : "—") + '</td><td class="r hide-s">' + (long ? "Long" : "Short") + '</td></tr>';
    }).join("");
    var seg = '<div class="seg" id="pfBasis" role="group" aria-label="Cost basis method">' +
      [["fifo", "FIFO"], ["lifo", "LIFO"], ["hifo", "HIFO"], ["avg", "Avg"]].map(function (m) {
        return '<button type="button" data-basis="' + m[0] + '" aria-pressed="' + (m[0] === costBasis) + '">' + m[1] + '</button>';
      }).join("") + '</div>';
    el.innerHTML = '<div class="lots-head"><h3 class="sub-title">Tax lots (' + esc(BASIS_NAMES[costBasis]) + ')</h3>' + seg + '</div><div class="stat-row">' +
      stat("Realized, held a year or less", sgn(L.realized.short, money), "", cls(L.realized.short)) + stat("Realized, held over a year", sgn(L.realized.long, money), "", cls(L.realized.long)) +
      stat("Unrealized", p ? sgn(unreal, money) : "—", "on what you still hold", cls(unreal)) + '</div>' +
      (rows ? '<div class="tbl-x"><table class="table"><thead><tr><th>Bought</th><th class="r">Left</th><th class="r hide-s">Price</th><th class="r">Unrealized</th><th class="r hide-s">Term</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : "") +
      '<div class="al-row" data-s="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button class="btn" id="pfCsvGains" type="button">Download realized gains (CSV)</button><button class="btn" id="pfCsvTx" type="button">Download all transactions (CSV)</button></div>' +
      '<p class="muted" data-s="font-size:12px;margin:8px 0 0">A simple estimate for your own records, not tax advice. Rules differ by country and by how you account for sales.</p>';
  }
  function r2(n) { return Math.round(n * 100) / 100; }
  document.addEventListener("click", function (e) {
    var bb = e.target && e.target.closest && e.target.closest("#pfBasis button[data-basis]");
    if (bb) {
      costBasis = bb.dataset.basis;
      B.save({ costBasis: costBasis });
      lotsRender();
      return;
    }
    var id = e.target && e.target.id;
    if (id === "pfCsvGains") {
      var L = lots(costBasis), rows = [["Date acquired", "Date sold", "Amount (BTC)", "Proceeds (USD)", "Cost basis (USD)", "Gain or loss (USD)", "Term"]];
      L.sales.forEach(function (x) { rows.push([x.acquired, x.sold, x.btc.toFixed(8), r2(x.proceeds), r2(x.basis), r2(x.gain), x.term]); });
      if (rows.length === 1) { B.toast("No sales to export yet."); return; }
      B.download("bitline-realized-gains-" + costBasis + ".csv", B.csv(rows), "text/csv"); B.toast("Saved (" + BASIS_NAMES[costBasis] + "); for your own records.");
    } else if (id === "pfCsvTx") {
      var t = [["Date", "Type", "Amount (BTC)", "Price (USD)", "Total (USD)", "Note"]];
      pf.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }).forEach(function (x) { t.push([x.date, x.btc > 0 ? "Buy" : "Sell", Math.abs(x.btc).toFixed(8), x.price, r2(Math.abs(x.btc) * x.price), x.note || ""]); });
      B.download("bitline-transactions.csv", B.csv(t), "text/csv");
    }
  });
  function updateWlPrivacy() {
    var el = $("wlPrivacy");
    if (!el) return;
    var label = B.nodeLabel ? B.nodeLabel() : "mempool.space";
    el.textContent = B.isCustomNode && B.isCustomNode()
      ? "Wallet lookups go to your custom node (" + label + "). Never paste a private key (xprv, yprv, zprv)."
      : "A wallet key shows every address you have used, so only follow keys you are comfortable with " + label + " seeing (or configure your own node in Customize). Never paste a private key (xprv, yprv, zprv).";
  }
  updateWlPrivacy();
  B.on("node", updateWlPrivacy);
  // ── Watchlist: live balance of addresses you follow (no keys, public data) ──
  var wl = (B.load().watchlist || []), wlData = {};
  function wlSave() { B.save({ watchlist: wl }); }
  // A wallet is followed by its extended public key: addresses are derived here, then looked up one by one
  var BELL = '<svg aria-hidden="true"><use href="#i-bell"/></svg>';
  var wScan = {};
  function wk(w) { return w.x + "|" + (w.t || ""); }
  function wlWalletRow(w, i) {
    var sc = wScan[wk(w)], p = B.spot(), bal = sc && sc.done ? sc.sats / 1e8 : null;
    if (bal != null) wlTotal += bal;
    var kind = sc && sc.type === "multi" ? "multisig" : { "p2wpkh": "native SegWit", "p2sh-p2wpkh": "wrapped SegWit", "p2pkh": "legacy", "p2tr": "taproot" }[sc && sc.type] || "wallet";
    var sub = sc ? (sc.err ? esc(sc.err) : sc.done ? sc.used + " used address" + (sc.used === 1 ? "" : "es") + " · " + kind + (sc.capped ? " · scan limit reached, the balance may be incomplete" : "") : "Scanning… " + sc.checked + " checked") : "Waiting";
    return '<tr><td><b>' + esc(w.n || "Wallet") + '</b><br><code class="muted" data-s="font-size:11px">' + esc(w.x.length > 40 ? w.x.slice(0, 14) : w.x.slice(0, 8)) + '…' + esc(w.x.slice(-6)) + '</code><br><span class="muted" data-s="font-size:11px">' + sub + '</span></td><td class="r">' + (bal != null ? F.fixed(bal, 8) + ' BTC' : "…") + '</td><td class="r hide-s">' + (bal != null && p ? money(bal * p) : "—") + '</td><td class="r hide-s">' + (sc && sc.done ? F.int(sc.tx) : "—") + '</td><td class="r"><button class="btn icon" data-wbell="' + i + '" type="button" aria-pressed="' + !!w.al + '" aria-label="Alert me to new activity on this wallet" title="Alert me to new activity">' + BELL + '</button><button class="btn icon" data-wdel="' + i + '" type="button" aria-label="Stop following this wallet">×</button></td></tr>';
  }
  function wlScan(w) {
    var X = window.BitlineXpub, sc = wScan[wk(w)] = { sats: 0, tx: 0, used: 0, checked: 0, done: false, type: "", addrs: [], maxRecv: -1 };
    return X.parse(w.x, w.t).then(function (node) {
      sc.type = node.multi ? "multi" : node.type;
      function chain(change) {
        var gap = 0, idx = 0, GAP = 20, MAX = 500;
        function batch() {
          if (gap >= GAP) return Promise.resolve();
          if (idx >= MAX) { sc.capped = true; return Promise.resolve(); } // gave up before finding a long enough run of unused addresses
          return X.addresses(node, change, idx, 10).then(function (list) {
            idx += list.length;
            return Promise.all(list.map(function (a) { return C.address(a.address).then(function (d) { return { i: a.index, d: d, a: a.address }; }); }));
          }).then(function (res) {
            res.sort(function (a, b) { return a.i - b.i; }).forEach(function (r) {
              var st = r.d.chain_stats, ms = r.d.mempool_stats, n = st.tx_count + ms.tx_count;
              sc.checked++;
              if (n) { gap = 0; sc.used++; sc.addrs.push(r.a); if (!change && r.i > sc.maxRecv) sc.maxRecv = r.i; sc.tx += n; sc.sats += st.funded_txo_sum - st.spent_txo_sum + ms.funded_txo_sum - ms.spent_txo_sum; } else gap++;
            });
            wlRender();
            return batch();
          });
        }
        return batch();
      }
      return chain(0).then(function () { return node.recvOnly ? undefined : chain(1); });
    }).then(function () { sc.done = true; actLoad(); }).catch(function (e) { sc.err = /Checksum|private|extended|supported|curve|compressed|Duplicate/.test(e.message) ? e.message : "Couldn't scan right now, will retry"; sc.failed = true; }).then(wlRender);
  }
  var wlTotal = 0;
  function wlRender() {
    var p = B.spot(), total = 0; wlTotal = 0;
    $("wlList").innerHTML = wl.length ? '<div class="tbl-x"><table class="table"><thead><tr><th>Address</th><th class="r">Balance</th><th class="r hide-s">Value</th><th class="r hide-s">Transactions</th><th><span class="sr-only">Actions</span></th></tr></thead><tbody>' + wl.map(function (w, i) {
      if (w.x) return wlWalletRow(w, i);
      var d = wlData[w.a], bal = d ? (d.chain_stats.funded_txo_sum - d.chain_stats.spent_txo_sum + d.mempool_stats.funded_txo_sum - d.mempool_stats.spent_txo_sum) / 1e8 : null;
      if (bal != null) total += bal;
      return '<tr><td><b>' + esc(w.n || "Address") + '</b><br><code class="muted" data-s="font-size:11px">' + esc(w.a.slice(0, 10)) + '…' + esc(w.a.slice(-6)) + '</code></td><td class="r">' + (bal != null ? F.fixed(bal, 8) + ' BTC' : "…") + '</td><td class="r hide-s">' + (bal != null && p ? money(bal * p) : "—") + '</td><td class="r hide-s">' + (d ? F.int(d.chain_stats.tx_count + d.mempool_stats.tx_count) : "—") + '</td><td class="r"><button class="btn icon" data-wbell="' + i + '" type="button" aria-pressed="' + !!w.al + '" aria-label="Alert me to new activity on this address" title="Alert me to new activity">' + BELL + '</button><button class="btn icon" data-wdel="' + i + '" type="button" aria-label="Stop following this address">×</button></td></tr>';
    }).join("") + '</tbody></table></div>' + (wl.length > 1 ? '<p class="muted" data-s="margin:8px 0 0">Total ' + F.fixed(total + wlTotal, 8) + ' BTC' + (p ? ' · ' + money((total + wlTotal) * p) : "") + '</p>' : "") : '<div class="empty">Add an address or a wallet key to follow its balance.</div>';
  }
  // Recent activity: what each followed address or wallet received or sent, newest first
  var act = {}, actBusy = false;
  function actKey(w) { return w.x ? wk(w) : w.a; }
  function actAddrs(w) { return w.x ? ((wScan[wk(w)] || {}).addrs || []).slice(0, 10) : [w.a]; }
  function actLoad() {
    if (actBusy) return; actBusy = true;
    var jobs = [];
    wl.forEach(function (w) { if (w.x && !(wScan[wk(w)] || {}).done) return; if (!act[actKey(w)]) jobs.push(w); });
    var p = Promise.resolve();
    jobs.forEach(function (w) {
      p = p.then(function () {
        var set = {}, addrs = actAddrs(w); addrs.forEach(function (a) { set[a] = 1; });
        return Promise.all(addrs.map(function (a) { return C.addressTxs(a).catch(function () { return []; }); })).then(function (lists) {
          var seen = {}, out = [];
          lists.forEach(function (l) { l.forEach(function (t) {
            if (seen[t.txid]) return; seen[t.txid] = 1;
            var net = 0;
            t.vout.forEach(function (o) { if (set[o.scriptpubkey_address]) net += o.value; });
            t.vin.forEach(function (i) { if (i.prevout && set[i.prevout.scriptpubkey_address]) net -= i.prevout.value; });
            out.push({ id: t.txid, t: t.status && t.status.confirmed ? t.status.block_time : 0, net: net });
          }); });
          act[actKey(w)] = { n: w.n || (w.x ? "Wallet" : "Address"), rows: out };
        });
      });
    });
    p.catch(function () {}).then(function () {
      actBusy = false; actRender();
      if (wl.some(function (w) { return !act[actKey(w)] && (!w.x || (wScan[wk(w)] || {}).done); })) actLoad();
    });
  }
  function actRender() {
    var all = [];
    wl.forEach(function (w) { var a = act[actKey(w)]; if (a) a.rows.forEach(function (r) { all.push({ n: a.n, r: r }); }); });
    all.sort(function (a, b) { return (b.r.t || 9e12) - (a.r.t || 9e12); });
    $("wlAct").innerHTML = all.length ? '<div class="tbl-x"><table class="table"><thead><tr><th>When</th><th>Wallet</th><th class="r">Amount</th></tr></thead><tbody>' + all.slice(0, 20).map(function (x) {
      return '<tr><td><button class="linkbtn" type="button" data-atx="' + esc(x.r.id) + '">' + (x.r.t ? esc(F.date(x.r.t)) : "Unconfirmed") + '</button></td><td>' + esc(x.n) + '</td><td class="r ' + (x.r.net >= 0 ? "pos" : "neg") + '">' + (x.r.net >= 0 ? "+" : "−") + F.fixed(Math.abs(x.r.net) / 1e8, 8) + ' BTC</td></tr>';
    }).join("") + '</tbody></table></div><div class="al-row" data-s="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button class="btn" id="wlImportPf" type="button">Import confirmed activity to portfolio</button></div><p class="muted" data-s="margin:6px 0 0;font-size:12px">Latest transactions for each followed address; for wallets, its first 10 used addresses. Tap a date to open the transaction.</p>' : '<div class="empty">' + (wl.length ? "Loading…" : "Nothing yet.") + '</div>';
  }
  $("wlAct").addEventListener("click", function (e) {
    if (e.target.closest("#wlImportPf")) {
      var added = 0;
      wl.forEach(function (w) {
        var a = act[actKey(w)]; if (!a) return;
        a.rows.forEach(function (r) {
          if (!r.t || !r.net) return;
          var tag = "tx:" + r.id.slice(0, 12);
          if (pf.some(function (x) { return x.note && x.note.indexOf(tag) >= 0; })) return;
          var dStr = new Date(r.t * 1000).toISOString().slice(0, 10);
          var pr = (S.priceAt && S.priceAt(r.t)) || B.spot();
          if (!(pr > 0)) return;
          pf.push({ id: "wl-" + r.id.slice(0, 16), date: dStr, btc: r.net / 1e8, price: Math.round(pr * 100) / 100, note: (a.n + " " + tag).slice(0, 60) });
          added++;
        });
      });
      if (!added) { B.toast("No new confirmed transactions to import."); return; }
      pf = B.sanitize({ portfolio: pf }).portfolio || pf;
      pfSave(); pfRender(); B.toast("Imported " + added + " wallet transaction" + (added === 1 ? "" : "s") + " using daily historical prices.");
      return;
    }
    var b = e.target.closest("[data-atx]"); if (b && B.routes.tx) B.routes.tx(b.dataset.atx);
  });
  function wlLoad() {
    wl.forEach(function (w) { if (w.x) { if (!wScan[wk(w)] || wScan[wk(w)].failed) wlScan(w); return; } C.address(w.a).then(function (d) { wlData[w.a] = d; wlRender(); }).catch(function () {}); });
    actLoad();
  }
  $("wlForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var a = $("wlAddr").value.trim();
    var secretKind = B.looksLikeSecret && B.looksLikeSecret(a);
    if (secretKind) {
      B.toast(secretKind === "seed" ? "That looks like a recovery seed phrase. Never paste it here. Use a public address or xpub instead." : "That's a private key. Never paste it here. Use a public address or xpub instead.");
      $("wlAddr").value = "";
      return;
    }
    if (/^[xyztuvXYZTUV](pub|prv)/.test(a) || /^(sh|wsh)\(/i.test(a.replace(/\s+/g, ""))) {
      a = a.replace(/\s+/g, "");
      if (!window.BitlineXpub) { B.toast("Wallet support didn't load."); return; }
      var ty = /^xpub/.test(a) ? $("wlType").value : "";
      if (wl.some(function (w) { return w.x === a && (w.t || "") === ty; })) { B.toast("Already following that wallet."); return; }
      if (wl.length >= 25) { B.toast("You can follow up to 25 items."); return; }
      window.BitlineXpub.parse(a, ty).then(function () {
        var w = { x: a, n: $("wlName").value.trim() }; if (ty) w.t = ty; wl.push(w); wlSave(); $("wlAddr").value = ""; $("wlName").value = ""; wlRender(); wlScan(w);
      }).catch(function (err) { if (err.privateKey) $("wlAddr").value = ""; B.toast(err.message); });
      return;
    }
    var norm = B.normalizeAddress(a);
    if (!norm) { B.toast("That doesn't look like a Bitcoin address."); return; }
    a = norm;
    if (wl.some(function (w) { return w.a === a; })) { B.toast("Already following that address."); return; }
    if (wl.length >= 25) { B.toast("You can follow up to 25 addresses."); return; }
    wl.push({ a: a, n: $("wlName").value.trim() }); wlSave(); $("wlAddr").value = ""; $("wlName").value = ""; wlRender(); wlLoad();
  });
  function walletWatchAddrs(w) { // used addresses plus the next few unused receive addresses, so a new payment is noticed
    var sc = wScan[wk(w)];
    if (!sc || !sc.done) return Promise.reject(new Error("Wait for the scan to finish first."));
    var X = window.BitlineXpub, used = sc.addrs.slice(0, 10);
    return X.parse(w.x, w.t).then(function (node) { return X.addresses(node, 0, sc.maxRecv + 1, 3); }).then(function (next) { return used.concat(next.map(function (n) { return n.address; })); });
  }
  $("wlList").addEventListener("click", function (e) {
    var bell = e.target.closest("[data-wbell]");
    if (bell) {
      var w = wl[+bell.dataset.wbell]; if (!w) return;
      if (w.al) { B.watch.removeAddrs(w.al); delete w.al; wlSave(); wlRender(); B.toast("Alerts off"); return; }
      (w.x ? walletWatchAddrs(w) : Promise.resolve([w.a])).then(function (addrs) { return B.watch.addrs(addrs).then(function () { w.al = addrs; wlSave(); wlRender(); B.toast("You'll be notified of new activity, while Bitline is open" + (B.load().push ? " and in the background." : ".")); }); })
        .catch(function (err) { B.toast(err.message || "Couldn't turn alerts on."); });
      return;
    }
    var b = e.target.closest("[data-wdel]"); if (!b) return;
    var gone = wl.splice(+b.dataset.wdel, 1)[0]; if (gone.al) B.watch.removeAddrs(gone.al); delete act[actKey(gone)]; wlSave(); wlRender(); actRender();
  });
  wlRender(); actRender();
  function fillPrice() {
    var d = $("pfDate").value, p = d && S.priceAt && S.priceAt(ts(d));
    if (d === today() && B.spot()) p = B.spot();
    $("pfPrice").placeholder = p ? "Around " + F.usd0(p) + " that day" : "Price in USD";
    return p;
  }
  function pfResetForm() {
    editId = null;
    $("pfFormTitle").textContent = "Add a transaction";
    $("pfSubmit").textContent = "Add";
    $("pfCancel").hidden = true;
    $("pfType").value = "buy";
    $("pfDate").value = today();
    $("pfAmt").value = "";
    $("pfUnit").value = "btc";
    $("pfPrice").value = "";
    $("pfNote").value = "";
    fillPrice();
  }
  function pfStartEdit(id) {
    var item = pf.filter(function (x) { return x.id === id; })[0];
    if (!item) return;
    editId = item.id;
    $("pfFormTitle").textContent = "Edit transaction";
    $("pfSubmit").textContent = "Save";
    $("pfCancel").hidden = false;
    $("pfType").value = item.btc < 0 ? "sell" : "buy";
    $("pfDate").value = item.date;
    $("pfUnit").value = "btc";
    $("pfAmt").value = +Math.abs(item.btc).toFixed(8);
    $("pfPrice").value = item.price;
    $("pfNote").value = item.note || "";
    fillPrice();
    $("pfAmt").focus();
  }
  $("pfDate").addEventListener("change", fillPrice);
  $("pfCancel").addEventListener("click", pfResetForm);
  $("pfForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var amt = num("pfAmt"), price = num("pfPrice"), d = $("pfDate").value;
    if (!(amt > 0)) { B.toast("Enter an amount."); return; }
    if (!(price > 0)) price = fillPrice();
    if (!(price > 0)) { B.toast("Enter the price you paid per bitcoin."); return; }
    var btc = $("pfUnit").value === "sat" ? amt / 1e8 : amt;
    var note = ($("pfNote").value || "").trim().slice(0, 60);
    var rec = { id: editId || (String(Date.now()) + Math.floor(Math.random() * 1e3)), date: d || today(), btc: $("pfType").value === "sell" ? -btc : btc, price: price };
    if (note) rec.note = note;
    if (editId) {
      pf = pf.map(function (x) { return x.id === editId ? rec : x; });
      pfResetForm();
    } else {
      pf.push(rec);
      $("pfAmt").value = ""; $("pfPrice").value = ""; $("pfNote").value = "";
    }
    pfSave(); pfRender();
  });
  $("pfList").addEventListener("click", function (e) {
    var ed = e.target.closest("[data-edit]");
    if (ed) { pfStartEdit(ed.dataset.edit); return; }
    var b = e.target.closest("[data-del]"); if (!b) return;
    if (editId === b.dataset.del) pfResetForm();
    pf = pf.filter(function (x) { return x.id !== b.dataset.del; }); pfSave(); pfRender();
  });
  $("pfExport").addEventListener("click", function () {
    var a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(pf, null, 2)], { type: "application/json" }));
    a.download = "bitline-portfolio.json"; document.body.appendChild(a); a.click(); a.remove();
  });
  $("pfImport").addEventListener("change", function () {
    var f = this.files[0]; if (!f) return;
    if (f.size > 2e6) { B.toast("That portfolio file is too large (2 MB max)."); this.value = ""; return; }
    f.text().then(function (t) {
      var j = JSON.parse(t);
      if (!Array.isArray(j) || !j.every(function (x) { return x && x.btc && x.price > 0 && /^\d{4}-\d\d-\d\d$/.test(x.date); })) throw 0;
      pf = B.sanitize({ portfolio: j.map(function (x, i) {
        var o = { id: String(x.id || Date.now() + i).slice(0, 40), date: x.date, btc: +x.btc, price: +x.price };
        if (typeof x.note === "string" && x.note.trim()) o.note = x.note.trim().slice(0, 60);
        return o;
      }) }).portfolio || []; pfResetForm(); pfSave(); pfRender(); B.toast("Imported " + pf.length + " transactions.");
    }).catch(function () { B.toast("That file isn't a Bitline portfolio."); });
    this.value = "";
  });
  function splitCsvLine(line) {
    var out = [], cur = "", q = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (q) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') q = false;
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === ",") { out.push(cur.trim()); cur = ""; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  }
  function parseCsvDate(raw) {
    var s = String(raw || "").trim().replace(/^'+/, "");
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
    if (m) return m[1] + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[3]).slice(-2);
    var m2 = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
    if (m2) return m2[3] + "-" + ("0" + m2[1]).slice(-2) + "-" + ("0" + m2[2]).slice(-2);
    var d = Date.parse(s);
    return isFinite(d) ? new Date(d).toISOString().slice(0, 10) : null;
  }
  function parseCsvNum(raw) {
    var s = String(raw || "").replace(/[$€£,\s]/g, "").replace(/^'+/, "");
    var n = parseFloat(s);
    return isFinite(n) ? n : NaN;
  }
  B.parsePortfolioCsv = function (text) {
    var lines = String(text || "").split(/\r?\n/).filter(function (l) { return l.trim().length > 0; });
    if (lines.length < 2) return [];
    var hdr = splitCsvLine(lines[0]).map(function (h) { return h.toLowerCase(); });
    var col = function (re) { for (var i = 0; i < hdr.length; i++) if (re.test(hdr[i])) return i; return -1; };
    var iDate = col(/date|time|timestamp/);
    var iType = col(/type|side|action|transaction/);
    var iAmt = col(/amount.*btc|btc.*amount|quantity|received amount|amount|btc/);
    var iPrice = col(/price|spot|rate|btc price/);
    var iTotal = col(/total|usd|subtotal|cost|fiat|proceeds/);
    var iNote = col(/note|memo|description|tag/);
    if (iDate < 0 || iAmt < 0) return [];
    var out = [];
    for (var r = 1; r < lines.length && out.length < 1500; r++) {
      var cells = splitCsvLine(lines[r]);
      var d = parseCsvDate(cells[iDate]);
      var amt = parseCsvNum(cells[iAmt]);
      if (!d || !isFinite(amt) || amt === 0) continue;
      var ty = iType >= 0 ? String(cells[iType] || "").toLowerCase() : "";
      if (/deposit|withdraw|transfer|fee/.test(ty) && !/buy|sell|purchase|trade/.test(ty)) continue;
      var isSell = /sell|sold/.test(ty) || amt < 0;
      var absBtc = Math.abs(amt);
      var pr = iPrice >= 0 ? parseCsvNum(cells[iPrice]) : NaN;
      if (!(pr > 0) && iTotal >= 0) {
        var tot = Math.abs(parseCsvNum(cells[iTotal]));
        if (tot > 0 && absBtc > 0) pr = tot / absBtc;
      }
      if (!(pr > 0) && S.priceAt) pr = S.priceAt(ts(d));
      if (!(pr > 0)) continue;
      var rec = { id: "csv-" + Date.now() + "-" + r, date: d, btc: isSell ? -absBtc : absBtc, price: Math.round(pr * 100) / 100 };
      var note = iNote >= 0 ? String(cells[iNote] || "").replace(/^'+/, "").trim().slice(0, 60) : "";
      if (note) rec.note = note;
      out.push(rec);
    }
    return out;
  };
  if ($("pfCsvIn")) $("pfCsvIn").addEventListener("change", function () {
    var f = this.files[0]; if (!f) return;
    if (f.size > 5e6) { B.toast("That CSV file is too large (5 MB max)."); this.value = ""; return; }
    f.text().then(function (t) {
      var rows = B.parsePortfolioCsv(t);
      if (!rows.length) { B.toast("Couldn't find Date and BTC amount columns in that CSV."); return; }
      pf = B.sanitize({ portfolio: pf.concat(rows) }).portfolio || pf;
      pfResetForm(); pfSave(); pfRender();
      B.toast("Imported " + rows.length + " transaction" + (rows.length === 1 ? "" : "s") + " from CSV.");
    }).catch(function () { B.toast("Couldn't read that CSV file."); });
    this.value = "";
  });

  /* ───────────── Calculators ───────────── */
  var vc = $("v-calc");
  vc.innerHTML = '<div class="stack">' +
    '<section class="card"><div class="card-head"><h2>What if you had bought</h2><span class="muted">Uses daily prices in US dollars</span></div><form class="form" id="wiForm" autocomplete="off">' +
    field("wiMode", "How", '<select id="ID"><option value="dca">A little at a time</option><option value="lump">All at once</option></select>') +
    field("wiAmt", "Amount in USD", '<input id="ID" type="text" inputmode="decimal" value="50">') +
    field("wiEvery", "How often", '<select id="ID"><option value="7">Every week</option><option value="14">Every 2 weeks</option><option value="30">Every month</option><option value="1">Every day</option></select>') +
    field("wiStart", "Starting", '<input id="ID" type="date" value="2018-01-01" max="' + today() + '">') +
    '</form><div class="stat-row" id="wiOut"></div><div class="tl" id="wiChart"></div><p class="note" data-s="padding:0 18px 14px">A look at the past. It doesn\'t predict the future, and ignores fees and taxes.</p></section>' +
    '<section class="card"><div class="card-head"><h2>Bitcoin vs traditional assets</h2><span class="muted">Compare BTC against Gold, Silver, S&amp;P 500, MSTR or DXY</span></div><form class="form" id="bgForm" autocomplete="off">' +
    field("bgAsset", "Compare with", '<select id="ID"><option value="gold" selected>Gold (oz)</option><option value="silver">Silver (oz)</option><option value="sp500">S&amp;P 500</option><option value="mstr">Strategy (MSTR)</option><option value="dxy">US Dollar Index (DXY)</option></select>') +
    field("bgAmt", "Investment (USD)", '<input id="ID" type="text" inputmode="decimal" value="1000">') +
    field("bgStart", "Start date", '<input id="ID" type="date" value="2020-01-01" min="2010-07-18" max="' + today() + '">') +
    field("bgEnd", "End date", '<input id="ID" type="date" value="' + today() + '" min="2010-07-19" max="' + today() + '">') +
    '</form><div class="stat-row" id="bgOut"></div><div class="tl" id="bgChart"></div><p class="note" data-s="padding:0 18px 14px">Uses daily BTC and macro closing prices. Historical comparison only.</p></section>' +
    '<section class="card" id="calcPib"><div class="card-head"><h2>Priced in Bitcoin</h2><span class="muted">Real-world benchmarks denominated in BTC &amp; sats</span></div><div id="pibOut"><div class="empty">Loading macro benchmarks…</div></div></section>' +
    '<section class="card"><div class="card-head"><h2>What a transaction costs</h2><span class="muted" id="feNote">Fees right now</span></div><form class="form" id="feForm" autocomplete="off">' +
    field("feKind", "Transaction", '<select id="ID"><option value="141">Send, 1 input, 2 outputs (SegWit)</option><option value="154">Send, Taproot</option><option value="226">Send, legacy address</option><option value="400">Consolidate several coins</option><option value="custom">My own size</option></select>') +
    field("feSize", "Size in vB", '<input id="ID" type="text" inputmode="numeric" value="141">') +
    '</form><div class="stat-row" id="feOut"></div><h3 class="sub-title">Cheapest times, last 24 hours</h3><div id="feHours" class="fh"></div></section>' +
    '<section class="card" id="calcUtxo"><div class="card-head"><h2>UTXO consolidation &amp; dust planner</h2><span class="utxo-badge" id="utxoBadge">Calculating…</span></div><form class="form" id="utxoForm" autocomplete="off">' +
    field("utxoCount", "Number of UTXOs", '<input id="ID" type="text" inputmode="numeric" value="12">') +
    field("utxoType", "Address type", '<select id="ID"><option value="p2tr">Taproot (bc1p · 57.5 vB/in)</option><option value="p2wpkh" selected>Native SegWit (bc1q · 68 vB/in)</option><option value="p2sh-p2wpkh">Wrapped SegWit (3… · 91 vB/in)</option><option value="p2pkh">Legacy (1… · 148 vB/in)</option></select>') +
    field("utxoAvg", "Avg UTXO size (sats)", '<input id="ID" type="text" inputmode="numeric" value="250000">') +
    field("utxoNow", "Consolidate now (sat/vB)", '<input id="ID" type="text" inputmode="decimal" value="3">') +
    field("utxoFuture", "Future fee surge (sat/vB)", '<input id="ID" type="text" inputmode="decimal" value="100">') +
    '</form><div class="stat-row" id="utxoOut"></div><div class="calc-tbl" id="utxoTable"></div><p class="note" data-s="padding:10px 18px 14px">Consolidating links UTXOs on-chain. Only combine coins from the same privacy context.</p></section>' +
    '<section class="card" id="calcBump"><div class="card-head"><h2>Stuck-tx RBF / CPFP rescue</h2><span class="muted">Exact fee bump to clear in the next block</span></div><form class="form" id="bumpForm" autocomplete="off">' +
    field("bumpVb", "Stuck tx size (vB)", '<input id="ID" type="text" inputmode="numeric" value="220">') +
    field("bumpFee", "Current fee paid (sats)", '<input id="ID" type="text" inputmode="numeric" value="440">') +
    field("bumpTarget", "Target fee rate (sat/vB)", '<input id="ID" type="text" inputmode="decimal" value="15">') +
    field("bumpChildVb", "CPFP child size (vB)", '<input id="ID" type="text" inputmode="numeric" value="110">') +
    '</form><div class="stat-row" id="bumpOut"></div><p class="note" data-s="padding:0 18px 14px">RBF requires the original tx to signal opt-in RBF (sequence &lt; 0xfffffffe) and add ≥ 1 sat/vB (BIP125). CPFP works on any spendable output.</p></section>' +
    '<section class="card" id="calcProj"><div class="card-head"><h2>Bitcoin stack &amp; retirement projector</h2><div class="proj-act"><button class="btn" id="projUsePf" type="button">Use portfolio</button></div></div><form class="form" id="projForm" autocomplete="off">' +
    field("projBtc", "Starting stack (BTC)", '<input id="ID" type="text" inputmode="decimal" value="0.25">') +
    field("projDca", "Monthly DCA (USD)", '<input id="ID" type="text" inputmode="decimal" value="500">') +
    field("projYears", "Horizon", '<select id="ID"><option value="5">5 years</option><option value="10" selected>10 years</option><option value="15">15 years</option><option value="20">20 years</option></select>') +
    field("projModel", "Growth model", '<select id="ID"><option value="pl-fair" selected>Power-Law fair trend</option><option value="pl-support">Power-Law support (conservative)</option><option value="cagr">Custom annual growth (CAGR)</option></select>') +
    field("projCagr", "Custom CAGR (%)", '<input id="ID" type="text" inputmode="decimal" value="25">') +
    field("projInfl", "Fiat inflation (%/yr)", '<input id="ID" type="text" inputmode="decimal" value="4">') +
    '</form><div class="stat-row" id="projOut"></div><div class="tl" id="projChart"></div><p class="note" data-s="padding:0 18px 14px">Illustrative projection using Bitcoin\'s long-term power-law model or your chosen CAGR. Not financial advice.</p></section>' +
    '<section class="card" id="calcDecode"><div class="card-head"><h2>Offline raw tx, PSBT &amp; wallet inspector</h2><div class="seg net-seg" id="decTab" role="group" aria-label="Offline decoder mode"><button type="button" data-dm="tx" aria-pressed="true">Raw tx / PSBT</button><button type="button" data-dm="xpub" aria-pressed="false">xpub / Descriptor</button></div></div>' +
    '<div id="decTxPane" class="dec-pane"><div class="dec-tools"><button class="btn" id="decSampleTx" type="button">Load sample SegWit tx</button><button class="btn" id="decSamplePsbt" type="button">Load sample PSBT</button><button class="btn" id="decClear" type="button">Clear</button></div>' +
    '<textarea id="decIn" class="bc-hex" rows="4" spellcheck="false" placeholder="Paste raw transaction hex (02000000…) or BIP174 PSBT (cHNidP8… / 70736274ff…) — decoded 100% locally, zero network calls"></textarea><div id="decOut" class="dec-out"></div></div>' +
    '<div id="decXpubPane" class="dec-pane" hidden><form class="form" id="xpPrevForm" autocomplete="off">' +
    field("xpKey", "Extended public key or multisig descriptor", '<input id="ID" type="text" spellcheck="false" placeholder="xpub…, ypub…, zpub… or wsh(sortedmulti(…))">') +
    field("xpType", "Script type (plain xpub)", '<select id="ID"><option value="p2wpkh">Native SegWit (bc1q…)</option><option value="p2tr">Taproot (bc1p…)</option><option value="p2sh-p2wpkh">Wrapped SegWit (3…)</option><option value="">Legacy (1…)</option></select>') +
    field("xpBranch", "Chain", '<select id="ID"><option value="0">Receive (/0/*)</option><option value="1">Change (/1/*)</option></select>') +
    '<button class="btn primary" type="submit">Derive 10 addresses</button></form><div id="xpPrevOut" class="dec-out"></div></div>' +
    '<p class="note" data-s="padding:6px 18px 14px">100% offline client-side cryptography. Never paste private keys (xprv, yprv, zprv) or seed phrases.</p></section>' +
    '<section class="card"><div class="card-head"><h2>Mining profit</h2><span class="muted">An estimate from today\'s network</span></div><form class="form" id="mnForm" autocomplete="off">' +
    field("mnHash", "Your hashrate (TH/s)", '<input id="ID" type="text" inputmode="decimal" value="200">') +
    field("mnPower", "Power (watts)", '<input id="ID" type="text" inputmode="decimal" value="3500">') +
    field("mnPrice", "Electricity per kWh (<span id=\'mnCur\'>USD</span>)", '<input id="ID" type="text" inputmode="decimal" value="0.08">') +
    field("mnPool", "Pool fee (%)", '<input id="ID" type="text" inputmode="decimal" value="2">') +
    '</form><div class="stat-row" id="mnOut"></div><p class="note" data-s="padding:0 18px 14px">Ignores hardware cost, difficulty changes and price swings.</p></section>' +
    '<section class="card"><div class="card-head"><h2>Share card</h2><div class="seg net-seg" id="shMode" role="group" aria-label="Share card template"><button type="button" data-sm="today" aria-pressed="true">Bitcoin today</button><button type="button" data-sm="halving" aria-pressed="false">Halving</button><button type="button" data-sm="pib" aria-pressed="false">Priced in BTC</button></div></div><div class="shr"><canvas id="shCanvas" width="1200" height="630" aria-label="Preview of the share card"></canvas><div class="shr-actions"><button class="btn primary" id="shSave" type="button">Download image</button><button class="btn" id="shShare" type="button" hidden>Share</button></div></div></section></div>';

  /* What if */
  function whatIf() {
    var h = S.history; if (!h || h.length < 100) { $("wiOut").innerHTML = '<div class="empty">Waiting for the price history…</div>'; return; }
    var amt = num("wiAmt"), start = ts($("wiStart").value), every = +$("wiEvery").value, lump = $("wiMode").value === "lump";
    $("wiEvery").closest(".fld").style.display = lump ? "none" : "";
    if (!(amt > 0) || !(start > 0)) { $("wiOut").innerHTML = '<div class="empty">Enter an amount and a start date.</div>'; return; }
    if (start < h[0][0]) start = h[0][0];
    var stepS = every * 86400, now = h[h.length - 1][0], btc = 0, inv = 0, pts = [], inv_pts = [], next = start, i = 0;
    for (var t = start; t <= now; t += 86400 * (lump ? 1 : 1)) {
      if (t >= next && (!lump || inv === 0)) { var pr = S.priceAt(t); if (pr) { btc += amt / pr; inv += amt; } next += lump ? 1e12 : stepS; }
      var p = S.priceAt(t); if (p && inv) { pts.push([t, btc * p]); inv_pts.push([t, inv]); }
    }
    if (!inv) { $("wiOut").innerHTML = '<div class="empty">No prices that early.</div>'; return; }
    var cur = B.spot() || h[h.length - 1][1], val = btc * cur, gain = val - inv;
    pts.push([now, val]); inv_pts.push([now, inv]);
    $("wiOut").innerHTML = stat("Put in", F.usdRaw0(inv), lump ? "once" : F.int(Math.round(inv / amt)) + " purchases") + stat("Bitcoin stacked", F.fixed(btc, 6) + " BTC", F.int(Math.round(btc * 1e8)) + " sats") +
      stat("Worth today", F.usdRaw0(val), B.cur.code !== "USD" ? "about " + F.usd0(val) : "") + stat("Result", sgn(gain, F.usdRaw0), F.pct(gain / inv * 100, 0), cls(gain)) + stat("Average price", F.usdRaw0(inv / btc), "per bitcoin");
    $("wiChart").innerHTML = lineChart([{ pts: pts, color: "var(--up)", area: true }, { pts: inv_pts, color: "var(--label-3)" }], 800, 160) + '<div class="tl-key"><span><i data-s="background:var(--up)"></i>Value</span><span><i data-s="background:var(--label-3)"></i>Put in</span></div>';
  }
  ["wiMode", "wiAmt", "wiEvery", "wiStart"].forEach(function (id) { $(id).addEventListener("input", whatIf); $(id).addEventListener("change", whatIf); });

  /* Bitcoin vs Traditional Assets Return Comparison + Priced in Bitcoin Board */
  var macroCache = null, macroLoading = false;
  var MACRO_META = {
    gold: { name: "Gold", unit: "oz", color: "#eab308", desc: "1 oz Gold" },
    silver: { name: "Silver", unit: "oz", color: "#94a3b8", desc: "1 oz Silver" },
    sp500: { name: "S&P 500", unit: "pts", color: "#60a5fa", desc: "S&P 500 Index" },
    mstr: { name: "MSTR", unit: "sh", color: "#e879f9", desc: "1 share Strategy (MSTR)" },
    dxy: { name: "DXY", unit: "pts", color: "#2dd4bf", desc: "US Dollar Index (DXY)" }
  };
  function seriesAt(arr, t) {
    if (!arr || !arr.length) return null;
    if (t <= arr[0][0]) return arr[0][1];
    var lo = 0, hi = arr.length - 1;
    while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (arr[mid][0] <= t) lo = mid; else hi = mid - 1; }
    return arr[lo][1];
  }
  function ensureMacro() {
    if (macroCache || macroLoading || !B.chartData) return;
    macroLoading = true;
    B.chartData.getLocal("macro").then(function (j) {
      macroLoading = false;
      if (j) { macroCache = j; btcVsGold(); pricedInBtc(); }
    }).catch(function () { macroLoading = false; });
  }
  function btcVsGold() {
    var h = S.history;
    ensureMacro();
    var key = ($("bgAsset") && $("bgAsset").value) || "gold";
    var meta = MACRO_META[key] || MACRO_META.gold;
    var assetHist = macroCache && macroCache[key];
    if (!h || h.length < 100 || !assetHist || !assetHist.length) {
      $("bgOut").innerHTML = '<div class="empty">Loading Bitcoin &amp; ' + esc(meta.name) + ' historical prices…</div>';
      $("bgChart").innerHTML = "";
      return;
    }
    var amt = num("bgAmt"), t0 = ts($("bgStart").value), t1 = ts($("bgEnd").value);
    if (!(amt > 0) || !(t0 > 0) || !(t1 > t0)) {
      $("bgOut").innerHTML = '<div class="empty">Enter an investment amount and a valid start/end date range.</div>';
      $("bgChart").innerHTML = "";
      return;
    }
    var minT = Math.max(h[0][0], assetHist[0][0]);
    if (t0 < minT) t0 = minT;
    var b0 = S.priceAt(t0), b1 = t1 >= Date.now() / 1000 - 86400 && B.spot() ? B.spot() : S.priceAt(t1);
    var g0 = seriesAt(assetHist, t0), g1 = seriesAt(assetHist, t1);
    if (!(b0 > 0 && b1 > 0 && g0 > 0 && g1 > 0)) {
      $("bgOut").innerHTML = '<div class="empty">No overlapping BTC &amp; ' + esc(meta.name) + ' prices for that range.</div>';
      $("bgChart").innerHTML = "";
      return;
    }
    var btcVal = amt * (b1 / b0), goldVal = amt * (g1 / g0);
    var btcPct = (b1 / b0 - 1) * 100, goldPct = (g1 / g0 - 1) * 100;
    var ratio = btcVal / goldVal;
    $("bgOut").innerHTML =
      stat("Bitcoin ending value", F.usdRaw0(btcVal), F.pct(btcPct, 1) + " (" + F.fixed(amt / b0, 5) + " BTC)", cls(btcPct)) +
      stat(meta.name + " ending value", F.usdRaw0(goldVal), F.pct(goldPct, 1) + " (" + F.fixed(amt / g0, 2) + " " + meta.unit + ")", cls(goldPct)) +
      stat("BTC vs " + meta.name, F.fixed(ratio, 2) + "×", (btcVal >= goldVal ? "Bitcoin beat " + meta.name + " by " : meta.name + " beat Bitcoin by ") + F.usdRaw0(Math.abs(btcVal - goldVal)), cls(btcVal - goldVal));
    var step = Math.max(86400, Math.floor((t1 - t0) / 240));
    var bPts = [], gPts = [];
    for (var t = t0; t <= t1; t += step) {
      var bp = S.priceAt(t), gp = seriesAt(assetHist, t);
      if (bp > 0 && gp > 0) { bPts.push([t, amt * (bp / b0)]); gPts.push([t, amt * (gp / g0)]); }
    }
    bPts.push([t1, btcVal]); gPts.push([t1, goldVal]);
    $("bgChart").innerHTML = lineChart([{ pts: bPts, color: "var(--accent)", area: true }, { pts: gPts, color: meta.color }], 800, 160) +
      '<div class="tl-key"><span><i data-s="background:var(--accent)"></i>Bitcoin</span><span><i data-s="background:' + meta.color + '"></i>' + esc(meta.name) + '</span></div>';
  }
  ["bgAsset", "bgAmt", "bgStart", "bgEnd"].forEach(function (id) { $(id).addEventListener("input", btcVsGold); $(id).addEventListener("change", btcVsGold); });

  function pricedInBtc() {
    var box = $("pibOut");
    if (!box) return;
    ensureMacro();
    var h = S.history, spot = B.spot() || (h && h.length ? h[h.length - 1][1] : null);
    if (!macroCache || !(spot > 0)) { box.innerHTML = '<div class="empty">Loading macro benchmarks…</div>'; return; }
    var nowSec = Math.floor(Date.now() / 1000);
    var t1y = nowSec - 365 * 86400, t4y = nowSec - 4 * 365 * 86400;
    var b1y = S.priceAt && S.priceAt(t1y), b4y = S.priceAt && S.priceAt(t4y);
    var items = [
      { label: "1 oz Gold", arr: macroCache.gold, cur: macroCache.gold && macroCache.gold.length ? macroCache.gold[macroCache.gold.length - 1][1] : null },
      { label: "1 oz Silver", arr: macroCache.silver, cur: macroCache.silver && macroCache.silver.length ? macroCache.silver[macroCache.silver.length - 1][1] : null },
      { label: "S&P 500 Index", arr: macroCache.sp500, cur: macroCache.sp500 && macroCache.sp500.length ? macroCache.sp500[macroCache.sp500.length - 1][1] : null },
      { label: "1 share Strategy (MSTR)", arr: macroCache.mstr, cur: macroCache.mstr && macroCache.mstr.length ? macroCache.mstr[macroCache.mstr.length - 1][1] : null },
      { label: "$100,000 USD cash", arr: null, cur: 100000 }
    ].filter(function (x) { return x.cur > 0; });
    box.innerHTML = '<div class="tbl-x"><table class="table"><thead><tr><th>Benchmark</th><th class="r">Price in BTC</th><th class="r">In sats</th><th class="r hide-s">1Y in BTC</th><th class="r hide-s">4Y in BTC</th></tr></thead><tbody>' +
      items.map(function (it) {
        var btcNow = it.cur / spot;
        var v1y = it.arr ? seriesAt(it.arr, t1y) : it.cur;
        var v4y = it.arr ? seriesAt(it.arr, t4y) : it.cur;
        var ch1 = b1y > 0 && v1y > 0 ? ((btcNow / (v1y / b1y)) - 1) * 100 : null;
        var ch4 = b4y > 0 && v4y > 0 ? ((btcNow / (v4y / b4y)) - 1) * 100 : null;
        var btcStr = btcNow >= 1 ? F.fixed(btcNow, 3) : btcNow >= 0.01 ? F.fixed(btcNow, 4) : F.fixed(btcNow, 6);
        return '<tr><td><b>' + esc(it.label) + '</b> <span class="muted">(' + F.usdRaw0(it.cur) + ')</span></td>' +
          '<td class="r">' + btcStr + ' BTC</td>' +
          '<td class="r">' + F.int(Math.round(btcNow * 1e8)) + '</td>' +
          '<td class="r hide-s ' + (ch1 != null ? cls(ch1) : "") + '">' + (ch1 != null ? F.pct(ch1, 1) : "—") + '</td>' +
          '<td class="r hide-s ' + (ch4 != null ? cls(ch4) : "") + '">' + (ch4 != null ? F.pct(ch4, 1) : "—") + '</td></tr>';
      }).join("") + '</tbody></table></div>';
  }

  /* Fee helper */
  function feeCalc() {
    var kind = $("feKind").value; if (kind !== "custom") $("feSize").value = kind;
    var size = num("feSize"), f = C.fees, p = B.spot();
    if (!f) { $("feOut").innerHTML = '<div class="empty">Waiting for fee rates…</div>'; return; }
    if (!(size > 0)) { $("feOut").innerHTML = '<div class="empty">Enter a size.</div>'; return; }
    $("feOut").innerHTML = [["Next block", f.fastestFee], ["Within 30 minutes", f.halfHourFee], ["Within an hour", f.hourFee], ["No rush", f.economyFee]].map(function (r) {
      var sats = r[1] * size;
      return stat(r[0], F.int(Math.ceil(sats)) + " sats", (p ? F.usdSmall(sats / 1e8 * p) + " · " : "") + F.rate(r[1]) + " sat/vB");
    }).join("");
  }
  function hours() {
    var day = B.day ? B.day() : { blocks: [] }, by = {};
    day.blocks.forEach(function (b) { var x = b.extras || {}; if (x.medianFee == null) return; var h = new Date(b.timestamp * 1000).getHours(); (by[h] = by[h] || []).push(x.medianFee); });
    var keys = Object.keys(by); if (keys.length < 6) { $("feHours").innerHTML = '<div class="empty">Open the Blocks page once to load the last day of blocks.</div>'; return; }
    var avg = {}; keys.forEach(function (k) { avg[k] = by[k].reduce(function (a, b) { return a + b; }, 0) / by[k].length; });
    var max = Math.max.apply(null, keys.map(function (k) { return avg[k]; })) || 1, best = keys.sort(function (a, b) { return avg[a] - avg[b]; })[0];
    var h12 = new Intl.DateTimeFormat([], { hour: "numeric" }).resolvedOptions().hour12;
    $("feHours").innerHTML = '<div class="fbars" data-s="margin:10px 18px 0">' + Array.from({ length: 24 }, function (_, h) {
      var v = avg[h]; return '<div class="fb' + (String(h) === best ? " best" : "") + '" title="' + esc((h12 ? ((h % 12) || 12) + (h < 12 ? " AM" : " PM") : h + ":00") + (v != null ? ": " + F.rate(v) + " sat/vB median" : ": no data")) + '"><u data-s="height:' + (v != null ? Math.max(2, v / max * 100) : 0) + '%;background:' + (v != null ? B.feeColor(v) : "transparent") + '"></u></div>';
    }).join("") + '</div><div class="hist-foot" data-s="margin:6px 18px 12px"><span>12 AM</span><span>Cheapest so far: around ' + esc(h12 ? ((best % 12) || 12) + (best < 12 ? " AM" : " PM") : best + ":00") + ' (' + F.rate(avg[best]) + ' sat/vB)</span><span>11 PM</span></div>';
  }
  $("feKind").addEventListener("change", feeCalc); $("feSize").addEventListener("input", function () { $("feKind").value = "custom"; feeCalc(); });

  /* Mining profit */
  function mining() {
    var th = num("mnHash"), w = num("mnPower"), kwhLocal = num("mnPrice"), fee = num("mnPool") || 0;
    $("mnCur").textContent = B.cur.code;
    if (!C.hr || !B.tip || !B.spot()) { $("mnOut").innerHTML = '<div class="empty">Waiting for network data…</div>'; return; }
    if (!(th > 0) || !(w >= 0) || !(kwhLocal >= 0)) { $("mnOut").innerHTML = '<div class="empty">Enter your hashrate, power and electricity price.</div>'; return; }
    var blocks = C.blocks.slice(0, 40), avgFees = blocks.reduce(function (s, b) { return s + ((b.extras && b.extras.totalFees) || 0); }, 0) / (blocks.length || 1);
    var reward = (B.subsidy(B.tip.height + 1) + avgFees) / 1e8, share = th * 1e12 / C.hr.hashrate, p = B.spot();
    var btcDay = share * 144 * reward * (1 - fee / 100), revDay = btcDay * p, kwhUsd = kwhLocal / B.cur.rate, cost = w / 1000 * 24 * kwhUsd, profit = revDay - cost;
    var breakKwh = w > 0 ? revDay / (w / 1000 * 24) * B.cur.rate : null, breakBtc = btcDay > 0 ? cost / btcDay : null;
    var after = C.da && C.da.difficultyChange != null ? revDay / (1 + C.da.difficultyChange / 100) - cost : 0;
    $("mnOut").innerHTML = stat("Bitcoin per day", B.fmtAmt ? B.fmtAmt(btcDay, 6) : F.fixed(btcDay, 6), B.fmtAmtSub ? B.fmtAmtSub(btcDay, 6) : F.int(Math.round(btcDay * 1e8)) + " sats") + stat("Revenue per day", money(revDay), money(revDay * 30) + " a month") +
      stat("Electricity per day", money(cost), money(cost * 30) + " a month") + stat("Profit per day", sgn(profit, money), sgn(profit * 30, money) + " a month", cls(profit)) +
      stat("Break-even power price", breakKwh != null ? B.fmt.sym() + F.fixed(breakKwh, 3) + " /kWh" : "—", "above this you lose money") + stat("Break-even bitcoin price", breakBtc ? F.usd0(breakBtc) : "—", "at today's difficulty") +
      (C.da && C.da.difficultyChange != null ? stat("Profit after the next difficulty change", sgn(after, money), F.pct(C.da.difficultyChange, 1) + " in " + F.int(C.da.remainingBlocks) + " blocks, per day", cls(after)) : "");
  }
  ["mnHash", "mnPower", "mnPrice", "mnPool"].forEach(function (id) { $(id).addEventListener("input", mining); });

  /* Share card (3 Broadsheet 1200x630 PNG templates) */
  var shMode = "today";
  function drawCard() {
    var cv = $("shCanvas"), g = cv.getContext("2d"), p = B.spot(), tip = B.tip, f = C.fees;
    var gr = g.createLinearGradient(0, 0, 1200, 630); gr.addColorStop(0, "#141413"); gr.addColorStop(1, "#0c0c0b"); g.fillStyle = gr; g.fillRect(0, 0, 1200, 630);
    g.strokeStyle = "#242320"; g.lineWidth = 2; g.strokeRect(24, 24, 1152, 582);
    g.fillStyle = "#f7931a"; g.font = '700 34px "IBM Plex Sans", system-ui, sans-serif'; g.fillText("₿  Bitline", 70, 96);
    g.fillStyle = "#a39e95"; g.font = '400 22px "IBM Plex Sans", system-ui, sans-serif'; g.fillText(new Date().toLocaleDateString([], { weekday: "long", month: "long", day: "numeric", year: "numeric" }), 70, 134);

    if (shMode === "halving") {
      var h = tip ? tip.height : 900000;
      var era = Math.floor(h / 210000), next = (era + 1) * 210000, left = next - h, pct = (h % 210000) / 210000;
      var avg = C.da && C.da.timeAvg ? C.da.timeAvg / 1000 : 600;
      var etaDate = new Date(Date.now() + left * avg * 1000).toLocaleDateString([], { month: "long", year: "numeric" });
      g.fillStyle = "#a39e95"; g.font = '600 22px "IBM Plex Sans", system-ui, sans-serif'; g.fillText("NEXT HALVING COUNTDOWN · ERA " + (era + 1), 70, 210);
      g.fillStyle = "#f7931a"; g.font = '700 108px "IBM Plex Mono", ui-monospace, monospace'; g.fillText(F.int(left), 70, 326);
      g.fillStyle = "#a39e95"; g.font = '500 28px "IBM Plex Sans", system-ui, sans-serif'; g.fillText("blocks remaining  ·  around " + etaDate, 72, 376);
      // Engraved halving ring on right
      var cx = 975, cy = 285, rad = 112;
      g.beginPath(); g.arc(cx, cy, rad, 0, Math.PI * 2); g.strokeStyle = "#2b2a27"; g.lineWidth = 14; g.stroke();
      g.beginPath(); g.arc(cx, cy, rad, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * pct); g.strokeStyle = "#f7931a"; g.lineWidth = 14; g.stroke();
      g.fillStyle = "#f6f4ee"; g.font = '700 40px "IBM Plex Mono", ui-monospace, monospace'; g.textAlign = "center";
      g.fillText((pct * 100).toFixed(1) + "%", cx, cy + 14); g.textAlign = "left";
      var sup = B.supply(h);
      var hiItems = [["Current block", F.int(h)], ["Halving block", F.int(next)], ["Next subsidy", F.fixed(B.subsidy(next) / 1e8, 4) + " BTC"], ["21M issued", (sup / 21e14 * 100).toFixed(2) + "%"]];
      hiItems.forEach(function (it, i) {
        var x = 70 + i * 275; g.fillStyle = "#a39e95"; g.font = '500 20px "IBM Plex Sans", system-ui, sans-serif'; g.fillText(it[0], x, 474);
        g.fillStyle = "#f6f4ee"; g.font = '600 34px "IBM Plex Mono", ui-monospace, monospace'; g.fillText(it[1], x, 520);
      });
    } else if (shMode === "pib") {
      ensureMacro();
      g.fillStyle = "#a39e95"; g.font = '600 22px "IBM Plex Sans", system-ui, sans-serif'; g.fillText("PRICED IN BITCOIN  ·  1 BTC = " + (p ? F.usd0(p) : "—"), 70, 200);
      var rows = [
        ["1 oz Gold", macroCache && macroCache.gold && macroCache.gold.length ? macroCache.gold[macroCache.gold.length - 1][1] : null],
        ["1 oz Silver", macroCache && macroCache.silver && macroCache.silver.length ? macroCache.silver[macroCache.silver.length - 1][1] : null],
        ["S&P 500 Index", macroCache && macroCache.sp500 && macroCache.sp500.length ? macroCache.sp500[macroCache.sp500.length - 1][1] : null],
        ["$100,000 USD", 100000]
      ];
      rows.forEach(function (r, i) {
        var y = 276 + i * 74;
        g.strokeStyle = "#242320"; g.lineWidth = 1; g.beginPath(); g.moveTo(70, y + 20); g.lineTo(1130, y + 20); g.stroke();
        g.fillStyle = "#c9c5bc"; g.font = '600 30px "IBM Plex Sans", system-ui, sans-serif'; g.fillText(r[0], 70, y);
        var btcVal = p && r[1] ? r[1] / p : null;
        g.fillStyle = "#f6f4ee"; g.font = '700 34px "IBM Plex Mono", ui-monospace, monospace';
        g.fillText(btcVal != null ? (btcVal >= 1 ? F.fixed(btcVal, 3) : F.fixed(btcVal, 5)) + " BTC" : "—", 520, y);
        g.fillStyle = "#f7931a"; g.font = '600 28px "IBM Plex Mono", ui-monospace, monospace';
        g.fillText(btcVal != null ? F.int(Math.round(btcVal * 1e8)) + " sats" : "—", 860, y);
      });
    } else {
      g.fillStyle = "#f6f4ee"; g.font = '700 116px "IBM Plex Mono", ui-monospace, monospace'; g.fillText(p ? F.usd0(p) : "—", 70, 300);
      if (B.change != null) { g.fillStyle = B.change >= 0 ? "#3ca343" : "#d94f4f"; g.font = '600 38px "IBM Plex Mono", ui-monospace, monospace'; g.fillText(F.pct(B.change, 2) + "  past 24 hours", 74, 360); }
      var items = [["Block", tip ? F.int(tip.height) : "—"], ["Fastest fee", f ? F.rate(f.fastestFee) + " sat/vB" : "—"], ["Hashrate", C.hr ? F.hash(C.hr.hashrate) : "—"], ["Sats per " + B.curUnit(), p ? F.int(1e8 / (p * B.cur.rate)) : "—"]];
      items.forEach(function (it, i) {
        var x = 70 + i * 285; g.fillStyle = "#a39e95"; g.font = '500 22px "IBM Plex Sans", system-ui, sans-serif'; g.fillText(it[0], x, 470);
        g.fillStyle = "#f6f4ee"; g.font = '600 38px "IBM Plex Mono", ui-monospace, monospace'; g.fillText(it[1], x, 520);
      });
    }
    g.fillStyle = "#8c877f"; g.font = '400 21px "IBM Plex Sans", system-ui, sans-serif'; g.fillText("Not financial advice · tnbassfishin.github.io/bitline", 70, 584);
  }
  $("shMode").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-sm]"); if (!b) return;
    shMode = b.dataset.sm;
    [].forEach.call($("shMode").children, function (x) { x.setAttribute("aria-pressed", String(x === b)); });
    drawCard();
  });
  $("shSave").addEventListener("click", function () {
    drawCard(); $("shCanvas").toBlob(function (b) {
      var a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = "bitline-" + shMode + "-" + today() + ".png"; document.body.appendChild(a); a.click(); a.remove();
    });
  });
  if (navigator.canShare) {
    $("shShare").hidden = false;
    $("shShare").addEventListener("click", function () {
      drawCard(); $("shCanvas").toBlob(function (b) {
        var file = new File([b], "bitline-" + shMode + ".png", { type: "image/png" });
        if (navigator.canShare({ files: [file] })) navigator.share({ files: [file], title: "Bitline" }).catch(function () {});
        else B.toast("Sharing isn't available here. Use Download.");
      });
    });
  }

  /* UTXO Consolidation & Dust Planner */
  var UTXO_SCRIPTS = {
    p2tr: { inVb: 57.5, outVb: 43, ovh: 10.5 },
    p2wpkh: { inVb: 68, outVb: 31, ovh: 10.5 },
    "p2sh-p2wpkh": { inVb: 91, outVb: 32, ovh: 10.5 },
    p2pkh: { inVb: 148, outVb: 34, ovh: 10 }
  };
  var utxoNowEdited = false;
  function utxoCalc() {
    if (!utxoNowEdited && C.fees) {
      var liveFee = C.fees.economyFee || C.fees.hourFee || C.fees.minimumFee;
      if (liveFee > 0) $("utxoNow").value = F.rate(liveFee);
    }
    var n = Math.floor(num("utxoCount")), sc = UTXO_SCRIPTS[$("utxoType").value] || UTXO_SCRIPTS.p2wpkh;
    var avg = num("utxoAvg"), rNow = num("utxoNow"), rFut = num("utxoFuture"), p = B.spot();
    var badge = $("utxoBadge");
    if (!(n >= 1) || !(avg > 0) || !(rNow > 0) || !(rFut > 0)) {
      $("utxoOut").innerHTML = '<div class="empty">Enter UTXO count, average size, and fee rates.</div>';
      $("utxoTable").innerHTML = "";
      badge.className = "utxo-badge"; badge.textContent = "Enter values";
      return;
    }
    var conVb = Math.ceil(sc.ovh + n * sc.inVb + sc.outVb);
    var futNoConVb = Math.ceil(sc.ovh + n * sc.inVb + 2 * sc.outVb);
    var futConVb = Math.ceil(sc.ovh + sc.inVb + 2 * sc.outVb);
    var costNow = Math.ceil(conVb * rNow);
    var futNoCon = Math.ceil(futNoConVb * rFut);
    var futCon = Math.ceil(futConVb * rFut);
    var saved = futNoCon - (costNow + futCon);
    var breakEven = n > 1 ? (conVb * rNow) / ((n - 1) * sc.inVb) : Infinity;
    var spendFeeFut = Math.ceil(sc.inVb * rFut);
    if (avg <= spendFeeFut) {
      badge.className = "utxo-badge neg";
      badge.textContent = "Dust risk at " + F.rate(rFut) + " sat/vB";
    } else if (n > 1 && saved > 0) {
      badge.className = "utxo-badge pos";
      badge.textContent = "Consolidate now · save " + F.int(saved) + " sats";
    } else {
      badge.className = "utxo-badge";
      badge.textContent = n === 1 ? "Single UTXO" : "Wait for lower fees";
    }
    var fiat = function (sats) { return p ? money(sats / 1e8 * p) : ""; };
    $("utxoOut").innerHTML =
      stat("Consolidate now", F.int(costNow) + " sats", F.int(conVb) + " vB" + (p ? " · " + fiat(costNow) : "")) +
      stat("Future spend (unconsolidated)", F.int(futNoCon) + " sats", F.int(futNoConVb) + " vB at " + F.rate(rFut) + " sat/vB") +
      stat("Future spend (consolidated)", F.int(futCon) + " sats", "Total w/ now: " + F.int(costNow + futCon) + " sats") +
      stat("Net savings", sgn(saved, function (v) { return F.int(v) + " sats"; }),
        (p ? sgn(saved / 1e8 * p, money) + " · " : "") + (isFinite(breakEven) ? "Break-even > " + F.rate(breakEven) + " sat/vB" : "Single UTXO"),
        cls(saved));
    var tiers = [10, 25, 50, 100, 200];
    $("utxoTable").innerHTML = '<h3 class="sub-title">Economic dust thresholds (' + esc($("utxoType").value.toUpperCase()) + ')</h3>' +
      '<div class="tbl-x"><table class="table"><thead><tr><th>Fee rate</th><th class="r">100% dust</th><th class="r">Min healthy (≤10%)</th><th class="r hide-s">Fee % of your UTXO</th></tr></thead><tbody>' +
      tiers.map(function (r) {
        var dust = Math.ceil(sc.inVb * r), healthy = dust * 10, pct = (dust / avg) * 100;
        var pc = pct >= 100 ? "neg" : pct >= 15 ? "neg" : pct <= 5 ? "pos" : "";
        return '<tr><td>' + r + ' sat/vB</td><td class="r">' + F.int(dust) + ' sats</td><td class="r">' + F.int(healthy) + ' sats</td><td class="r hide-s ' + pc + '">' + (pct >= 100 ? "Unspendable (" + pct.toFixed(0) + "%)" : pct.toFixed(1) + "%") + '</td></tr>';
      }).join("") + '</tbody></table></div>';
  }
  $("utxoNow").addEventListener("input", function () { utxoNowEdited = true; utxoCalc(); });
  ["utxoCount", "utxoType", "utxoAvg", "utxoFuture"].forEach(function (id) {
    $(id).addEventListener("input", utxoCalc);
    $(id).addEventListener("change", utxoCalc);
  });

  /* Bitcoin Stack & Retirement Projector */
  var PL_GENESIS = Date.UTC(2009, 0, 3) / 1000;
  function plFallback(t) {
    var d = Math.max(100, (t - PL_GENESIS) / 86400);
    var fair = Math.pow(10, -17.01593313 + 5.84509376 * Math.log10(d));
    return { fair: fair, low: fair * 0.42 };
  }
  function projPowerLaw(t) {
    var pl = S.models && S.models.pl;
    if (S.powerLaw && pl && S.history && S.history.length >= 3500 && pl.b >= 4.5 && pl.b <= 6.5) {
      return S.powerLaw(t);
    }
    return plFallback(t);
  }
  function projPriceAt(t, spot, model, cagr, nowSec) {
    var yrs = Math.max(0, (t - nowSec) / (365.25 * 86400));
    if (model === "cagr") return spot * Math.pow(1 + cagr / 100, yrs);
    var plNow = projPowerLaw(nowSec);
    var plT = projPowerLaw(t);
    var target = model === "pl-support" ? plT.low : plT.fair;
    var anchor = model === "pl-support" ? plNow.low : plNow.fair;
    // Blend smoothly from live spot at t=0 toward the power-law curve over the first 2 years
    var blend = Math.min(1, yrs / 2);
    var base = spot * (target / (anchor || 1));
    return base * (1 - blend) + target * blend;
  }
  function projCalc() {
    var model = $("projModel").value;
    $("projCagr").closest(".fld").hidden = model !== "cagr";
    var startBtc = num("projBtc"), dca = num("projDca"), years = +$("projYears").value || 10;
    var cagr = num("projCagr"), infl = num("projInfl"), spot = B.spot();
    if (!spot && S.history && S.history.length) spot = S.history[S.history.length - 1][1];
    if (!(spot > 0)) { $("projOut").innerHTML = '<div class="empty">Waiting for live Bitcoin price…</div>'; $("projChart").innerHTML = ""; return; }
    if (!(startBtc >= 0) || !(dca >= 0) || !(infl >= 0) || (model === "cagr" && !isFinite(cagr))) {
      $("projOut").innerHTML = '<div class="empty">Enter valid stack, DCA, and growth assumptions.</div>';
      $("projChart").innerHTML = "";
      return;
    }
    var nowSec = Math.floor(Date.now() / 1000), months = years * 12;
    var btc = startBtc, totalUsd = startBtc * spot, dcaSpent = 0;
    var nomPts = [[nowSec, btc * spot]], realPts = [[nowSec, btc * spot]];
    var endPrice = spot;
    for (var m = 1; m <= months; m++) {
      var t = nowSec + m * 30.4375 * 86400;
      var pr = projPriceAt(t, spot, model, cagr, nowSec);
      endPrice = pr;
      if (dca > 0 && pr > 0) { btc += dca / pr; dcaSpent += dca; totalUsd += dca; }
      var nom = btc * pr;
      var real = nom / Math.pow(1 + infl / 100, m / 12);
      nomPts.push([t, nom]);
      realPts.push([t, real]);
    }
    var endNom = nomPts[nomPts.length - 1][1], endReal = realPts[realPts.length - 1][1];
    var safeSpendYr = endReal * 0.04;
    var endYr = new Date((nowSec + years * 365.25 * 86400) * 1000).getUTCFullYear();
    $("projOut").innerHTML =
      stat("Projected stack (" + endYr + ")", F.fixed(btc, 4) + " BTC", F.int(Math.round(btc * 1e8)) + " sats · +" + F.usdRaw0(dcaSpent) + " DCA") +
      stat("Projected BTC price", F.usd0(endPrice), model === "cagr" ? F.fixed(cagr, 1) + "% CAGR" : (model === "pl-support" ? "Power-Law support" : "Power-Law fair")) +
      stat("Nominal value", money(endNom), "Total cost basis est. " + money(totalUsd), "pos") +
      stat("Today's purchasing power", money(endReal), "After " + F.fixed(infl, 1) + "%/yr fiat inflation") +
      stat("Safe 4% real spend", money(safeSpendYr) + " /yr", money(safeSpendYr / 12) + " /mo in today's " + B.cur.code);
    $("projChart").innerHTML = lineChart([
      { pts: nomPts, color: "var(--accent)", area: true },
      { pts: realPts, color: "var(--up)" }
    ], 800, 160) + '<div class="tl-key"><span><i data-s="background:var(--accent)"></i>Nominal value</span><span><i data-s="background:var(--up)"></i>Inflation-adjusted (today\'s dollars)</span></div>';
  }
  ["projBtc", "projDca", "projYears", "projModel", "projCagr", "projInfl"].forEach(function (id) {
    $(id).addEventListener("input", projCalc);
    $(id).addEventListener("change", projCalc);
  });
  $("projUsePf").addEventListener("click", function () {
    var h = holdings();
    if (!(h.btc > 0)) { B.toast("Add a buy in Portfolio first to import your stack."); return; }
    $("projBtc").value = +h.btc.toFixed(8);
    projCalc();
    B.toast("Loaded " + (+h.btc.toFixed(6)) + " BTC from Portfolio.");
  });

  /* Offline Raw Tx, PSBT & Wallet Address Preview (100% local, zero network) */
  function renderDecoded(tx) {
    var badges = [];
    badges.push('<span class="pill">' + (tx.kind === "psbt" ? "PSBT v" + (tx.psbtVersion || 0) : "Raw Tx v" + tx.version) + '</span>');
    if (tx.isSegwit) badges.push('<span class="pill">SegWit</span>');
    if (tx.isRbf) badges.push('<span class="pill">RBF</span>');
    if (tx.kind === "psbt") badges.push('<span class="pill">' + tx.signedCount + '/' + tx.vin.length + (tx.signedCount > 0 ? ' sig data (unverified)' : ' signed') + '</span>');
    var kpis = stat("Outputs total", F.btc(tx.totalOutSats, 8), B.spot() ? money(tx.totalOutSats / 1e8 * B.spot()) : "") +
      stat("Size", F.int(tx.vsize) + " vB", F.int(tx.size) + " B · " + F.int(tx.weight) + " WU") +
      stat("Locktime", esc(tx.locktimeLabel), tx.vin.length + " in → " + tx.vout.length + " out");
    if (tx.kind === "psbt" && tx.feeSats != null) {
      var feeSub = (tx.feeRate != null ? F.rate(tx.feeRate) + " sat/vB est." : "") +
        (B.spot() ? " · " + money(tx.feeSats / 1e8 * B.spot()) : "") +
        (tx.feeVerified ? " · prev-tx verified" : " · unverified (WITNESS_UTXO only)");
      kpis += stat("PSBT fee", F.int(tx.feeSats) + " sats", feeSub, tx.feeSats < 0 ? "neg" : "");
    }
    var inHtml = tx.vin.slice(0, 20).map(function (i, idx) {
      var st = tx.kind === "psbt" ? (i.finalized ? "Final script (unverified)" : i.signed ? "Sig data (unverified)" : "Unsigned") : (i.witness && i.witness.length ? i.witness.length + " wit" : i.isCoinbase ? "Coinbase" : "Legacy");
      var addr = i.prevAddress ? i.prevAddress : (i.txid.slice(0, 12) + "…:" + i.vout);
      return '<div class="txio-row"><span class="pill">' + esc(i.prevType || st) + '</span><span class="txio-addr"><code>' + esc(addr) + '</code></span><b>' + (i.prevValue != null ? F.btc(i.prevValue, 6) : esc(st)) + '</b></div>';
    }).join("");
    var outHtml = tx.vout.slice(0, 20).map(function (o) {
      var lbl = o.type === "OP_RETURN" ? (o.opReturn ? '"' + o.opReturn + '"' : o.scriptHex.slice(0, 28)) : (o.address || o.scriptHex.slice(0, 28));
      return '<div class="txio-row"><span class="pill">' + esc(o.type) + (o.hasDerivation ? ' · Derivation info (unverified)' : '') + '</span><span class="txio-addr"><code>' + esc(lbl) + '</code></span><b>' + F.btc(o.value, 6) + '</b></div>';
    }).join("");
    $("decOut").innerHTML = '<div class="tx-badges">' + badges.join("") + '</div>' +
      '<div class="stat-row">' + kpis + '</div>' +
      '<div class="hash"><code class="selectable">txid: ' + esc(tx.txid) + '</code><button class="btn icon" type="button" data-dcopy="' + esc(tx.txid) + '" aria-label="Copy txid"><svg><use href="#i-copy"/></svg></button></div>' +
      '<div class="txio-grid"><div><div class="txio-h">Inputs (' + tx.vin.length + ')</div><div class="txio-list">' + inHtml + '</div></div>' +
      '<div><div class="txio-h">Outputs (' + tx.vout.length + ')</div><div class="txio-list">' + outHtml + '</div></div></div>';
  }
  function runDecode() {
    var raw = ($("decIn") && $("decIn").value || "").trim();
    if (!raw) { $("decOut").innerHTML = ""; return; }
    var sec = B.looksLikeSecret && B.looksLikeSecret(raw);
    if (sec) {
      $("decIn").value = "";
      $("decOut").innerHTML = '<div class="empty neg">Refused: never paste a private key or seed phrase here.</div>';
      return;
    }
    if (!window.BitlineTx) { $("decOut").innerHTML = '<div class="empty">Offline decoder module not loaded.</div>'; return; }
    window.BitlineTx.decode(raw).then(renderDecoded).catch(function (err) {
      $("decOut").innerHTML = '<div class="empty neg">' + esc(err && err.message || "Couldn't decode input.") + '</div>';
    });
  }
  $("decTab").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-dm]"); if (!b) return;
    var mode = b.dataset.dm;
    [].forEach.call($("decTab").children, function (x) { x.setAttribute("aria-pressed", String(x === b)); });
    $("decTxPane").hidden = mode !== "tx";
    $("decXpubPane").hidden = mode !== "xpub";
  });
  $("decIn").addEventListener("input", runDecode);
  $("decSampleTx").addEventListener("click", function () { if (window.BitlineTx) { $("decIn").value = window.BitlineTx.SAMPLE_TX; runDecode(); } });
  $("decSamplePsbt").addEventListener("click", function () { if (window.BitlineTx) { $("decIn").value = window.BitlineTx.SAMPLE_PSBT; runDecode(); } });
  $("decClear").addEventListener("click", function () { $("decIn").value = ""; $("decOut").innerHTML = ""; });
  $("decOut").addEventListener("click", function (e) {
    var c = e.target.closest("[data-dcopy]"); if (c) B.copy(c.dataset.dcopy);
  });
  $("xpPrevForm").addEventListener("submit", function (e) {
    e.preventDefault();
    var raw = ($("xpKey").value || "").trim();
    var sec = B.looksLikeSecret && B.looksLikeSecret(raw);
    if (sec) {
      $("xpKey").value = "";
      $("xpPrevOut").innerHTML = '<div class="empty neg">Refused: never paste a private key or seed phrase. Use a public xpub, ypub, zpub or descriptor.</div>';
      return;
    }
    if (!window.BitlineXpub) { $("xpPrevOut").innerHTML = '<div class="empty">Wallet derivation module unavailable.</div>'; return; }
    var clean = raw.replace(/\s+/g, ""), ty = /^xpub/.test(clean) ? $("xpType").value : "", ch = +$("xpBranch").value || 0;
    window.BitlineXpub.parse(clean, ty).then(function (node) {
      var branch = node.recvOnly ? 0 : ch;
      return window.BitlineXpub.addresses(node, branch, 0, 10).then(function (list) {
        $("xpPrevOut").innerHTML = '<div class="tbl-x"><table class="table"><thead><tr><th>Path</th><th>Address</th><th class="r">Actions</th></tr></thead><tbody>' +
          list.map(function (a) {
            return '<tr><td><code>/' + branch + '/' + a.index + '</code></td><td><code class="selectable">' + esc(a.address) + '</code></td><td class="r"><span class="xp-acts"><button class="btn icon" type="button" data-dqr="' + esc(a.address) + '" data-dpath="/' + branch + '/' + a.index + '" aria-label="Show QR code"><svg><use href="#i-qr"/></svg></button><button class="btn icon" type="button" data-dcopy="' + esc(a.address) + '" aria-label="Copy address"><svg><use href="#i-copy"/></svg></button></span></td></tr>';
          }).join("") + '</tbody></table></div>';
      });
    }).catch(function (err) {
      if (err && err.privateKey) $("xpKey").value = "";
      $("xpPrevOut").innerHTML = '<div class="empty neg">' + esc(err && err.message || "Invalid extended public key or descriptor.") + '</div>';
    });
  });
  $("xpPrevOut").addEventListener("click", function (e) {
    var q = e.target.closest("[data-dqr]");
    if (q && B.openQr) { B.openQr("Derived address", "bitcoin:" + q.dataset.dqr, "Path " + (q.dataset.dpath || "")); return; }
    var c = e.target.closest("[data-dcopy]"); if (c) B.copy(c.dataset.dcopy);
  });

  /* Stuck-Tx RBF / CPFP Rescue Calculator */
  var bumpTargetEdited = false;
  function bumpCalc() {
    if (!bumpTargetEdited && C.fees && C.fees.fastestFee > 0) {
      $("bumpTarget").value = F.rate(C.fees.fastestFee);
    }
    var vb = num("bumpVb"), fee = num("bumpFee"), target = num("bumpTarget"), cvb = num("bumpChildVb") || 110;
    if (!(vb > 0) || !(fee >= 0) || !(target > 0) || !B.calcFeeBump) {
      $("bumpOut").innerHTML = '<div class="empty">Enter stuck tx size, fee paid, and target fee rate.</div>';
      return;
    }
    var r = B.calcFeeBump(vb, fee, target, cvb), p = B.spot();
    var fiat = function (sats) { return p ? " · " + money(sats / 1e8 * p) : ""; };
    $("bumpOut").innerHTML =
      stat("Current fee rate", F.rate(r.curRate) + " sat/vB", r.alreadyFast ? "Already meets target rate" : "Below " + F.rate(target) + " sat/vB target", r.alreadyFast ? "pos" : "neg") +
      stat("RBF replacement total", F.int(r.rbfTotal) + " sats", "+" + F.int(r.rbfExtra) + " sats extra · " + F.rate(r.rbfRate) + " sat/vB" + fiat(r.rbfTotal)) +
      stat("CPFP child fee (" + F.int(r.childVb) + " vB)", F.int(r.cpfpChildFee) + " sats", "Set child to " + F.rate(r.cpfpChildRate) + " sat/vB" + fiat(r.cpfpChildFee)) +
      stat("CPFP package rate", F.rate(r.cpfpPkgRate) + " sat/vB", F.int(vb + r.childVb) + " vB combined · " + F.int(fee + r.cpfpChildFee) + " sats total");
  }
  $("bumpTarget").addEventListener("input", function () { bumpTargetEdited = true; bumpCalc(); });
  ["bumpVb", "bumpFee", "bumpChildVb"].forEach(function (id) { $(id).addEventListener("input", bumpCalc); });

  function renderCalc() { whatIf(); btcVsGold(); pricedInBtc(); feeCalc(); hours(); utxoCalc(); bumpCalc(); projCalc(); mining(); drawCard(); }
  B.on("view", function (v) {
    if (v === "portfolio") wlLoad();
    if (v === "portfolio") { fillPrice(); pfRender(); }
    if (v === "calc") renderCalc();
  });
  B.on("price", function () { if (B.view === "portfolio") pfRender(); if (B.view === "calc") { pricedInBtc(); utxoCalc(); bumpCalc(); projCalc(); } });
  B.on("currency", function () { if (B.view === "portfolio") pfRender(); if (B.view === "calc") renderCalc(); });
  B.on("units", function () { if (B.view === "portfolio") pfRender(); if (B.view === "calc") renderCalc(); });
  B.on("stats", function (p) { if (p === "history") { if (B.view === "calc") { whatIf(); btcVsGold(); pricedInBtc(); projCalc(); drawCard(); } if (B.view === "portfolio") { fillPrice(); pfRender(); } } });
  B.on("day", function () { if (B.view === "calc") hours(); });
  B.on("chain", function (p) { if (B.view !== "calc") return; if (p === "fees") { feeCalc(); utxoCalc(); bumpCalc(); } if (p === "hr" || p === "blocks") mining(); if (p === "blocks") { hours(); drawCard(); } });
})();
