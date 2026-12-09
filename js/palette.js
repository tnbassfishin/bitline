/* Bitline command palette (⌘K): jump to a page or chart, search the chain, change a setting. */
(function () {
  "use strict";
  var B = window.Bitline, $ = B.$, esc = B.esc;
  var items = [], shown = [], sel = 0;

  function build(q) {
    var out = [], t = q.trim(), raw = t.replace(/[,\s]/g, "");
    if (B.looksLikeSecret && B.looksLikeSecret(t)) return [];
    if (/^\d{1,8}$/.test(raw)) out.push({ label: "Open block " + Number(raw).toLocaleString(), hint: "Search", run: function () { B.go("blocks"); B.search(raw); } });
    else if (/^(02|03)[0-9a-fA-F]{64}$/.test(raw)) out.push({ label: "Open Lightning node " + raw.slice(0, 14) + "…", hint: "Lightning", run: function () { if (B.openLnNode) B.openLnNode(raw.toLowerCase()); } });
    else if (/^[0-9a-fA-F]{64}$/.test(raw)) out.push({ label: "Look up " + raw.slice(0, 12) + "…", hint: "Block or transaction", run: function () { B.go("blocks"); B.search(raw); } });
    else if (B.normalizeAddress(raw)) out.push({ label: "Look up address " + raw.slice(0, 12) + "…", hint: "Address", run: function () { B.go("blocks"); B.search(raw); } });
    else if (t.length >= 2) out.push({ label: "Search Lightning nodes for \"" + t + "\"", hint: "Lightning", run: function () {
      B.go("charts");
      setTimeout(function () {
        var inp = $("lnSearch");
        if (inp) { inp.value = t; inp.scrollIntoView({ behavior: "smooth", block: "center" }); var f = $("lnSearchForm"); if (f) f.dispatchEvent(new Event("submit", { cancelable: true })); }
      }, 150);
    } });
    var pages = [["overview", "Overview"], ["timechain", "Timechain"], ["market", "Market"], ["blocks", "Blocks"], ["mempool", "Mempool"], ["charts", "Charts"], ["portfolio", "Portfolio"], ["calc", "Calculators"]];
    pages.forEach(function (p) { out.push({ label: p[1], hint: "Page", run: function () { B.go(p[0]); } }); });
    (B.chartList || []).forEach(function (c) { out.push({ label: c.title + " chart", hint: "Chart", run: function () { B.routes.chart(c.id); } }); });
    out.push({ label: "Block Clock", hint: "Tool", run: function () { B.command("clock"); } });
    out.push({ label: "Broadcast raw transaction", hint: "Tool", run: function () { if (B.openBroadcast) B.openBroadcast(); } });
    out.push({ label: "Offline raw tx, PSBT & xpub decoder", hint: "Tool", run: function () { B.go("calc"); setTimeout(function () { var el = $("calcDecode"); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); }, 80); } });
    out.push({ label: "Stuck-tx RBF / CPFP fee bump calculator", hint: "Tool", run: function () { B.go("calc"); setTimeout(function () { var el = $("calcBump"); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); }, 80); } });
    out.push({ label: "System & data health diagnostics", hint: "Tool", run: function () { if (B.openHealth) B.openHealth(); } });
    out.push({ label: "Custom chain node / Esplora backend", hint: "Setting", run: function () { B.openCustomize(); setTimeout(function () { var el = $("nodeIn"); if (el) el.focus(); }, 80); } });
    out.push({ label: "Embeddable widgets", hint: "Tool", run: function () { if (B.openEmbedBuilder) B.openEmbedBuilder(); } });
    out.push({ label: "Customize Overview, presets and accent color", hint: "Setting", run: function () { B.openCustomize(); } });
    out.push({ label: "Save or restore a backup (plain or encrypted)", hint: "Setting", run: function () { B.openCustomize(); } });
    out.push({ label: (B.isSatsFirst && B.isSatsFirst() ? "Turn off" : "Turn on") + " sats-first display", hint: "Setting", run: function () { if (B.setSatsFirst) B.setSatsFirst(!B.isSatsFirst()); B.toast(B.isSatsFirst() ? "Sats-first display on" : "BTC-first display on"); } });
    out.push({ label: (B.isTabTicker && B.isTabTicker() ? "Hide" : "Show") + " live price & fee in browser tab", hint: "Setting", run: function () { if (B.setTabTicker) B.setTabTicker(!B.isTabTicker()); B.toast(B.isTabTicker() ? "Live tab ticker on" : "Live tab ticker off"); } });
    out.push({ label: (B.load().rail === false ? "Show" : "Hide") + " the block rail", hint: "Setting", run: function () { B.setRail(B.load().rail === false); } });
    out.push({ label: "Keyboard shortcuts", hint: "Help", run: function () { B.openKeys(); } });
    out.push({ label: "Alerts", hint: "Tool", run: function () { B.command("alerts"); } });
    out.push({ label: "Turn block sound " + ($("sndBtn") && $("sndBtn").classList.contains("off") ? "on" : "off"), hint: "Setting", run: function () { $("sndBtn").click(); } });
    [["auto", "Match device"], ["light", "Light"], ["dark", "Dark"]].forEach(function (t) { out.push({ label: "Theme: " + t[1], hint: "Appearance", run: function () { B.setTheme(t[0]); } }); });
    (B.currencies || []).forEach(function (c) { out.push({ label: "Show amounts in " + c, hint: "Currency", run: function () { B.setCurrency(c); } }); });
    if (!t) return out.filter(function (x) { return x.hint === "Page" || x.hint === "Tool"; });
    var words = t.toLowerCase().split(/\s+/);
    return out.filter(function (x) { var l = (x.label + " " + x.hint).toLowerCase(); return words.every(function (w) { return l.indexOf(w) >= 0; }); })
      .sort(function (a, b) { return (b.label.toLowerCase().indexOf(words[0]) === 0) - (a.label.toLowerCase().indexOf(words[0]) === 0); });
  }
  function paint() {
    $("palList").innerHTML = shown.length ? shown.map(function (x, i) {
      return '<div class="pal-row" role="option" id="pal' + i + '" aria-selected="' + (i === sel) + '" data-i="' + i + '"><span>' + esc(x.label) + '</span><em>' + esc(x.hint) + '</em></div>';
    }).join("") : '<div class="pal-empty">Nothing matches. Try a block number, a page name or a chart name.</div>';
    $("palIn").setAttribute("aria-activedescendant", shown.length ? "pal" + sel : "");
    var el = $("pal" + sel); if (el && el.scrollIntoView) el.scrollIntoView({ block: "nearest" });
  }
  function update() {
    var val = $("palIn").value;
    var sec = B.looksLikeSecret && B.looksLikeSecret(val);
    if (sec) {
      $("palIn").value = "";
      B.toast(sec === "seed" ? "Refused: never paste a recovery seed phrase here." : "Refused: never paste a private key here.");
      val = "";
    }
    shown = build(val).slice(0, 30); sel = 0; paint();
  }
  function run(i) { var x = shown[i]; if (!x) return; B.closeSheet(); setTimeout(x.run, 30); }

  B.openPalette = function () { $("palIn").value = ""; update(); B.openSheet("palette"); setTimeout(function () { $("palIn").focus(); }, 40); };
  $("palIn").addEventListener("input", update);
  $("palIn").addEventListener("keydown", function (e) {
    if (e.key === "ArrowDown") { e.preventDefault(); sel = Math.min(shown.length - 1, sel + 1); paint(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(0, sel - 1); paint(); }
    else if (e.key === "Enter") { e.preventDefault(); run(sel); }
  });
  $("palList").addEventListener("click", function (e) { var r = e.target.closest("[data-i]"); if (r) run(+r.dataset.i); });
})();
