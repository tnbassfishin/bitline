/* Bitline customize: pick an accent color and hide Overview sections or tiles. Saved in this browser. */
(function () {
  "use strict";
  var B = window.Bitline, $ = B.$, esc = B.esc;
  // [name, fill, rgb, lightInk (>=5.4:1 on #fbfaf6), darkInk (>=6.5:1 on #141413), btnInk]
  var COLORS = [
    ["Orange", "#f7931a", "247, 147, 26", "#a85200", "#f7931a", "#0c0c0b"],
    ["Blue", "#2563eb", "37, 99, 235", "#1d4ed8", "#60a5fa", "#ffffff"],
    ["Green", "#15803d", "21, 128, 61", "#166534", "#4ade80", "#ffffff"],
    ["Bronze", "#8c5a3c", "140, 90, 60", "#75492e", "#d49b76", "#ffffff"],
    ["Slate", "#475569", "71, 85, 105", "#334155", "#94a3b8", "#ffffff"],
    ["Red", "#b83b2d", "184, 59, 45", "#992b1f", "#f07568", "#ffffff"]
  ];
  var st = B.load(), accent = st.accent || "Orange", hidden = st.hidden || [], pins = st.pins || [], syncing = false;

  function applyAccent(fromTheme) {
    if (syncing) return;
    var c = COLORS.filter(function (x) { return x[0] === accent; })[0] || COLORS[0], r = document.documentElement.style;
    if (c[0] === "Orange") {
      ["--accent", "--accent-fill", "--accent-stroke", "--accent-2", "--accent-rgb", "--accent-soft", "--accent-text", "--accent-ink"].forEach(function (k) { r.removeProperty(k); });
      if (!fromTheme) { syncing = true; B.emit("theme", B.themePref); syncing = false; }
      return;
    }
    var dark = B.isDark(), ink = dark ? c[4] : c[3];
    r.setProperty("--accent", c[1]); r.setProperty("--accent-fill", c[1]); r.setProperty("--accent-stroke", ink);
    r.setProperty("--accent-2", c[4]); r.setProperty("--accent-rgb", c[2]);
    r.setProperty("--accent-soft", "rgba(" + c[2] + ", " + (dark ? ".14" : ".09") + ")"); r.setProperty("--accent-text", ink); r.setProperty("--accent-ink", c[5]);
    syncing = true; B.emit("theme", B.themePref); syncing = false;
  }
  B.on("theme", function () { applyAccent(true); });
  function key(el) { return el.id ? el.id : "sec:" + el.querySelector(".section-title").textContent; }
  function applyHidden() {
    [].forEach.call(document.querySelectorAll("#v-overview .sec, #v-overview .tile"), function (el) {
      el.classList.toggle("cz-off", hidden.indexOf(key(el)) >= 0);
    });
    B.emit("customize", { accent: accent, hidden: hidden });
  }
  // Pinned tiles are the real tiles moved into the Pinned row, so they keep updating; unpinning puts them back
  var homes = {};
  function applyPins() {
    var box = $("ovPinTiles"), tiles = [].slice.call(document.querySelectorAll("#v-overview .tile[id^='tile-']"));
    tiles.forEach(function (t) {
      if (!homes[t.id]) homes[t.id] = { tiles: t.parentNode, next: t.nextElementSibling ? t.nextElementSibling.id : null };
    });
    pins.forEach(function (id) { var t = $(id); if (t && t.parentNode !== box) box.appendChild(t); });
    tiles.forEach(function (t) {
      if (pins.indexOf(t.id) >= 0 || t.parentNode !== box) return;
      var h = homes[t.id], ref = h.next && $(h.next);
      h.tiles.insertBefore(t, ref && ref.parentNode === h.tiles ? ref : null);
    });
    $("ovPins").hidden = !box.children.length;
  }
  function build() {
    $("czSw").innerHTML = COLORS.map(function (c) { return '<button type="button" data-s="background:' + c[1] + '" aria-label="' + c[0] + '" title="' + c[0] + '" aria-pressed="' + (c[0] === accent) + '" data-c="' + c[0] + '"></button>'; }).join("");
    var h = "";
    [].forEach.call(document.querySelectorAll("#v-overview .sec"), function (sec) {
      var t = sec.querySelector(".section-title").textContent;
      h += '<div class="cz-h">' + esc(t) + '</div>';
      var tiles = sec.querySelectorAll(".tile");
      if (!tiles.length) h += '<label><input type="checkbox" data-k="' + esc("sec:" + t) + '"' + (hidden.indexOf("sec:" + t) < 0 ? " checked" : "") + '>Show ' + esc(t.toLowerCase()) + '</label>';
      else {
        h += '<label><input type="checkbox" data-k="' + esc("sec:" + t) + '"' + (hidden.indexOf("sec:" + t) < 0 ? " checked" : "") + '>Show whole section</label>';
        [].forEach.call(tiles, function (tl) { h += '<div class="cz-row"><label><input type="checkbox" data-k="' + tl.id + '"' + (hidden.indexOf(tl.id) < 0 ? " checked" : "") + '>' + esc(tl.querySelector(".t-label").textContent) + '</label><button type="button" class="cz-pin" data-pin="' + tl.id + '" aria-pressed="' + (pins.indexOf(tl.id) >= 0) + '" aria-label="Pin ' + esc(tl.querySelector(".t-label").textContent) + ' to the top">' + (pins.indexOf(tl.id) >= 0 ? "Pinned" : "Pin") + '</button></div>'; });
      }
    });
    $("czList").innerHTML = h;
  }
  $("czSw").addEventListener("click", function (e) {
    var b = e.target.closest("[data-c]"); if (!b) return;
    accent = b.dataset.c; B.save({ accent: accent }); applyAccent();
    [].forEach.call($("czSw").children, function (x) { x.setAttribute("aria-pressed", String(x === b)); });
  });
  $("czList").addEventListener("change", function (e) {
    var k = e.target.dataset.k; if (!k) return;
    hidden = hidden.filter(function (x) { return x !== k; });
    if (!e.target.checked) hidden.push(k);
    B.save({ hidden: hidden }); applyHidden();
  });
  $("czList").addEventListener("click", function (e) {
    var b = e.target.closest("[data-pin]"); if (!b) return;
    var id = b.dataset.pin, i = pins.indexOf(id);
    if (i >= 0) pins.splice(i, 1); else if (pins.length < 12) pins.push(id); else { B.toast("You can pin up to 12 tiles."); return; }
    B.save({ pins: pins }); applyPins();
    b.setAttribute("aria-pressed", String(i < 0)); b.textContent = i < 0 ? "Pinned" : "Pin";
  });
  $("czReset").addEventListener("click", function () { accent = "Orange"; hidden = []; pins = []; B.save({ accent: "Orange", hidden: [], pins: [] }); applyAccent(); applyPins(); applyHidden(); build(); });
  // Share: #/overview/accent=Blue;hide=tile-mcap+sec:Converter (applied ephemerally; user changes persist)
  B.routes["view:overview"] = function (str) {
    var o = {}; str.split(";").forEach(function (kv) { var i = kv.indexOf("="); if (i > 0) o[kv.slice(0, i)] = kv.slice(i + 1); });
    if (COLORS.some(function (c) { return c[0] === o.accent; })) accent = o.accent;
    hidden = (o.hide || "").split("+").filter(function (x) { return x.length <= 60 && /^(tile-[a-z0-9]+|sec:[^+]{1,56})$/i.test(x); }).slice(0, 200);
    applyAccent(); applyHidden(); B.setHash("overview");
  };
  $("czShare").addEventListener("click", function () {
    var url = location.origin + location.pathname + "#/overview/" + encodeURIComponent("accent=" + accent + ";hide=" + hidden.join("+"));
    (navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(url) : Promise.reject()).then(function () { B.toast("Link copied"); }, function () { window.prompt("Copy this link", url); });
  });
  // Backup: the settings object (watchlist, portfolio, alerts, layouts, look) as a file
  function backupData() { var o = B.load(); delete o.push; return o; }
  $("bkOut").addEventListener("click", function () {
    var blob = new Blob([JSON.stringify({ bitline: 1, saved: new Date().toISOString(), data: backupData() }, null, 2)], { type: "application/json" });
    var a = document.createElement("a"); a.href = URL.createObjectURL(blob);
    a.download = "bitline-backup-" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    B.toast("Backup saved");
  });
  $("bkIn").addEventListener("click", function () { $("bkFile").click(); });
  B.restoreBackup = function (text) { // returns the number of settings restored, or throws
    if (text.length > 2e6) throw new Error("That file is too large to be a Bitline backup.");
    var j = JSON.parse(text);
    if (!j || j.bitline !== 1 || !j.data || typeof j.data !== "object" || Array.isArray(j.data)) throw new Error("That isn't a Bitline backup file.");
    var keep = B.load().push, d = B.sanitize(j.data); // only known settings of the right shape get in
    delete d.push;
    if (keep) d.push = keep;
    var n = Object.keys(d).length - (keep ? 1 : 0);
    localStorage.setItem("bitline", JSON.stringify(d));
    return n;
  };
  $("bkFile").addEventListener("change", function () {
    var f = $("bkFile").files[0]; if (!f) return;
    f.text().then(function (t) {
      var n = B.restoreBackup(t);
      B.toast("Restored " + n + " settings. Reloading…");
      setTimeout(function () { location.reload(); }, 900);
    }).catch(function (e) { B.toast(e.message || "Couldn't read that file."); });
    $("bkFile").value = "";
  });
  B.openCustomize = function () { build(); B.openSheet("customize"); };

  var btn = document.createElement("button");
  btn.type = "button"; btn.className = "btn cz-btn"; btn.textContent = "Customize this page";
  btn.addEventListener("click", B.openCustomize);
  $("v-overview").querySelector(".stack").appendChild(btn);
  applyAccent(); applyPins(); applyHidden();
})();
