/* Bitline network: mining pool share, difficulty history, mempool fee levels and top Lightning nodes. */
(function () {
  "use strict";
  var B = window.Bitline, $ = B.$, F = B.fmt, esc = B.esc;
  var root = $("netGrid");
  if (!root) return;
  var API = "https://mempool.space/api";

  function card(id, title, sub) {
    var el = document.createElement("section");
    el.className = "card cc net"; el.id = id;
    el.innerHTML = '<div class="cc-head"><div><h3>' + esc(title) + '</h3><span class="cc-sub">' + esc(sub) + '</span></div><span class="cc-val"><span class="cc-note"></span></span></div><div class="net-body"><div class="loading" data-s="padding:20px"><span class="spinner"></span>Loading</div></div>';
    root.appendChild(el);
    return { body: el.querySelector(".net-body"), note: el.querySelector(".cc-note") };
  }
  var pools = card("netPools", "Mining pools", "Share of blocks found, past week");
  var diff = card("netDiff", "Difficulty adjustments", "Change at each retarget, newest on the right");
  var fee = card("netFee", "Mempool by fee rate", "Transaction weight waiting at each fee level");
  var nodes = card("netNodes", "Top Lightning nodes", "By number of channels");

  function failed(c) { if (!c.has) c.body.innerHTML = '<div class="loading" data-s="padding:20px">Couldn\'t load this right now. It will retry.</div>'; }

  function loadPools() {
    B.getJSON(API + "/v1/mining/pools/1w").then(function (j) {
      var total = j.blockCount || (j.pools || []).reduce(function (s, p) { return s + p.blockCount; }, 0), top = (j.pools || []).slice(0, 10);
      if (!top.length || !total) throw 0;
      var max = top[0].blockCount / total;
      pools.body.innerHTML = '<div class="bars">' + top.map(function (p) {
        var sh = p.blockCount / total;
        return '<div class="bar-row"><span class="bn">' + esc(p.name) + '</span><i class="bt"><u data-s="width:' + (sh / max * 100).toFixed(1) + '%"></u></i><b>' + (sh * 100).toFixed(1) + '%</b><span class="bc">' + F.int(p.blockCount) + ' blocks</span></div>';
      }).join("") + '</div>';
      pools.has = true; pools.note.textContent = F.int(total) + " blocks";
    }).catch(function () { failed(pools); });
  }

  function loadDiff() {
    B.getJSON(API + "/v1/mining/difficulty-adjustments").then(function (j) {
      var rows = (j || []).slice(0, 24).reverse(); // [timestamp, height, difficulty, change]
      if (rows.length < 2) throw 0;
      var vals = rows.map(function (r) { return (r[3] - 1) * 100; }), m = Math.max.apply(null, vals.map(Math.abs)) || 1; // the API gives a ratio; convert to percent
      diff.body.innerHTML = '<div class="hist">' + rows.map(function (r) {
        var v = (r[3] - 1) * 100, h = Math.max(2, Math.abs(v) / m * 50);
        return '<div class="hcol" title="' + esc(new Date(r[0] * 1000).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" }) + ": " + F.pct(v)) + '"><span class="hpos">' + (v >= 0 ? '<u class="pos" data-s="height:' + h + '%"></u>' : "") + '</span><span class="hneg">' + (v < 0 ? '<u class="neg" data-s="height:' + h + '%"></u>' : "") + '</span></div>';
      }).join("") + '</div><div class="hist-foot"><span>' + esc(new Date(rows[0][0] * 1000).toLocaleDateString([], { month: "short", year: "numeric" })) + '</span><span>Last: <b class="' + (vals[vals.length - 1] >= 0 ? "pos" : "neg") + '">' + F.pct(vals[vals.length - 1]) + '</b></span><span>' + esc(new Date(rows[rows.length - 1][0] * 1000).toLocaleDateString([], { month: "short", year: "numeric" })) + '</span></div>';
      diff.has = true;
    }).catch(function () { failed(diff); });
  }

  var EDGES = [0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 30, 40, 50, 75, 100, 150, 200, 300, 500, 1000, Infinity];
  function loadFee() {
    B.getJSON(API + "/mempool").then(function (j) {
      var h = j.fee_histogram || [];
      if (!h.length) throw 0;
      var buckets = EDGES.slice(0, -1).map(function (lo, i) { return { lo: lo, hi: EDGES[i + 1], v: 0 }; });
      h.forEach(function (p) { for (var i = buckets.length - 1; i >= 0; i--) if (p[0] >= buckets[i].lo) { buckets[i].v += p[1]; return; } buckets[0].v += p[1]; });
      var max = Math.max.apply(null, buckets.map(function (b) { return b.v; })) || 1;
      fee.body.innerHTML = '<div class="fbars">' + buckets.map(function (b) {
        var tip = (b.lo === 0 ? "under 1" : F.rate(b.lo) + (b.hi === Infinity ? "+" : "–" + F.rate(b.hi))) + " sat/vB: " + F.vb(b.v);
        return '<div class="fb" title="' + esc(tip) + '"><u data-s="height:' + Math.max(1, b.v / max * 100).toFixed(1) + '%;background:' + B.feeColor(b.lo) + '"></u></div>';
      }).join("") + '</div><div class="hist-foot"><span>under 1 sat/vB</span><span>fee rate →</span><span>1000+</span></div>';
      fee.has = true; fee.note.textContent = F.vb(j.vsize) + " · " + F.int(j.count) + " tx";
    }).catch(function () { failed(fee); });
  }

  function loadNodes() {
    B.getJSON(API + "/v1/lightning/nodes/rankings/connectivity").then(function (j) {
      var top = (j || []).slice(0, 10);
      if (!top.length) throw 0;
      nodes.body.innerHTML = '<table class="table"><thead><tr><th>Node</th><th class="r">Channels</th><th class="r">Capacity</th></tr></thead><tbody>' + top.map(function (n) {
        return '<tr><td>' + esc(n.alias || (n.publicKey || "").slice(0, 12)) + '</td><td class="r">' + F.int(n.channels) + '</td><td class="r">' + F.fixed(n.capacity / 1e8, 2) + ' BTC</td></tr>';
      }).join("") + '</tbody></table>';
      nodes.has = true;
    }).catch(function () { failed(nodes); });
  }

  var last = { pools: 0, diff: 0, fee: 0, nodes: 0 };
  function run() {
    var now = Date.now();
    if (!fee.has || now - last.fee > 55e3) { last.fee = now; loadFee(); }
    if (!pools.has || now - last.pools > 5 * 60e3) { last.pools = now; loadPools(); }
    if (!diff.has || now - last.diff > 5 * 60e3) { last.diff = now; loadDiff(); }
    if (!nodes.has || now - last.nodes > 5 * 60e3) { last.nodes = now; loadNodes(); }
    $("netStamp").textContent = "Updated " + new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  B.on("view", function (v) { if (v === "charts") run(); });
  setInterval(function () { if (B.view === "charts" && !document.hidden) run(); }, 30e3);
  document.addEventListener("visibilitychange", function () { if (!document.hidden && B.view === "charts") run(); });
})();
