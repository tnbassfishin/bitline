/* Bitline app shell: views, sheets, keyboard shortcuts and the block clock. */
(function () {
  "use strict";
  var B = window.Bitline, C = B.chain, $ = B.$, F = B.fmt;
  var VIEWS = {
    overview: { title: "Overview", sub: "Network, market and chain state" },
    timechain: { title: "Timechain", sub: "Every block since Genesis" },
    market: { title: "Market", sub: "BTC/USD live from Kraken" },
    blocks: { title: "Blocks", sub: "Last 24 hours and chain history" },
    mempool: { title: "Mempool", sub: "Unconfirmed queue and fee market" },
    charts: { title: "Charts", sub: "144 Bitcoin charts, models & on-chain series" },
    portfolio: { title: "Portfolio", sub: "Local holdings and watchlists" },
    calc: { title: "Calculators", sub: "DCA, BTC vs Gold, fees, mining and share card" }
  };

  // Four destinations. Every page keeps its own route (#/blocks, #/charts…), so links, search and shortcuts still land where they did.
  var HUBS = {
    overview: { title: "Dashboard", views: ["overview"] },
    markets: { title: "Markets", views: ["market", "charts"], labels: { market: "Market", charts: "Charts" } },
    network: { title: "Network", views: ["blocks", "mempool", "timechain"], labels: { blocks: "Blocks", mempool: "Mempool", timechain: "Timechain" } },
    wallet: { title: "Portfolio", views: ["portfolio", "calc"], labels: { portfolio: "Holdings", calc: "Calculators" } }
  };
  function hubOf(view) {
    for (var h in HUBS) if (HUBS[h].views.indexOf(view) >= 0) return h;
    return "overview";
  }
  var hubTabs = $("hubTabs"), tabsFor = "";
  function paintHubTabs(hub, view) {
    var H = HUBS[hub], multi = H.views.length > 1;
    hubTabs.hidden = !multi;
    if (!multi) { tabsFor = ""; return; }
    if (tabsFor !== hub) {
      tabsFor = hub;
      hubTabs.innerHTML = H.views.map(function (v) { return '<button type="button" data-v="' + v + '">' + H.labels[v] + '</button>'; }).join("");
    }
    [].forEach.call(hubTabs.children, function (b) { b.setAttribute("aria-pressed", String(b.dataset.v === view)); });
    B.thumb && B.thumb(hubTabs);
  }
  hubTabs.addEventListener("click", function (e) {
    var b = e.target.closest("button[data-v]");
    if (b) go(b.dataset.v);
  });

  // ── Views ──
  function isView(v) { return typeof v === "string" && Object.prototype.hasOwnProperty.call(VIEWS, v); }
  function go(view, fromHash) {
    if (B.isFramed && B.isFramed()) return;
    if (!isView(view)) view = "overview";
    var hub = hubOf(view), memo = B.load().hubView || {};
    memo[hub] = view;
    B.view = view; B.hub = hub;
    var appEl = document.querySelector(".app");
    if (appEl) appEl.dataset.view = view;
    if (!fromHash && location.hash !== "#/" + view) { try { history.pushState(null, "", "#/" + view); } catch (e) {} }
    Object.keys(VIEWS).forEach(function (v) { $("v-" + v).hidden = v !== view; });
    [].forEach.call(document.querySelectorAll("[data-hub]"), function (b) {
      if (b.dataset.hub === hub) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
    });
    [].forEach.call(document.querySelectorAll(".tb-tools"), function (t) { t.hidden = t.dataset.for !== view; });
    $("viewTitle").textContent = HUBS[hub].title;
    $("viewSub").textContent = VIEWS[view].sub;
    paintHubTabs(hub, view);
    B.save({ view: view, hubView: memo });
    B.emit("view", view);
  }
  B.go = go;

  // ── Links: #/charts, #/clock, #/block/900000, #/tx/<id>, #/address/<a>, #/chart/hash/1year ──
  B.setHash = function (path) { try { history.replaceState(null, "", "#/" + path); } catch (e) {} };
  function safeDecode(s) { try { return decodeURIComponent(s); } catch (e) { return null; } }
  function callViewRoute(head, arg) {
    if (!arg) return;
    if (head === "market" && typeof B.routes["view:market"] === "function") B.routes["view:market"](arg);
    else if (head === "overview" && typeof B.routes["view:overview"] === "function") B.routes["view:overview"](arg);
  }
  function callRoute(head, a, b) {
    if (!a) return false;
    var fn = null;
    if (head === "block") fn = B.routes.block;
    else if (head === "tx") fn = B.routes.tx;
    else if (head === "address") fn = B.routes.address;
    else if (head === "chart") fn = B.routes.chart;
    else if (head === "embed") fn = B.routes.embed;
    if (typeof fn !== "function") return false;
    fn(a, b);
    return true;
  }
  function route() {
    if (B.enforceFrameGuard && !B.enforceFrameGuard()) return false;
    var raw = location.hash.replace(/^#\/?/, "").split("/");
    var parts = raw.map(safeDecode);
    if (parts.some(function (x) { return x === null; })) return false;
    var head = parts[0];
    if (!head) return false;
    if (B.isFramed && B.isFramed() && head !== "embed") { B.enforceFrameGuard(); return false; }
    if (head === "clock") { B.closeSheet(true); openClock(); return true; }
    if (Object.prototype.hasOwnProperty.call(VIEWS, head)) {
      closeClock(); B.closeSheet(true); go(head, true);
      callViewRoute(head, parts[1]);
      return true;
    }
    return callRoute(head, parts[1], parts[2]);
  }
  window.addEventListener("popstate", route);
  window.addEventListener("hashchange", route);
  [].forEach.call(document.querySelectorAll("[data-view]"), function (b) {
    b.addEventListener("click", function () {
      if (b.closest(".scrim.on")) B.closeSheet(true);
      go(b.dataset.view);
    });
  });
  // Sidebar and tab bar open a section on the page last used in it
  [].forEach.call(document.querySelectorAll("[data-hub]"), function (b) {
    b.addEventListener("click", function () {
      var hub = b.dataset.hub, memo = B.load().hubView || {}, v = memo[hub];
      if (!v || HUBS[hub].views.indexOf(v) < 0) v = HUBS[hub].views[0];
      if (B.hub === hub && HUBS[hub].views.length > 1) v = HUBS[hub].views[0]; // tapping the open section returns to its first page
      go(v);
    });
  });
  window.addEventListener("resize", function () { if (B.hub) { paintHubTabs(B.hub, B.view); } });

  // ── Sheets ──
  var lastFocus = null;
  B.openSheet = function (id) {
    var s = $(id);
    if (!s.classList.contains("on")) lastFocus = document.activeElement;
    [].forEach.call(document.querySelectorAll(".scrim.on"), function (o) { if (o !== s) o.classList.remove("on"); });
    s.classList.add("on");
    var f = s.querySelector("input:not([type=checkbox]):not([type=file]), [data-close]");
    if (f) setTimeout(function () { f.focus(); }, 30);
  };
  B.closeSheet = function (keepHash) {
    var open = document.querySelectorAll(".scrim.on");
    if (open.length && keepHash !== true && B.view) B.setHash(B.view);
    [].forEach.call(open, function (o) { o.classList.remove("on"); });
    if (open.length && lastFocus && lastFocus.focus) lastFocus.focus();
  };
  [].forEach.call(document.querySelectorAll(".scrim"), function (s) {
    s.addEventListener("mousedown", function (e) { if (e.target === s) B.closeSheet(); });
    s.addEventListener("click", function (e) { if (e.target.closest("[data-close]")) B.closeSheet(); });
  });
  function openAlerts() { B.openSheet("alertPanel"); }
  $("alertBtn").addEventListener("click", openAlerts);
  if ($("palBtn")) $("palBtn").addEventListener("click", function () { B.openPalette(); });
  if ($("czNavBtn")) $("czNavBtn").addEventListener("click", function () { B.openCustomize(); });
  if ($("moreBtn")) $("moreBtn").addEventListener("click", function () { B.openSheet("moreSheet"); });
  if ($("tbSearch")) $("tbSearch").addEventListener("click", function () { B.openPalette(); });
  if ($("tbAlert")) $("tbAlert").addEventListener("click", openAlerts);
  if ($("mobClock")) $("mobClock").addEventListener("click", function () { B.closeSheet(true); openClock(); });
  if ($("mobSearch")) $("mobSearch").addEventListener("click", function () { B.openPalette(); });
  if ($("mobAlerts")) $("mobAlerts").addEventListener("click", openAlerts);
  if ($("mobCustomize")) $("mobCustomize").addEventListener("click", function () { B.openCustomize(); });

  // ── Block clock ──
  var clockEl = $("clock"), timer = null, wake = null;
  var h12 = new Intl.DateTimeFormat([], { hour: "numeric" }).resolvedOptions().hour12;
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  var LAST_BLOCK = 6929999, lastAt = 0; // the final block that still pays a subsidy, in about the year 2140
  var oledOn = !!B.load().clockOled;
  function applyOled() {
    clockEl.classList.toggle("oled", oledOn);
    var b = $("kOled");
    if (b) b.setAttribute("aria-pressed", String(oledOn));
  }
  applyOled();
  if ($("kOled")) $("kOled").addEventListener("click", function (e) {
    e.stopPropagation();
    oledOn = !oledOn;
    B.save({ clockOled: oledOn });
    applyOled();
  });
  function lastCountdown() {
    if (!lastAt) return;
    var s = Math.max(0, Math.floor((lastAt - Date.now()) / 1000)), y = Math.floor(s / 31557600); s -= y * 31557600;
    var d = Math.floor(s / 86400); s -= d * 86400; var h = Math.floor(s / 3600); s -= h * 3600; var m = Math.floor(s / 60); s -= m * 60;
    $("kLast").textContent = y + "y " + d + "d " + pad(h) + ":" + pad(m) + ":" + pad(s);
  }
  function tick() {
    lastCountdown();
    var d = new Date(), h = d.getHours();
    $("kHM").textContent = (h12 ? (h % 12 || 12) : pad(h)) + ":" + pad(d.getMinutes());
    $("kS").textContent = pad(d.getSeconds()) + (h12 ? " " + (h < 12 ? "AM" : "PM") : "");
    $("kDate").textContent = d.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric", year: "numeric" });
    if (B.tip) {
      var m = Math.max(0, Math.floor((Date.now() / 1000 - B.tip.timestamp) / 60));
      $("kAge").textContent = m < 1 ? "Found just now" : "Found " + m + (m === 1 ? " minute ago" : " minutes ago");
    }
  }
  function fillClock() {
    if (B.tip) {
      var h = B.tip.height;
      $("kBlock").textContent = F.int(h);
      var nh = (Math.floor(h / 210000) + 1) * 210000, left = nh - h;
      lastAt = Date.now() + Math.max(0, LAST_BLOCK - h) * 600000; lastCountdown();
      $("kHalv").textContent = F.int(left) + " blocks · " + new Date(Date.now() + left * 600000).toLocaleDateString([], { month: "short", year: "numeric" });
    }
    if (C.fees) $("kFee").textContent = F.rate(C.fees.fastestFee) + " sat/vB";
    if (C.da) $("kDiff").textContent = F.pct(C.da.difficultyChange, 1) + " in " + F.int(C.da.remainingBlocks) + " blocks";
    if (C.fng) $("kFng").textContent = C.fng.value + " " + C.fng.label;
  }
  function openClock() {
    clockEl.classList.add("on");
    try { clockEl.focus(); } catch (x) {}
    fillClock(); tick();
    clearInterval(timer);
    timer = setInterval(tick, 1000);
    B.fullscreen(clockEl, true);
    if (navigator.wakeLock) navigator.wakeLock.request("screen").then(function (w) { wake = w; }).catch(function () {});
  }
  function closeClock() {
    if (!clockEl.classList.contains("on")) return;
    clockEl.classList.remove("on");
    clearInterval(timer);
    B.fullscreen(clockEl, false);
    if (wake) { wake.release().catch(function () {}); wake = null; }
    if (location.hash === "#/clock" && B.view) B.setHash(B.view);
  }
  B.on("chain", function () { if (clockEl.classList.contains("on")) fillClock(); });
  $("clockBtn").addEventListener("click", openClock);
  document.addEventListener("click", function (e) { if (e.target.closest("#ovClock")) openClock(); });
  clockEl.addEventListener("click", closeClock);
  document.addEventListener("fullscreenchange", function () {
    if (!document.fullscreenElement && clockEl.classList.contains("on")) closeClock();
  });

  // ── New blocks ──
  B.on("newblock", function (b) {
    var pool = b.extras && b.extras.pool && b.extras.pool.name;
    B.toast("New block " + F.int(b.height) + (pool ? " mined by " + pool : "") + ".");
  });
  B.on("chain", function (part) {
    if (part === "blocks" && B.tip) {
      var htxt = F.int(B.tip.height);
      $("sbBlock").textContent = htxt;
      if ($("mobBlock")) $("mobBlock").textContent = htxt;
    }
  });

  // ── Keyboard ──
  function command(name) {
    if (B.isFramed && B.isFramed()) return;
    if (name === "clock") { openClock(); return; }
    if (name === "alerts") { closeClock(); openAlerts(); return; }
    if (name === "palette") { closeClock(); B.openPalette(); return; }
    if (name === "search") { closeClock(); B.closeSheet(); go("blocks"); setTimeout(B.focusSearch, 40); return; }
    if (isView(name)) { closeClock(); go(name); }
  }
  B.command = command;
  var FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  document.addEventListener("keydown", function (e) {
    if (B.isFramed && B.isFramed()) return;
    if (e.key === "Tab") {
      var open = document.querySelector(".scrim.on");
      if (open) {
        var list = [].filter.call(open.querySelectorAll(FOCUSABLE), function (el) { return el.offsetParent !== null && !el.hidden; });
        if (list.length) {
          var first = list[0], last = list[list.length - 1];
          if (e.shiftKey && (document.activeElement === first || !open.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
          else if (!e.shiftKey && (document.activeElement === last || !open.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
        }
        return;
      }
    }
    if (e.key === "Escape") {
      if (clockEl.classList.contains("on")) { closeClock(); return; }
      if (document.querySelector(".scrim.on")) { B.closeSheet(); return; }
    }
    if (e.key === "?" && !/^(INPUT|TEXTAREA|SELECT)$/.test((e.target || {}).tagName || "") && !(e.target && e.target.isContentEditable)) { e.preventDefault(); B.openKeys(); return; }
    var mod = e.metaKey || e.ctrlKey;
    if (!mod || e.altKey || e.shiftKey) return;
    var map = { "1": "overview", "2": "timechain", "3": "market", "4": "blocks", "5": "mempool", "6": "clock", "7": "charts", "8": "portfolio", "9": "calc", "f": "search", "k": "palette" };
    var key = /^Digit[1-9]$/.test(e.code || "") ? e.code.slice(5) : (e.key || "").toLowerCase(); // digit keys by position, for non-US layouts
    var name = map[key];
    if (name) { e.preventDefault(); command(name); }
  });

  // Keyboard shortcuts sheet (the sidebar shows no per-page key hints)
  var MAC = /Mac|iPhone|iPad/.test(navigator.platform), MOD = MAC ? "⌘" : "Ctrl ";
  B.openKeys = function () {
    var rows = [["1", "Overview"], ["2", "Timechain"], ["3", "Market"], ["4", "Blocks"], ["5", "Mempool"], ["6", "Block Clock"], ["7", "Charts"], ["8", "Portfolio"], ["9", "Calculators"], ["F", "Search the chain"], ["K", "Command palette"]];
    $("kyList").innerHTML = rows.map(function (r) { return '<div class="kv"><span>' + B.esc(r[1]) + '</span><b><kbd>' + MOD + r[0] + '</kbd></b></div>'; }).join("") +
      '<div class="kv"><span>Market: indicators</span><b><kbd>I</kbd></b></div>' +
      '<div class="kv"><span>This list</span><b><kbd>?</kbd></b></div><div class="kv"><span>Close a sheet</span><b><kbd>Esc</kbd></b></div>';
    B.openSheet("keys");
  };
  $("keysBtn").addEventListener("click", B.openKeys);

  // Show Ctrl instead of ⌘ on Windows and Linux
  [].forEach.call(document.querySelectorAll(".sb-item kbd"), function (k) {
    if (!/Mac|iPhone|iPad/.test(navigator.platform)) k.textContent = k.textContent.replace("⌘", "Ctrl ");
  });

  // ── Currency ──
  var cs = $("curSel"), mcs = $("mobCurSel");
  var curOpts = B.currencies.map(function (c) { return '<option value="' + c + '">' + c + '</option>'; }).join("");
  cs.innerHTML = curOpts;
  cs.value = B.curPref || "USD";
  function pickCur(v) { B.setCurrency(v); cs.value = B.curPref; if (mcs) mcs.value = B.curPref; }
  cs.addEventListener("change", function () { pickCur(cs.value); });
  if (mcs) {
    mcs.innerHTML = curOpts;
    mcs.value = B.curPref || "USD";
    mcs.addEventListener("change", function () { pickCur(mcs.value); });
  }
  B.on("currency", function () { cs.value = B.curPref; if (mcs) mcs.value = B.curPref; });

  // ── Theme ──
  var ts = $("themeSel"), mts = $("mobThemeSel");
  ts.value = B.themePref;
  ts.addEventListener("change", function () { B.setTheme(ts.value); });
  if (mts) {
    mts.value = B.themePref;
    mts.addEventListener("change", function () { B.setTheme(mts.value); });
  }
  B.on("theme", function () { ts.value = B.themePref; if (mts) mts.value = B.themePref; });

  // ── Block rail toggle in mobile More sheet ──
  var mr = $("mobRail");
  if (mr) {
    mr.checked = B.load().rail !== false;
    mr.addEventListener("change", function () { if (B.setRail) B.setRail(mr.checked); });
    B.on("rail", function (on) { mr.checked = !!on; });
  }

  // ── Installable app ──
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js").catch(function () {}); });
  }

  // ── Start ──
  var saved = B.load();
  if (B.isFramed && B.isFramed()) {
    if (B.enforceFrameGuard && B.enforceFrameGuard()) route();
  } else {
    go(saved.view || "overview", true);
    var first = location.hash.replace(/^#\/?/, "").split("/")[0];
    if (first === "clock") { go(saved.view || "overview", true); openClock(); }
    else if (isView(first)) go(first, true);
    else if (first && Object.prototype.hasOwnProperty.call(B.routes, first)) { go(saved.view || "overview", true); route(); }
    else B.setHash(B.view);
  }
  function thumbs() { B.thumb && (B.thumb($("tf")), B.thumb($("tabs"))); }
  window.addEventListener("resize", thumbs);
  setTimeout(thumbs, 300);
  thumbs();
})();

// Offline notice: say so plainly and show how old the data on screen is
(function () {
  var B = window.Bitline, el = document.getElementById("offline"), mel = document.getElementById("mobOffline");
  function age() {
    if (!B.lastOk) return "no data yet";
    var m = Math.round((Date.now() - B.lastOk) / 60000);
    return m < 1 ? "just now" : m + (m === 1 ? " minute ago" : " minutes ago");
  }
  function setOff(show, text) {
    el.hidden = !show; if (show) el.textContent = text;
    if (mel) { mel.hidden = !show; if (show) mel.textContent = text; }
  }
  function paint() {
    var stale = B.lastOk && Date.now() - B.lastOk > 3 * 60000;
    if (navigator.onLine === false) setOff(true, "Offline · showing data from " + age());
    else if (stale) setOff(true, "Can't reach data sources · last update " + age());
    else setOff(false, "");
  }
  window.addEventListener("online", paint); window.addEventListener("offline", paint);
  setInterval(paint, 30000);
  B.paintOffline = paint;
})();

// Live summary in the toolbar on wide screens: price, 24-hour change, next-block fee and mempool
(function () {
  var B = window.Bitline, C = B.chain, F = B.fmt, el = document.getElementById("tbTicker"), t = 0;
  if (!el) return;
  function paint() {
    t = 0;
    if (!B.price) return;
    var ch = B.change, f = C.fees, m = C.mempool, h = [];
    h.push('<span class="tk-p">' + F.usd0(B.price) + '</span>');
    if (ch != null) h.push('<span class="tk-c ' + (ch >= 0 ? "pos" : "neg") + '">' + F.pct(ch) + '</span>');
    if (f && f.fastestFee != null) h.push('<span class="tk-i"><i>Fee</i>' + F.rate(f.fastestFee) + ' sat/vB</span>');
    if (m && m.count != null) h.push('<span class="tk-i"><i>Mempool</i>' + F.int(m.count) + ' tx</span>');
    el.innerHTML = h.join("");
    el.hidden = false;
  }
  function queue() { if (!t) t = setTimeout(paint, 400); }
  B.on("price", queue); B.on("ticker", queue); B.on("chain", queue); B.on("currency", queue);
  queue(); setInterval(paint, 5000); // covers values that arrived before this ran
})();
