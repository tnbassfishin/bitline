/* Bitline chain: live network data from mempool.space or a user-configured Esplora/mempool node (WebSocket with REST fallback). */
(function () {
  "use strict";
  var B = window.Bitline;
  function API() { return B.chainApi ? B.chainApi() : "https://mempool.space/api"; }
  function WS() { return B.chainWs ? B.chainWs() : "wss://mempool.space/api/v1/ws"; }
  var C = B.chain = {
    blocks: [],      // newest first
    mblocks: [],     // projected blocks waiting in the mempool
    fees: null,      // recommended fee rates
    mempool: null,   // { count, vsize, totalFee, usage, max }
    vbps: null,      // vbytes arriving per second
    da: null,        // difficulty adjustment
    hr: null,        // { hashrate, difficulty }
    fng: null        // fear and greed { value, label }
  };
  var ws = null, wsLive = false, pingT = null, retryT = null, blockCache = new Map();

  function changed(part) { B.emit("chain", part); }

  function normBlock(b) {
    if (!b) return b;
    b.height = +b.height; b.timestamp = +b.timestamp;
    b.extras = b.extras || {};
    if (b.extras.medianFee == null && b.medianFee != null) b.extras.medianFee = b.medianFee;
    return b;
  }

  function setTip(list) {
    list = (list || []).map(normBlock).filter(Boolean);
    if (!list.length) return;
    var prev = C.blocks[0];
    var byH = new Map();
    C.blocks.concat(list).forEach(function (b) { if (isFinite(b.height)) byH.set(b.height, b); });
    C.blocks = Array.from(byH.values())
      .sort(function (a, b) { return b.height - a.height; }).slice(0, 40);
    B.tip = C.blocks[0];
    if (B.tip && typeof B.tip.id === "string") blockCache.set(B.tip.id, B.tip);
    changed("blocks");
    if (prev && B.tip.height > prev.height) B.emit("newblock", B.tip);
  }

  function setMempool(m) { C.mempool = m; changed("mempool"); }

  // ── REST ──
  function pollFast() {
    var api = API();
    B.getJSON(api + "/v1/blocks").catch(function () {
      return B.getJSON(api + "/blocks");
    }).then(setTip).catch(function () {
      if (!B.isCustomNode || !B.isCustomNode()) return B.getJSON("https://blockstream.info/api/blocks").then(setTip);
    }).catch(function () {});
    if (wsLive) return;
    B.getJSON(api + "/v1/fees/recommended").then(function (f) { C.fees = f; changed("fees"); }).catch(function () {});
    B.getJSON(api + "/v1/fees/mempool-blocks").then(function (m) { C.mblocks = m; changed("mblocks"); }).catch(function () {});
    B.getJSON(api + "/mempool").then(function (m) {
      setMempool({ count: m.count, vsize: m.vsize, totalFee: m.total_fee, usage: C.mempool && C.mempool.usage, max: C.mempool && C.mempool.max });
    }).catch(function () {});
  }
  function pollSlow() {
    var api = API();
    if (!wsLive) B.getJSON(api + "/v1/difficulty-adjustment").then(function (d) { C.da = d; changed("da"); }).catch(function () {});
    B.getJSON(api + "/v1/mining/hashrate/3d").then(function (h) {
      C.hr = { hashrate: h.currentHashrate, difficulty: h.currentDifficulty };
      changed("hr");
    }).catch(function () {});
    B.getJSON("https://api.alternative.me/fng/").then(function (j) {
      var x = j.data[0]; C.fng = { value: +x.value, label: x.value_classification }; changed("fng");
    }).catch(function () {});
  }

  // ── WebSocket ──
  var lastMsg = 0;
  function onMsg(e) {
    lastMsg = Date.now();
    var m; try { m = JSON.parse(e.data); } catch (x) { return; }
    if (m.blocks) setTip(m.blocks);
    if (m.block) setTip([m.block]);
    if (m["mempool-blocks"]) { C.mblocks = m["mempool-blocks"]; changed("mblocks"); }
    if (m.fees) { C.fees = m.fees; changed("fees"); }
    if (m.da) { C.da = m.da; changed("da"); }
    if (m.vBytesPerSecond != null) { C.vbps = m.vBytesPerSecond; changed("vbps"); }
    if (m.mempoolInfo) {
      var i = m.mempoolInfo;
      setMempool({ count: i.size, vsize: i.bytes, totalFee: Math.round((i.total_fee || 0) * 1e8), usage: i.usage, max: i.maxmempool });
    }
  }
  function dropWs() {
    clearTimeout(retryT);
    clearInterval(pingT);
    if (ws) {
      var old = ws; old.onclose = old.onerror = old.onmessage = old.onopen = null;
      try { old.close(); } catch (x) {}
      ws = null;
    }
    wsLive = false;
  }
  function connect() {
    clearTimeout(retryT);
    try { ws = new WebSocket(WS()); } catch (x) { retryT = setTimeout(connect, 15000); return; }
    ws.onopen = function () {
      wsLive = true; lastMsg = Date.now();
      ws.send(JSON.stringify({ action: "init" }));
      ws.send(JSON.stringify({ action: "want", data: ["blocks", "stats", "mempool-blocks"] }));
      clearInterval(pingT);
      pingT = setInterval(function () {
        if (Date.now() - lastMsg > 75000) { // silent connection: drop it and reconnect
          dropWs(); C.vbps = null; changed("vbps"); pollFast(); connect(); return;
        }
        try { ws.send(JSON.stringify({ action: "ping" })); } catch (x) {}
      }, 30000);
    };
    ws.onmessage = onMsg;
    ws.onclose = function () {
      wsLive = false; C.vbps = null; changed("vbps");
      clearInterval(pingT);
      retryT = setTimeout(connect, 8000);
    };
    ws.onerror = function () { try { ws.close(); } catch (x) {} };
  }

  // ── Lookups for the explorer ──
  C.blockByHash = function (hash) {
    var cached = blockCache.get(hash);
    if (cached && cached.extras && cached.extras.reward != null) return Promise.resolve(cached);
    var api = API();
    return B.getJSON(api + "/v1/block/" + encodeURIComponent(hash)).catch(function () {
      return B.getJSON(api + "/block/" + encodeURIComponent(hash));
    }).then(function (b) { b = normBlock(b); if (typeof hash === "string") blockCache.set(hash, b); return b; });
  };
  C.blockByHeight = function (h) {
    var hit = C.blocks.filter(function (b) { return b.height === h; })[0];
    if (hit) return C.blockByHash(hit.id);
    return B.getText(API() + "/block-height/" + encodeURIComponent(h)).then(function (hash) { return C.blockByHash(hash.trim()); });
  };
  C.blocksFrom = function (h) { // 15 blocks, newest first, starting at height h
    var api = API();
    return B.getJSON(api + "/v1/blocks/" + encodeURIComponent(h)).catch(function () {
      return B.getJSON(api + "/blocks/" + encodeURIComponent(h));
    }).then(function (list) {
      list = list.map(normBlock);
      list.forEach(function (b) { if (b && typeof b.id === "string" && !blockCache.has(b.id)) blockCache.set(b.id, b); });
      return list;
    });
  };
  C.blockTxs = function (hash, start) {
    var s = Math.max(0, Math.floor(+start || 0));
    return B.getJSON(API() + "/block/" + encodeURIComponent(hash) + "/txs" + (s ? "/" + s : ""));
  };
  C.address = function (a) { return B.getJSON(API() + "/address/" + encodeURIComponent(a)); };
  C.addressTxs = function (a) { return B.getJSON(API() + "/address/" + encodeURIComponent(a) + "/txs"); };
  C.tx = function (txid) { return B.getJSON(API() + "/tx/" + encodeURIComponent(txid)); };
  C.txCpfp = function (txid) { return B.getJSON(API() + "/v1/cpfp/" + encodeURIComponent(txid)); };
  C.mempoolRecent = function () { return B.getJSON(API() + "/mempool/recent"); };
  C.lnRankings = function (by) { return B.getJSON(API() + "/v1/lightning/nodes/rankings/" + (by === "liquidity" ? "liquidity" : "connectivity")); };
  C.lnSearch = function (q) {
    var s = String(q || "").trim();
    if (B.looksLikeSecret && B.looksLikeSecret(s)) {
      return Promise.reject(new Error("Refused: never paste a private key or seed phrase here."));
    }
    return B.getJSON(API() + "/v1/lightning/search?searchText=" + encodeURIComponent(s));
  };
  C.lnNode = function (pubKey) { return B.getJSON(API() + "/v1/lightning/nodes/" + encodeURIComponent(pubKey)); };
  C.lnNodeChannels = function (pubKey) { return B.getJSON(API() + "/v1/lightning/channels?public_key=" + encodeURIComponent(pubKey) + "&status=open"); };
  C.isWsLive = function () { return wsLive; };
  C.broadcastTx = function (rawHex) {
    var h = String(rawHex || "").trim().replace(/\s+/g, "");
    if (B.looksLikeSecret && B.looksLikeSecret(rawHex)) {
      return Promise.reject(new Error("Refused: never paste a private key or seed phrase here."));
    }
    if (/^(?:70736274ff|cHNidP)/i.test(h)) {
      return Promise.reject(new Error("That is an unfinalized PSBT, not a signed raw transaction. Never broadcast a PSBT (it may contain xpubs and derivation paths)."));
    }
    if (!/^[0-9a-fA-F]{120,200000}$/.test(h) || h.length % 2 !== 0) {
      return Promise.reject(new Error("Enter a valid hex-encoded raw Bitcoin transaction."));
    }
    var check = (window.BitlineTx && window.BitlineTx.decodeRawTx)
      ? window.BitlineTx.decodeRawTx(h).then(function (tx) {
          if (!tx || tx.kind !== "tx") throw new Error("Not a valid raw Bitcoin transaction.");
        })
      : Promise.resolve();
    return check.then(function () {
      return fetch(API() + "/tx", { method: "POST", body: h, headers: { "content-type": "text/plain" } }).then(function (r) {
        return r.text().then(function (txt) {
          if (!r.ok) throw new Error(txt || ("HTTP " + r.status));
          return txt.trim();
        });
      });
    });
  };
  C.testNode = function (baseUrl) {
    var clean = B.validateNodeUrl(baseUrl);
    if (clean === null) return Promise.reject(new Error("Use an https:// URL (or http:// for localhost / .local / LAN)."));
    var api = (clean || "https://mempool.space") + "/api";
    return B.getText(api + "/blocks/tip/height").then(function (txt) {
      var h = parseInt(String(txt || "").trim(), 10);
      if (!(h > 0)) throw new Error("Node did not return a valid tip height.");
      return { base: clean, height: h };
    });
  };

  B.on("node", function () {
    blockCache = new Map();
    dropWs();
    C.vbps = null; changed("vbps");
    connect();
    pollFast();
    pollSlow();
  });

  document.addEventListener("visibilitychange", function () {
    if (document.hidden) return;
    pollFast();
    var stale = !ws || ws.readyState !== 1 || !wsLive || (lastMsg && Date.now() - lastMsg > 30000);
    if (stale) { dropWs(); connect(); }
  });

  if (B.blockedFrame && B.blockedFrame()) return;
  connect();
  pollFast(); pollSlow();
  setInterval(pollFast, 30000);
  setInterval(pollSlow, 5 * 60000);
})();
