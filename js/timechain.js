/* Bitline timechain: a dial through every block since Genesis, history and estimates. */
(function () {
  "use strict";
  var B = window.Bitline, C = B.chain, S = B.stats, $ = B.$, F = B.fmt, esc = B.esc;
  var root = $("v-timechain");
  var DAY = 86400;
  function utc(y, m, d) { return Date.UTC(y, m - 1, d) / 1000; }

  // Known moments used to place blocks in time before their exact timestamps load
  var ANCHORS = [[0, utc(2009, 1, 3)], [1, utc(2009, 1, 9)], [170, utc(2009, 1, 12)], [57043, utc(2010, 5, 22)], [74638, utc(2010, 8, 15)], [210000, utc(2012, 11, 28)], [420000, utc(2016, 7, 9)], [481824, utc(2017, 8, 24)], [630000, utc(2020, 5, 11)], [709632, utc(2021, 11, 14)], [840000, utc(2024, 4, 20)]];

  var EVENTS = [
    { d: [2008, 10, 31], t: "The Bitcoin whitepaper", x: "Satoshi Nakamoto shares “Bitcoin: A Peer-to-Peer Electronic Cash System” on a cryptography mailing list." },
    { d: [2009, 1, 3], h: 0, t: "Genesis block", x: "The first block is mined, with a newspaper headline about bank bailouts written into it." },
    { d: [2009, 1, 9], h: 1, t: "Bitcoin 0.1 is released", x: "The first version of the software comes out, and block 1 is mined." },
    { d: [2009, 1, 12], h: 170, t: "The first transaction", x: "Satoshi sends 10 bitcoin to Hal Finney in block 170." },
    { d: [2009, 10, 5], t: "The first exchange rate", x: "New Liberty Standard prices one dollar at 1,309.03 bitcoin." },
    { d: [2010, 5, 22], h: 57043, t: "Bitcoin Pizza Day", x: "Laszlo Hanyecz pays 10,000 bitcoin for two pizzas, the first known purchase of goods." },
    { d: [2010, 8, 15], h: 74638, t: "The value overflow bug", x: "A bug creates over 184 billion bitcoin in block 74,638. A fix removes them within hours." },
    { d: [2010, 12, 12], t: "Satoshi's last forum post", x: "Satoshi Nakamoto posts on the Bitcoin forum for the last time." },
    { d: [2012, 11, 28], h: 210000, t: "First halving", x: "The block reward drops from 50 to 25 bitcoin." },
    { d: [2016, 7, 9], h: 420000, t: "Second halving", x: "The block reward drops from 25 to 12.5 bitcoin." },
    { d: [2017, 8, 1], t: "Bitcoin Cash splits off", x: "A group in favor of bigger blocks forks away to create Bitcoin Cash." },
    { d: [2017, 8, 24], h: 481824, t: "SegWit activates", x: "Segregated Witness goes live, fixing transaction malleability and making room for Lightning." },
    { d: [2017, 12, 10], t: "Bitcoin futures launch", x: "Cboe starts trading bitcoin futures in the United States." },
    { d: [2020, 5, 11], h: 630000, t: "Third halving", x: "The block reward drops from 12.5 to 6.25 bitcoin." },
    { d: [2021, 6, 9], t: "El Salvador's Bitcoin Law", x: "El Salvador's congress votes to make bitcoin legal tender." },
    { d: [2021, 9, 7], t: "Legal tender in El Salvador", x: "Bitcoin becomes legal tender alongside the US dollar." },
    { d: [2021, 11, 14], h: 709632, t: "Taproot activates", x: "Taproot goes live, bringing Schnorr signatures and more private, flexible scripts." },
    { d: [2024, 1, 10], t: "Spot bitcoin ETFs approved", x: "The US SEC approves the first spot bitcoin exchange-traded funds." },
    { d: [2024, 4, 20], h: 840000, t: "Fourth halving", x: "The block reward drops from 6.25 to 3.125 bitcoin." },
    { d: [2024, 12, 5], t: "Bitcoin passes $100,000", x: "The price crosses one hundred thousand dollars for the first time." },
    { d: [2025, 3, 6], t: "US Strategic Bitcoin Reserve", x: "A US executive order sets up a Strategic Bitcoin Reserve." }
  ];
  var JUMPS = [["Genesis", 0], ["First transaction", 170], ["Pizza Day", 57043], ["Halving 1", 210000], ["Halving 2", 420000], ["SegWit", 481824], ["Halving 3", 630000], ["Taproot", 709632], ["Halving 4", 840000]];

  // ── Layout ──
  var R = { sup: 182, era: 158, dif: 134, day: 110 };
  function ringBg(r) { return '<circle cx="200" cy="200" r="' + r + '" class="dial-bg"/>'; }
  function ringFg(id, r, cls) { return '<circle cx="200" cy="200" r="' + r + '" id="' + id + '" class="dial-fg ' + cls + '" pathLength="1000" stroke-dasharray="0 1000" transform="rotate(-90 200 200)"/>'; }

  root.innerHTML =
    '<div class="stack">' +
    '<div class="tc-grid">' +
      '<section class="card dialcard">' +
        '<div class="card-head"><h2>Timechain clock</h2><span class="muted" id="tcMode">Live</span></div>' +
        '<div class="dial-wrap"><svg class="dial" id="dial" viewBox="-14 -14 428 428" role="img" aria-label="Timechain clock">' +
          ringBg(R.sup) + ringBg(R.era) + ringBg(R.dif) +
          ringFg("rSup", R.sup, "sup") + ringFg("rEra", R.era, "era") + ringFg("rDif", R.dif, "dif") +
          '<g class="dial-tk" aria-hidden="true"><text x="200" y="-3" text-anchor="middle">0%</text><text x="' + (200 + R.sup + 18) + '" y="203" text-anchor="middle">25%</text><text x="200" y="' + (400 + 11) + '" text-anchor="middle">50%</text><text x="' + (200 - R.sup - 18) + '" y="203" text-anchor="middle">75%</text></g>' +
          '<g id="supTicks"></g><g id="dayRing"></g><g id="dayHand"></g>' +
          '<circle class="dial-now" cx="200" cy="200" r="' + (R.sup + 7) + '" pathLength="1000" stroke-dasharray="4 996" aria-hidden="true"/>' +
          '<text x="200" y="168" class="dial-k" id="dialLabel">Block</text>' +
          '<text x="200" y="210" class="dial-h" id="dialH">—</text>' +
          '<text x="200" y="236" class="dial-d" id="dialD">—</text>' +
          '<text x="200" y="258" class="dial-e" id="dialE"></text>' +
        '</svg>' +
        '<div class="legend"><span><i data-s="background:var(--ring-1)"></i>Supply issued <b id="lgSup">—</b></span><span><i data-s="background:var(--ring-2)"></i>Halving era <b id="lgEra">—</b></span><span><i data-s="background:var(--ring-3)"></i>Difficulty period <b id="lgDif">—</b></span><span id="lgDayWrap"><i class="lg-spec" aria-hidden="true"></i>Blocks today (24h, fee color)</span></div></div>' +
        '<div class="scrub">' +
          '<div class="scrub-row"><button class="btn icon" id="tcPrev" type="button" aria-label="One block back"><svg><use href="#i-left"/></svg></button>' +
          '<input type="range" id="tcSlider" min="0" max="1" value="1" step="1" aria-label="Rewind through blocks">' +
          '<button class="btn icon" id="tcNext" type="button" aria-label="One block forward"><svg><use href="#i-right"/></svg></button></div>' +
          '<div class="marks" id="tcMarks"></div>' +
          '<div class="chips jumps" id="tcJumps">' + JUMPS.map(function (j) { return '<button class="chip" type="button" data-h="' + j[1] + '">' + esc(j[0]) + '</button>'; }).join("") +
            '<button class="chip" type="button" data-h="now">Now</button></div>' +
        '</div>' +
      '</section>' +
      '<div class="tc-side">' +
        '<section class="card tile"><div class="t-label"><span id="atTitle">This block</span></div>' +
          '<div class="t-big" id="atWhen">—</div><div class="t-sub" id="atAgo">&nbsp;</div>' +
          '<div class="t-rows">' +
            '<div class="kv"><span>Bitcoin price that day</span><b id="atPrice">—</b></div>' +
            '<div class="kv"><span>Block reward</span><b id="atReward">—</b></div>' +
            '<div class="kv"><span>Bitcoin issued by then</span><b id="atSupply">—</b></div>' +
            '<div class="kv"><span>Difficulty period</span><b id="atEpoch">—</b></div>' +
          '</div>' +
          '<div class="sheet-actions"><span class="muted" id="atEvent"></span><span class="tb-space"></span><button class="btn" id="atOpen" type="button">Block details</button></div>' +
        '</section>' +
        '<section class="card tile"><div class="t-label"><span id="otdTitle">On this day</span></div><div class="otd" id="otd"></div></section>' +
        '<section class="card tile"><div class="t-label">Block and date finder</div>' +
          '<div class="finder"><label>Block height<input id="fH" type="text" inputmode="numeric" placeholder="e.g. 1,050,000" spellcheck="false"></label><div class="f-out" id="fHo">&nbsp;</div>' +
          '<label>Date<input id="fD" type="date"></label><div class="f-out" id="fDo">&nbsp;</div></div>' +
        '</section>' +
      '</div>' +
    '</div>' +
    '<div class="sec"><div class="sec-head"><h2 class="section-title">Post-halving cycle comparison</h2><span class="muted">Price multiple vs. halving day (1.0×) on a log scale</span></div>' +
      '<section class="card" id="tcCycleCard"><div class="tc-cyc-wrap" id="tcCycleBody"><div class="empty">Loading historical cycle data…</div></div></section></div>' +
    '<div class="sec"><div class="sec-head"><h2 class="section-title">Halvings</h2><span class="muted">Every 210,000 blocks the reward for mining a block is cut in half</span></div>' +
      '<section class="card"><table class="table" id="halvings"><thead><tr><th>Era</th><th class="r">Starts at block</th><th>Date</th><th class="r">Block reward</th><th class="r">Bitcoin issued at the start</th></tr></thead><tbody></tbody></table></section></div>' +
    '<div class="sec"><div class="sec-head"><h2 class="section-title">Supply milestones</h2></div><div class="tiles" id="miles"></div></div>' +
    '<div class="sec"><div class="sec-head"><h2 class="section-title">Bitcoin history</h2></div><section class="card"><div class="timeline collapsed" id="history"></div><button class="btn hist-more" id="histMore" type="button" aria-expanded="false">Show all events</button></section></div>' +
    '</div>';

  // ── Time for a height ──
  var known = {}; // height -> timestamp
  function tipH() { return B.tip ? B.tip.height : 0; }
  function estimateTime(h) {
    if (known[h]) return { t: known[h], exact: true };
    var tip = B.tip, pts = ANCHORS.slice();
    if (tip) pts.push([tip.height, tip.timestamp]);
    if (tip && h > tip.height) return { t: tip.timestamp + (h - tip.height) * 600, exact: false };
    for (var i = 1; i < pts.length; i++) {
      if (h <= pts[i][0]) {
        var a = pts[i - 1], b = pts[i];
        return { t: a[1] + (h - a[0]) / (b[0] - a[0]) * (b[1] - a[1]), exact: false };
      }
    }
    return { t: pts[pts.length - 1][1], exact: false };
  }
  function exactTime(h) {
    if (known[h]) return Promise.resolve(known[h]);
    if (h > tipH()) return Promise.reject();
    return C.blockByHeight(h).then(function (b) { known[h] = b.timestamp; return b.timestamp; });
  }
  function fmtDate(t, withTime) {
    return new Date(t * 1000).toLocaleDateString([], withTime ? { month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" } : { month: "long", day: "numeric", year: "numeric" });
  }
  function eventFor(h) { return EVENTS.filter(function (e) { return e.h === h; })[0]; }

  // ── Dial ──
  var selected = null; // null means live (follow the tip)
  function heightNow() { return selected == null ? tipH() : selected; }

  function arc(id, frac) { $(id).setAttribute("stroke-dasharray", (Math.max(0, Math.min(1, frac)) * 1000).toFixed(1) + " 1000"); }

  function drawTicks() {
    // Notches on the supply ring where each halving lands
    var g = "", sup = 0;
    for (var e = 0; e < 7; e++) {
      sup += 210000 * Math.floor(5e9 / Math.pow(2, e));
      var a = sup / 21e14 * 2 * Math.PI - Math.PI / 2, r1 = R.sup - 4.5, r2 = R.sup + 4.5;
      g += '<line x1="' + (200 + Math.cos(a) * r1).toFixed(1) + '" y1="' + (200 + Math.sin(a) * r1).toFixed(1) + '" x2="' + (200 + Math.cos(a) * r2).toFixed(1) + '" y2="' + (200 + Math.sin(a) * r2).toFixed(1) + '" class="notch"/>';
    }
    $("supTicks").innerHTML = g;
  }

  function drawDay() {
    var live = selected == null, ring = $("dayRing"), hand = $("dayHand");
    $("lgDayWrap").style.opacity = live ? 1 : 0.35;
    if (!live) { ring.style.opacity = 0.15; hand.innerHTML = ""; return; }
    ring.style.opacity = 1;
    var day = B.day ? B.day().blocks : [], now = new Date(), html = "";
    // hour marks
    for (var hr = 0; hr < 24; hr++) {
      var a = hr / 24 * 2 * Math.PI - Math.PI / 2, r1 = R.day + 9, r2 = R.day + (hr % 6 ? 6 : 3);
      html += '<line x1="' + (200 + Math.cos(a) * r1).toFixed(1) + '" y1="' + (200 + Math.sin(a) * r1).toFixed(1) + '" x2="' + (200 + Math.cos(a) * r2).toFixed(1) + '" y2="' + (200 + Math.sin(a) * r2).toFixed(1) + '" class="hourmark"/>';
    }
    day.forEach(function (b) {
      var d = new Date(b.timestamp * 1000), f = (d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()) / 86400;
      var a = f * 2 * Math.PI - Math.PI / 2, r = R.day - 6;
      var fee = b.extras && b.extras.medianFee;
      html += '<circle cx="' + (200 + Math.cos(a) * r).toFixed(1) + '" cy="' + (200 + Math.sin(a) * r).toFixed(1) + '" r="3.2" fill="' + B.feeColor(fee || 2) + '" class="daydot"><title>Block ' + F.int(b.height) + ' at ' + esc(F.time(b.timestamp)) + '</title></circle>';
    });
    ring.innerHTML = html;
    var f = (now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds()) / 86400, a2 = f * 2 * Math.PI - Math.PI / 2;
    hand.innerHTML = '<line x1="' + (200 + Math.cos(a2) * (R.day - 16)).toFixed(1) + '" y1="' + (200 + Math.sin(a2) * (R.day - 16)).toFixed(1) + '" x2="' + (200 + Math.cos(a2) * (R.day + 9)).toFixed(1) + '" y2="' + (200 + Math.sin(a2) * (R.day + 9)).toFixed(1) + '" class="hand"/>';
  }

  var fetchT = null, showSeq = 0;
  function show() {
    var h = heightNow();
    if (!B.tip) return;
    var tip = tipH(), live = selected == null;
    var sup = B.supply(h), era = Math.floor(h / 210000);
    arc("rSup", sup / 21e14); arc("rEra", (h % 210000) / 210000); arc("rDif", (h % 2016) / 2016);
    $("dialH").textContent = F.int(h);
    $("dialLabel").textContent = live ? "Latest block" : h === tip ? "Latest block" : "Block";
    $("dialE").textContent = "Era " + (era + 1) + " · Period " + F.int(Math.floor(h / 2016) + 1);
    $("lgSup").textContent = (sup / 21e14 * 100).toFixed(2) + "%";
    $("lgEra").textContent = ((h % 210000) / 2100).toFixed(1) + "%";
    $("lgDif").textContent = ((h % 2016) / 20.16).toFixed(1) + "%";
    $("tcMode").textContent = live ? "Live" : F.int(tip - h) + " blocks ago";
    var sl = $("tcSlider");
    sl.max = tip; if (+sl.value !== h) sl.value = h;
    sl.style.setProperty("--p", (h / (tip || 1) * 100) + "%");
    $("tcNext").disabled = h >= tip; $("tcPrev").disabled = h <= 0;

    var est = estimateTime(h);
    paintTime(h, est.t, est.exact);
    $("atReward").textContent = F.fixed(B.subsidy(h) / 1e8, B.subsidy(h) % 1e8 ? 3 : 0) + " BTC";
    $("atSupply").textContent = F.int(sup / 1e8) + " BTC · " + (sup / 21e14 * 100).toFixed(1) + "%";
    $("atEpoch").textContent = F.int(Math.floor(h / 2016) + 1) + " · block " + F.int(h % 2016 + 1) + " of 2,016";
    var ev = eventFor(h);
    $("atEvent").textContent = ev ? ev.t : "";
    $("atTitle").textContent = live ? "Latest block" : "Block " + F.int(h);
    drawDay();

    clearTimeout(fetchT);
    var seq = ++showSeq;
    if (!est.exact) {
      fetchT = setTimeout(function () {
        exactTime(h).then(function (t) { if (seq === showSeq) paintTime(h, t, true); }).catch(function () {});
      }, 250);
    }
  }
  var painted = null;
  function paintAgo() { if (painted) $("atAgo").innerHTML = B.parts([painted.exact ? esc("At " + F.time(painted.t)) : "", esc(F.ago(painted.t))]); }
  function paintTime(h, t, exact) {
    painted = { t: t, exact: exact };
    $("dialD").textContent = (exact ? "" : "about ") + new Date(t * 1000).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
    $("atWhen").innerHTML = esc(new Date(t * 1000).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })) + (exact ? "" : "<small>estimated</small>");
    $("atAgo").innerHTML = B.parts([exact ? esc("At " + F.time(t)) : "", esc(F.ago(t))]);
    var p = Date.now() / 1000 - t < 2 * DAY && B.spot() ? B.spot() : S.priceAt(t);
    $("atPrice").textContent = p ? F.usd(p) : h < 70000 ? "No market price yet" : "—";
  }

  // ── Slider and jumps ──
  function select(h) {
    h = Math.max(0, Math.min(tipH(), Math.round(h)));
    selected = h >= tipH() ? null : h;
    show();
  }
  $("tcSlider").addEventListener("input", function () { select(+this.value); });
  $("tcPrev").addEventListener("click", function () { select(heightNow() - 1); });
  $("tcNext").addEventListener("click", function () { select(heightNow() + 1); });
  $("tcJumps").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-h]");
    if (b) select(b.dataset.h === "now" ? tipH() : +b.dataset.h);
  });
  $("tcMarks").addEventListener("click", function (e) {
    var b = e.target.closest("[data-h]");
    if (b) select(+b.dataset.h);
  });
  $("atOpen").addEventListener("click", function () { B.openHeight(heightNow()); });
  $("histMore").addEventListener("click", function () {
    var h = $("history"), open = h.classList.toggle("collapsed") === false;
    this.setAttribute("aria-expanded", String(open));
    this.textContent = open ? "Show fewer" : "Show all events";
  });
  // Swipe sideways on the dial to step through blocks (vertical swipes still scroll the page)
  (function () {
    var dial = $("dial"), x0 = 0, h0 = 0, id = null, moved = false;
    dial.addEventListener("pointerdown", function (e) {
      if (e.pointerType === "mouse") return;
      id = e.pointerId; x0 = e.clientX; h0 = heightNow(); moved = false;
    });
    dial.addEventListener("pointermove", function (e) {
      if (e.pointerId !== id) return;
      var dx = e.clientX - x0;
      if (!moved && Math.abs(dx) < 10) return;
      if (!moved) { moved = true; try { dial.setPointerCapture(id); } catch (x) {} }
      select(h0 + Math.round(dx / 14));
    });
    function end(e) { if (e.pointerId === id) id = null; }
    dial.addEventListener("pointerup", end); dial.addEventListener("pointercancel", end);
  })();
  // Scroll on the dial to move through blocks
  $("dial").addEventListener("wheel", function (e) {
    e.preventDefault();
    var step = e.shiftKey ? 2016 : e.altKey ? 144 : 1;
    select(heightNow() + (e.deltaY > 0 ? -step : step));
  }, { passive: false });

  function drawMarks() {
    var tip = tipH();
    if (!tip) return;
    $("tcMarks").innerHTML = EVENTS.filter(function (e) { return e.h != null; }).map(function (e) {
      var lbl = e.t + " · block " + F.int(e.h);
      return '<button type="button" class="mark" data-h="' + e.h + '" data-s="left:' + (e.h / tip * 100).toFixed(2) + '%" title="' + esc(lbl) + '" aria-label="' + esc(lbl) + '"></button>';
    }).join("");
  }

  // ── On this day ──
  function renderOtd() {
    var now = new Date(), m = now.getMonth() + 1, d = now.getDate();
    var today = EVENTS.filter(function (e) { return e.d[1] === m && e.d[2] === d; });
    var html;
    if (today.length) {
      $("otdTitle").textContent = "On this day";
      html = today.map(function (e) { return item(e, now.getFullYear() - e.d[0] + " years ago today"); }).join("");
    } else {
      $("otdTitle").textContent = "Coming up in Bitcoin history";
      var y = now.getFullYear(), start = new Date(y, m - 1, d);
      var next = EVENTS.map(function (e) {
        var at = new Date(y, e.d[1] - 1, e.d[2]);
        if (at < start) at = new Date(y + 1, e.d[1] - 1, e.d[2]);
        return { e: e, days: Math.round((at - start) / 864e5), years: at.getFullYear() - e.d[0] };
      }).sort(function (a, b) { return a.days - b.days; }).slice(0, 3);
      html = next.map(function (n) { return item(n.e, "In " + n.days + (n.days === 1 ? " day" : " days") + " · " + n.years + " years since"); }).join("");
    }
    $("otd").innerHTML = html;
  }
  function item(e, when) {
    return '<div class="otd-i"' + (e.h != null ? ' data-h="' + e.h + '" tabindex="0" role="button"' : "") + '><div class="otd-w">' + esc(when) + '</div><b>' + esc(e.t) + '</b><p>' + esc(e.x) + '</p></div>';
  }
  $("otd").addEventListener("click", function (e) { var it = e.target.closest("[data-h]"); if (it) select(+it.dataset.h); });
  $("otd").addEventListener("keydown", function (e) {
    if (e.key !== "Enter" && e.key !== " ") return;
    var it = e.target.closest("[data-h]"); if (it) { e.preventDefault(); select(+it.dataset.h); }
  });

  // ── Finder ──
  function findHeight() {
    var v = $("fH").value.replace(/[,\s]/g, ""), out = $("fHo");
    if (!/^\d+$/.test(v)) { out.innerHTML = "&nbsp;"; return; }
    var h = +v, tip = tipH();
    if (h <= tip) {
      out.textContent = "Mined " + fmtDate(estimateTime(h).t) + " (looking up the exact time)";
      exactTime(h).then(function (t) { if ($("fH").value.replace(/[,\s]/g, "") === v) out.innerHTML = "Mined <b>" + esc(fmtDate(t, true)) + "</b> · " + esc(F.ago(t)); }).catch(function () {
        if ($("fH").value.replace(/[,\s]/g, "") === v) out.textContent = "Mined about " + fmtDate(estimateTime(h).t) + " (estimated)";
      });
    } else {
      var t = estimateTime(h).t;
      out.innerHTML = "Expected around <b>" + esc(fmtDate(t)) + "</b> · in about " + esc(F.dur(t - Date.now() / 1000));
    }
  }
  function findDate() {
    var v = $("fD").value, out = $("fDo");
    if (!v) { out.innerHTML = "&nbsp;"; return; }
    var parts = v.split("-").map(Number), t = new Date(parts[0], parts[1] - 1, parts[2], 12).getTime() / 1000;
    var tip = B.tip;
    if (t < utc(2009, 1, 3)) { out.textContent = "That's before the Genesis block."; return; }
    if (tip && t > tip.timestamp) {
      var h = tip.height + Math.round((t - tip.timestamp) / 600);
      out.innerHTML = "Expected block about <b>" + F.int(h) + "</b> at noon that day";
      return;
    }
    out.textContent = "Looking up…";
    B.getJSON(B.chainApi() + "/v1/mining/blocks/timestamp/" + Math.floor(t)).then(function (b) {
      if ($("fD").value !== v) return;
      out.innerHTML = "Block <b>" + F.int(b.height) + "</b> was the latest block at noon that day";
    }).catch(function () {
      var h = 0, lo = 0, hi = tipH();
      for (var i = 0; i < 40 && lo < hi; i++) { h = (lo + hi) >> 1; if (estimateTime(h).t < t) lo = h + 1; else hi = h; }
      out.innerHTML = "About block <b>" + F.int(lo) + "</b> (estimated)";
    });
  }
  $("fH").addEventListener("input", findHeight);
  $("fD").addEventListener("change", findDate);

  // ── Halvings, milestones and history ──
  var HALVING_DATES = { 1: utc(2012, 11, 28), 2: utc(2016, 7, 9), 3: utc(2020, 5, 11), 4: utc(2024, 4, 20) };
  function renderTables() {
    var tip = tipH(), rows = "";
    for (var e = 0; e < 9; e++) {
      var h = e * 210000, past = h <= tip, t = e === 0 ? utc(2009, 1, 3) : HALVING_DATES[e] || estimateTime(h).t;
      var cur = tip >= h && tip < h + 210000;
      rows += '<tr' + (cur ? ' class="cur"' : "") + ' data-h="' + Math.min(h, tip) + '" tabindex="0" role="button"><td>' + (e + 1) + (cur ? ' <span class="pill">Now</span>' : "") + '</td><td class="r">' + F.int(h) + '</td><td>' + (past ? "" : "About ") +
        esc(new Date(t * 1000).toLocaleDateString([], past ? { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" } : { month: "long", year: "numeric" })) +
        '</td><td class="r">' + F.fixed(B.subsidy(h) / 1e8, e < 3 ? 1 : e < 5 ? 3 : 8).replace(/\.?0+$/, "") + ' BTC</td><td class="r">' + F.int(e ? B.supply(h - 1) / 1e8 : 0) + ' BTC</td></tr>';
    }
    $("halvings").querySelector("tbody").innerHTML = rows;

    var miles = [["20 million BTC", 20e6], ["99% of all bitcoin", 20.79e6], ["20.9 million BTC", 20.9e6], ["99.9% of all bitcoin", 20.979e6], ["The last satoshi", 20999999.9769]];
    $("miles").innerHTML = miles.map(function (m) {
      var h = heightForSupply(m[1] * 1e8);
      var past = h <= tip, t = estimateTime(h).t;
      var when = (past ? "reached at block " : "expected at block ") + F.int(h);
      var date = h >= 6900000 ? "around 2140" : (past ? "" : "about ") + esc(new Date(t * 1000).toLocaleDateString([], past ? { month: "short", year: "numeric" } : { year: "numeric" }));
      return '<section class="card tile mile' + (past ? " done" : "") + '"><div class="t-label">' + (past ? "Reached" : "Ahead") + '</div><div class="t-big">' + esc(m[0]) + '</div><div class="t-sub">' + B.parts([esc(when), date]) + '</div></section>';
    }).join("");
  }
  function heightForSupply(target) {
    var lo = 0, hi = 6930000;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (B.supply(mid) >= target) hi = mid; else lo = mid + 1; }
    return lo;
  }
  $("halvings").addEventListener("click", function (e) { var tr = e.target.closest("tr[data-h]"); if (tr) { select(+tr.dataset.h); root.scrollTo({ top: 0, behavior: "smooth" }); window.scrollTo({ top: 0, behavior: "smooth" }); } });
  $("halvings").addEventListener("keydown", function (e) {
    if (e.key !== "Enter" && e.key !== " ") return;
    var tr = e.target.closest("tr[data-h]"); if (tr) { e.preventDefault(); select(+tr.dataset.h); root.scrollTo({ top: 0, behavior: "smooth" }); }
  });

  function renderHistory() {
    $("history").innerHTML = EVENTS.slice().reverse().map(function (e) {
      var t = utc(e.d[0], e.d[1], e.d[2]);
      return '<div class="tl-i"' + (e.h != null ? ' data-h="' + e.h + '" tabindex="0" role="button"' : "") + '><div class="tl-d">' + esc(new Date(t * 1000).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })) +
        (e.h != null ? '<span>Block ' + F.int(e.h) + '</span>' : "") + '</div><div class="tl-b"><b>' + esc(e.t) + '</b><p>' + esc(e.x) + '</p></div></div>';
    }).join("");
  }
  $("history").addEventListener("click", function (e) { var it = e.target.closest("[data-h]"); if (it) { select(+it.dataset.h); root.scrollTo({ top: 0, behavior: "smooth" }); } });
  $("history").addEventListener("keydown", function (e) {
    if (e.key !== "Enter" && e.key !== " ") return;
    var it = e.target.closest("[data-h]"); if (it) { e.preventDefault(); select(+it.dataset.h); root.scrollTo({ top: 0, behavior: "smooth" }); }
  });

  // ── Post-halving cycle comparison ──
  var CYCLES = [
    { era: 2, label: "Era 2 (2012)", cls: "cyc-e2", t0: utc(2012, 11, 28), t1: utc(2016, 7, 9), anchor: 12.35, fallback: [[0, 1], [133, 18.6], [220, 6.1], [367, 91.5], [550, 47.0], [780, 17.4], [1080, 29.1], [1319, 52.6]] },
    { era: 3, label: "Era 3 (2016)", cls: "cyc-e3", t0: utc(2016, 7, 9), t1: utc(2020, 5, 11), anchor: 650.63, fallback: [[0, 1], [180, 1.48], [365, 3.87], [526, 30.0], [720, 9.53], [889, 4.96], [1082, 19.4], [1343, 7.68], [1402, 13.2]] },
    { era: 4, label: "Era 4 (2020)", cls: "cyc-e4", t0: utc(2020, 5, 11), t1: utc(2024, 4, 20), anchor: 8601, fallback: [[0, 1], [180, 1.79], [338, 7.38], [436, 3.46], [548, 7.86], [770, 2.21], [924, 1.83], [1140, 3.53], [1403, 8.50], [1440, 7.42]] },
    { era: 5, label: "Era 5 (2024)", cls: "cyc-e5", t0: utc(2024, 4, 20), t1: null, anchor: 63850, fallback: null }
  ];
  function sampleCycle(pts, maxN) {
    if (pts.length <= maxN) return pts;
    var peakIdx = 0;
    for (var i = 1; i < pts.length; i++) if (pts[i][1] > pts[peakIdx][1]) peakIdx = i;
    var out = [], step = (pts.length - 1) / (maxN - 1);
    for (var k = 0; k < maxN; k++) out.push(pts[Math.round(k * step)]);
    if (out.every(function (p) { return p[0] !== pts[peakIdx][0]; })) {
      out.push(pts[peakIdx]);
      out.sort(function (a, b) { return a[0] - b[0]; });
    }
    return out;
  }
  function interpAt(pts, day) {
    if (!pts.length) return null;
    if (day <= pts[0][0]) return pts[0][1];
    if (day >= pts[pts.length - 1][0]) return pts[pts.length - 1][1];
    for (var i = 1; i < pts.length; i++) {
      if (pts[i][0] >= day) {
        var a = pts[i - 1], b = pts[i], f = (day - a[0]) / (b[0] - a[0] || 1);
        return a[1] + f * (b[1] - a[1]);
      }
    }
    return pts[pts.length - 1][1];
  }
  function fmtMult(v) {
    if (!(v > 0)) return "—";
    return (v >= 10 ? v.toFixed(1) : v.toFixed(2)) + "×";
  }
  function renderCycle() {
    var body = $("tcCycleBody");
    if (!body) return;
    var hist = (S && S.history) || [], nowSec = Date.now() / 1000, spot = B.spot ? B.spot() : 0;
    var dayNow = Math.max(0, Math.min(1460, Math.floor((nowSec - CYCLES[3].t0) / DAY)));
    var series = CYCLES.map(function (c) {
      var endT = c.t1 || nowSec, base = c.anchor;
      if (hist.length && hist[0][0] <= c.t0 + 5 * DAY) {
        var p0 = S.priceAt(c.t0);
        if (p0 > 0) base = p0;
      }
      var pts = [];
      for (var i = 0; i < hist.length; i++) {
        var t = hist[i][0], p = hist[i][1];
        if (t >= c.t0 && t <= endT && p > 0) {
          var d = (t - c.t0) / DAY;
          if (d <= 1460) pts.push([d, p / base]);
        }
      }
      if (!c.t1 && spot > 0) {
        var dLive = Math.min(1460, Math.max(0, (nowSec - c.t0) / DAY));
        if (!pts.length || dLive > pts[pts.length - 1][0] + 0.25) pts.push([dLive, spot / base]);
        else pts[pts.length - 1] = [dLive, spot / base];
        if (pts.length === 1 && dLive > 1) pts.unshift([0, 1]);
      }
      var liveData = pts.length >= 2;
      if (!liveData && c.fallback) pts = c.fallback.slice();
      var peak = pts.reduce(function (m, p) { return p[1] > m[1] ? p : m; }, [0, 0]);
      return { c: c, base: base, pts: sampleCycle(pts, 120), raw: pts, peak: peak, live: liveData };
    });

    var maxMult = 100;
    series.forEach(function (s) { if (s.peak[1] > maxMult) maxMult = s.peak[1]; });
    var W = 720, H = 248, padL = 44, padR = 16, padT = 16, padB = 26;
    var minY = 0.5, maxY = Math.max(100, maxMult * 1.12);
    var logMin = Math.log10(minY), logSpan = Math.log10(maxY) - logMin;
    function sx(d) { return padL + (Math.max(0, Math.min(1460, d)) / 1460) * (W - padL - padR); }
    function sy(v) {
      var lv = Math.log10(Math.max(minY, v));
      return padT + (1 - (lv - logMin) / logSpan) * (H - padT - padB);
    }

    var grid = "";
    [1, 3, 10, 30, 100].forEach(function (v) {
      if (v > maxY) return;
      var y = sy(v).toFixed(1);
      grid += '<line x1="' + padL + '" y1="' + y + '" x2="' + (W - padR) + '" y2="' + y + '" class="' + (v === 1 ? "tc-cyc-base" : "tc-cyc-grid") + '"/>' +
        '<text x="' + (padL - 6) + '" y="' + (+y + 3.5).toFixed(1) + '" text-anchor="end" class="tc-cyc-lbl">' + v + '×</text>';
    });
    [[0, "Halving"], [365, "1y"], [730, "2y"], [1095, "3y"], [1460, "4y"]].forEach(function (tk) {
      var x = sx(tk[0]).toFixed(1);
      grid += '<line x1="' + x + '" y1="' + padT + '" x2="' + x + '" y2="' + (H - padB) + '" class="tc-cyc-grid"/>' +
        '<text x="' + x + '" y="' + (H - 8) + '" text-anchor="' + (tk[0] === 0 ? "start" : tk[0] === 1460 ? "end" : "middle") + '" class="tc-cyc-lbl">' + tk[1] + '</text>';
    });

    var xNow = sx(dayNow).toFixed(1);
    var nowGuide = '<line x1="' + xNow + '" y1="' + padT + '" x2="' + xNow + '" y2="' + (H - padB) + '" class="tc-cyc-now"/>';
    var paths = "", dot = "";
    series.forEach(function (s) {
      if (s.pts.length < 2) return;
      var d = s.pts.map(function (p, idx) { return (idx ? "L" : "M") + sx(p[0]).toFixed(1) + " " + sy(p[1]).toFixed(1); }).join(" ");
      paths += '<path class="tc-cyc-line ' + s.c.cls + '" d="' + d + '"><title>' + esc(s.c.label) + ' · peak ' + fmtMult(s.peak[1]) + '</title></path>';
      if (s.c.era === 5) {
        var last = s.pts[s.pts.length - 1];
        dot = '<circle class="tc-cyc-dot" cx="' + sx(last[0]).toFixed(1) + '" cy="' + sy(last[1]).toFixed(1) + '" r="4"/>';
      }
    });

    var legend = '<div class="tc-cyc-head"><div class="tc-cyc-key">' +
      series.map(function (s) { return '<span><i class="' + s.c.cls + '"></i>' + esc(s.c.label) + '</span>'; }).join("") +
      '</div><span class="muted">Day ' + F.int(dayNow) + ' of Era 5</span></div>';
    var kpis = '<div class="tc-cyc-kpis">' + series.slice().reverse().map(function (s) {
      var isNow = s.c.era === 5;
      var atNow = isNow ? (s.raw.length ? s.raw[s.raw.length - 1][1] : null) : interpAt(s.raw, dayNow);
      var sub = isNow
        ? "Halving " + F.usd0(s.base) + " · peak " + fmtMult(s.peak[1])
        : "Peak " + fmtMult(s.peak[1]) + " (Day " + F.int(Math.round(s.peak[0])) + ")";
      return '<div class="tc-cyc-kpi"><div class="k-h"><i class="' + s.c.cls + '"></i>' +
        esc(isNow ? "Era 5 · Day " + F.int(dayNow) : "Era " + s.c.era + " at Day " + F.int(dayNow)) +
        '</div><b>' + fmtMult(atNow) + '</b><span>' + esc(sub) + '</span></div>';
    }).join("") + '</div>';

    body.innerHTML = legend +
      '<svg class="tc-cyc-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Post-halving cycle price multiples normalized to halving day">' +
        grid + nowGuide + paths + dot +
      '</svg>' + kpis;
  }

  // ── Live updates ──
  var built = false;
  function full() {
    if (!B.tip) return;
    if (!built) { drawTicks(); renderHistory(); built = true; }
    drawMarks(); renderTables(); renderOtd(); renderCycle(); show();
  }
  B.on("chain", function (part) {
    if (part !== "blocks" || B.view !== "timechain") return;
    if (B.tip) known[B.tip.height] = B.tip.timestamp;
    if (selected == null) show(); else { $("tcSlider").max = tipH(); $("tcMode").textContent = F.int(tipH() - selected) + " blocks ago"; }
  });
  B.on("day", function () { if (B.view === "timechain" && selected == null) drawDay(); });
  B.on("stats", function (p) { if (p === "history" && B.view === "timechain") { show(); renderCycle(); } });
  B.on("price", function () { if (B.view === "timechain") renderCycle(); });
  B.on("view", function (v) { if (v === "timechain") full(); });
  setInterval(function () { if (B.view === "timechain" && !document.hidden && selected == null) drawDay(); }, 30000);
  setInterval(function () { if (B.view === "timechain" && !document.hidden) paintAgo(); }, 15000);
})();
