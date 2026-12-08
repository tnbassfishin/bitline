/* Bitline blocks: last 24 hours of blocks, recent block list, search and details. */
(function () {
  "use strict";
  var B = window.Bitline, C = B.chain, $ = B.$, F = B.fmt, esc = B.esc;
  var DAY = 86400;
  var list = [];        // every block fetched, newest first, unique by height
  var lowest = null;    // next height to fetch going back
  var started = false, fetching = false;

  function merge(more) {
    var byH = {};
    list.concat(more).forEach(function (b) { if (b && b.height != null) byH[b.height] = Object.assign(byH[b.height] || {}, b); });
    list = Object.keys(byH).map(function (h) { return byH[h]; }).sort(function (a, b) { return b.height - a.height; });
    lowest = list.length ? list[list.length - 1].height - 1 : null;
  }

  function fetchMore() {
    if (fetching || lowest == null || lowest < 0) return Promise.resolve();
    fetching = true;
    $("blocksLoading").hidden = false;
    return C.blocksFrom(lowest).then(function (more) { merge(more); render(); })
      .catch(function () { B.toast("Couldn't load more blocks. Try again in a moment."); })
      .then(function () { fetching = false; $("blocksLoading").hidden = true; });
  }

  var fails = 0;
  function fillDay() {
    var cutoff = Date.now() / 1000 - DAY - 1800;
    var oldest = list[list.length - 1];
    if (!oldest || oldest.timestamp < cutoff) { $("blocksLoading").hidden = true; return; }
    var before = list.length;
    fetchMore().then(function () {
      if (list.length === before) { if (++fails <= 4) setTimeout(fillDay, 5000 * fails); return; } // back off when nothing loads
      fails = 0;
      if (list[list.length - 1].timestamp >= cutoff) setTimeout(fillDay, 120);
    });
  }

  // Fetch any heights missing between blocks (for example after the tab slept)
  var gapBusy = false;
  function fillGap() {
    if (gapBusy) return;
    for (var i = 1; i < list.length; i++) {
      if (list[i - 1].height - list[i].height > 1) {
        gapBusy = true;
        C.blocksFrom(list[i - 1].height - 1)
          .then(function (m) { gapBusy = false; merge(m); render(); fillGap(); })
          .catch(function () { gapBusy = false; });
        return;
      }
    }
  }

  function start() {
    if (started || !C.blocks.length) return;
    started = true;
    merge(C.blocks);
    render();
    fillDay();
  }

  // ── 24 hour timeline ──
  function renderDay() {
    var now = Date.now() / 1000, from = now - DAY;
    var day = list.filter(function (b) { return b.timestamp >= from; });
    var maxTx = Math.max.apply(null, day.map(function (b) { return b.tx_count || 0; }).concat([1]));
    // One column per hour; each block is a segment (height = its transactions), colored by its median fee
    var cols = [], hi;
    for (hi = 0; hi < 24; hi++) cols.push([]);
    day.forEach(function (b) { cols[Math.min(23, Math.max(0, Math.floor((b.timestamp - from) / 3600)))].push(b); });
    var maxHour = Math.max.apply(null, cols.map(function (c) { return c.reduce(function (s, b) { return s + (b.tx_count || 0); }, 0); }).concat([1]));
    $("dayBars").innerHTML = cols.map(function (c) {
      c.sort(function (x, y) { return x.height - y.height; });
      return '<div class="hr">' + c.map(function (b) {
        var h = Math.max(2.5, (b.tx_count || 0) / maxHour * 100);
        var fee = b.extras && b.extras.medianFee;
        return '<button class="day-bar" type="button" data-h="' + (+b.height) + '" aria-label="Block ' + (+b.height) + '" data-s="height:' + h.toFixed(1) + '%;--c:' + B.feeColor(fee == null ? 2 : fee) + '"></button>';
      }).join("") + '</div>';
    }).join("");
    // hour labels every 3 hours
    var axis = "", d = new Date(from * 1000);
    d.setMinutes(0, 0, 0); d.setHours(d.getHours() + 1);
    while (d.getHours() % 3) d.setHours(d.getHours() + 1);
    for (; d.getTime() / 1000 < now - 1800; d.setHours(d.getHours() + 3)) {
      var x = (d.getTime() / 1000 - from) / DAY * 100;
      axis += '<span data-s="left:' + x.toFixed(2) + '%">' + d.toLocaleTimeString([], { hour: "numeric" }) + '</span>';
    }
    $("dayAxis").innerHTML = axis;
    [].forEach.call($("day").querySelectorAll(".day-grid"), function (g) { g.remove(); });
    [].forEach.call($("dayAxis").children, function (s) {
      var g = document.createElement("div"); g.className = "day-grid"; g.style.left = s.style.left; $("day").insertBefore(g, $("dayBars"));
    });

    var complete = list.length && list[list.length - 1].timestamp <= from;
    $("dCount").innerHTML = day.length ? F.int(day.length) + (complete ? "" : "<small> so far</small>") : "—";
    if (day.length > 1) {
      var span = day[0].timestamp - day[day.length - 1].timestamp;
      $("dAvg").textContent = F.dur(span / (day.length - 1));
    }
    $("dTx").textContent = day.length ? F.int(day.reduce(function (s, b) { return s + (b.tx_count || 0); }, 0)) : "—";
    var fees = day.reduce(function (s, b) { return s + ((b.extras && b.extras.totalFees) || 0); }, 0);
    $("dFees").textContent = fees ? F.btc(fees, 3) : "—";
  }

  // ── Block table ──
  function renderTable() {
    $("blockRows").innerHTML = list.map(function (b) {
      var x = b.extras || {}, fee = x.medianFee;
      return '<tr data-h="' + (+b.height) + '" tabindex="0" role="button">' +
        '<td class="h">' + F.int(b.height) + '</td>' +
        '<td title="' + esc(F.date(b.timestamp)) + '">' + esc(F.ago(b.timestamp)) + '</td>' +
        '<td class="hide-s">' + esc(x.pool && x.pool.name || "—") + '</td>' +
        '<td class="r">' + F.int(b.tx_count) + '</td>' +
        '<td class="r hide-s">' + F.bytes(b.size) + '</td>' +
        '<td class="r">' + (fee != null ? '<span class="feepill" data-s="--c:' + B.feeColor(fee) + '"><i></i>' + F.rate(fee) + ' sat/vB</span>' : "—") + '</td>' +
        '<td class="r hide-s">' + (x.totalFees != null ? F.btc(x.totalFees, 3) : "—") + '</td></tr>';
    }).join("");
  }

  // Blocks of the last 24 hours, newest first, and whether the full day has loaded
  B.day = function () {
    var from = Date.now() / 1000 - DAY;
    return { blocks: list.filter(function (b) { return b.timestamp >= from; }), complete: !!(list.length && list[list.length - 1].timestamp <= from) };
  };

  if ($("dayLegend") && B.feeLegendHTML) $("dayLegend").innerHTML = B.feeLegendHTML();

  function render() {
    if (!list.length) return;
    B.emit("day");
    var htxt = F.int(list[0].height);
    if (B.view !== "blocks") { $("sbBlock").textContent = htxt; if ($("mobBlock")) $("mobBlock").textContent = htxt; return; }
    renderDay();
    renderTable();
    $("sbBlock").textContent = htxt;
    if ($("mobBlock")) $("mobBlock").textContent = htxt;
  }

  // ── Tooltip on the timeline ──
  var tip = $("tip");
  function byHeight(h) { return list.filter(function (b) { return b.height === h; })[0]; }
  $("dayBars").addEventListener("mousemove", function (e) {
    var bar = e.target.closest(".day-bar");
    if (!bar) { tip.style.display = "none"; return; }
    var b = byHeight(+bar.dataset.h);
    if (!b) return;
    var x = b.extras || {};
    tip.innerHTML = '<b>' + F.int(b.height) + '</b><br>' + esc(F.time(b.timestamp)) + ' · ' + esc(F.ago(b.timestamp)) +
      '<br>' + F.int(b.tx_count) + ' transactions' + (x.medianFee != null ? '<br>Median fee ' + F.rate(x.medianFee) + ' sat/vB' : '') +
      (x.pool && x.pool.name ? '<br>Mined by ' + esc(x.pool.name) : '');
    tip.style.display = "block";
    var w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = Math.min(window.innerWidth - w - 8, Math.max(8, e.clientX - w / 2)) + "px";
    tip.style.top = Math.max(8, e.clientY - h - 14) + "px";
  });
  $("dayBars").addEventListener("mouseleave", function () { tip.style.display = "none"; });
  $("dayBars").addEventListener("click", function (e) {
    var bar = e.target.closest(".day-bar");
    if (bar) { tip.style.display = "none"; openHeight(+bar.dataset.h); }
  });
  $("blockRows").addEventListener("click", function (e) {
    var tr = e.target.closest("tr[data-h]");
    if (tr) openHeight(+tr.dataset.h);
  });
  $("blockRows").addEventListener("keydown", function (e) {
    if (e.key !== "Enter" && e.key !== " ") return;
    var tr = e.target.closest("tr[data-h]");
    if (tr) { e.preventDefault(); openHeight(+tr.dataset.h); }
  });
  $("moreBlocks").addEventListener("click", fetchMore);

  // ── Details sheet ──
  var shown = null;
  function field(label, value) { return '<div><span>' + esc(label) + '</span><b>' + value + '</b></div>'; }
  function usdOf(sats) { return B.spot() ? F.usdSmall(sats / 1e8 * B.spot()) : null; }

  function showLoading(title) {
    $("detailTitle").textContent = title;
    $("detailBody").innerHTML = '<div class="loading" data-s="padding:30px 0"><span class="spinner"></span>Loading</div>';
    B.openSheet("detail");
  }

  var HEX64 = /^[0-9a-f]{64}$/i;
  function showBlock(b) {
    shown = b;
    var bid = typeof b.id === "string" && HEX64.test(b.id) ? b.id.toLowerCase() : "";
    B.setHash("block/" + (+b.height || 0));
    var x = b.extras || {}, tip = B.tip ? B.tip.height : b.height;
    $("detailTitle").textContent = "Block";
    var conf = tip - b.height + 1;
    var fees = x.totalFees, reward = x.reward != null ? x.reward : (fees != null ? fees + B.subsidy(b.height) : null);
    var html = '<div class="big-h">' + F.int(b.height) + '</div>' +
      '<div class="muted">' + (x.pool && x.pool.name ? "Mined by " + esc(x.pool.name) + " · " : "") + esc(F.date(b.timestamp)) + " · " + esc(F.ago(b.timestamp)) + '</div>' +
      '<div class="fields">' +
      field("Transactions", F.int(b.tx_count)) +
      field("Size", F.bytes(b.size) + (b.weight ? ' <span class="muted">· ' + F.int(b.weight / 4) + ' vB</span>' : "")) +
      field("Median fee", x.medianFee != null ? F.rate(x.medianFee) + " sat/vB" : "—") +
      field("Fee range", x.feeRange && x.feeRange.length ? F.rate(x.feeRange[0]) + " – " + F.rate(x.feeRange[x.feeRange.length - 1]) + " sat/vB" : "—") +
      field("Fees", fees != null ? F.btc(fees, 4) + (usdOf(fees) ? ' <span class="muted">· ' + usdOf(fees) + '</span>' : "") : "—") +
      field("Miner reward", reward != null ? F.btc(reward, 4) + (usdOf(reward) ? ' <span class="muted">· ' + usdOf(reward) + '</span>' : "") : "—") +
      field("Confirmations", F.int(conf)) +
      field("Difficulty", b.difficulty ? F.big(b.difficulty) : "—") +
      '</div>' +
      '<div class="hash"><code class="selectable">' + esc(bid || b.id) + '</code><button class="btn icon" type="button" data-copy="' + esc(bid || b.id) + '" aria-label="Copy block hash"><svg><use href="#i-copy"/></svg></button></div>' +
      '<div class="sheet-actions"><span class="muted">' + (b.nonce != null ? "Nonce " + F.int(b.nonce) : "") + '</span><span class="tb-space"></span>' +
      (bid ? '<a class="btn" href="https://mempool.space/block/' + encodeURIComponent(bid) + '" target="_blank" rel="noopener">View on mempool.space<svg><use href="#i-out"/></svg></a>' : '') + '</div>';
    $("detailBody").innerHTML = html;
    $("dPrev").hidden = $("dNext").hidden = false;
    $("dPrev").disabled = b.height <= 0;
    $("dNext").disabled = b.height >= tip;
    B.openSheet("detail");
  }

  function showTx(t) {
    shown = null;
    var txid = typeof t.txid === "string" && HEX64.test(t.txid) ? t.txid.toLowerCase() : "";
    if (txid) B.setHash("tx/" + txid);
    $("detailTitle").textContent = "Transaction";
    $("dPrev").hidden = $("dNext").hidden = true;
    var vsize = t.weight ? t.weight / 4 : t.size;
    var out = (t.vout || []).reduce(function (s, o) { return s + (o.value || 0); }, 0);
    var st = t.status || {};
    var conf = st.confirmed && B.tip ? B.tip.height - st.block_height + 1 : 0;
    var html = '<div class="big-h">' + F.btc(out, 8).replace(" BTC", "") + ' <span data-s="font-size:20px" class="muted">BTC</span></div>' +
      '<div class="muted">' + (st.confirmed ? "Confirmed " + esc(F.ago(st.block_time)) + " in block " + F.int(st.block_height) : "Waiting in the mempool to be mined") +
      (usdOf(out) ? " · about " + usdOf(out) + " today" : "") + '</div>' +
      '<div class="fields">' +
      field("Fee", F.int(t.fee) + " sats" + (usdOf(t.fee) ? ' <span class="muted">· ' + usdOf(t.fee) + '</span>' : "")) +
      field("Fee rate", F.rate(t.fee / vsize) + " sat/vB") +
      field("Size", F.int(vsize) + " vB") +
      field("Confirmations", st.confirmed ? F.int(conf) : "None yet") +
      field("Inputs", F.int((t.vin || []).length)) +
      field("Outputs", F.int((t.vout || []).length)) +
      '</div>' +
      '<div class="hash"><code class="selectable">' + esc(txid || t.txid) + '</code><button class="btn icon" type="button" data-copy="' + esc(txid || t.txid) + '" aria-label="Copy transaction ID"><svg><use href="#i-copy"/></svg></button></div>' +
      '<div class="sheet-actions">' + (st.confirmed ? '<button class="btn" type="button" data-goto="' + (Math.floor(+st.block_height) || 0) + '">Open block ' + F.int(st.block_height) + '</button>' : (txid ? '<button class="btn" type="button" data-watch-tx="' + esc(txid) + '">Notify when confirmed</button>' : '')) +
      '<span class="tb-space"></span>' + (txid ? '<a class="btn" href="https://mempool.space/tx/' + encodeURIComponent(txid) + '" target="_blank" rel="noopener">View on mempool.space<svg><use href="#i-out"/></svg></a>' : '') + '</div>';
    $("detailBody").innerHTML = html;
    B.openSheet("detail");
  }

  function showAddress(a, st, txs) {
    shown = null; B.setHash("address/" + a);
    $("detailTitle").textContent = "Address";
    $("dPrev").hidden = $("dNext").hidden = true;
    var c = st.chain_stats, m = st.mempool_stats;
    var bal = c.funded_txo_sum - c.spent_txo_sum, pend = m.funded_txo_sum - m.spent_txo_sum;
    var lc = a.toLowerCase();
    var rows = txs.slice(0, 10).map(function (t) {
      var net = 0;
      (t.vout || []).forEach(function (o) { if ((o.scriptpubkey_address || "") === a || (o.scriptpubkey_address || "").toLowerCase() === lc) net += o.value; });
      (t.vin || []).forEach(function (i) { var o = i.prevout; if (o && ((o.scriptpubkey_address || "") === a || (o.scriptpubkey_address || "").toLowerCase() === lc)) net -= o.value; });
      var when = t.status && t.status.confirmed ? F.ago(t.status.block_time) : "unconfirmed";
      return '<button class="atx" type="button" data-tx="' + esc(t.txid) + '"><code>' + esc(t.txid.slice(0, 10)) + '…' + esc(t.txid.slice(-6)) + '</code><span class="muted">' + esc(when) + '</span><b class="' + (net >= 0 ? "pos" : "neg") + '">' + (net >= 0 ? "+" : "−") + F.btc(Math.abs(net), 6).replace(" BTC", "") + '</b></button>';
    }).join("");
    $("detailBody").innerHTML = '<div class="big-h">' + F.btc(bal, 8).replace(" BTC", "") + ' <span data-s="font-size:20px" class="muted">BTC</span></div>' +
      '<div class="muted">' + (usdOf(bal) ? "About " + usdOf(bal) + " today" : "Balance") + (pend ? " · " + (pend > 0 ? "+" : "−") + F.btc(Math.abs(pend), 6) + " unconfirmed" : "") + '</div>' +
      '<div class="fields">' +
      field("Total received", F.btc(c.funded_txo_sum, 4)) + field("Total sent", F.btc(c.spent_txo_sum, 4)) +
      field("Transactions", F.int(c.tx_count + m.tx_count)) + field("Unspent outputs", F.int(c.funded_txo_count - c.spent_txo_count)) + '</div>' +
      '<div class="hash"><code class="selectable">' + esc(a) + '</code><button class="btn icon" type="button" data-copy="' + esc(a) + '" aria-label="Copy address"><svg><use href="#i-copy"/></svg></button></div>' +
      (rows ? '<div class="sec-head" data-s="margin-top:14px"><h2 class="section-title">Latest transactions</h2></div><div class="atxs">' + rows + '</div>' : "") +
      '<div class="sheet-actions"><button class="btn" type="button" data-watch-addr="' + esc(a) + '">Notify on new activity</button><span class="tb-space"></span><a class="btn" href="https://mempool.space/address/' + esc(a) + '" target="_blank" rel="noopener">View on mempool.space<svg><use href="#i-out"/></svg></a></div>';
    B.openSheet("detail");
  }
  function openAddress(a) {
    showLoading("Address");
    Promise.all([C.address(a), C.addressTxs(a).catch(function () { return []; })])
      .then(function (r) { showAddress(a, r[0], r[1]); })
      .catch(function () { fail("Couldn't find that address."); });
  }

  function fail(text) { B.closeSheet(); B.toast(text); }

  function openHeight(h) {
    showLoading("Block");
    C.blockByHeight(h).then(showBlock).catch(function () { fail("Couldn't find block " + F.int(h) + "."); });
  }
  B.openHeight = openHeight;
  B.routes.block = function (h) { if (/^\d{1,8}$/.test(h)) openHeight(+h); };
  B.routes.tx = function (id) { if (/^[0-9a-fA-F]{64}$/.test(id)) { showLoading("Transaction"); C.tx(id.toLowerCase()).then(showTx).catch(function () { fail("Couldn't load that transaction."); }); } };
  B.routes.address = function (a) { var norm = B.normalizeAddress(a); if (norm) openAddress(norm); };
  B.openBlock = function (b) {
    if (b && b.id) { showLoading("Block"); C.blockByHash(b.id).then(showBlock).catch(function () { showBlock(b); }); }
  };

  $("detailBody").addEventListener("click", function (e) {
    var c = e.target.closest("[data-copy]");
    if (c) { B.copy(c.dataset.copy); return; }
    var wt = e.target.closest("[data-watch-tx]");
    if (wt) { B.watch.tx(wt.dataset.watchTx); return; }
    var wa = e.target.closest("[data-watch-addr]");
    if (wa) { B.watch.addr(wa.dataset.watchAddr); return; }
    var tx = e.target.closest("[data-tx]");
    if (tx) { showLoading("Transaction"); C.tx(tx.dataset.tx).then(showTx).catch(function () { fail("Couldn't load that transaction."); }); return; }
    var g = e.target.closest("[data-goto]");
    if (g) openHeight(+g.dataset.goto);
  });
  $("dPrev").addEventListener("click", function () { if (shown) openHeight(shown.height - 1); });
  $("dNext").addEventListener("click", function () { if (shown) openHeight(shown.height + 1); });
  document.addEventListener("keydown", function (e) {
    if (!$("detail").classList.contains("on") || !shown || e.target.tagName === "INPUT") return;
    if (e.key === "ArrowLeft" && !$("dPrev").disabled) openHeight(shown.height - 1);
    if (e.key === "ArrowRight" && !$("dNext").disabled) openHeight(shown.height + 1);
  });

  // ── Search ──
  function search(q) {
    q = q.trim().replace(/[,\s]/g, "");
    if (!q) return;
    if (/^\d{1,8}$/.test(q)) {
      var h = +q;
      if (B.tip && h > B.tip.height) {
        var left = h - B.tip.height;
        B.toast("Block " + F.int(h) + " hasn't been mined yet. Expect it in about " + F.dur(left * 600) + ".");
        return;
      }
      openHeight(h);
      return;
    }
    if (/^[0-9a-fA-F]{64}$/.test(q)) {
      q = q.toLowerCase();
      var asBlock = function () { return C.blockByHash(q).then(showBlock); };
      var asTx = function () { return C.tx(q).then(showTx); };
      showLoading("Searching");
      (q.indexOf("00000000") === 0 ? asBlock().catch(asTx) : asTx().catch(asBlock))
        .catch(function () { fail("Nothing found for that hash."); });
      return;
    }
    var addr = B.normalizeAddress(q);
    if (addr) { openAddress(addr); return; }
    B.toast("Enter a block height, a block hash, a transaction ID or an address.");
  }
  B.search = search;
  $("search").addEventListener("keydown", function (e) {
    if (e.key === "Enter") { search(e.target.value); }
    if (e.key === "Escape") { e.target.value = ""; e.target.blur(); }
  });
  B.focusSearch = function () { var s = $("search"); s.focus(); s.select(); };

  // ── Live updates ──
  B.on("chain", function (part) {
    if (part !== "blocks") return;
    if (!started) { start(); return; }
    merge(C.blocks.slice(0, 15));
    render();
    fillGap();
  });
  B.on("view", function (v) { if (v === "blocks") render(); });
  setInterval(function () { if (B.view === "blocks" && !document.hidden) render(); }, 60000);
  start();
})();
