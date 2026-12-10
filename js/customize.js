/* Bitline customize: pick an accent color and hide Overview sections or tiles. Saved in this browser. */
(function () {
  "use strict";
  var B = window.Bitline, $ = B.$, esc = B.esc;
  // [name, fill, rgb, lightInk (>=5.9:1 on #fcfbf8), darkInk (>=6.5:1 on #141413), btnInk]
  var COLORS = [
    ["Orange", "#f7931a", "247, 147, 26", "#a64400", "#f7931a", "#0c0c0b"],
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
  var PRESETS = {
    "Default": { hidden: [], pins: [] },
    "Trader": {
      hidden: ["sec:Supply", "sec:Lightning"],
      pins: ["tile-range", "tile-vol", "tile-fng", "tile-dom", "tile-ath", "tile-mayer"]
    },
    "Node Runner": {
      hidden: ["sec:Valuation", "sec:Monthly returns"],
      pins: ["tile-hash", "tile-diff", "tile-fee", "tile-mp", "tile-btime", "tile-lncap"]
    },
    "HODLer": {
      hidden: ["sec:Lightning"],
      pins: ["tile-spd", "tile-gold", "tile-ma200w", "tile-pl", "tile-issued", "tile-era"]
    }
  };

  function paintNodeStatus() {
    var inp = $("nodeIn"), stEl = $("nodeStatus");
    if (inp) inp.value = B.isCustomNode() ? B.chainBase() : "";
    if (stEl) stEl.textContent = B.isCustomNode() ? "Using custom backend: " + B.chainBase() : "Using public mempool.space (default)";
  }

  function build() {
    $("czSw").innerHTML = COLORS.map(function (c) { return '<button type="button" data-s="background:' + c[1] + '" aria-label="' + c[0] + '" title="' + c[0] + '" aria-pressed="' + (c[0] === accent) + '" data-c="' + c[0] + '"></button>'; }).join("");
    var h = '<div class="cz-h">Workspace presets</div><div class="cz-presets" role="group" aria-label="Workspace presets">' +
      Object.keys(PRESETS).map(function (p) { return '<button type="button" class="btn" data-preset="' + esc(p) + '">' + esc(p) + '</button>'; }).join("") + '</div>';
    [].forEach.call(document.querySelectorAll("#v-overview .sec"), function (sec) {
      if (sec.id === "ovPinChartsSec") return;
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
    if ($("czTabTicker")) $("czTabTicker").checked = B.isTabTicker ? B.isTabTicker() : true;
    if ($("czSatsFirst")) $("czSatsFirst").checked = B.isSatsFirst ? B.isSatsFirst() : false;
    paintNodeStatus();
  }
  if ($("czTabTicker")) $("czTabTicker").addEventListener("change", function () { if (B.setTabTicker) B.setTabTicker(this.checked); });
  if ($("czSatsFirst")) $("czSatsFirst").addEventListener("change", function () { if (B.setSatsFirst) B.setSatsFirst(this.checked); });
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
    var pr = e.target.closest("[data-preset]");
    if (pr && PRESETS[pr.dataset.preset]) {
      var cfg = PRESETS[pr.dataset.preset];
      hidden = cfg.hidden.slice();
      pins = cfg.pins.filter(function (id) { return !!$(id); });
      B.save({ hidden: hidden, pins: pins });
      applyPins(); applyHidden(); build();
      B.toast("Applied " + pr.dataset.preset + " workspace preset");
      return;
    }
    var b = e.target.closest("[data-pin]"); if (!b) return;
    var id = b.dataset.pin, i = pins.indexOf(id);
    if (i >= 0) pins.splice(i, 1); else if (pins.length < 12) pins.push(id); else { B.toast("You can pin up to 12 tiles."); return; }
    B.save({ pins: pins }); applyPins();
    b.setAttribute("aria-pressed", String(i < 0)); b.textContent = i < 0 ? "Pinned" : "Pin";
  });
  $("czReset").addEventListener("click", function () { accent = "Orange"; hidden = []; pins = []; B.save({ accent: "Orange", hidden: [], pins: [], pinCharts: [] }); applyAccent(); applyPins(); applyHidden(); B.emit("pincharts", []); build(); });

  // Custom Esplora / mempool node configuration
  function applyNode(raw, skipTest) {
    var clean = B.validateNodeUrl(raw);
    if (clean === null) { B.toast("Invalid URL. Use https:// (or http:// for localhost / .local / LAN)."); return; }
    if (skipTest || !clean) {
      B.setNodeUrl(clean);
      paintNodeStatus();
      B.toast(clean ? "Switched backend to " + B.nodeLabel() : "Restored default mempool.space backend");
      return;
    }
    var btn = $("nodeSave"), stEl = $("nodeStatus");
    if (btn) btn.disabled = true;
    if (stEl) stEl.textContent = "Testing connection…";
    B.chain.testNode(clean).then(function (res) {
      if (btn) btn.disabled = false;
      B.setNodeUrl(res.base);
      paintNodeStatus();
      B.toast("Connected to " + B.nodeLabel() + " (tip " + B.fmt.int(res.height) + ")");
    }).catch(function (err) {
      if (btn) btn.disabled = false;
      if (stEl) stEl.textContent = "Connection failed: " + (err && err.message || "unreachable");
      B.toast(err && err.message || "Couldn't connect to that node.");
    });
  }
  if ($("nodeSave")) $("nodeSave").addEventListener("click", function () { applyNode(($("nodeIn") || {}).value || "", false); });
  if ($("nodeDef")) $("nodeDef").addEventListener("click", function () { applyNode("", true); });
  if ($("nodeBs")) $("nodeBs").addEventListener("click", function () { if ($("nodeIn")) $("nodeIn").value = "https://blockstream.info"; applyNode("https://blockstream.info", false); });

  // Share: #/overview/accent=Blue;hide=tile-mcap+sec:Converter (applied ephemerally; user changes persist)
  B.routes["view:overview"] = function (str) {
    var o = new Map(); str.split(";").forEach(function (kv) { var i = kv.indexOf("="); if (i > 0) o.set(kv.slice(0, i), kv.slice(i + 1)); });
    var acc = o.get("accent");
    if (COLORS.some(function (c) { return c[0] === acc; })) accent = acc;
    hidden = (o.get("hide") || "").split("+").filter(function (x) { return x.length <= 60 && /^(tile-[a-z0-9]+|sec:[^+]{1,56})$/i.test(x); }).slice(0, 200);
    applyAccent(); applyHidden(); B.setHash("overview");
  };
  function shareLookUrl() {
    return location.origin + location.pathname + "#/overview/" + encodeURIComponent("accent=" + accent + ";hide=" + hidden.join("+"));
  }
  $("czShare").addEventListener("click", function () {
    var url = shareLookUrl();
    (navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(url) : Promise.reject()).then(function () { B.toast("Link copied"); }, function () { window.prompt("Copy this link", url); });
  });
  if ($("czQr")) $("czQr").addEventListener("click", function () {
    if (!B.openQr) return;
    B.closeSheet();
    setTimeout(function () { B.openQr("Scan to open this look", shareLookUrl(), "Opens Bitline on another device with your accent & layout"); }, 40);
  });

  // Backup: plain JSON or WebCrypto PBKDF2-SHA256 + AES-256-GCM passphrase-encrypted backup
  function backupData() { var o = B.load(); delete o.push; return o; }
  function b64e(bytes) { var s = ""; for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return btoa(s); }
  function b64d(str) {
    if (typeof str !== "string" || !str) throw new Error("Invalid base64 field.");
    var bin = atob(str), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function backupAad(hdr) {
    return new TextEncoder().encode(JSON.stringify({
      bitlineEnc: hdr.bitlineEnc,
      kdf: hdr.kdf,
      iter: hdr.iter,
      alg: hdr.alg,
      salt: hdr.salt,
      iv: hdr.iv
    }));
  }
  function deriveBackupKey(pass, salt, iters) {
    var enc = new TextEncoder();
    return crypto.subtle.importKey("raw", enc.encode(pass), "PBKDF2", false, ["deriveKey"]).then(function (base) {
      return crypto.subtle.deriveKey({ name: "PBKDF2", salt: salt, iterations: iters, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    });
  }
  B.encryptBackup = function (passphrase) {
    if (typeof passphrase !== "string" || passphrase.length < 12) {
      return Promise.reject(new Error("Use a passphrase of at least 12 characters."));
    }
    var salt = crypto.getRandomValues(new Uint8Array(16));
    var iv = crypto.getRandomValues(new Uint8Array(12));
    var iters = 600000;
    var hdr = {
      bitlineEnc: 2,
      kdf: "PBKDF2-SHA256",
      iter: iters,
      alg: "AES-256-GCM",
      salt: b64e(salt),
      iv: b64e(iv)
    };
    var payload = JSON.stringify({ bitline: 1, saved: new Date().toISOString(), data: backupData() });
    return deriveBackupKey(passphrase, salt, iters).then(function (key) {
      return crypto.subtle.encrypt({ name: "AES-GCM", iv: iv, additionalData: backupAad(hdr) }, key, new TextEncoder().encode(payload));
    }).then(function (ct) {
      return JSON.stringify({
        bitlineEnc: hdr.bitlineEnc,
        kdf: hdr.kdf,
        iter: hdr.iter,
        alg: hdr.alg,
        salt: hdr.salt,
        iv: hdr.iv,
        ct: b64e(new Uint8Array(ct))
      }, null, 2);
    });
  };
  B.decryptBackup = function (text, passphrase) {
    if (typeof text !== "string" || text.length > 3e6) return Promise.reject(new Error("That file is too large to be a Bitline backup."));
    if (typeof passphrase !== "string" || !passphrase) return Promise.reject(new Error("Enter a passphrase to decrypt this backup."));
    var j;
    try { j = JSON.parse(text); } catch (e) { return Promise.reject(new Error("Couldn't read that backup file.")); }
    if (!j || (j.bitlineEnc !== 1 && j.bitlineEnc !== 2) || j.kdf !== "PBKDF2-SHA256" || j.alg !== "AES-256-GCM" || !j.salt || !j.iv || !j.ct) {
      return Promise.reject(new Error("Not a valid encrypted Bitline backup."));
    }
    var salt, iv, ct;
    try { salt = b64d(j.salt); iv = b64d(j.iv); ct = b64d(j.ct); }
    catch (e) { return Promise.reject(new Error("Corrupted encrypted backup file.")); }
    if (salt.length !== 16 || iv.length !== 12 || ct.length < 17) {
      return Promise.reject(new Error("Invalid encryption parameters in backup file."));
    }
    var rawIter = Number(j.iter);
    var minIter = j.bitlineEnc === 2 ? 600000 : 100000;
    var maxIter = 2000000;
    if (!Number.isInteger(rawIter) || rawIter < minIter || rawIter > maxIter) {
      return Promise.reject(new Error("Unsupported KDF iteration count in backup file."));
    }
    var aesParams = j.bitlineEnc === 2 ? { name: "AES-GCM", iv: iv, additionalData: backupAad(j) } : { name: "AES-GCM", iv: iv };
    return deriveBackupKey(passphrase, salt, rawIter).then(function (key) {
      return crypto.subtle.decrypt(aesParams, key, ct);
    }).then(function (pt) {
      return new TextDecoder().decode(pt);
    }).catch(function () {
      throw new Error("Wrong passphrase or corrupted backup file.");
    });
  };

  // Masked password sheet (avoids cleartext window.prompt and confirms passphrase on encryption)
  function askPassphrase(opts) {
    return new Promise(function (resolve) {
      var done = false, p1 = null, p2 = null;
      function finish(val) {
        if (done) return;
        done = true;
        if (p1) p1.value = "";
        if (p2) p2.value = "";
        if ($("detailBody")) $("detailBody").innerHTML = "";
        B.closeSheet();
        resolve(val);
      }
      $("detailTitle").textContent = opts.title || "Backup passphrase";
      $("dPrev").hidden = $("dNext").hidden = true;
      $("detailBody").innerHTML =
        '<p class="muted" data-s="margin:0 0 12px">' + esc(opts.desc || "") + '</p>' +
        '<form class="form" id="bkPassForm" autocomplete="off">' +
        '<label class="fld"><span>Passphrase</span><input id="bkPass1" type="password" autocomplete="' + (opts.confirm ? "new-password" : "current-password") + '" minlength="' + (opts.confirm ? "12" : "1") + '" required></label>' +
        (opts.confirm ? '<label class="fld"><span>Confirm passphrase</span><input id="bkPass2" type="password" autocomplete="new-password" minlength="12" required></label>' : '') +
        '<div id="bkPassErr" class="neg" role="alert"></div>' +
        '<div class="sheet-actions" data-s="margin-top:8px"><button class="btn" id="bkPassCancel" type="button">Cancel</button><span class="tb-space"></span><button class="btn primary" type="submit">' + esc(opts.submit || "Continue") + '</button></div>' +
        '</form>';
      var form = $("bkPassForm"), errEl = $("bkPassErr"), cancel = $("bkPassCancel");
      p1 = $("bkPass1"); p2 = $("bkPass2");
      if (cancel) cancel.addEventListener("click", function () { finish(null); });
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var v1 = p1.value;
        if (opts.confirm) {
          if (v1.length < 12) { errEl.textContent = "Use a passphrase of at least 12 characters."; p1.focus(); return; }
          if (v1 !== p2.value) { errEl.textContent = "Passphrases do not match."; p2.focus(); return; }
        } else if (!v1) {
          errEl.textContent = "Enter the backup passphrase."; p1.focus(); return;
        }
        finish(v1);
      });
      var sheet = $("detail");
      var onClose = function () {
        if (!sheet.classList.contains("on")) { obs.disconnect(); finish(null); }
      };
      var obs = new MutationObserver(onClose);
      obs.observe(sheet, { attributes: true, attributeFilter: ["class"] });
      B.openSheet("detail");
    });
  }

  $("bkOut").addEventListener("click", function () {
    var blob = new Blob([JSON.stringify({ bitline: 1, saved: new Date().toISOString(), data: backupData() }, null, 2)], { type: "application/json" });
    var a = document.createElement("a"); a.href = URL.createObjectURL(blob);
    a.download = "bitline-backup-" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    B.toast("Backup saved");
  });
  if ($("bkEncOut")) $("bkEncOut").addEventListener("click", function () {
    if (!window.crypto || !crypto.subtle) { B.toast("Encrypted backups require a secure HTTPS context."); return; }
    askPassphrase({
      title: "Encrypt backup",
      desc: "Choose a passphrase of at least 12 characters. Encrypted locally with PBKDF2-SHA256 (600,000 iterations) and AES-256-GCM.",
      confirm: true,
      submit: "Encrypt & download"
    }).then(function (pass) {
      if (pass === null) return;
      return B.encryptBackup(pass).then(function (jsonText) {
        B.download("bitline-backup-encrypted-" + new Date().toISOString().slice(0, 10) + ".json", jsonText, "application/json");
        B.toast("Encrypted backup saved (AES-256-GCM)");
      });
    }).catch(function (e) { B.toast(e.message || "Couldn't encrypt backup."); });
  });
  $("bkIn").addEventListener("click", function () { $("bkFile").click(); });
  B.restoreBackup = function (text, opts) { // returns the number of settings restored, or throws
    if (text.length > 2e6) throw new Error("That file is too large to be a Bitline backup.");
    var j = JSON.parse(text);
    if (!j || j.bitline !== 1 || !j.data || typeof j.data !== "object" || Array.isArray(j.data)) throw new Error("That isn't a Bitline backup file.");
    var prev = B.load(), keepPush = prev.push, keepNode = prev.nodeUrl;
    var d = B.sanitize(j.data); // only known settings of the right shape get in
    delete d.push;
    // Never silently hijack the chain backend URL from an imported backup file unless explicitly approved.
    if (!(opts && opts.allowNodeUrl)) {
      delete d.nodeUrl;
      if (keepNode) d.nodeUrl = keepNode;
    }
    if (keepPush) d.push = keepPush;
    var n = Object.keys(d).length - (keepPush ? 1 : 0) - (!(opts && opts.allowNodeUrl) && keepNode ? 1 : 0);
    localStorage.setItem("bitline", JSON.stringify(d));
    return n;
  };
  $("bkFile").addEventListener("change", function () {
    var f = $("bkFile").files[0]; if (!f) return;
    if (f.size > 3e6) { B.toast("That file is too large to be a Bitline backup."); $("bkFile").value = ""; return; }
    f.text().then(function (t) {
      var parsed = null;
      try { parsed = JSON.parse(t); } catch (e) {}
      if (parsed && (parsed.bitlineEnc === 1 || parsed.bitlineEnc === 2)) {
        return askPassphrase({
          title: "Decrypt backup",
          desc: "Enter the passphrase for this encrypted Bitline backup.",
          confirm: false,
          submit: "Decrypt & restore"
        }).then(function (pass) {
          if (pass === null) return;
          return B.decryptBackup(t, pass).then(function (plain) {
            var n = B.restoreBackup(plain);
            B.toast("Decrypted and restored " + n + " settings. Reloading…");
            setTimeout(function () { location.reload(); }, 900);
          });
        });
      }
      var n = B.restoreBackup(t);
      B.toast("Restored " + n + " settings. Reloading…");
      setTimeout(function () { location.reload(); }, 900);
    }).catch(function (e) { B.toast(e.message || "Couldn't read that file."); });
    $("bkFile").value = "";
  });
  B.openCustomize = function () { build(); B.openSheet("customize"); };

  // System & Data Health diagnostics drawer (uses #detail sheet)
  var DATASETS = [
    ["Macro (Gold, S&P, DXY, MSTR)", "data/macro.json"],
    ["On-Chain (UTXO-age SOPR/RP)", "data/onchain.json"],
    ["HODL Waves", "data/hodl.json"],
    ["Derivatives (DVOL, OI, Funding)", "data/derivatives.json"],
    ["Protocol & Full Nodes (Bitnodes)", "data/protocol.json"],
    ["Corporate Treasuries", "data/treasuries.json"],
    ["US Spot ETFs (Holdings & Tickers)", "data/etf-issuers.json"]
  ];
  function fmtAge(iso) {
    if (!iso) return "Unknown";
    var sec = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));
    if (!isFinite(sec)) return "Unknown";
    if (sec < 3600) return Math.max(1, Math.floor(sec / 60)) + "m ago";
    if (sec < 86400) return Math.floor(sec / 3600) + "h ago";
    return Math.floor(sec / 86400) + "d ago";
  }
  B.openHealth = function () {
    $("detailTitle").textContent = "System & data health";
    $("dPrev").hidden = $("dNext").hidden = true;
    var pushCfg = window.BITLINE_PUSH || {};
    var hasPush = !!(pushCfg.url && pushCfg.publicKey);
    var tipH = B.tip ? B.fmt.int(B.tip.height) : "Loading…";
    var spot = B.spot() ? B.fmt.usd0(B.spot()) : "Loading…";
    var wsLive = B.chain && B.chain.isWsLive ? B.chain.isWsLive() : false;
    var swState = "serviceWorker" in navigator && navigator.serviceWorker.controller ? "Active (offline ready)" : "Idle / installing";
    $("detailBody").innerHTML =
      '<div class="fields">' +
      '<div><span>Chain backend</span><b>' + esc(B.nodeLabel ? B.nodeLabel() : "mempool.space") + '</b></div>' +
      '<div><span>Chain transport</span><b>' + (wsLive ? '<span class="pos">WebSocket live</span>' : 'REST polling') + ' · tip ' + esc(tipH) + '</b></div>' +
      '<div><span>Market venue</span><b>' + esc((B.load().venue || "kraken").toUpperCase()) + ' · ' + esc(spot) + '</b></div>' +
      '<div><span>Background push Worker</span><b>' + (hasPush ? '<span class="pos">Configured</span>' : 'Not configured') + '</b></div>' +
      '<div><span>Offline cache (PWA)</span><b>' + esc(swState) + '</b></div>' +
      '<div><span>Node latency</span><b id="hlPing">—</b></div>' +
      '</div>' +
      '<div class="sheet-actions" data-s="margin-top:10px"><button class="btn" id="hlPingBtn" type="button">Ping chain node</button><span class="tb-space"></span><span class="muted">Refreshed every 6h via GitHub Actions</span></div>' +
      '<div class="sec-head" data-s="margin-top:14px"><h2 class="section-title">Cached static datasets</h2></div>' +
      '<div class="tbl-x"><table class="table"><thead><tr><th>Dataset</th><th class="r">Updated</th><th class="r">Status</th></tr></thead><tbody id="hlDataRows">' +
      DATASETS.map(function (d) { return '<tr><td>' + esc(d[0]) + '</td><td class="r muted">Checking…</td><td class="r">—</td></tr>'; }).join("") +
      '</tbody></table></div>';
    B.openSheet("detail");
    function runPing() {
      var el = $("hlPing"); if (!el) return;
      el.textContent = "Testing…";
      var t0 = performance.now();
      B.chain.testNode(B.isCustomNode && B.isCustomNode() ? B.chainBase() : "").then(function (r) {
        if ($("hlPing")) $("hlPing").innerHTML = '<span class="pos">' + Math.round(performance.now() - t0) + ' ms</span> (tip ' + B.fmt.int(r.height) + ')';
      }).catch(function () {
        if ($("hlPing")) $("hlPing").innerHTML = '<span class="neg">Unreachable</span>';
      });
    }
    var pb = $("hlPingBtn");
    if (pb) pb.addEventListener("click", runPing);
    runPing();
    Promise.all(DATASETS.map(function (d) {
      return fetch(d[1]).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (j) {
        return { name: d[0], ok: true, updated: j && j.updated };
      }).catch(function () { return { name: d[0], ok: false, updated: null }; });
    })).then(function (res) {
      var tb = $("hlDataRows"); if (!tb) return;
      tb.innerHTML = res.map(function (r) {
        return '<tr><td>' + esc(r.name) + '</td><td class="r">' + esc(r.updated ? fmtAge(r.updated) : "—") + '</td><td class="r ' + (r.ok ? "pos" : "neg") + '">' + (r.ok ? "OK" : "Missing") + '</td></tr>';
      }).join("");
    });
  };
  if ($("czHealth")) $("czHealth").addEventListener("click", function () { B.closeSheet(); setTimeout(B.openHealth, 40); });

  var btn = document.createElement("button");
  btn.type = "button"; btn.className = "btn cz-btn"; btn.textContent = "Customize this page";
  btn.addEventListener("click", B.openCustomize);
  $("v-overview").querySelector(".stack").appendChild(btn);
  applyAccent(); applyPins(); applyHidden();
})();
