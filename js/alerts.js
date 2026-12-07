/* Bitline network alerts: fee levels, block heights and new blocks. Price alerts live in market.js. */
(function () {
  "use strict";
  var B = window.Bitline, C = B.chain, $ = B.$, F = B.fmt, esc = B.esc;
  var saved = B.load();
  var list = Array.isArray(saved.netAlerts) ? saved.netAlerts : [];
  var blocksOn = !!saved.blockNotify;
  function save() { B.save({ netAlerts: list, blockNotify: blocksOn }); }

  function label(a) {
    if (a.kind === "height") return "Block " + F.int(a.v) + " is mined";
    return "Fastest fee " + (a.kind === "feeBelow" ? "falls below " : "rises above ") + F.rate(a.v) + " sat/vB";
  }
  function render() {
    $("naList").innerHTML = list.length ? list.map(function (a, i) {
      return '<div class="al"><span>' + esc(label(a)) + '</span><button data-i="' + i + '" type="button" aria-label="Remove alert">×</button></div>';
    }).join("") : "";
    $("naBlocks").checked = blocksOn;
    $("alertCount").textContent = (B.priceAlerts || 0) + list.length + (blocksOn ? 1 : 0) || "";
  }
  function fire(text) { B.toast(text); B.notify("Bitline alert", text); }

  function check() {
    var fee = C.fees && C.fees.fastestFee, h = B.tip && B.tip.height, hit = false;
    list = list.filter(function (a) {
      var ok = a.kind === "feeBelow" ? fee != null && fee <= a.v : a.kind === "feeAbove" ? fee != null && fee >= a.v : h != null && h >= a.v;
      if (ok) { fire(label(a) + (a.kind === "height" ? "." : ". Now " + F.rate(fee) + " sat/vB.")); hit = true; }
      return !ok;
    });
    if (hit) { save(); render(); }
  }

  $("naKind").addEventListener("change", function () { $("naIn").placeholder = this.value === "height" ? "Block height" : "sat/vB"; });
  function add() {
    var v = parseFloat($("naIn").value), kind = $("naKind").value;
    if (!(v > 0)) { B.toast("Enter a value for the alert."); return; }
    if (kind === "height" && B.tip && v <= B.tip.height) { B.toast("That block has already been mined."); return; }
    list.push({ kind: kind, v: v });
    $("naIn").value = "";
    B.askNotify(); save(); render(); check();
  }
  $("naAdd").addEventListener("click", add);
  $("naIn").addEventListener("keydown", function (e) { if (e.key === "Enter") add(); });
  $("naList").addEventListener("click", function (e) {
    var b = e.target.closest("button[data-i]"); if (!b) return;
    list.splice(+b.dataset.i, 1); save(); render();
  });
  $("naBlocks").addEventListener("change", function () {
    blocksOn = this.checked; if (blocksOn) B.askNotify(); save(); render();
  });

  B.on("alertcount", render);
  B.on("chain", function (part) { if (part === "fees" || part === "blocks") check(); });
  B.on("newblock", function (b) {
    if (!blocksOn) return;
    var pool = b.extras && b.extras.pool && b.extras.pool.name;
    B.notify("New Bitcoin block", "Block " + F.int(b.height) + (pool ? " mined by " + pool : "") + " with " + F.int(b.tx_count) + " transactions.");
  });
  render();
})();
