/* Bitline mempool: waiting and mined blocks, fees, mempool size, difficulty, mining and halving. */
(function () {
  "use strict";
  var B = window.Bitline, C = B.chain, $ = B.$, F = B.fmt, esc = B.esc;
  var TYPICAL_VB = 140;
  var lastTip = null, centered = false;
  if ($("stripLegend") && B.feeLegendHTML) $("stripLegend").innerHTML = B.feeLegendHTML();

  function sat(rate) { return F.rate(rate) + "<small>sat/vB</small>"; }
  function usdFor(rate) { return B.spot() && rate != null ? "≈ " + F.usdSmall(rate * TYPICAL_VB / 1e8 * B.spot()) : "—"; }

  // ── Strip: keyed, incremental updates so blocks glide instead of being rebuilt ──
  var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  var minedNodes = {}, pendNodes = [], lastStripAt = 0, shiftPending = 0, SLOT = 144;

  function makeCube(btn) {
    var w = document.createElement("div");
    w.className = "cube-wrap";
    var tag = btn ? "button" : "div";
    w.innerHTML = '<div class="c-top"></div><' + tag + (btn ? ' type="button"' : '') + ' class="cube"><span class="fill-lvl"></span>' +
      '<b class="c-fee"></b><small class="c-range"></small><small class="c-fees" data-s="margin-top:6px"></small><small class="c-tx"></small>' +
      (btn ? '<span class="c-time"></span>' : '') + '</' + tag + '><div class="c-pool"></div>';
    var q = function (s) { return w.querySelector(s); };
    w._r = { top: q(".c-top"), cube: q(".cube"), fee: q(".c-fee"), range: q(".c-range"), fees: q(".c-fees"), tx: q(".c-tx"), time: q(".c-time"), pool: q(".c-pool") };
    w._v = {};
    return w;
  }
  function setText(w, k, v) { if (w._v[k] !== v) { w._v[k] = v; w._r[k].textContent = v; } }
  function setVar(w, k, v) { if (w._v["$" + k] !== v) { w._v["$" + k] = v; w._r.cube.style.setProperty(k, v); } }
  function paintCube(w, fee, range, fees, nTx, fillPct) {
    setText(w, "fee", "~" + F.rate(fee) + " sat/vB");
    setText(w, "range", range && range.length ? F.rate(range[0]) + " – " + F.rate(range[range.length - 1]) + " sat/vB" : "");
    setText(w, "fees", fees != null ? F.btc(fees, 3) : "");
    setText(w, "tx", F.int(nTx) + " transactions");
    setVar(w, "--c", B.feeColor(fee));
    setVar(w, "--stops", B.feeStops(range, fee));
    setVar(w, "--fl", Math.max(0, Math.min(100, fillPct)).toFixed(1) + "%");
  }
  function glide(el, dx, opts) {
    if (reduce || !el.animate || Math.abs(dx) < 1) return;
    el.animate([{ transform: "translateX(" + dx + "px)" }, { transform: "none" }], { duration: (opts && opts.dur) || 750, easing: "cubic-bezier(.2,.8,.2,1)" });
  }

  function renderPending(animate) {
    var side = $("stripPending"), pend = (C.mblocks || []).slice(0, 8);
    var empty = side.querySelector(".loading");
    if (pend.length && empty) empty.remove();
    if (!pend.length && !pendNodes.length) {
      if (!empty) side.innerHTML = '<div class="loading" data-s="padding:40px 20px"><span class="spinner"></span>Loading</div>';
      return;
    }
    while (pendNodes.length > pend.length) pendNodes.pop().remove();
    pend.forEach(function (m, i) {
      var w = pendNodes[i], fresh = !w;
      if (fresh) { w = pendNodes[i] = makeCube(true); w.classList.add("pend"); side.appendChild(w); }
      var when = i === 0 ? "Next block" : "In ~" + ((i + 1) * 10) + " min";
      if (i === pend.length - 1 && pend.length >= 8) when = "Later";
      w._r.cube.dataset.pend = String(i);
      w._r.cube.setAttribute("aria-label", "Inspect projected block: " + when);
      setText(w, "top", when);
      paintCube(w, m.medianFee, m.feeRange, m.totalFees, m.nTx, (m.blockVSize || 0) / 1e6 * 100);
      w._r.cube.classList.toggle("mining", i === 0);
      if (animate && shiftPending) {
        if (fresh) w.animate && !reduce && w.animate([{ opacity: 0, transform: "translateX(-" + SLOT + "px)" }, { opacity: 1, transform: "none" }], { duration: 750, easing: "cubic-bezier(.2,.8,.2,1)" });
        else glide(w, -SLOT);
      }
    });
    if (animate && shiftPending) shiftPending = 0;
  }

  function renderMined(animate) {
    var side = $("stripMined"), mined = C.blocks.slice(0, 8), want = {};
    mined.forEach(function (b) { want[b.id] = 1; });
    var firstLeft = {};
    Object.keys(minedNodes).forEach(function (id) { firstLeft[id] = minedNodes[id].getBoundingClientRect().left; });
    var src = pendNodes[0] && animate ? pendNodes[0].getBoundingClientRect() : null;
    Object.keys(minedNodes).forEach(function (id) { if (!want[id]) { minedNodes[id].remove(); delete minedNodes[id]; } });
    var fresh = [];
    mined.forEach(function (b, i) {
      var w = minedNodes[b.id];
      if (!w) { w = minedNodes[b.id] = makeCube(true); w.dataset.hash = b.id; w._r.cube.dataset.hash = b.id; fresh.push(w); }
      var x = b.extras || {};
      w._r.cube.setAttribute("aria-label", "Block " + b.height);
      setText(w, "top", F.int(b.height));
      paintCube(w, x.medianFee || 0, x.feeRange, x.totalFees, b.tx_count, (b.weight || 0) / 4e4);
      setText(w, "time", F.agoShort(b.timestamp));
      setText(w, "pool", x.pool && x.pool.name || "");
      var ref = side.children[i];
      if (ref !== w) side.insertBefore(w, ref || null);
    });
    if (!animate) return;
    Object.keys(minedNodes).forEach(function (id) {
      if (firstLeft[id] != null) glide(minedNodes[id], firstLeft[id] - minedNodes[id].getBoundingClientRect().left);
    });
    fresh.forEach(function (w) {
      var r = w.getBoundingClientRect();
      // fly in from where the waiting block sat, across the "now" line
      var dx = src ? src.left - r.left : -SLOT;
      if (!reduce && w.animate) w.animate([{ transform: "translateX(" + dx + "px) scale(.94)", opacity: .35 }, { transform: "none", opacity: 1 }], { duration: 1100, easing: "cubic-bezier(.16,.9,.25,1)" });
      w._r.cube.classList.add("new");
      setTimeout(function () { w._r.cube.classList.remove("new"); }, 2600);
    });
  }

  function renderStrip(forceAnimate) {
    var now = Date.now();
    var animate = !!forceAnimate || (lastStripAt && now - lastStripAt < 90000 && B.view === "mempool" && !document.hidden);
    var tipH = C.blocks[0] && C.blocks[0].height;
    var grew = lastTip && tipH > lastTip;
    renderMined(animate && grew);
    renderPending(animate);
    if (tipH) lastTip = tipH;
    lastStripAt = now;
    if (!centered && pendNodes.length && C.blocks.length && $("v-mempool").offsetWidth) {
      var strip = $("strip"), nowEl = strip.querySelector(".strip-now");
      strip.scrollLeft = Math.max(0, nowEl.offsetLeft - strip.clientWidth / 2);
      centered = true;
    }
  }

  // ── Mining now: the block being solved, with live timers ──
  var T = {}, cur = {}, mnLast = 0, mnV = {}, raf = 0, hashTimer = 0, foundTimer = 0;
  var SUP = "⁰¹²³⁴⁵⁶⁷⁸⁹";
  function sci(n) {
    if (!(n > 0)) return "—";
    var e = Math.floor(Math.log10(n)), m = n / Math.pow(10, e);
    return m.toFixed(3) + " × 10" + String(e).split("").map(function (d) { return SUP[+d]; }).join("");
  }
  function mn(id, v) { if (mnV[id] !== v) { mnV[id] = v; $(id).textContent = v; } }
  function target(k, v) { T[k] = v == null || isNaN(v) ? null : v; if (cur[k] == null && T[k] != null) cur[k] = T[k]; }

  function renderMiningNow() {
    var tip = B.tip;
    if (!tip) return;
    var m = (C.mblocks || [])[0], h = tip.height + 1, x = tip.extras || {}, prev = C.blocks[1];
    var spot = B.spot();
    mn("mnHeight", F.int(h));
    mn("mnSub", "Block " + F.int(h) + " is being solved by the whole network");
    var reward = B.subsidy(h) + (m ? m.totalFees || 0 : 0);
    target("reward", reward);
    target("fees", m ? m.totalFees : null);
    target("tx", m ? m.nTx : null);
    target("vsize", m ? m.blockVSize : null);
    T.spot = spot;
    mn("mnFeeRange", m && m.feeRange && m.feeRange.length ? "median " + F.rate(m.medianFee) + " · " + F.rate(m.feeRange[0]) + "–" + F.rate(m.feeRange[m.feeRange.length - 1]) + " sat/vB" : "—");
    mn("mnSize", m ? F.fixed((m.blockSize || m.blockVSize) / 1e6, 2) + " MB · " + F.fixed((m.blockVSize || 0) * 4 / 1e6, 2) + " M weight units" : "—");
    if (m) $("mnFullBar").style.width = Math.min(100, m.blockVSize / 1e6 * 100).toFixed(1) + "%";
    if (C.hr) {
      T.hashrate = C.hr.hashrate;
      mn("mnRate", "network does ~" + F.hash(C.hr.hashrate));
      mn("mnDiff", F.big(C.hr.difficulty));
      var zeros = Math.floor((Math.log2(C.hr.difficulty) + 32) / 4);
      mn("mnNeed", "a valid hash starts with about " + zeros + " zeros");
      $("mnNeed").dataset.z = zeros;
    }
    if (C.da) mn("mnDiffSub", F.pct(C.da.difficultyChange) + " expected at the next adjustment");
    var took = prev ? tip.timestamp - prev.timestamp : null;
    mn("mnPrev", F.int(tip.height));
    mn("mnPrevSub", (x.pool && x.pool.name ? "by " + x.pool.name : "mined") + (took != null && took >= 0 ? " · took " + F.dur(took) : ""));
  }

  function tickMining(ts) {
    var dt = Math.min(100, ts - (mnLast || ts)); mnLast = ts;
    var tip = B.tip;
    if (!tip) return;
    var el = Math.max(0, Date.now() / 1000 - tip.timestamp);
    // clock + ring
    var s = Math.floor(el);
    mn("mnElapsed", Math.floor(s / 60) + ":" + (s % 60 < 10 ? "0" : "") + (s % 60));
    var p = Math.min(1, el / 600);
    $("mnArc").style.strokeDashoffset = (339.292 * (1 - p)).toFixed(2);
    $("mnDot").setAttribute("transform", "rotate(" + (p * 360).toFixed(2) + " 60 60)");
    $("mining").classList.toggle("late", el >= 600);
    mn("mnNote", el < 600 ? "Blocks average 10 minutes, but any one can take seconds or an hour." : "Longer than the 10 minute average. That is normal, block times are random.");
    mn("mnOdds", (100 * (1 - Math.exp(-60 / 600))).toFixed(1) + "%");
    // smoothed numbers
    var k = 1 - Math.exp(-dt / 160);
    Object.keys(T).forEach(function (key) {
      if (key === "spot" || key === "hashrate" || T[key] == null) return;
      cur[key] += (T[key] - cur[key]) * k;
      if (Math.abs(T[key] - cur[key]) < 0.5) cur[key] = T[key];
    });
    if (T.hashrate) mn("mnTried", sci(T.hashrate * el));
    if (cur.reward != null) {
      mn("mnReward", F.btc(cur.reward, 4));
      mn("mnRewardU", T.spot ? "≈ " + F.usd0(cur.reward / 1e8 * T.spot) : "subsidy + fees");
    }
    if (cur.fees != null) mn("mnFees", F.btc(cur.fees, 4));
    if (cur.tx != null) mn("mnTx", F.int(Math.round(cur.tx)));
    if (cur.vsize != null) mn("mnFull", (cur.vsize / 1e6 * 100).toFixed(1) + "%");
    // sample hash attempts (illustrative): a fast ticker so the work feels live
    if (ts - hashTimer > 70) {
      hashTimer = ts;
      var a = new Uint8Array(32); crypto.getRandomValues(a);
      var hex = ""; for (var i = 0; i < 32; i++) hex += (a[i] < 16 ? "0" : "") + a[i].toString(16);
      var z = +$("mnNeed").dataset.z || 0;
      $("mnHash").textContent = hex.slice(0, 40);
      $("mnHash").dataset.n = z;
    }
  }
  function frame(ts) {
    raf = 0;
    if (B.view !== "mempool" || document.hidden) { mnLast = 0; return; }
    tickMining(ts);
    raf = requestAnimationFrame(frame);
  }
  function startLoop() { if (!raf && B.view === "mempool" && !document.hidden) raf = requestAnimationFrame(frame); }

  // ── A block was mined: banner, motion and sound ──
  function announce(b) {
    var x = b.extras || {}, el = $("mnFound");
    var reward = x.reward != null ? x.reward : (x.totalFees != null ? x.totalFees + B.subsidy(b.height) : null);
    el.innerHTML = '<b>Block ' + F.int(b.height) + ' mined</b>' + (x.pool && x.pool.name ? ' by ' + esc(x.pool.name) : '') +
      ' · ' + F.int(b.tx_count) + ' transactions' + (reward != null ? ' · ' + F.btc(reward, 3) + ' reward' : '');
    el.classList.remove("show"); void el.offsetWidth; el.classList.add("show");
    $("mining").classList.remove("flash"); void $("mining").offsetWidth; $("mining").classList.add("flash");
    clearTimeout(foundTimer);
    foundTimer = setTimeout(function () { el.classList.remove("show"); $("mining").classList.remove("flash"); }, 12000);
  }

  var actx = null, soundOn = true;
  try { soundOn = localStorage.getItem("bitline.sound") !== "0"; } catch (e) {}
  function unlock() {
    if (!actx) { var A = window.AudioContext || window.webkitAudioContext; if (A) { try { actx = new A(); } catch (e) {} } }
    if (actx && actx.state === "suspended") actx.resume();
  }
  ["pointerdown", "keydown", "touchstart"].forEach(function (ev) { addEventListener(ev, unlock, { passive: true }); });
  function chime() {
    if (!soundOn || !actx || actx.state !== "running") return;
    var t0 = actx.currentTime + 0.02, out = actx.createGain();
    out.gain.value = 0.5; out.connect(actx.destination);
    function tone(freq, at, len, vol, type) {
      var o = actx.createOscillator(), g = actx.createGain();
      o.type = type || "sine"; o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t0 + at);
      g.gain.exponentialRampToValueAtTime(vol, t0 + at + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
      o.connect(g); g.connect(out); o.start(t0 + at); o.stop(t0 + at + len + 0.05);
    }
    // a soft "thunk" as the block lands, then a rising bell arpeggio
    var th = actx.createOscillator(), tg = actx.createGain();
    th.frequency.setValueAtTime(150, t0); th.frequency.exponentialRampToValueAtTime(48, t0 + 0.22);
    tg.gain.setValueAtTime(0.5, t0); tg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.3);
    th.connect(tg); tg.connect(out); th.start(t0); th.stop(t0 + 0.35);
    [[659.25, 0.09], [987.77, 0.21], [1318.51, 0.33]].forEach(function (n) {
      tone(n[0], n[1], 1.5, 0.22, "sine");
      tone(n[0] * 2.01, n[1], 0.7, 0.06, "triangle");
    });
  }
  function paintSound() {
    var b = $("sndBtn");
    b.setAttribute("aria-pressed", String(soundOn));
    b.classList.toggle("off", !soundOn);
    $("sndTxt").textContent = soundOn ? "Sound on" : "Sound off";
  }
  $("sndBtn").addEventListener("click", function () {
    unlock();
    soundOn = !soundOn;
    try { localStorage.setItem("bitline.sound", soundOn ? "1" : "0"); } catch (e) {}
    paintSound();
    if (soundOn) setTimeout(chime, 60);
  });
  paintSound();

  B.on("newblock", function (b) {
    chime();
    shiftPending = 1;
    setTimeout(function () { shiftPending = 0; }, 8000);
    announce(b);
    renderMiningNow();
  });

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

  // ── Live mempool stream & whale filter (appended after .tiles to preserve mobile nth-child ordering) ──
  var mpRecent = [], mpFilter = "all", mpLastPoll = 0;
  var mpStack = $("v-mempool") && $("v-mempool").querySelector(".stack");
  if (mpStack) {
    var liveCard = document.createElement("section");
    liveCard.className = "card"; liveCard.id = "mpLiveCard";
    liveCard.innerHTML = '<div class="card-head"><h2>Recent mempool transactions</h2>' +
      '<div class="seg net-seg" id="mpFilter" role="group" aria-label="Mempool transaction filter">' +
      '<button type="button" data-mf="all" aria-pressed="true">All recent</button>' +
      '<button type="button" data-mf="whale" aria-pressed="false">≥ 1 BTC</button>' +
      '<button type="button" data-mf="hi" aria-pressed="false">≥ 20 sat/vB</button></div></div>' +
      '<div id="mpRecentList"><div class="loading" data-s="padding:18px"><span class="spinner"></span>Waiting for recent transactions</div></div>';
    mpStack.appendChild(liveCard);
  }
  function renderRecentTxs() {
    var box = $("mpRecentList");
    if (!box) return;
    var rows = mpRecent.filter(function (t) {
      if (mpFilter === "whale") return (t.value || 0) >= 1e8;
      if (mpFilter === "hi") return (t.vsize > 0 ? t.fee / t.vsize : 0) >= 20;
      return true;
    }).slice(0, 12);
    if (!rows.length) {
      box.innerHTML = '<div class="empty">' + (mpRecent.length ? "No recent transactions match this filter yet." : "Waiting for unconfirmed transactions…") + '</div>';
      return;
    }
    box.innerHTML = '<div class="tbl-x"><table class="table"><thead><tr><th>Transaction</th><th class="r">Value</th><th class="r">Fee rate</th><th class="r hide-s">Size</th><th class="r hide-s">Fee</th></tr></thead><tbody>' +
      rows.map(function (t) {
        var rate = t.vsize > 0 ? t.fee / t.vsize : 0;
        var isWhale = (t.value || 0) >= 1e8;
        return '<tr data-mptx="' + esc(t.txid) + '" tabindex="0" role="button"><td><code>' + esc(t.txid.slice(0, 10)) + '…' + esc(t.txid.slice(-6)) + '</code>' + (isWhale ? ' <span class="pill">Whale</span>' : '') + '</td>' +
          '<td class="r">' + F.btc(t.value || 0, 4) + '</td>' +
          '<td class="r"><span class="mp-dot" data-s="background:' + B.feeColor(rate) + '"></span>' + F.rate(rate) + ' sat/vB</td>' +
          '<td class="r hide-s">' + F.int(t.vsize || 0) + ' vB</td>' +
          '<td class="r hide-s">' + F.int(t.fee || 0) + ' sats</td></tr>';
      }).join("") + '</tbody></table></div>';
  }
  function pollRecentTxs(force) {
    if (!C.mempoolRecent || (!force && Date.now() - mpLastPoll < 11000)) return;
    mpLastPoll = Date.now();
    C.mempoolRecent().then(function (list) {
      if (!Array.isArray(list) || !list.length) return;
      var seen = {}, merged = [];
      list.concat(mpRecent).forEach(function (t) {
        if (!t || !t.txid || seen[t.txid]) return;
        seen[t.txid] = 1;
        merged.push(t);
      });
      mpRecent = merged.slice(0, 40);
      renderRecentTxs();
    }).catch(function () {});
  }
  if ($("mpFilter")) {
    $("mpFilter").addEventListener("click", function (e) {
      var b = e.target.closest("button[data-mf]"); if (!b) return;
      mpFilter = b.dataset.mf;
      [].forEach.call($("mpFilter").children, function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      renderRecentTxs();
    });
  }
  if ($("mpRecentList")) {
    $("mpRecentList").addEventListener("click", function (e) {
      var tr = e.target.closest("tr[data-mptx]");
      if (tr && B.routes.tx) B.routes.tx(tr.dataset.mptx);
    });
    $("mpRecentList").addEventListener("keydown", function (e) {
      if (e.key !== "Enter" && e.key !== " ") return;
      var tr = e.target.closest("tr[data-mptx]");
      if (tr && B.routes.tx) { e.preventDefault(); B.routes.tx(tr.dataset.mptx); }
    });
  }

  function renderAll() {
    renderStrip(); renderFees(); renderMempool(); renderDa(); renderMining(); renderMiningNow(); startLoop(); pollRecentTxs(true);
  }

  $("stripPending").addEventListener("click", function (e) {
    var c = e.target.closest("button[data-pend]");
    if (!c) return;
    var idx = +c.dataset.pend;
    var m = (C.mblocks || [])[idx];
    if (m && B.openProjectedBlock) B.openProjectedBlock(m, idx);
  });
  $("stripMined").addEventListener("click", function (e) {
    var c = e.target.closest("button[data-hash]");
    if (!c) return;
    var b = C.blocks.filter(function (x) { return x.id === c.dataset.hash; })[0];
    if (b) B.openBlock(b);
  });

  B.on("chain", function (part) {
    if (B.view !== "mempool") return;
    if (part === "blocks" || part === "mblocks") { renderStrip(); renderMiningNow(); }
    if (part === "hr" || part === "da") renderMiningNow();
    if (part === "fees") renderFees();
    if (part === "mempool" || part === "vbps") renderMempool();
    if (part === "da") { renderDa(); renderMining(); }
    if (part === "hr" || part === "fng" || part === "blocks") renderMining();
  });
  B.on("price", function () { if (B.view === "mempool") { renderFees(); renderMiningNow(); } });
  B.on("currency", function () { if (B.view === "mempool") { renderFees(); renderMiningNow(); } });
  document.addEventListener("visibilitychange", startLoop);
  B.on("view", function (v) { if (v === "mempool") renderAll(); });
  setInterval(function () { if (B.view === "mempool" && !document.hidden) { renderStrip(); pollRecentTxs(false); } }, 15000);
})();
