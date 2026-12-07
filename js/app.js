/* Bitline app shell: views, sheets, keyboard shortcuts and the block clock. */
(function () {
  "use strict";
  var B = window.Bitline, C = B.chain, $ = B.$, F = B.fmt;
  var VIEWS = {
    overview: { title: "Overview", sub: "The whole Bitcoin network at a glance" },
    timechain: { title: "Timechain", sub: "Travel through every block since Genesis" },
    market: { title: "Market", sub: "Bitcoin in US dollars, live from Kraken" },
    blocks: { title: "Blocks", sub: "Every block of the last day, and any block before it" },
    mempool: { title: "Mempool", sub: "Transactions waiting for a block, and what it costs to get in" },
    charts: { title: "Charts", sub: "Every Bitcoin chart, kept up to date" },
    portfolio: { title: "Portfolio", sub: "Your holdings, kept only in this browser" },
    calc: { title: "Calculators", sub: "What-if, fees, mining profit and a share card" }
  };

  // ── Views ──
  function go(view, fromHash) {
    if (!VIEWS[view]) view = "overview";
    B.view = view;
    if (!fromHash && location.hash !== "#/" + view) { try { history.pushState(null, "", "#/" + view); } catch (e) {} }
    Object.keys(VIEWS).forEach(function (v) { $("v-" + v).hidden = v !== view; });
    [].forEach.call(document.querySelectorAll("[data-view]"), function (b) {
      if (b.dataset.view === view) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
    });
    [].forEach.call(document.querySelectorAll(".tb-tools"), function (t) { t.hidden = t.dataset.for !== view; });
    $("viewTitle").textContent = VIEWS[view].title;
    $("viewSub").textContent = VIEWS[view].sub;
    B.save({ view: view });
    B.emit("view", view);
  }
  B.go = go;

  // ── Links: #/charts, #/block/900000, #/tx/<id>, #/address/<a>, #/chart/hash/1year ──
  B.setHash = function (path) { try { history.replaceState(null, "", "#/" + path); } catch (e) {} };
  function route() {
    var parts = location.hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent), head = parts[0];
    if (!head) return false;
    if (VIEWS[head]) {
      closeClock(); B.closeSheet(true); go(head, true);
      if (parts[1] && B.routes["view:" + head]) B.routes["view:" + head](parts[1]);
      return true;
    }
    if (B.routes[head] && parts[1]) { B.routes[head](parts[1], parts[2]); return true; }
    return false;
  }
  window.addEventListener("popstate", route);
  [].forEach.call(document.querySelectorAll("[data-view]"), function (b) {
    b.addEventListener("click", function () { go(b.dataset.view); });
  });

  // ── Sheets ──
  var lastFocus = null;
  B.openSheet = function (id) {
    var s = $(id);
    if (!s.classList.contains("on")) lastFocus = document.activeElement;
    [].forEach.call(document.querySelectorAll(".scrim.on"), function (o) { if (o !== s) o.classList.remove("on"); });
    s.classList.add("on");
    var f = s.querySelector("input, [data-close]");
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

  // ── Block clock ──
  var clockEl = $("clock"), timer = null, wake = null;
  var h12 = new Intl.DateTimeFormat([], { hour: "numeric" }).resolvedOptions().hour12;
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  var LAST_BLOCK = 6929999, lastAt = 0; // the final block that still pays a subsidy, in about the year 2140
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
  B.on("chain", function (part) { if (part === "blocks" && B.tip) $("sbBlock").textContent = F.int(B.tip.height); });

  // ── Keyboard ──
  function command(name) {
    if (name === "clock") { openClock(); return; }
    if (name === "alerts") { closeClock(); openAlerts(); return; }
    if (name === "palette") { closeClock(); B.openPalette(); return; }
    if (name === "search") { closeClock(); B.closeSheet(); go("blocks"); setTimeout(B.focusSearch, 40); return; }
    if (VIEWS[name]) { closeClock(); go(name); }
  }
  B.command = command;
  document.addEventListener("keydown", function (e) {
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
  var cs = $("curSel");
  cs.innerHTML = B.currencies.map(function (c) { return '<option value="' + c + '">' + c + '</option>'; }).join("");
  cs.value = B.curPref || "USD";
  cs.addEventListener("change", function () { B.setCurrency(cs.value); });
  B.on("currency", function (c) { cs.value = B.curPref; });

  // ── Theme ──
  var ts = $("themeSel");
  ts.value = B.themePref;
  ts.addEventListener("change", function () { B.setTheme(ts.value); });
  B.on("theme", function () { ts.value = B.themePref; });

  // ── Installable app ──
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js").catch(function () {}); });
  }

  // ── Start ──
  var saved = B.load();
  go(saved.view || "overview", true);
  var first = location.hash.replace(/^#\/?/, "").split("/")[0];
  if (VIEWS[first]) go(first, true);
  else if (first && B.routes[first]) { go(saved.view || "overview", true); route(); }
  else B.setHash(B.view);
  function thumbs() { B.thumb && (B.thumb($("tf")), B.thumb($("tabs"))); }
  window.addEventListener("resize", thumbs);
  setTimeout(thumbs, 300);
  thumbs();
})();

// Offline notice: say so plainly and show how old the data on screen is
(function () {
  var B = window.Bitline, el = document.getElementById("offline");
  function age() {
    if (!B.lastOk) return "no data yet";
    var m = Math.round((Date.now() - B.lastOk) / 60000);
    return m < 1 ? "just now" : m + (m === 1 ? " minute ago" : " minutes ago");
  }
  function paint() {
    var stale = B.lastOk && Date.now() - B.lastOk > 3 * 60000;
    if (navigator.onLine === false) { el.hidden = false; el.textContent = "Offline · showing data from " + age(); }
    else if (stale) { el.hidden = false; el.textContent = "Can't reach data sources · last update " + age(); }
    else el.hidden = true;
  }
  window.addEventListener("online", paint); window.addEventListener("offline", paint);
  setInterval(paint, 30000);
  B.paintOffline = paint;
})();
