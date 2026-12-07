/* Bitline mempool: waiting and mined blocks, fees, mempool size, difficulty, mining and halving. */
(function () {
  "use strict";
  var B = window.Bitline, C = B.chain, $ = B.$, F = B.fmt, esc = B.esc;
  var TYPICAL_VB = 140;
  var lastTip = null, centered = false;

  function sat(rate) { return F.rate(rate) + "<small>sat/vB</small>"; }
  function usdFor(rate) { return B.spot() && rate != null ? "≈ " + F.usdSmall(rate * TYPICAL_VB / 1e8 * B.spot()) : "—"; }

  function cubeInner(fee, range, totalFees, nTx) {
    return '<b class="c-fee">~' + F.rate(fee) + ' sat/vB</b>' +
      (range && range.length ? '<small>' + F.rate(range[0]) + ' – ' + F.rate(range[range.length - 1]) + ' sat/vB</small>' : '') +
      '<small style="margin-top:6px">' + (totalFees != null ? F.btc(totalFees, 3) : "") + '</small>' +
      '<small>' + F.int(nTx) + ' transactions</small>';
  }

  function renderStrip() {
    var pend = (C.mblocks || []).slice(0, 8);
    $("stripPending").innerHTML = pend.map(function (m, i) {
      var fill = Math.min(100, (m.blockVSize || 0) / 1e6 * 100);
      var when = i === 0 ? "Next block" : "In ~" + ((i + 1) * 10) + " min";
      if (i === pend.length - 1 && pend.length >= 8) when = "Later";
      return '<div class="cube-wrap pend"><div class="c-top">' + when + '</div>' +
        '<div class="cube" style="--c:' + B.feeColor(m.medianFee) + ';--stops:' + B.feeStops(m.feeRange, m.medianFee) + ';--fl:' + fill.toFixed(0) + '%"><span class="fill-lvl"></span>' +
        cubeInner(m.medianFee, m.feeRange, m.totalFees, m.nTx) + '</div></div>';
    }).join("") || '<div class="loading" style="padding:40px 20px"><span class="spinner"></span>Loading</div>';

    var mined = C.blocks.slice(0, 8);
    var isNew = lastTip && mined[0] && mined[0].height > lastTip;
    $("stripMined").innerHTML = mined.map(function (b, i) {
      var x = b.extras || {};
      return '<div class="cube-wrap"><div class="c-top">' + F.int(b.height) + '</div>' +
        '<button class="cube' + (i === 0 && isNew ? ' new' : '') + '" type="button" data-hash="' + esc(b.id) + '" aria-label="Block ' + b.height + '" style="--c:' + B.feeColor(x.medianFee || 1) + ';--stops:' + B.feeStops(x.feeRange, x.medianFee || 1) + ';--fl:' + Math.min(100, (b.weight || 0) / 4e4).toFixed(0) + '%"><span class="fill-lvl"></span>' +
        cubeInner(x.medianFee || 0, x.feeRange, x.totalFees, b.tx_count) +
        '<span class="c-time">' + esc(F.agoShort(b.timestamp)) + '</span></button>' +
        '<div class="c-pool">' + esc(x.pool && x.pool.name || "") + '</div></div>';
    }).join("");
    if (mined[0]) lastTip = mined[0].height;

    if (!centered && pend.length && mined.length && $("v-mempool").offsetWidth) {
      var strip = $("strip"), now = strip.querySelector(".strip-now");
      strip.scrollLeft = Math.max(0, now.offsetLeft - strip.clientWidth / 2);
      centered = true;
    }
  }

  function renderFees() {
    var f = C.fees;
    if (!f) return;
    [["fEco", f.economyFee], ["fHour", f.hourFee], ["fHalf", f.halfHourFee], ["fFast", f.fastestFee]].forEach(function (p) {
      $(p[0]).innerHTML = sat(p[1]);
      $(p[0]).closest(".fee").style.setProperty("--c", B.feeColor(p[1]));
      $(p[0] + "U").textContent = usdFor(p[1]);
    });
  }

  function renderMempool() {
    var m = C.mempool;
    if (!m) return;
    $("mpCount").textContent = F.int(m.count);
    $("mpSize").textContent = F.vb(m.vsize);
    $("mpFees").textContent = F.btc(m.totalFee, 3);
    var blocks = Math.max(1, Math.ceil((m.vsize || 0) / 1e6));
    $("mpClear").textContent = "about " + F.int(blocks) + (blocks === 1 ? " block" : " blocks");
    $("mpMeter").style.width = m.usage && m.max ? Math.min(100, m.usage / m.max * 100) + "%" : Math.min(100, blocks / 50 * 100) + "%";
    $("mpMeter").parentNode.title = m.usage && m.max ? "Memory used: " + F.bytes(m.usage) + " of " + F.bytes(m.max) : "Blocks needed to clear, out of 50";
    $("mpRate").textContent = C.vbps != null ? F.int(C.vbps) + " vB/s" : "—";
  }

  function renderDa() {
    var d = C.da;
    if (!d) return;
    $("daChange").innerHTML = '<span class="' + (d.difficultyChange >= 0 ? "pos" : "neg") + '">' + F.pct(d.difficultyChange) + '</span>';
    $("daWhen").textContent = "Estimated change on " + new Date(d.estimatedRetargetDate).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" }) +
      " (in " + F.dur((d.estimatedRetargetDate - Date.now()) / 1000) + ")";
    $("daMeter").style.width = Math.min(100, d.progressPercent) + "%";
    $("daProg").textContent = d.progressPercent.toFixed(1) + "%";
    $("daLeft").textContent = F.int(d.remainingBlocks);
    $("daAvg").textContent = F.dur(d.timeAvg / 1000);
    $("daPrev").textContent = d.previousRetarget != null ? F.pct(d.previousRetarget) : "—";
  }

  function renderMining() {
    if (C.hr) {
      $("hrNow").textContent = F.hash(C.hr.hashrate);
      $("hrDiff").textContent = F.big(C.hr.difficulty);
    }
    if (C.fng) $("fng").textContent = C.fng.value + " · " + C.fng.label;
    var tip = B.tip;
    if (!tip) return;
    var h = tip.height;
    $("hrSub").textContent = F.fixed(B.subsidy(h + 1) / 1e8, 3) + " BTC per block";
    var sup = B.supply(h);
    $("hrSupply").textContent = F.fixed(sup / 1e14, 3) + "M BTC · " + (sup / 21e14 * 100).toFixed(2) + "%";
    $("hrSupply").title = F.int(sup / 1e8) + " of 21,000,000 BTC";

    var era = Math.floor(h / 210000), next = (era + 1) * 210000, left = next - h;
    var avg = C.da && C.da.timeAvg ? C.da.timeAvg / 1000 : 600;
    $("hvLeft").innerHTML = F.int(left) + "<small>blocks</small>";
    $("hvWhen").textContent = "Around " + new Date(Date.now() + left * avg * 1000).toLocaleDateString([], { month: "long", year: "numeric" }) + " · in about " + F.dur(left * avg);
    $("hvMeter").style.width = ((h % 210000) / 210000 * 100) + "%";
    $("hvAt").textContent = F.int(next);
    $("hvNext").textContent = F.fixed(B.subsidy(next) / 1e8, 4) + " BTC";
    $("hvProg").textContent = ((h % 210000) / 210000 * 100).toFixed(1) + "%";
  }

  function renderAll() {
    renderStrip(); renderFees(); renderMempool(); renderDa(); renderMining();
  }

  $("stripMined").addEventListener("click", function (e) {
    var c = e.target.closest("[data-hash]");
    if (!c) return;
    var b = C.blocks.filter(function (x) { return x.id === c.dataset.hash; })[0];
    if (b) B.openBlock(b);
  });

  B.on("chain", function (part) {
    if (B.view !== "mempool") return;
    if (part === "blocks" || part === "mblocks") renderStrip();
    if (part === "fees") renderFees();
    if (part === "mempool" || part === "vbps") renderMempool();
    if (part === "da") { renderDa(); renderMining(); }
    if (part === "hr" || part === "fng" || part === "blocks") renderMining();
  });
  B.on("price", function () { if (B.view === "mempool") renderFees(); });
  B.on("view", function (v) { if (v === "mempool") renderAll(); });
  setInterval(function () { if (B.view === "mempool" && !document.hidden) renderStrip(); }, 30000);
})();
