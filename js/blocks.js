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
  function decodeAscii(hexStr) {
    if (typeof hexStr !== "string" || hexStr.length < 4) return "";
    var out = "";
    for (var i = 0; i + 1 < hexStr.length; i += 2) {
      var code = parseInt(hexStr.slice(i, i + 2), 16);
      if (code >= 32 && code <= 126) out += String.fromCharCode(code);
      else if (out.length && out[out.length - 1] !== " ") out += " ";
    }
    return out.replace(/\s+/g, " ").trim().slice(0, 120);
  }
  function scriptTag(type) {
    var m = { v1_p2tr: "P2TR", v0_p2wpkh: "P2WPKH", v0_p2wsh: "P2WSH", p2pkh: "P2PKH", p2sh: "P2SH", op_return: "OP_RETURN", multisig: "MULTISIG", p2pk: "P2PK" };
    return m[type] || (type ? String(type).toUpperCase() : "");
  }
  function decodeOpReturn(asm, hex) {
    if (typeof asm === "string") {
      var m = /OP_PUSH(?:DATA\d+|BYTES_\d+)\s+([0-9a-f]{4,})/i.exec(asm);
      if (m) return decodeAscii(m[1]);
    }
    if (typeof hex === "string" && /^6a/i.test(hex)) return decodeAscii(hex.slice(4));
    return "";
  }
  function explorerLink(path) {
    var base = B.chainWeb ? B.chainWeb() : "https://mempool.space";
    var label = B.nodeLabel ? B.nodeLabel() : "mempool.space";
    return '<a class="btn" href="' + esc(base + path) + '" target="_blank" rel="noopener noreferrer">View on ' + esc(label) + '<svg><use href="#i-out"/></svg></a>';
  }

  var blkTxState = { bid: "", loaded: 0, total: 0, busy: false };
  function renderBlkTxRows(txs) {
    return (txs || []).map(function (t) {
      var out = (t.vout || []).reduce(function (s, o) { return s + (o.value || 0); }, 0);
      var vb = t.weight ? t.weight / 4 : t.size || 1;
      var isCb = t.vin && t.vin[0] && t.vin[0].is_coinbase;
      var meta = isCb ? "Coinbase" : (t.fee != null ? F.rate(t.fee / vb) + " sat/vB" : "—");
      return '<button class="atx" type="button" data-tx="' + esc(t.txid) + '"><code>' + esc(t.txid.slice(0, 10)) + '…' + esc(t.txid.slice(-6)) + '</code><span class="muted">' + esc(meta) + '</span><b>' + F.btc(out, 4).replace(" BTC", "") + ' BTC</b></button>';
    }).join("");
  }
  function loadBlockTxs(bid, start) {
    if (!bid || blkTxState.busy) return;
    blkTxState.busy = true;
    var moreBtn = $("blkMoreTx");
    if (moreBtn) moreBtn.disabled = true;
    C.blockTxs(bid, start).then(function (txs) {
      blkTxState.busy = false;
      if (blkTxState.bid !== bid) return;
      var listEl = $("blkTxList");
      if (!listEl) return;
      if (start === 0) {
        listEl.innerHTML = "";
        if (txs && txs[0] && txs[0].vin && txs[0].vin[0] && txs[0].vin[0].scriptsig) {
          var tag = decodeAscii(txs[0].vin[0].scriptsig);
          var cbEl = $("blkCoinbase");
          if (cbEl && tag) { cbEl.textContent = tag; cbEl.closest("div").hidden = false; }
        }
      }
      if (Array.isArray(txs) && txs.length) {
        listEl.insertAdjacentHTML("beforeend", renderBlkTxRows(txs));
        blkTxState.loaded += txs.length;
      } else if (start === 0) {
        listEl.innerHTML = '<div class="muted">Transactions unavailable from this node.</div>';
      }
      if (moreBtn) {
        moreBtn.disabled = false;
        moreBtn.hidden = !Array.isArray(txs) || txs.length < 25 || (blkTxState.total && blkTxState.loaded >= blkTxState.total);
      }
    }).catch(function () {
      blkTxState.busy = false;
      if (blkTxState.bid !== bid) return;
      var listEl = $("blkTxList");
      if (listEl && start === 0) listEl.innerHTML = '<div class="muted">Transactions unavailable right now.</div>';
      if (moreBtn) moreBtn.hidden = true;
    });
  }

  function showBlock(b) {
    shown = b;
    var bid = typeof b.id === "string" && HEX64.test(b.id) ? b.id.toLowerCase() : "";
    blkTxState = { bid: bid, loaded: 0, total: b.tx_count || 0, busy: false };
    B.setHash("block/" + (+b.height || 0));
    var x = b.extras || {}, tip = B.tip ? B.tip.height : b.height;
    $("detailTitle").textContent = "Block";
    var conf = tip - b.height + 1;
    var fees = x.totalFees, reward = x.reward != null ? x.reward : (fees != null ? fees + B.subsidy(b.height) : null);
    var segwitPct = b.size && b.weight ? Math.max(0, Math.min(100, Math.round((1 - (b.weight / (b.size * 4))) * 100))) : null;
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
      (segwitPct != null ? field("Witness savings", segwitPct + "% weight discount") : "") +
      '<div hidden><span>Coinbase tag</span><b id="blkCoinbase">—</b></div>' +
      '</div>' +
      '<div class="hash"><code class="selectable">' + esc(bid || b.id) + '</code><button class="btn icon" type="button" data-copy="' + esc(bid || b.id) + '" aria-label="Copy block hash"><svg><use href="#i-copy"/></svg></button></div>' +
      (bid ? '<div class="sec-head" data-s="margin-top:14px"><h2 class="section-title">Transactions</h2><span class="muted">' + F.int(b.tx_count) + ' total</span></div><div class="atxs" id="blkTxList"><div class="loading" data-s="padding:12px 0"><span class="spinner"></span>Loading transactions</div></div><div class="sheet-actions" data-s="margin-top:8px"><button class="btn" id="blkMoreTx" type="button" hidden>Load 25 more transactions</button></div>' : '') +
      '<div class="sheet-actions"><span class="muted">' + (b.nonce != null ? "Nonce " + F.int(b.nonce) : "") + '</span><span class="tb-space"></span>' +
      (bid ? explorerLink("/block/" + encodeURIComponent(bid)) : '') + '</div>';
    $("detailBody").innerHTML = html;
    $("dPrev").hidden = $("dNext").hidden = false;
    $("dPrev").disabled = b.height <= 0;
    $("dNext").disabled = b.height >= tip;
    B.openSheet("detail");
    if (bid) loadBlockTxs(bid, 0);
  }

  function showTx(t) {
    shown = null;
    var txid = typeof t.txid === "string" && HEX64.test(t.txid) ? t.txid.toLowerCase() : "";
    if (txid) B.setHash("tx/" + txid);
    $("detailTitle").textContent = "Transaction";
    $("dPrev").hidden = $("dNext").hidden = true;
    var vsize = t.weight ? t.weight / 4 : t.size || 1;
    var out = (t.vout || []).reduce(function (s, o) { return s + (o.value || 0); }, 0);
    var st = t.status || {};
    var conf = st.confirmed && B.tip ? B.tip.height - st.block_height + 1 : 0;
    var vin = t.vin || [], vout = t.vout || [];
    var isCoinbase = !!(vin[0] && vin[0].is_coinbase);
    var isRbf = !isCoinbase && vin.some(function (i) { return i.sequence != null && i.sequence < 0xfffffffe; });
    var hasWitness = vin.some(function (i) { return Array.isArray(i.witness) && i.witness.length > 0; });
    var badges = [];
    if (isCoinbase) badges.push('<span class="pill">Coinbase</span>');
    if (hasWitness) badges.push('<span class="pill">SegWit</span>');
    if (isRbf) badges.push('<span class="pill">RBF</span>');
    if (t.version) badges.push('<span class="pill">v' + F.int(t.version) + '</span>');

    var inRows = vin.slice(0, 20).map(function (i) {
      if (i.is_coinbase) {
        var tag = decodeAscii(i.scriptsig);
        return '<div class="txio-row"><span class="pill">Coinbase</span><span class="txio-addr muted">' + esc(tag || "Newly generated coins") + '</span><b>—</b></div>';
      }
      var prev = i.prevout || {};
      var addr = prev.scriptpubkey_address;
      var stg = scriptTag(prev.scriptpubkey_type);
      var aHtml = addr ? '<button class="linkbtn txio-addr" type="button" data-addr="' + esc(addr) + '"><code>' + esc(addr.slice(0, 12)) + '…' + esc(addr.slice(-8)) + '</code></button>' : '<span class="txio-addr muted">Unknown script</span>';
      return '<div class="txio-row">' + (stg ? '<span class="pill">' + esc(stg) + '</span>' : '') + aHtml + '<b>' + (prev.value != null ? F.btc(prev.value, 6).replace(" BTC", "") : "—") + '</b></div>';
    }).join("");
    if (vin.length > 20) inRows += '<div class="muted" data-s="font-size:12px">+ ' + F.int(vin.length - 20) + ' more inputs</div>';

    var outRows = vout.slice(0, 20).map(function (o) {
      var addr = o.scriptpubkey_address;
      var stg = scriptTag(o.scriptpubkey_type);
      var opText = o.scriptpubkey_type === "op_return" ? decodeOpReturn(o.scriptpubkey_asm, o.scriptpubkey) : "";
      var aHtml = addr ? '<button class="linkbtn txio-addr" type="button" data-addr="' + esc(addr) + '"><code>' + esc(addr.slice(0, 12)) + '…' + esc(addr.slice(-8)) + '</code></button>'
        : '<span class="txio-addr muted">' + esc(opText || stg || "Non-standard output") + '</span>';
      return '<div class="txio-row">' + (stg ? '<span class="pill">' + esc(stg) + '</span>' : '') + aHtml + '<b>' + F.btc(o.value || 0, 6).replace(" BTC", "") + '</b></div>';
    }).join("");
    if (vout.length > 20) outRows += '<div class="muted" data-s="font-size:12px">+ ' + F.int(vout.length - 20) + ' more outputs</div>';

    var bumpHtml = "";
    if (!st.confirmed && !isCoinbase && B.calcFeeBump) {
      var safeFee = Math.max(0, Math.floor(Number(t.fee) || 0));
      var safeFast = C.fees && isFinite(Number(C.fees.fastestFee)) && Number(C.fees.fastestFee) > 0 ? Number(C.fees.fastestFee) : null;
      var safeHalf = C.fees && isFinite(Number(C.fees.halfHourFee)) && Number(C.fees.halfHourFee) > 0 ? Number(C.fees.halfHourFee) : null;
      var safeHour = C.fees && isFinite(Number(C.fees.hourFee)) && Number(C.fees.hourFee) > 0 ? Number(C.fees.hourFee) : null;
      var defTarget = safeFast || Math.max(5, Math.ceil((safeFee / vsize) * 1.5));
      var b0 = B.calcFeeBump(vsize, safeFee, defTarget, 110);
      bumpHtml = '<div class="tx-bump" id="txBumpBox" data-vb="' + vsize.toFixed(2) + '" data-fee="' + safeFee + '" data-rbf="' + (isRbf ? "1" : "0") + '">' +
        '<div class="sec-head"><h2 class="section-title">Stuck-tx fee bump estimate</h2>' +
        '<div class="seg net-seg" id="txBumpSpd" role="group" aria-label="Target confirmation speed">' +
        '<button type="button" data-rate="' + (safeFast || defTarget) + '" aria-pressed="true">Next block</button>' +
        '<button type="button" data-rate="' + (safeHalf || Math.max(2, Math.round(defTarget * 0.8))) + '" aria-pressed="false">30 min</button>' +
        '<button type="button" data-rate="' + (safeHour || Math.max(1, Math.round(defTarget * 0.6))) + '" aria-pressed="false">1 hr</button></div></div>' +
        '<div class="fields" id="txBumpOut">' +
        field("RBF replacement" + (isRbf ? "" : " (not signaled)"), F.int(b0.rbfTotal) + " sats <span class=\"muted\">(+" + F.int(b0.rbfExtra) + " · " + F.rate(b0.rbfRate) + " sat/vB)</span>") +
        field("CPFP child (110 vB)", F.int(b0.cpfpChildFee) + " sats <span class=\"muted\">(" + F.rate(b0.cpfpChildRate) + " sat/vB child)</span>") +
        '</div></div>';
    }
    var html = '<div class="big-h">' + F.btc(out, 8).replace(" BTC", "") + ' <span data-s="font-size:20px" class="muted">BTC</span></div>' +
      '<div class="muted">' + (st.confirmed ? "Confirmed " + esc(F.ago(st.block_time)) + " in block " + F.int(st.block_height) : "Waiting in the mempool to be mined") +
      (usdOf(out) ? " · about " + usdOf(out) + " today" : "") + '</div>' +
      (badges.length ? '<div class="tx-badges">' + badges.join("") + '</div>' : '') +
      '<div class="fields">' +
      field("Fee", isCoinbase ? "0 sats" : F.int(t.fee) + " sats" + (usdOf(t.fee) ? ' <span class="muted">· ' + usdOf(t.fee) + '</span>' : "")) +
      field("Fee rate", isCoinbase ? "—" : F.rate(t.fee / vsize) + " sat/vB") +
      '<div id="txEffRow" hidden><span>Effective fee (CPFP)</span><b id="txEffVal">—</b></div>' +
      field("Size", F.int(vsize) + " vB" + (t.weight ? ' <span class="muted">· ' + F.int(t.weight) + ' WU</span>' : "")) +
      field("Confirmations", st.confirmed ? F.int(conf) : "None yet") +
      field("Inputs / Outputs", F.int(vin.length) + " → " + F.int(vout.length)) +
      (t.locktime ? field("Locktime", F.int(t.locktime)) : "") +
      '</div>' +
      bumpHtml +
      '<div class="hash"><code class="selectable">' + esc(txid || t.txid) + '</code><button class="btn icon" type="button" data-copy="' + esc(txid || t.txid) + '" aria-label="Copy transaction ID"><svg><use href="#i-copy"/></svg></button></div>' +
      '<div class="txio-grid"><div><div class="txio-h">Inputs (' + F.int(vin.length) + ')</div><div class="txio-list">' + inRows + '</div></div>' +
      '<div><div class="txio-h">Outputs (' + F.int(vout.length) + ')</div><div class="txio-list">' + outRows + '</div></div></div>' +
      '<div id="txCpfpRel"></div>' +
      '<div class="sheet-actions">' + (st.confirmed ? '<button class="btn" type="button" data-goto="' + (Math.floor(+st.block_height) || 0) + '">Open block ' + F.int(st.block_height) + '</button>' : (txid ? '<button class="btn" type="button" data-watch-tx="' + esc(txid) + '">Notify when confirmed</button>' : '')) +
      '<span class="tb-space"></span>' + (txid ? explorerLink("/tx/" + encodeURIComponent(txid)) : '') + '</div>';
    $("detailBody").innerHTML = html;
    B.openSheet("detail");

    if (txid && !isCoinbase && C.txCpfp) {
      C.txCpfp(txid).then(function (cp) {
        if (!cp || !$("txEffRow")) return;
        if (cp.effectiveFeePerVsize != null && isFinite(cp.effectiveFeePerVsize)) {
          $("txEffVal").textContent = F.rate(cp.effectiveFeePerVsize) + " sat/vB";
          $("txEffRow").hidden = false;
        }
        var anc = Array.isArray(cp.ancestors) ? cp.ancestors : [];
        var desc = Array.isArray(cp.descendants) ? cp.descendants : [];
        var rel = $("txCpfpRel");
        if (rel && (anc.length || desc.length)) {
          var parts = [];
          if (anc.length) parts.push('<div class="txio-h">CPFP Ancestors (' + anc.length + ')</div>' + anc.slice(0, 5).map(function (a) {
            return '<button class="atx" type="button" data-tx="' + esc(a.txid) + '"><code>' + esc(a.txid.slice(0, 12)) + '…' + esc(a.txid.slice(-6)) + '</code><span class="muted">' + F.int(a.weight / 4) + ' vB</span><b>' + F.int(a.fee) + ' sats</b></button>';
          }).join(""));
          if (desc.length) parts.push('<div class="txio-h">CPFP Descendants (' + desc.length + ')</div>' + desc.slice(0, 5).map(function (d) {
            return '<button class="atx" type="button" data-tx="' + esc(d.txid) + '"><code>' + esc(d.txid.slice(0, 12)) + '…' + esc(d.txid.slice(-6)) + '</code><span class="muted">' + F.int(d.weight / 4) + ' vB</span><b>' + F.int(d.fee) + ' sats</b></button>';
          }).join(""));
          rel.innerHTML = '<div class="tx-cpfp">' + parts.join("") + '</div>';
        }
      }).catch(function () {});
    }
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
      '<div class="hash"><code class="selectable">' + esc(a) + '</code><button class="btn icon" type="button" data-qr="' + esc("bitcoin:" + a) + '" aria-label="Show QR code" title="Show QR code"><svg><use href="#i-qr"/></svg></button><button class="btn icon" type="button" data-copy="' + esc(a) + '" aria-label="Copy address"><svg><use href="#i-copy"/></svg></button></div>' +
      '<div id="detQrBox" class="qr-inline" hidden></div>' +
      (rows ? '<div class="sec-head" data-s="margin-top:14px"><h2 class="section-title">Latest transactions</h2></div><div class="atxs">' + rows + '</div>' : "") +
      '<div class="sheet-actions"><button class="btn" type="button" data-watch-addr="' + esc(a) + '">Notify on new activity</button><span class="tb-space"></span>' + explorerLink("/address/" + encodeURIComponent(a)) + '</div>';
    B.openSheet("detail");
  }
  function openAddress(a) {
    showLoading("Address");
    Promise.all([C.address(a), C.addressTxs(a).catch(function () { return []; })])
      .then(function (r) { showAddress(a, r[0], r[1]); })
      .catch(function () { fail("Couldn't find that address."); });
  }

  function showLnNode(n) {
    shown = null;
    $("detailTitle").textContent = "Lightning node";
    $("dPrev").hidden = $("dNext").hidden = true;
    var pk = n.public_key || n.publicKey || "";
    var cap = Number(n.capacity) || 0, ch = Number(n.active_channel_count != null ? n.active_channel_count : n.channels) || 0;
    var avg = ch ? cap / ch : 0;
    var loc = [n.city && (n.city.en || n.city), n.country && (n.country.en || n.country)].filter(Boolean).join(", ");
    var socks = String(n.sockets || "").split(",").filter(Boolean);
    var hasTor = socks.some(function (s) { return /\.onion/i.test(s); });
    var hasClear = socks.some(function (s) { return !/\.onion/i.test(s); });
    var lnUri = pk ? (socks[0] ? pk + "@" + socks[0].trim() : pk) : "";
    $("detailBody").innerHTML = '<div class="big-h">' + esc(n.alias || pk.slice(0, 14) || "Unnamed node") + '</div>' +
      '<div class="muted">' + (loc ? esc(loc) + ' · ' : '') + (hasTor && hasClear ? "Clearnet + Tor" : hasTor ? "Tor only" : hasClear ? "Clearnet" : "Public Lightning node") + '</div>' +
      '<div class="fields">' +
      field("Active channels", F.int(ch)) +
      field("Total capacity", F.fixed(cap / 1e8, 2) + " BTC" + (usdOf(cap) ? ' <span class="muted">· ' + usdOf(cap) + '</span>' : "")) +
      field("Average channel", F.fixed(avg / 1e8, 4) + " BTC") +
      (n.first_seen ? field("First seen", esc(F.date(n.first_seen, { month: "short", day: "numeric", year: "numeric" }))) : "") +
      (n.updated_at ? field("Last update", esc(F.ago(n.updated_at))) : "") +
      (n.as_organization ? field("Network / ISP", esc(n.as_organization)) : "") +
      '</div>' +
      (pk ? '<div class="hash"><code class="selectable">' + esc(pk) + '</code><button class="btn icon" type="button" data-qr="' + esc(lnUri) + '" aria-label="Show node URI QR code" title="Show node QR code"><svg><use href="#i-qr"/></svg></button><button class="btn icon" type="button" data-copy="' + esc(pk) + '" aria-label="Copy node public key"><svg><use href="#i-copy"/></svg></button></div><div id="detQrBox" class="qr-inline" hidden></div>' : '') +
      (pk ? '<div class="sec-head" data-s="margin-top:14px"><h2 class="section-title">Largest open channels</h2><span class="muted" id="lnChNote">Loading…</span></div><div class="atxs" id="lnChList"></div>' : '') +
      '<div class="sheet-actions"><span class="tb-space"></span>' + (pk ? explorerLink("/lightning/node/" + encodeURIComponent(pk)) : '') + '</div>';
    B.openSheet("detail");
    if (pk && C.lnNodeChannels) {
      C.lnNodeChannels(pk).then(function (list) {
        var box = $("lnChList"), note = $("lnChNote");
        if (!box) return;
        var rows = (Array.isArray(list) ? list : []).slice().sort(function (a, b) { return (+b.capacity || 0) - (+a.capacity || 0); }).slice(0, 10);
        if (!rows.length) {
          if (note) note.textContent = "None listed";
          box.innerHTML = '<div class="muted">No public open channels returned.</div>';
          return;
        }
        if (note) note.textContent = "Top " + rows.length + " by capacity";
        box.innerHTML = rows.map(function (c) {
          var peer = c.node && (c.node.alias || c.node.public_key) ? c.node : null;
          var peerName = peer ? (peer.alias || String(peer.public_key || "").slice(0, 14)) : (c.short_id || "Channel");
          var peerPk = peer && peer.public_key ? peer.public_key : "";
          var scid = c.short_id || c.id || "";
          return '<button class="atx" type="button"' + (peerPk ? ' data-lnpk="' + esc(peerPk) + '"' : '') + '><b>' + esc(peerName) + '</b><span class="muted">' + esc(scid) + '</span><b>' + F.fixed((+c.capacity || 0) / 1e8, 3) + ' BTC</b></button>';
        }).join("");
      }).catch(function () {
        var note = $("lnChNote");
        if (note) note.textContent = "Unavailable";
      });
    }
  }
  B.openLnNode = function (pk, fallback) {
    if (!pk || !/^[0-9a-fA-F]{66}$/.test(pk)) { if (fallback) showLnNode(fallback); return; }
    showLoading("Lightning node");
    C.lnNode(pk).then(showLnNode).catch(function () {
      if (fallback) showLnNode(fallback); else fail("Couldn't load that Lightning node.");
    });
  };

  function blockWeightMapSvg(fr, fillPct) {
    var cols = 12, rows = 4, total = cols * rows;
    var filled = Math.max(1, Math.min(total, Math.round(fillPct / 100 * total)));
    var w = 480, h = 112, cw = w / cols, ch = h / rows, pad = 2;
    var rects = [];
    for (var i = 0; i < total; i++) {
      var col = i % cols, row = Math.floor(i / cols);
      var x = col * cw + pad, y = row * ch + pad, rw = cw - pad * 2, rh = ch - pad * 2;
      if (i < filled) {
        var q = filled > 1 ? i / (filled - 1) : 0.5;
        var pos = q * (fr.length - 1), lo = Math.floor(pos), hi = Math.min(fr.length - 1, lo + 1);
        var rate = fr[lo] + (fr[hi] - fr[lo]) * (pos - lo);
        rects.push('<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + rw.toFixed(1) + '" height="' + rh.toFixed(1) + '" rx="2" fill="' + B.feeColor(rate) + '"><title>~' + esc(F.rate(rate)) + ' sat/vB</title></rect>');
      } else {
        rects.push('<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + rw.toFixed(1) + '" height="' + rh.toFixed(1) + '" rx="2" class="pb-empty"><title>Open block space</title></rect>');
      }
    }
    return '<svg id="pbMap" class="pb-map" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="Proportional fee-weight block map">' + rects.join("") + '</svg>';
  }

  B.openProjectedBlock = function (m, idx) {
    if (!m) return;
    shown = null;
    var tipH = B.tip ? B.tip.height : null;
    var estH = tipH != null ? tipH + 1 + idx : null;
    var eta = idx === 0 ? "Next block (~10 min)" : "In ~" + ((idx + 1) * 10) + " min";
    var fillPct = Math.min(100, (m.blockVSize || 0) / 1e6 * 100);
    var sub = estH != null ? B.subsidy(estH) : 312500000;
    var reward = sub + (m.totalFees || 0);
    var fr = Array.isArray(m.feeRange) && m.feeRange.length ? m.feeRange : [m.medianFee || 1];
    $("detailTitle").textContent = "Projected mempool block";
    $("dPrev").hidden = $("dNext").hidden = true;
    var bands = fr.slice(0, -1).map(function (lo, i) {
      var hi = fr[i + 1];
      return '<span class="pb-seg" data-s="background:' + B.feeColor((lo + hi) / 2) + '" title="' + esc(F.rate(lo) + "–" + F.rate(hi) + " sat/vB") + '"></span>';
    }).join("");
    $("detailBody").innerHTML = '<div class="big-h">' + (estH != null ? "~" + F.int(estH) : "Projected #" + (idx + 1)) + '</div>' +
      '<div class="muted">' + esc(eta) + ' · ' + fillPct.toFixed(1) + '% full (' + F.vb(m.blockVSize || 0) + ')</div>' +
      '<div class="meter" data-s="margin:10px 0 12px"><i data-s="width:' + fillPct.toFixed(1) + '%;background:var(--accent-stroke)"></i></div>' +
      '<div class="fields">' +
      field("Transactions", F.int(m.nTx || 0)) +
      field("Median fee", "~" + F.rate(m.medianFee || 0) + " sat/vB") +
      field("Fee range", F.rate(fr[0]) + " – " + F.rate(fr[fr.length - 1]) + " sat/vB") +
      field("Total fees", F.btc(m.totalFees || 0, 4) + (usdOf(m.totalFees || 0) ? ' <span class="muted">· ' + usdOf(m.totalFees || 0) + '</span>' : "")) +
      field("Projected reward", F.btc(reward, 4) + (usdOf(reward) ? ' <span class="muted">· ' + usdOf(reward) + '</span>' : "")) +
      field("Virtual size", F.vb(m.blockVSize || 0) + (m.blockSize ? ' <span class="muted">· ' + F.bytes(m.blockSize) + ' raw</span>' : "")) +
      '</div>' +
      '<div class="sec-head" data-s="margin-top:14px"><h2 class="section-title">Fee-weight block map</h2><span class="muted">Each cell ≈ 20.8 kvB</span></div>' +
      blockWeightMapSvg(fr, fillPct) +
      (bands ? '<div class="sec-head" data-s="margin-top:12px"><h2 class="section-title">Fee quantile bands</h2><span class="muted">' + F.rate(fr[0]) + ' → ' + F.rate(fr[fr.length - 1]) + ' sat/vB</span></div><div class="pb-bands">' + bands + '</div>' : '') +
      '<p class="muted" data-s="margin:12px 0 0;font-size:12px">Mempool block templates recalculate live as higher-fee transactions arrive or a block is mined.</p>';
    B.openSheet("detail");
  };

  B.openBroadcast = function () {
    shown = null;
    $("detailTitle").textContent = "Broadcast raw transaction";
    $("dPrev").hidden = $("dNext").hidden = true;
    var label = B.nodeLabel ? B.nodeLabel() : "mempool.space";
    $("detailBody").innerHTML = '<p class="muted" data-s="margin:0 0 10px">Paste a signed, hex-encoded Bitcoin transaction to preview it offline and broadcast via <b>' + esc(label) + '</b>. Bitline never touches private keys.</p>' +
      '<textarea id="bcHex" class="bc-hex" rows="6" spellcheck="false" placeholder="020000000001…"></textarea>' +
      '<div id="bcPreview" class="bc-prev" hidden></div>' +
      '<div class="sheet-actions" data-s="margin-top:10px"><span class="muted" id="bcMeta">0 bytes</span><span class="tb-space"></span><button class="btn primary" id="bcSend" type="button">Broadcast transaction</button></div>' +
      '<div id="bcOut" class="bc-out"></div>';
    B.openSheet("detail");
  };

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

  $("detailBody").addEventListener("input", function (e) {
    if (e.target && e.target.id === "bcHex") {
      var raw = e.target.value;
      var clean = raw.trim().replace(/\s+/g, "");
      var m = $("bcMeta"), prev = $("bcPreview"), sendBtn = $("bcSend");
      if (B.looksLikeSecret && B.looksLikeSecret(raw)) {
        e.target.value = "";
        if (m) m.textContent = "0 bytes";
        if (sendBtn) sendBtn.disabled = true;
        if (prev) { prev.innerHTML = '<div class="neg">Refused: never paste a private key or seed phrase here.</div>'; prev.hidden = false; }
        return;
      }
      if (sendBtn) sendBtn.disabled = /^(?:70736274ff|cHNidP)/i.test(clean);
      if (m) m.textContent = (clean.length % 2 === 0 ? Math.floor(clean.length / 2) + " bytes" : "Odd hex length");
      if (prev) {
        if (!clean || clean.length < 40 || !window.BitlineTx) { prev.hidden = true; prev.innerHTML = ""; return; }
        window.BitlineTx.decode(clean).then(function (tx) {
          if (!$("bcPreview")) return;
          if (tx.kind === "psbt") {
            if ($("bcSend")) $("bcSend").disabled = true;
            prev.innerHTML = '<div class="neg">That is a PSBT (not yet finalized/extracted to raw tx hex). Broadcasting is disabled to avoid leaking xpubs/paths. Decode it in Calculators → Offline decoder.</div>';
            prev.hidden = false;
            return;
          }
          if ($("bcSend")) $("bcSend").disabled = false;
          var dests = tx.vout.slice(0, 4).map(function (o) {
            return '<div class="txio-row"><span class="pill">' + esc(o.type) + '</span><span class="txio-addr"><code>' + esc(o.address || o.opReturn || "Script") + '</code></span><b>' + F.btc(o.value, 6) + '</b></div>';
          }).join("");
          prev.innerHTML = '<div class="tx-badges"><span class="pill">' + tx.vin.length + ' in → ' + tx.vout.length + ' out</span><span class="pill">' + F.int(tx.vsize) + ' vB</span>' +
            (tx.isSegwit ? '<span class="pill">SegWit</span>' : '') + (tx.isRbf ? '<span class="pill">RBF</span>' : '') +
            '<span class="pill">Total ' + F.btc(tx.totalOutSats, 6) + '</span></div>' +
            '<div class="txio-list" data-s="margin-top:6px">' + dests + '</div>';
          prev.hidden = false;
        }).catch(function () { prev.hidden = true; prev.innerHTML = ""; });
      }
    }
  });
  $("detailBody").addEventListener("click", function (e) {
    var c = e.target.closest("[data-copy]");
    if (c) { B.copy(c.dataset.copy); return; }
    var qr = e.target.closest("[data-qr]");
    if (qr && B.qrSvg) {
      var qbox = $("detQrBox");
      if (qbox) {
        if (!qbox.hidden && qbox.dataset.val === qr.dataset.qr) {
          qbox.hidden = true;
          qr.setAttribute("aria-pressed", "false");
        } else {
          try {
            qbox.innerHTML = B.qrSvg(qr.dataset.qr, "QR code") + '<div class="muted">' + esc(qr.dataset.qr) + '</div>';
            qbox.dataset.val = qr.dataset.qr;
            qbox.hidden = false;
            qr.setAttribute("aria-pressed", "true");
          } catch (err) {
            B.toast(err && err.message || "Value too long for QR code.");
          }
        }
      }
      return;
    }
    var wt = e.target.closest("[data-watch-tx]");
    if (wt) { B.watch.tx(wt.dataset.watchTx); return; }
    var wa = e.target.closest("[data-watch-addr]");
    if (wa) { B.watch.addr(wa.dataset.watchAddr); return; }
    var tx = e.target.closest("[data-tx]");
    if (tx) { showLoading("Transaction"); C.tx(tx.dataset.tx).then(showTx).catch(function () { fail("Couldn't load that transaction."); }); return; }
    var ad = e.target.closest("[data-addr]");
    if (ad) { openAddress(ad.dataset.addr); return; }
    var lnp = e.target.closest("[data-lnpk]");
    if (lnp) { B.openLnNode(lnp.dataset.lnpk); return; }
    var bsp = e.target.closest("#txBumpSpd button[data-rate]");
    if (bsp && B.calcFeeBump) {
      var box = $("txBumpBox"), outEl = $("txBumpOut");
      if (!box || !outEl) return;
      [].forEach.call($("txBumpSpd").children, function (x) { x.setAttribute("aria-pressed", String(x === bsp)); });
      var b1 = B.calcFeeBump(+box.dataset.vb, +box.dataset.fee, +bsp.dataset.rate, 110);
      var rbfFlag = box.dataset.rbf === "1";
      outEl.innerHTML =
        field("RBF replacement" + (rbfFlag ? "" : " (not signaled)"), F.int(b1.rbfTotal) + " sats <span class=\"muted\">(+" + F.int(b1.rbfExtra) + " · " + F.rate(b1.rbfRate) + " sat/vB)</span>") +
        field("CPFP child (110 vB)", F.int(b1.cpfpChildFee) + " sats <span class=\"muted\">(" + F.rate(b1.cpfpChildRate) + " sat/vB child)</span>");
      return;
    }
    var g = e.target.closest("[data-goto]");
    if (g) { openHeight(+g.dataset.goto); return; }
    if (e.target.closest("#blkMoreTx")) { loadBlockTxs(blkTxState.bid, blkTxState.loaded); return; }
    if (e.target.closest("#bcSend")) {
      var btn = $("bcSend"), out = $("bcOut"), hex = ($("bcHex") || {}).value || "";
      btn.disabled = true; out.innerHTML = '<span class="muted">Broadcasting…</span>';
      C.broadcastTx(hex).then(function (txid) {
        btn.disabled = false;
        out.innerHTML = '<div class="pos">Broadcast accepted.</div>' +
          (HEX64.test(txid) ? '<button class="btn" type="button" data-tx="' + esc(txid.toLowerCase()) + '">Open transaction ' + esc(txid.slice(0, 12)) + '…</button>' : '<code>' + esc(txid) + '</code>');
      }).catch(function (err) {
        btn.disabled = false;
        out.innerHTML = '<div class="neg">' + esc(err && err.message || "Broadcast failed.") + '</div>';
      });
    }
  });
  var bcBtn = $("broadcastBtn");
  if (bcBtn) bcBtn.addEventListener("click", B.openBroadcast);
  $("dPrev").addEventListener("click", function () { if (shown) openHeight(shown.height - 1); });
  $("dNext").addEventListener("click", function () { if (shown) openHeight(shown.height + 1); });
  document.addEventListener("keydown", function (e) {
    if (!$("detail").classList.contains("on") || !shown || e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
    if (e.key === "ArrowLeft" && !$("dPrev").disabled) openHeight(shown.height - 1);
    if (e.key === "ArrowRight" && !$("dNext").disabled) openHeight(shown.height + 1);
  });

  // ── Search ──
  function search(q) {
    var rawQ = String(q || "").trim();
    var sec = B.looksLikeSecret && B.looksLikeSecret(rawQ);
    if (sec) {
      if ($("search")) $("search").value = "";
      B.toast(sec === "seed" ? "Refused: never paste a recovery seed phrase here." : "Refused: never paste a private key here.");
      return;
    }
    q = rawQ.replace(/[,\s]/g, "");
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
    if (/^(02|03)[0-9a-fA-F]{64}$/.test(q)) {
      B.openLnNode(q.toLowerCase());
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
    B.toast("Enter a block height, hash, txid, address, or Lightning pubkey.");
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
