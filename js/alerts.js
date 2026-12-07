/* Bitline network alerts: fee levels, block heights and new blocks. Price alerts live in market.js. */
(function () {
  "use strict";
  var B = window.Bitline, C = B.chain, $ = B.$, F = B.fmt, esc = B.esc;
  var saved = B.load();
  var list = Array.isArray(saved.netAlerts) ? saved.netAlerts : [];
  var blocksOn = !!saved.blockNotify;
  function save() { B.save({ netAlerts: list, blockNotify: blocksOn }); B.emit("netalerts"); }

  function short(x) { return x.length > 18 ? x.slice(0, 8) + "…" + x.slice(-6) : x; }
  function label(a) {
    if (a.kind === "tx") return "Transaction " + short(a.v) + " confirms";
    if (a.kind === "addr") return "New activity on " + short(a.v);
    if (a.kind === "feeCheap") return "Fees are cheaper than " + a.v + "% of the last 24 hours";
    if (a.kind === "height") return "Block " + F.int(a.v) + " is mined";
    return "Fastest fee " + (a.kind === "feeBelow" ? "falls below " : "rises above ") + F.rate(a.v) + " sat/vB";
  }
  function render() {
    $("naList").innerHTML = list.length ? list.map(function (a, i) {
      return '<div class="al"><span>' + esc(label(a)) + '</span><button data-i="' + i + '" type="button" aria-label="Remove alert">×</button></div>';
    }).join("") : "";
    $("naBlocks").checked = blocksOn;
    var total = (B.priceAlerts || 0) + list.length + (blocksOn ? 1 : 0);
    $("alertCount").textContent = total || "";
    if ($("mobAlertCount")) $("mobAlertCount").textContent = total || "";
    if ($("tbAlertCount")) { $("tbAlertCount").textContent = total || ""; $("tbAlertCount").hidden = !total; }
  }
  function fire(text) { B.toast(text); B.notify("Bitline alert", text); }

  function check() {
    var fee = C.fees && C.fees.fastestFee, h = B.tip && B.tip.height, hit = false;
    list = list.filter(function (a) {
      if (a.kind === "tx" || a.kind === "addr" || a.kind === "feeCheap") return true; // these are checked by polling
      var ok = a.kind === "feeBelow" ? fee != null && fee <= a.v : a.kind === "feeAbove" ? fee != null && fee >= a.v : h != null && h >= a.v;
      if (ok) { fire(label(a) + (a.kind === "height" ? "." : ". Now " + F.rate(fee) + " sat/vB.")); hit = true; }
      return !ok;
    });
    if (hit) { save(); render(); }
  }

  // Watching a transaction or an address: check them once a minute while the page is open
  function pollWatches() {
    if (document.hidden) return;
    list.filter(function (a) { return a.kind === "tx" || a.kind === "addr"; }).forEach(function (a) {
      if (a.kind === "tx") {
        C.tx(a.v).then(function (t) {
          if (!(t.status && t.status.confirmed)) return;
          fire("Transaction " + short(a.v) + " confirmed in block " + F.int(t.status.block_height) + ".");
          list = list.filter(function (x) { return x !== a; }); save(); render();
        }).catch(function () {});
      } else {
        C.address(a.v).then(function (st) {
          var n = st.chain_stats.tx_count + st.mempool_stats.tx_count;
          if (a.n == null) { a.n = n; save(); return; }
          if (n > a.n) { fire("New activity on " + short(a.v) + ": " + F.int(n - a.n) + " new transaction" + (n - a.n === 1 ? "" : "s") + "."); a.n = n; save(); }
        }).catch(function () {});
      }
    });
  }
  // "Fees are cheap": needs the last day of mempool history, so look every few minutes while the page is open
  function pollCheap() {
    var want = list.filter(function (a) { return a.kind === "feeCheap"; });
    if (!want.length || document.hidden) return;
    B.getJSON("https://mempool.space/api/v1/statistics/24h").then(function (rows) {
      var c = B.cheapness(rows); if (!c) return;
      want.forEach(function (a) {
        if (c.pct < a.v) return;
        fire("Fees are cheap: " + c.fee + " sat/vB for the next block, lower than " + c.pct + "% of the last 24 hours.");
        list = list.filter(function (x) { return x !== a; }); save(); render();
      });
    }).catch(function () {});
  }
  setInterval(pollCheap, 5 * 60e3);
  B.pollCheap = pollCheap;
  setInterval(pollWatches, 60e3);
  B.watch = {
    tx: function (id) {
      if (list.some(function (a) { return a.kind === "tx" && a.v === id; })) { B.toast("Already watching that transaction."); return; }
      list.push({ kind: "tx", v: id }); B.askNotify(); save(); render(); B.toast("You'll be notified when it confirms, while Bitline is open.");
    },
    // Several addresses at once (a wallet's used addresses and the next few receive addresses). Resolves with how many were added.
    addrs: function (addrs) {
      var todo = addrs.filter(function (a) { return !list.some(function (x) { return x.kind === "addr" && x.v === a; }); });
      return Promise.all(todo.map(function (a) { return C.address(a).then(function (st) { return { kind: "addr", v: a, n: st.chain_stats.tx_count + st.mempool_stats.tx_count }; }); })).then(function (items) {
        list = list.concat(items); B.askNotify(); save(); render(); return items.length;
      });
    },
    removeAddrs: function (addrs) {
      list = list.filter(function (x) { return !(x.kind === "addr" && addrs.indexOf(x.v) >= 0); }); save(); render();
    },
    has: function (addr) { return list.some(function (x) { return x.kind === "addr" && x.v === addr; }); },
    addr: function (addr) {
      if (list.some(function (a) { return a.kind === "addr" && a.v === addr; })) { B.toast("Already watching that address."); return; }
      C.address(addr).then(function (st) {
        list.push({ kind: "addr", v: addr, n: st.chain_stats.tx_count + st.mempool_stats.tx_count });
        B.askNotify(); save(); render(); B.toast("You'll be notified of new activity, while Bitline is open.");
      }).catch(function () { B.toast("Couldn't watch that address."); });
    }
  };

  $("naKind").addEventListener("change", function () { $("naIn").placeholder = this.value === "height" ? "Block height" : this.value === "feeCheap" ? "% (50–95)" : "sat/vB"; });
  function add() {
    var v = parseFloat($("naIn").value), kind = $("naKind").value;
    if (!(v > 0)) { B.toast("Enter a value for the alert."); return; }
    if (kind === "feeCheap" && !(v >= 50 && v <= 95)) { B.toast("Pick a percentage from 50 to 95."); return; }
    if (kind === "height" && B.tip && v <= B.tip.height) { B.toast("That block has already been mined."); return; }
    list.push({ kind: kind, v: v });
    $("naIn").value = "";
    B.askNotify(); save(); render(); check(); if (kind === "feeCheap") pollCheap();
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
