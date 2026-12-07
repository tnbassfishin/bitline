/* Clawback — Main Application Controller (Simulator, Airgap Vault Builder, Watchtower, Auditor) */
(function () {
  "use strict";

  const C = window.ClawCrypto;
  const V = window.ClawVault;
  const A = window.ClawAirgap;
  const W = window.ClawWatchtower;

  const $ = (id) => document.getElementById(id);

  function fmtSats(sats) {
    return Number(sats || 0).toLocaleString("en-US");
  }

  function fmtBtc(sats) {
    return (Number(sats || 0) / 1e8).toFixed(8) + " BTC";
  }

  function fmtBlocksEta(blocks) {
    const mins = blocks * 10;
    if (mins < 120) return `~${mins} min`;
    const hrs = mins / 60;
    if (hrs < 48) return `~${hrs.toFixed(1)} hrs`;
    return `~${(hrs / 24).toFixed(1)} days`;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
  }

  async function copyText(text, label = "Copied") {
    try {
      await navigator.clipboard.writeText(text);
      showToast(label);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      showToast(label);
    }
  }

  // ---------------------------------------------------------------------------
  // Online/Offline Status & Single-File Self-Download + PWA Service Worker
  // ---------------------------------------------------------------------------
  function updateOnlineBadge() {
    const isFile = location.protocol === "file:";
    const online = navigator.onLine;
    const dot = $("online-dot");
    const label = $("online-label");
    if (isFile) {
      dot.style.background = "var(--safe)";
      label.textContent = "Airgap Local File";
    } else if (online) {
      dot.style.background = "var(--accent)";
      label.textContent = "Online · Watchtower Ready";
    } else {
      dot.style.background = "var(--safe)";
      label.textContent = "Offline Mode";
    }
  }
  window.addEventListener("online", updateOnlineBadge);
  window.addEventListener("offline", updateOnlineBadge);
  updateOnlineBadge();

  const isStandaloneBuild = Boolean(document.querySelector('meta[name="clawback-standalone"]'));
  if (
    !isStandaloneBuild &&
    "serviceWorker" in navigator &&
    (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")
  ) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  $("btn-download-self").addEventListener("click", async () => {
    try {
      if (location.protocol === "http:" || location.protocol === "https:") {
        const res = await fetch("./clawback.html", { cache: "no-store" });
        if (res.ok) {
          const exactHtml = await res.text();
          A.downloadBlob("clawback.html", exactHtml, "text/html;charset=utf-8");
          showToast("Downloaded SHA-256 verifiable clawback.html");
          return;
        }
      }
    } catch {
      // Fallback for offline file:// origin
    }
    const html = "<!DOCTYPE html>\n" + document.documentElement.outerHTML;
    A.downloadBlob("clawback.html", html, "text/html;charset=utf-8");
    showToast("Saved standalone clawback.html");
  });

  const SUPPORT_LN_ADDR = "npub1t5nvfnlmegsqkqegcpnyek4qf4fc2f2gx2t4lm88h2kq22plpmxqdhgpa9@npub.cash";

  function openSupportModal() {
    $("support-modal").classList.add("open");
    try {
      BitcoinQR.renderQRToCanvas($("support-qr-canvas"), `lightning:${SUPPORT_LN_ADDR}`, {
        bg: "#d9e0ec",
        fg: "#151920",
        quietZone: 3,
      });
    } catch {
      BitcoinQR.renderQRToCanvas($("support-qr-canvas"), SUPPORT_LN_ADDR, {
        bg: "#d9e0ec",
        fg: "#151920",
        quietZone: 3,
      });
    }
  }

  function closeSupportModal() {
    $("support-modal").classList.remove("open");
  }

  $("btn-support-open").addEventListener("click", openSupportModal);
  $("btn-footer-support").addEventListener("click", openSupportModal);
  $("support-modal-close").addEventListener("click", closeSupportModal);
  $("support-modal").addEventListener("click", (e) => {
    if (e.target === $("support-modal")) closeSupportModal();
  });
  $("support-copy-addr").addEventListener("click", () => copyText(SUPPORT_LN_ADDR, "Copied Lightning address"));

  // Escape key closes open modals cleanly
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if ($("camera-modal").classList.contains("open")) closeCameraModal();
    if ($("qr-modal").classList.contains("open")) closeQRModal();
    if ($("support-modal").classList.contains("open")) closeSupportModal();
    if ($("alert-setup-modal").classList.contains("open")) closeAlertModal();
  });

  function updateMainnetOnlineWarn() {
    const warn = $("mainnet-online-warn");
    if (!warn) return;
    const isMainnet = $("cfg-network").value === "mainnet";
    const isOnlineSession = location.protocol !== "file:" && navigator.onLine;
    warn.classList.toggle("hidden", !(isMainnet && isOnlineSession));
  }
  window.addEventListener("online", updateMainnetOnlineWarn);
  window.addEventListener("offline", updateMainnetOnlineWarn);
  $("btn-warn-download-html").addEventListener("click", () => $("btn-download-self").click());

  // ---------------------------------------------------------------------------
  // Navigation Tabs
  // ---------------------------------------------------------------------------
  function switchTab(tabId) {
    document.querySelectorAll(".nav-tab").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tabId);
    });
    document.querySelectorAll(".tab-panel").forEach((p) => {
      p.classList.toggle("active", p.id === `tab-${tabId}`);
    });
    if (tabId === "watch") renderWatchedVaults();
  }

  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  // ---------------------------------------------------------------------------
  // Universal Camera Modal & Animated QR Modal
  // ---------------------------------------------------------------------------
  function openCameraModal(title, onScanned) {
    const modal = $("camera-modal");
    const video = $("camera-video");
    const canvas = $("camera-canvas");
    const status = $("camera-status");
    const progWrap = $("camera-progress-wrap");
    const progFill = $("camera-progress-fill");

    $("camera-modal-title").textContent = title || "Scan QR Code";
    status.textContent = "Starting camera…";
    progWrap.classList.add("hidden");
    progFill.style.width = "0%";
    modal.classList.add("open");

    A.startCameraScan(video, canvas, {
      onProgress: (got, total, kind) => {
        progWrap.classList.remove("hidden");
        progFill.style.width = `${Math.round((got / total) * 100)}%`;
        status.textContent = `Receiving ${kind}: ${got} / ${total} frames…`;
      },
      onResult: (text, meta) => {
        closeCameraModal();
        onScanned(text, meta);
      },
    }).then(() => {
      status.textContent = "Align QR code inside the crimson frame (supports single QR & BBQr).";
    }).catch((err) => {
      status.textContent = `Camera error: ${err.message}. You can paste or drop a file instead.`;
    });
  }

  function closeCameraModal() {
    A.stopCameraScan();
    $("camera-modal").classList.remove("open");
  }

  $("camera-modal-close").addEventListener("click", closeCameraModal);
  $("camera-modal").addEventListener("click", (e) => {
    if (e.target === $("camera-modal")) closeCameraModal();
  });

  let qrModalPayload = null;
  let qrModalOpts = {};
  let qrModalCopyStr = "";

  function openQRModal(title, subtitle, payload, options = {}) {
    try {
      qrModalPayload = payload;
      qrModalOpts = { fps: 4, ...options };
      qrModalCopyStr = typeof payload === "string" ? payload : C.bytesToBase64(payload);
      $("qr-modal-title").textContent = title;
      $("qr-modal-sub").textContent = subtitle || "";
      renderCurrentQRModal();
      $("qr-modal").classList.add("open");
    } catch (err) {
      closeQRModal();
      showToast("QR encode error: " + (err.message || String(err)));
    }
  }

  let qrModalPaused = false;

  function renderCurrentQRModal() {
    const canvas = $("qr-modal-canvas");
    const counter = $("qr-frame-counter");
    const pauseBtn = $("qr-modal-pause");
    qrModalPaused = false;
    pauseBtn.textContent = "Pause";
    const info = A.renderQRPayload(canvas, qrModalPayload, {
      ...qrModalOpts,
      onFrame: (cur, total) => {
        counter.textContent = total > 1 ? `Animated BBQr · Frame ${cur} / ${total}` : "Static QR · Frame 1 / 1";
      },
    });
    pauseBtn.classList.toggle("hidden", info.frameCount <= 1);
  }

  function closeQRModal() {
    A.stopQRAnimation();
    qrModalPaused = false;
    $("qr-modal").classList.remove("open");
  }

  $("qr-modal-close").addEventListener("click", closeQRModal);
  $("qr-modal").addEventListener("click", (e) => {
    if (e.target === $("qr-modal")) closeQRModal();
  });
  $("qr-modal-copy").addEventListener("click", () => copyText(qrModalCopyStr, "Copied QR payload"));
  $("qr-modal-pause").addEventListener("click", () => {
    qrModalPaused = A.setQRPaused(!qrModalPaused);
    $("qr-modal-pause").textContent = qrModalPaused ? "Resume" : "Pause";
  });
  $("qr-fps-chips").querySelectorAll(".chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      $("qr-fps-chips").querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
      chip.classList.add("active");
      qrModalOpts.fps = Number(chip.dataset.fps);
      if ($("qr-modal").classList.contains("open")) renderCurrentQRModal();
    });
  });

  // ===========================================================================
  // TAB 1: LIVE ATTACK & CLAWBACK SIMULATOR (REAL SECP256K1 + P2WSH CSV)
  // ===========================================================================
  const sim = {
    delayBlocks: 1008,
    tier: "fast",
    stage: "idle", // idle | sealed | quarantine | clawed | spent
    isAttack: false,
    blocksElapsed: 0,
    coldcardPriv: null,
    coldcardPubHex: "",
    seedsignerAddr: "",
    pkg: null,
    unvaultFinal: null,
    finalSpend: null,
    clawbackUsed: null,
    logs: [],
  };

  function simLog(line) {
    const ts = new Date().toTimeString().slice(0, 8);
    sim.logs.push(`[${ts}] ${line}`);
    $("sim-log-wrap").classList.remove("hidden");
    $("sim-log").textContent = sim.logs.join("\n");
  }

  function renderSimUI() {
    const nVault = $("sim-node-vault");
    const nQuar = $("sim-node-quarantine");
    const nOut = $("sim-node-outcome");
    nVault.className = "flow-node";
    nQuar.className = "flow-node";
    nOut.className = "flow-node";

    const show = (id, on) => $(id).classList.toggle("hidden", !on);

    show("sim-btn-seal", sim.stage === "idle");
    show("sim-btn-unvault-legit", sim.stage === "sealed");
    show("sim-btn-unvault-hack", sim.stage === "sealed");
    show("sim-btn-mine-100", sim.stage === "quarantine" && sim.blocksElapsed < sim.delayBlocks);
    show("sim-btn-mine-all", sim.stage === "quarantine" && sim.blocksElapsed < sim.delayBlocks);
    show("sim-btn-normal-spend", sim.stage === "quarantine" && sim.blocksElapsed >= sim.delayBlocks);
    show("sim-timer-box", sim.stage === "quarantine");
    show("sim-clawback-panel", sim.stage === "quarantine");

    if (sim.stage === "idle") {
      $("sim-vault-meta").textContent = "Coldcard + Ephemeral Key (deleted after setup)";
      $("sim-quarantine-meta").textContent = `Mandatory ${sim.delayBlocks.toLocaleString()}-block (${fmtBlocksEta(sim.delayBlocks)}) freeze`;
      $("sim-outcome-title").textContent = "Destination";
      $("sim-outcome-meta").textContent = "Normal Spend (after delay) OR Instant Clawback → SeedSigner";
    } else if (sim.stage === "sealed") {
      const slot = sim.pkg.slots[0];
      nVault.classList.add("node-active-safe");
      $("sim-vault-meta").textContent = `${fmtBtc(slot.vaultAmountSats)} locked at ${slot.vaultAddress.slice(0, 18)}… · Temp key zeroed`;
      $("sim-quarantine-meta").textContent = `Armed: ${slot.csvBlocks.toLocaleString()}-block CSV quarantine`;
      $("sim-outcome-title").textContent = "Bunker Armed";
      $("sim-outcome-meta").textContent = `SeedSigner bunker: ${sim.seedsignerAddr.slice(0, 20)}…`;
    } else if (sim.stage === "quarantine") {
      const slot = sim.pkg.slots[0];
      nQuar.classList.add(sim.isAttack ? "node-active-crab" : "node-active-quarantine");
      const left = Math.max(0, sim.delayBlocks - sim.blocksElapsed);
      const pct = Math.min(100, Math.round((sim.blocksElapsed / sim.delayBlocks) * 100));
      $("sim-progress").style.width = `${pct}%`;
      $("sim-progress").className = "progress-fill" + (sim.isAttack ? " fill-crab" : "");
      $("sim-blocks-readout").textContent = `${sim.blocksElapsed.toLocaleString()} / ${sim.delayBlocks.toLocaleString()} blocks`;
      $("sim-alert-pill").textContent = sim.isAttack
        ? "ALERT · UNAUTHORIZED UNVAULT DETECTED"
        : "QUARANTINE ACTIVE · NORMAL UNVAULT";
      $("sim-alert-pill").className = "pill " + (sim.isAttack ? "pill-crab" : "pill-quarantine");
      $("sim-quarantine-meta").textContent =
        left > 0
          ? `FROZEN: ${left.toLocaleString()} blocks (${fmtBlocksEta(left)}) until Coldcard can spend`
          : "Delay elapsed — Coldcard can spend unless clawed back now!";
      $("sim-timer-detail").textContent =
        left > 0
          ? sim.isAttack
            ? `Even with your stolen Coldcard + PIN, Bitcoin consensus rejects the thief's spend for ${left.toLocaleString()} more blocks. Trigger Clawback below to sweep straight to SeedSigner.`
            : `Waiting for ${left.toLocaleString()} more blocks before your Coldcard can complete the spend.`
          : "Quarantine timer reached 0. You can finalize the normal spend OR still race with Urgent Clawback.";
    } else if (sim.stage === "clawed") {
      nOut.classList.add("node-active-safe");
      $("sim-outcome-title").textContent = "CLAWED BACK TO BUNKER";
      $("sim-outcome-meta").textContent = `${fmtBtc(sim.clawbackUsed.outputSats)} swept to ${sim.seedsignerAddr.slice(0, 20)}… (${sim.clawbackUsed.label} · ${sim.clawbackUsed.actualRate} sat/vB)`;
    } else if (sim.stage === "spent") {
      nOut.classList.add(sim.isAttack ? "node-active-crab" : "node-active-safe");
      $("sim-outcome-title").textContent = sim.isAttack ? "THIEF SPENT AFTER DELAY" : "NORMAL SPEND COMPLETE";
      $("sim-outcome-meta").textContent = `${fmtBtc(sim.finalSpend.outputSats)} spent via OP_IF after ${sim.delayBlocks} CSV blocks.`;
    }
  }

  $("sim-delay-chips").querySelectorAll(".chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      if (sim.stage !== "idle") return showToast("Reset sandbox to change delay");
      $("sim-delay-chips").querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
      chip.classList.add("active");
      sim.delayBlocks = Number(chip.dataset.blocks);
      renderSimUI();
    });
  });

  $("sim-tier-chips").querySelectorAll(".chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      $("sim-tier-chips").querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
      chip.classList.add("active");
      sim.tier = chip.dataset.tier;
    });
  });

  $("sim-btn-seal").addEventListener("click", () => {
    try {
      const btc = Math.max(0.01, Math.min(21, Number($("sim-btc").value) || 1));
      const sats = Math.round(btc * 1e8);
      sim.logs = [];
      sim.blocksElapsed = 0;
      sim.isAttack = false;
      sim.unvaultFinal = null;
      sim.finalSpend = null;
      sim.clawbackUsed = null;

      // Disposable simulated Coldcard & SeedSigner keys (Signet format)
      sim.coldcardPriv = C.generatePrivateKey();
      const ccPub = C.privToPub(sim.coldcardPriv);
      sim.coldcardPubHex = C.bytesToHex(ccPub);
      const ccFundingAddr = C.p2wpkhAddressFromPubKey(ccPub, "signet");

      const ssPriv = C.generatePrivateKey();
      sim.seedsignerAddr = C.p2wpkhAddressFromPubKey(C.privToPub(ssPriv), "signet");
      C.wipeBytes(ssPriv);

      const fakePrevTxid = C.bytesToHex(C.sha256(C.getRandomBytes(32)));
      sim.pkg = V.createVaultPackage({
        network: "signet",
        label: "Sandbox Vault",
        utxos: [{ txid: fakePrevTxid, vout: 0, amount: sats, address: ccFundingAddr }],
        userSpendPubHex: sim.coldcardPubHex,
        clawbackAddress: sim.seedsignerAddr,
        csvBlocks: sim.delayBlocks,
        fundingFeeRate: 5,
        unvaultFeeRate: 15,
      });

      const slot = sim.pkg.slots[0];
      sim.stage = "sealed";
      simLog(`Generated disposable Coldcard key & SeedSigner bunker (${sim.seedsignerAddr.slice(0, 22)}…)`);
      simLog(`Built 2-of-2 P2WSH Vault: ${slot.vaultAddress}`);
      const tierCount = Object.keys(slot.clawbacks || {}).length;
      const tierRates = Object.values(slot.clawbacks || {}).map((t) => t.targetRate).join("/");
      simLog(`Pre-signed Unvault Partial PSBT (${slot.unvaultTxid.slice(0, 16)}…) & ${tierCount} Clawback TXs (${tierRates} sat/vB)`);
      simLog(`DESTROYED ephemeral vault key in RAM -> zeroed=${sim.pkg.keyDestruction.allKeysZeroed} (sha256=${sim.pkg.keyDestruction.receipts[0].wipedBufferHash.slice(0, 14)}…)`);
      simLog(`Self-audit PASSED (${sim.pkg.audit.checks.length} cryptographic checks verified). Vault funded & sealed!`);
      renderSimRawInspector();
      renderSimUI();
    } catch (err) {
      showToast("Simulator error: " + err.message);
    }
  });

  function triggerSimUnvault(isAttack) {
    const slot = sim.pkg.slots[0];
    sim.isAttack = isAttack;
    sim.blocksElapsed = 0;
    sim.unvaultFinal = V.finalizeUnvaultWithUserPrivKey(slot, sim.coldcardPriv);
    sim.stage = "quarantine";
    if (isAttack) {
      simLog(`ALERT! Attacker stole Coldcard and broadcast Unvault TX ${sim.unvaultFinal.txid.slice(0, 16)}… (${sim.unvaultFinal.vsize} vB)`);
      simLog(`Bitcoin consensus enforced OP_CHECKSEQUENCEVERIFY: thief CANNOT spend for ${sim.delayBlocks} blocks!`);
    } else {
      simLog(`You signed & broadcast Unvault TX ${sim.unvaultFinal.txid.slice(0, 16)}… (${sim.unvaultFinal.vsize} vB)`);
      simLog(`Quarantine clock started: 0 / ${sim.delayBlocks} blocks confirmed.`);
    }
    renderSimRawInspector();
    renderSimUI();
  }

  $("sim-btn-unvault-legit").addEventListener("click", () => triggerSimUnvault(false));
  $("sim-btn-unvault-hack").addEventListener("click", () => triggerSimUnvault(true));

  $("sim-btn-mine-100").addEventListener("click", () => {
    sim.blocksElapsed = Math.min(sim.delayBlocks, sim.blocksElapsed + 100);
    simLog(`Mined +100 blocks -> ${sim.blocksElapsed} / ${sim.delayBlocks} blocks elapsed.`);
    renderSimUI();
  });

  $("sim-btn-mine-all").addEventListener("click", () => {
    sim.blocksElapsed = sim.delayBlocks;
    simLog(`Fast-forwarded to block ${sim.delayBlocks} / ${sim.delayBlocks}. CSV timelock is now satisfied.`);
    renderSimUI();
  });

  $("sim-btn-clawback").addEventListener("click", () => {
    const slot = sim.pkg.slots[0];
    const cb = slot.clawbacks[sim.tier] || slot.clawbacks.standard;
    sim.clawbackUsed = cb;
    sim.stage = "clawed";
    simLog(`CLAWBACK TRIGGERED (${cb.label} · ${cb.actualRate} sat/vB · ${cb.vsize} vB)!`);
    simLog(`Broadcast TX ${cb.txid.slice(0, 16)}… spending Quarantine via OP_ELSE (0-block delay).`);
    simLog(`CONFIRMED: ${fmtBtc(cb.outputSats)} swept safely to SeedSigner bunker ${sim.seedsignerAddr}. Attacker got 0 sats!`);
    renderSimRawInspector();
    renderSimUI();
    showToast("Clawback confirmed — funds safe in SeedSigner bunker!");
  });

  $("sim-btn-normal-spend").addEventListener("click", () => {
    const slot = sim.pkg.slots[0];
    const destPriv = C.generatePrivateKey();
    const destAddr = C.p2wpkhAddressFromPubKey(C.privToPub(destPriv), "signet");
    C.wipeBytes(destPriv);
    sim.finalSpend = V.finalizeNormalSpendWithUserPrivKey(slot, sim.coldcardPriv, destAddr, "signet", 10);
    sim.stage = "spent";
    simLog(`Post-quarantine spend signed by Coldcard via OP_IF (nVersion=2, nSequence=${slot.csvBlocks}).`);
    simLog(`TX ${sim.finalSpend.txid.slice(0, 16)}… sent ${fmtBtc(sim.finalSpend.outputSats)} to ${destAddr.slice(0, 22)}…`);
    renderSimRawInspector();
    renderSimUI();
  });

  function renderSimRawInspector() {
    if (!sim.pkg) return;
    const slot = sim.pkg.slots[0];
    const cb = sim.clawbackUsed || slot.clawbacks[sim.tier] || slot.clawbacks.standard;
    $("sim-raw-box").innerHTML = `
      <div class="code-box"><strong>Vault 2-of-2 WitnessScript ASM:</strong>
${escapeHtml(slot.asm.vault2of2)}

<strong>Quarantine CSV WitnessScript ASM:</strong>
${escapeHtml(slot.asm.quarantine)}

<strong>Unvault TXID:</strong> ${slot.unvaultTxid}
<strong>Clawback TXID (${cb.label}):</strong> ${cb.txid}
<strong>Clawback Raw Hex (${cb.vsize} vB):</strong>
${cb.rawHex}</div>
    `;
  }

  $("sim-toggle-raw").addEventListener("click", () => {
    $("sim-raw-box").classList.toggle("hidden");
  });

  $("sim-reset").addEventListener("click", () => {
    if (sim.coldcardPriv) C.wipeBytes(sim.coldcardPriv);
    sim.coldcardPriv = null;
    sim.coldcardPubHex = "";
    sim.seedsignerAddr = "";
    sim.stage = "idle";
    sim.isAttack = false;
    sim.blocksElapsed = 0;
    sim.pkg = null;
    sim.unvaultFinal = null;
    sim.finalSpend = null;
    sim.clawbackUsed = null;
    sim.logs = [];
    $("sim-log").textContent = "";
    $("sim-raw-box").innerHTML = "";
    $("sim-progress").style.width = "0%";
    $("sim-log-wrap").classList.add("hidden");
    $("sim-raw-box").classList.add("hidden");
    renderSimUI();
  });

  renderSimUI();

  // ===========================================================================
  // TAB 2: CREATE REAL VAULT (WHOLE WALLET / PSBT / UTXOS / MULTI-SLOT)
  // ===========================================================================
  let builderUtxos = [{ txid: "", vout: 0, amount: "", address: "", scriptPubKeyHex: "" }];
  let builderSlotMode = "single";
  let builderTierDelayMode = "same";
  let lastBuiltPkg = null;
  let detectedSpendOrigin = null;
  let detectedSpendPubHex = "";

  function resolveBuilderSlotDelays(slotCount, fallbackCsv) {
    if (slotCount <= 1 || builderTierDelayMode === "same") return null;
    if (builderTierDelayMode === "preset") {
      if (slotCount === 2) return [1008, 12960]; // 7d / 90d
      if (slotCount === 3) return [432, 2016, 12960]; // 3d / 14d / 90d
      const base = [432, 2016, 4320, 12960, 25920];
      return Array.from({ length: slotCount }, (_, i) => base[Math.min(i, base.length - 1)]);
    }
    const raw = $("cfg-slot-delays")
      .value.split(",")
      .map((s) => Math.round(Number(s.trim())))
      .filter((n) => Number.isFinite(n) && n >= 1 && n <= 65535);
    if (raw.length !== slotCount) {
      throw new Error(`Enter exactly ${slotCount} comma-separated block delays (1–65535), e.g. 432, 2016, 12960`);
    }
    return raw;
  }

  function updateSlotPreview() {
    const el = $("slot-preview-line");
    if (!el) return;
    const totalIn = builderUtxos.reduce((a, u) => a + Math.max(0, Math.round(Number(u.amount) || 0)), 0);
    if (totalIn <= 0) {
      el.textContent = "";
      return;
    }
    const feeRate = Math.max(1, Number($("cfg-funding-fee").value) || 5);
    const count =
      builderSlotMode === "split2"
        ? 2
        : builderSlotMode === "split3"
          ? 3
          : builderSlotMode === "custom"
            ? Math.max(
                1,
                $("cfg-custom-slots")
                  .value.split(",")
                  .map((s) => Number(s.trim()))
                  .filter((n) => Number.isFinite(n) && n > 0).length
              )
            : 1;
    const estFee = Math.max(200, Math.ceil((11 + builderUtxos.length * 68 + count * 43) * feeRate));
    const avail = totalIn - estFee;
    if (avail < 50000) {
      el.textContent = `Balance after ~${fmtSats(estFee)} sat fee: ${fmtSats(Math.max(0, avail))} sats (minimum 50,000 sats required)`;
      return;
    }
    const baseCsv = Number($("cfg-csv").value);
    if (!Number.isInteger(baseCsv) || baseCsv < 1 || baseCsv > 65535) {
      el.textContent = "Quarantine delay must be a whole number of blocks (1–65,535)";
      return;
    }
    let delays = null;
    try {
      delays = resolveBuilderSlotDelays(count, baseCsv);
    } catch (err) {
      el.textContent = err.message;
      return;
    }
    const dTag = (idx) => {
      const blk = delays ? delays[idx] : baseCsv;
      return fmtBlocksEta(blk).replace(/^~/, "");
    };

    if (builderSlotMode === "single") {
      el.textContent = `Preview: 1 Slot (${fmtSats(avail)} sats · ${dTag(0)}) · Est. funding fee ~${fmtSats(estFee)} sats`;
    } else if (builderSlotMode === "split2") {
      const s1 = Math.floor(avail * 0.25);
      el.textContent = `Preview: #1 ${fmtSats(s1)} (${dTag(0)}) · #2 ${fmtSats(avail - s1)} (${dTag(1)}) sats · Fee ~${fmtSats(estFee)} sats`;
    } else if (builderSlotMode === "split3") {
      const s1 = Math.floor(avail * 0.15);
      const s2 = Math.floor(avail * 0.35);
      el.textContent = `Preview: #1 ${fmtSats(s1)} (${dTag(0)}) · #2 ${fmtSats(s2)} (${dTag(1)}) · #3 ${fmtSats(avail - s1 - s2)} (${dTag(2)}) · Fee ~${fmtSats(estFee)} sats`;
    } else {
      const amts = $("cfg-custom-slots")
        .value.split(",")
        .map((s) => Math.round(Number(s.trim())))
        .filter((n) => Number.isFinite(n) && n > 0);
      const sum = amts.reduce((a, b) => a + b, 0);
      const rem = avail - sum;
      el.textContent = amts.length
        ? `Preview: ${amts.length} slot(s) totaling ${fmtSats(sum)} sats · Est. change ${fmtSats(Math.max(0, rem))} sats`
        : "Enter comma-separated satoshis (minimum 40,000 sats per slot)";
    }
  }

  function renderUtxoRows() {
    const list = $("utxo-list");
    list.innerHTML = "";
    let total = 0;

    builderUtxos.forEach((u, idx) => {
      total += Math.max(0, Math.round(Number(u.amount) || 0));
      const row = document.createElement("div");
      row.className = "utxo-row";
      row.innerHTML = `
        <input type="text" class="mono" data-k="txid" data-i="${idx}" value="${escapeHtml(u.txid)}" placeholder="Funding TXID (64 hex chars)" />
        <input type="number" class="mono" data-k="vout" data-i="${idx}" value="${u.vout}" min="0" placeholder="vout" title="Output index (vout)" />
        <input type="number" class="mono" data-k="amount" data-i="${idx}" value="${escapeHtml(u.amount)}" min="547" placeholder="Amount (sats)" />
        <button class="btn btn-sm" data-rm="${idx}" ${builderUtxos.length === 1 ? "disabled" : ""} title="Remove UTXO">×</button>
      `;
      list.appendChild(row);
    });

    $("utxo-count").textContent = String(builderUtxos.length);
    $("utxo-total-sats").textContent = fmtSats(total);
    updateSlotPreview();

    list.querySelectorAll("input").forEach((inp) => {
      inp.addEventListener("input", () => {
        const i = Number(inp.dataset.i);
        const k = inp.dataset.k;
        builderUtxos[i][k] = k === "vout" ? Math.max(0, Number(inp.value) || 0) : inp.value.trim();
        // Clear stale PSBT/xpub metadata if user edits outpoint manually
        if (k === "txid" || k === "vout") {
          builderUtxos[i].address = "";
          builderUtxos[i].scriptPubKeyHex = "";
          builderUtxos[i].bip32Derivations = [];
          builderUtxos[i].nonWitnessUtxoHex = null;
          builderUtxos[i].witnessScriptHex = null;
        }
        let sum = 0;
        builderUtxos.forEach((x) => (sum += Math.max(0, Math.round(Number(x.amount) || 0))));
        $("utxo-total-sats").textContent = fmtSats(sum);
        updateSlotPreview();
      });
    });

    list.querySelectorAll("button[data-rm]").forEach((btn) => {
      btn.addEventListener("click", () => {
        builderUtxos.splice(Number(btn.dataset.rm), 1);
        renderUtxoRows();
      });
    });
  }

  $("btn-add-utxo").addEventListener("click", () => {
    builderUtxos.push({ txid: "", vout: 0, amount: "", address: "", scriptPubKeyHex: "" });
    renderUtxoRows();
  });

  $("cfg-delay-chips").querySelectorAll(".chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      $("cfg-delay-chips").querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
      chip.classList.add("active");
      $("cfg-csv").value = chip.dataset.blocks;
      updateSlotPreview();
    });
  });

  $("cfg-csv").addEventListener("input", () => {
    const val = Number($("cfg-csv").value);
    $("cfg-delay-chips").querySelectorAll(".chip").forEach((c) => {
      c.classList.toggle("active", Number(c.dataset.blocks) === val);
    });
    updateSlotPreview();
  });

  $("slot-mode-chips").querySelectorAll(".chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      $("slot-mode-chips").querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
      chip.classList.add("active");
      builderSlotMode = chip.dataset.mode;
      $("cfg-custom-slots").classList.toggle("hidden", builderSlotMode !== "custom");
      $("tiered-delay-wrap").classList.toggle("hidden", builderSlotMode === "single");
      updateSlotPreview();
    });
  });

  $("tiered-delay-chips").querySelectorAll(".chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      $("tiered-delay-chips").querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
      chip.classList.add("active");
      builderTierDelayMode = chip.dataset.tierMode;
      $("cfg-slot-delays").classList.toggle("hidden", builderTierDelayMode !== "custom");
      updateSlotPreview();
    });
  });

  $("cfg-slot-delays").addEventListener("input", updateSlotPreview);
  $("cfg-custom-slots").addEventListener("input", updateSlotPreview);
  $("cfg-funding-fee").addEventListener("input", updateSlotPreview);

  function resolveSpendPubInput(raw) {
    const val = (raw || "").trim();
    if (!val) return null;
    if (/^(02|03)[0-9a-fA-F]{64}$/.test(val)) {
      const b = C.hexToBytes(val);
      if (C.isValidCompressedPubKey(b)) {
        const matchOrigin = detectedSpendOrigin && val.toLowerCase() === detectedSpendPubHex ? detectedSpendOrigin : null;
        return {
          pubHex: val.toLowerCase(),
          origin: matchOrigin,
          source: matchOrigin
            ? `Direct pubkey + BIP-32 origin [${matchOrigin.masterFingerprint}]`
            : "Direct 33-byte pubkey",
        };
      }
    }
    // Try extended public key (xpub / zpub / tpub / vpub, with optional [fingerprint/84h/0h/0h] origin)
    const node = C.parseExtendedPubKey(val);
    const derived = C.derivePubKeyPath(node, [0, 0]);
    const hasOrigin = Boolean(node.originFingerprint && node.originPath);
    const basePath = hasOrigin ? C.parseDerivationPath(node.originPath) : [];
    const fp = hasOrigin ? node.originFingerprint : node.fingerprint;
    return {
      pubHex: C.bytesToHex(derived.pubKey),
      origin: hasOrigin ? { masterFingerprint: fp, path: basePath.concat([0, 0]) } : null,
      source: `Derived m/0/0 from ${node.meta.prefix} [${fp}]`,
    };
  }

  function validateBuilderKeyInputs() {
    const net = $("cfg-network").value;
    const spBadge = $("spend-pub-badge");
    const rawSp = $("cfg-spend-pub").value.trim();
    if (!rawSp) {
      spBadge.textContent = "";
    } else {
      try {
        const res = resolveSpendPubInput(rawSp);
        spBadge.textContent = `✓ ${res.source}`;
        spBadge.style.color = "var(--safe)";
      } catch (e) {
        spBadge.textContent = `✗ ${e.message}`;
        spBadge.style.color = "var(--crab)";
      }
    }

    const cbBadge = $("clawback-addr-badge");
    const rawCb = $("cfg-clawback-addr").value.trim();
    if (!rawCb) {
      cbBadge.textContent = "";
    } else {
      try {
        C.addressToScriptPubKey(rawCb, net);
        cbBadge.textContent = `✓ Valid ${C.getNetwork(net).label} address`;
        cbBadge.style.color = "var(--safe)";
      } catch (e) {
        cbBadge.textContent = `✗ ${e.message}`;
        cbBadge.style.color = "var(--crab)";
      }
    }

    const chInp = $("cfg-change-addr");
    const rawCh = chInp.value.trim();
    if (rawCh) {
      try {
        C.addressToScriptPubKey(rawCh, net);
        chInp.style.borderColor = "";
      } catch {
        chInp.style.borderColor = "var(--crab)";
      }
    } else {
      chInp.style.borderColor = "";
    }
  }

  $("cfg-spend-pub").addEventListener("input", () => {
    if ($("cfg-spend-pub").value.trim().toLowerCase() !== detectedSpendPubHex) {
      detectedSpendOrigin = null;
      detectedSpendPubHex = "";
    }
    validateBuilderKeyInputs();
  });
  $("cfg-clawback-addr").addEventListener("input", validateBuilderKeyInputs);
  $("cfg-change-addr").addEventListener("input", validateBuilderKeyInputs);
  $("cfg-network").addEventListener("change", () => {
    validateBuilderKeyInputs();
    updateMainnetOnlineWarn();
  });
  updateMainnetOnlineWarn();

  // Import PSBT into Funding UTXOs (preserves full BIP-32 derivations & enforces Native SegWit)
  function loadFundingPsbtString(psbtStr) {
    try {
      const dec = V.parsePsbtString(psbtStr);
      const extracted = dec.unsignedTx.inputs.map((inp, idx) => {
        const meta = dec.inputs[idx] || {};
        if (!meta.witnessUtxo) {
          throw new Error(`PSBT input #${idx + 1} is missing witnessUtxo`);
        }
        if (!C.isNativeSegwitScriptPubKey(meta.witnessUtxo.scriptPubKey)) {
          throw new Error(
            `PSBT input #${idx + 1} is not Native SegWit (bc1q/bc1p/tb1q/tb1p). Legacy inputs cannot safely fund pre-signed vaults.`
          );
        }
        return {
          txid: inp.txid,
          vout: inp.vout,
          amount: meta.witnessUtxo.amount,
          address: "",
          scriptPubKeyHex: C.bytesToHex(meta.witnessUtxo.scriptPubKey),
          bip32Derivations: meta.bip32Derivations || [],
          nonWitnessUtxoHex: meta.nonWitnessUtxo ? C.bytesToHex(meta.nonWitnessUtxo) : null,
          witnessScriptHex: meta.witnessScript ? C.bytesToHex(meta.witnessScript) : null,
        };
      });
      if (!extracted.length) throw new Error("PSBT contained no inputs");
      builderUtxos = extracted;
      renderUtxoRows();
      const derivCount = extracted.filter((u) => u.bip32Derivations.length > 0).length;
      showToast(`Imported ${extracted.length} Native SegWit UTXO(s) (${derivCount} with BIP-32 origin)`);
    } catch (err) {
      showToast("PSBT parse error: " + err.message);
    }
  }

  $("psbt-file-input").addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const res = await A.readUploadedFile(file);
      loadFundingPsbtString(res.kind === "psbt" ? res.base64 : res.text);
    } catch (err) {
      showToast(err.message);
    }
    e.target.value = "";
  });

  $("btn-scan-funding-qr").addEventListener("click", () => {
    openCameraModal("Scan Funding PSBT / TXID QR", (text) => {
      if (text.startsWith("cHNidP") || text.toLowerCase().startsWith("70736274ff")) {
        loadFundingPsbtString(text);
      } else if (/^[0-9a-fA-F]{64}$/.test(text)) {
        builderUtxos[0].txid = text.toLowerCase();
        builderUtxos[0].address = "";
        builderUtxos[0].scriptPubKeyHex = "";
        builderUtxos[0].bip32Derivations = [];
        builderUtxos[0].nonWitnessUtxoHex = null;
        builderUtxos[0].witnessScriptHex = null;
        renderUtxoRows();
        showToast("Scanned TXID into UTXO #1");
      } else {
        $("xpub-or-addr-input").value = text;
        showToast("Scanned into Watch-Only field — click Scan UTXOs");
      }
    });
  });

  $("btn-scan-xpub-qr").addEventListener("click", () => {
    openCameraModal("Scan Watch-Only xpub / zpub / Address", (text) => {
      $("xpub-or-addr-input").value = text.replace(/^bitcoin:/i, "").split("?")[0];
      showToast("Scanned watch-only input");
    });
  });

  $("btn-scan-spend-qr").addEventListener("click", () => {
    openCameraModal("Scan Primary Wallet PubKey or xpub", (text) => {
      detectedSpendOrigin = null;
      detectedSpendPubHex = "";
      $("cfg-spend-pub").value = text.trim();
      validateBuilderKeyInputs();
      showToast("Scanned primary spend key");
    });
  });

  $("btn-scan-clawback-qr").addEventListener("click", () => {
    openCameraModal("Scan Clawback Bunker Address (e.g. SeedSigner)", (text) => {
      $("cfg-clawback-addr").value = text.replace(/^bitcoin:/i, "").split("?")[0].trim();
      validateBuilderKeyInputs();
      showToast("Scanned clawback bunker address");
    });
  });

  $("btn-scan-change-qr").addEventListener("click", () => {
    openCameraModal("Scan Optional Change Address", (text) => {
      $("cfg-change-addr").value = text.replace(/^bitcoin:/i, "").split("?")[0].trim();
      showToast("Scanned change address");
    });
  });

  // Whole-Wallet xpub / Single Address UTXO Scanner
  $("btn-fetch-utxos").addEventListener("click", async () => {
    const raw = $("xpub-or-addr-input").value.trim().replace(/^bitcoin:/i, "").split("?")[0];
    if (!raw) return showToast("Paste or scan an xpub/zpub or address first");
    const net = $("cfg-network").value;
    const customApi = W.loadCustomEsplora();
    const status = $("utxo-scan-status");
    const btn = $("btn-fetch-utxos");

    btn.disabled = true;
    status.textContent = "Connecting to Esplora API…";
    try {
      const looksXpub = /^(xpub|ypub|zpub|tpub|upub|vpub|\[[0-9a-fA-F]{8})/i.test(raw);
      if (looksXpub) {
        const res = await W.scanExtendedPubKeyUtxos(raw, net, customApi, (msg) => {
          status.textContent = msg;
        });
        if (!$("cfg-spend-pub").value.trim()) {
          detectedSpendOrigin = res.recommendedSpendOrigin || null;
          detectedSpendPubHex = (res.recommendedSpendPubHex || "").toLowerCase();
          $("cfg-spend-pub").value = res.recommendedSpendPubHex;
          validateBuilderKeyInputs();
        }
        if (!$("cfg-change-addr").value.trim()) {
          $("cfg-change-addr").value = res.recommendedChangeAddress;
        }
        if (res.utxos.length === 0) {
          status.textContent = "Scan complete: 0 unspent UTXOs found on this watch-only key (fresh spend key & change address auto-filled).";
        } else {
          builderUtxos = res.utxos;
          renderUtxoRows();
          const total = res.utxos.reduce((a, b) => a + b.amount, 0);
          status.textContent = `Found ${res.utxos.length} UTXO(s) totaling ${fmtSats(total)} sats. Spend pubkey & change address auto-filled.`;
          showToast(`Loaded ${res.utxos.length} wallet UTXO(s)`);
        }
      } else {
        const utxos = await W.fetchAddressUtxos(raw, net, customApi);
        if (utxos.length === 0) {
          status.textContent = "0 unspent UTXOs found for this address.";
        } else {
          builderUtxos = utxos;
          renderUtxoRows();
          status.textContent = `Loaded ${utxos.length} UTXO(s) from ${raw.slice(0, 18)}…`;
          showToast(`Loaded ${utxos.length} UTXO(s)`);
        }
      }
    } catch (err) {
      status.textContent = `Scan failed: ${err.message}`;
      showToast("UTXO scan failed");
    } finally {
      btn.disabled = false;
    }
  });

  // One-Click Signet Demo Inputs
  $("btn-fill-demo-utxo").addEventListener("click", () => {
    $("cfg-network").value = "signet";
    detectedSpendOrigin = null;
    detectedSpendPubHex = "";
    const p1 = C.generatePrivateKey();
    const pub1 = C.privToPub(p1);
    const addr1 = C.p2wpkhAddressFromPubKey(pub1, "signet");
    C.wipeBytes(p1);

    const p2 = C.generatePrivateKey();
    const bunkerAddr = C.p2wpkhAddressFromPubKey(C.privToPub(p2), "signet");
    C.wipeBytes(p2);

    builderUtxos = [
      { txid: C.bytesToHex(C.sha256(C.getRandomBytes(32))), vout: 0, amount: 1500000, address: addr1, scriptPubKeyHex: "" },
      { txid: C.bytesToHex(C.sha256(C.getRandomBytes(32))), vout: 1, amount: 2500000, address: addr1, scriptPubKeyHex: "" },
    ];
    renderUtxoRows();
    $("cfg-spend-pub").value = C.bytesToHex(pub1);
    $("cfg-clawback-addr").value = bunkerAddr;
    $("cfg-change-addr").value = addr1;
    validateBuilderKeyInputs();
    updateMainnetOnlineWarn();
    showToast("Filled 2 Signet demo UTXOs (4,000,000 sats total)");
  });

  // Build Real Vault Package
  $("btn-build-vault").addEventListener("click", () => {
    try {
      const network = $("cfg-network").value;
      const label = $("cfg-label").value.trim() || "Vault-01";
      const csvBlocks = Number($("cfg-csv").value);
      const fundingFeeRate = Math.max(1, Number($("cfg-funding-fee").value) || 5);
      const unvaultFeeRate = Math.max(1, Number($("cfg-unvault-fee").value) || 15);
      const clawbackAddress = $("cfg-clawback-addr").value.trim();
      const changeAddress = $("cfg-change-addr").value.trim() || null;
      const entropyStr = $("cfg-entropy").value.trim();

      const spendResolved = resolveSpendPubInput($("cfg-spend-pub").value);
      if (!spendResolved) throw new Error("Enter a valid primary wallet Spend Public Key (or xpub/zpub)");
      if (!clawbackAddress) throw new Error("Enter your emergency Clawback Bunker Address");

      // Compute multi-slot amounts if chosen
      const totalIn = builderUtxos.reduce((a, u) => a + Math.round(Number(u.amount) || 0), 0);
      let slotAmounts = null;
      if (builderSlotMode === "split2" || builderSlotMode === "split3") {
        const count = builderSlotMode === "split2" ? 2 : 3;
        const estFee = Math.max(200, Math.ceil((11 + builderUtxos.length * 68 + count * 43) * fundingFeeRate));
        const avail = totalIn - estFee;
        if (builderSlotMode === "split2") {
          const s1 = Math.floor(avail * 0.25);
          slotAmounts = [s1, avail - s1];
        } else {
          const s1 = Math.floor(avail * 0.15);
          const s2 = Math.floor(avail * 0.35);
          slotAmounts = [s1, s2, avail - s1 - s2];
        }
      } else if (builderSlotMode === "custom") {
        slotAmounts = $("cfg-custom-slots")
          .value.split(",")
          .map((s) => Math.round(Number(s.trim())))
          .filter((n) => Number.isFinite(n) && n > 0);
        if (!slotAmounts.length) throw new Error("Enter comma-separated sat amounts for custom slots");
      }

      const slotCount = slotAmounts ? slotAmounts.length : 1;
      const slotDelays = resolveBuilderSlotDelays(slotCount, csvBlocks);

      // Cross-network UTXO safety guard if user switched networks after scanning/loading
      for (let i = 0; i < builderUtxos.length; i++) {
        if (builderUtxos[i].address) {
          C.addressToScriptPubKey(builderUtxos[i].address, network);
        }
      }

      const pkg = V.createVaultPackage({
        network,
        label,
        utxos: builderUtxos,
        userSpendPubHex: spendResolved.pubHex,
        userSpendOrigin: spendResolved.origin || null,
        clawbackAddress,
        changeAddress,
        csvBlocks,
        slotDelays,
        fundingFeeRate,
        unvaultFeeRate,
        slotAmounts,
        extraEntropy: entropyStr ? C.utf8ToBytes(entropyStr) : null,
      });

      lastBuiltPkg = pkg;
      renderBuiltVault(pkg);
      showToast("Vault sealed, audited & ephemeral key wiped from RAM");
    } catch (err) {
      showToast("Error: " + err.message);
    }
  });

  function renderBuiltVault(pkg) {
    $("vault-output-area").classList.remove("hidden");
    $("out-backup-confirm").checked = false;
    $("out-funding-panel").classList.add("hidden");

    const uniqueDelays = [...new Set(pkg.slots.map((s) => s.csvBlocks))];
    const delaySummary =
      uniqueDelays.length === 1
        ? `${uniqueDelays[0].toLocaleString()} blk (${fmtBlocksEta(uniqueDelays[0])})`
        : pkg.slots.map((s) => `${fmtBlocksEta(s.csvBlocks).replace(/^~/, "")}`).join(" · ");

    $("out-summary-kv").innerHTML = `
      <div class="kv-item"><div class="kv-label">Total Vaulted</div><div class="kv-val mono">${fmtBtc(pkg.totalVaultedSats)}</div></div>
      <div class="kv-item"><div class="kv-label">Vault Slots</div><div class="kv-val">${pkg.slots.length} independent slot(s)</div></div>
      <div class="kv-item"><div class="kv-label">Quarantine Timer</div><div class="kv-val">${delaySummary}</div></div>
      <div class="kv-item"><div class="kv-label">Ephemeral Keys</div><div class="kv-val" style="color:var(--safe);">Zeroed in RAM ✓</div></div>
    `;

    $("out-funding-psbt-preview").textContent = pkg.fundingPsbtBase64;

    // Render per-slot cards
    const cont = $("out-slots-container");
    cont.innerHTML = "";
    pkg.slots.forEach((slot) => {
      const card = document.createElement("div");
      card.className = "card";
      const tiersHtml = Object.values(slot.clawbacks)
        .map(
          (cb) => `
          <div class="card-subtle" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;">
            <div>
              <strong>${escapeHtml(cb.label)} Clawback (${cb.actualRate} sat/vB)</strong>
              <div class="small muted mono">Outputs ${fmtSats(cb.outputSats)} sats · TXID ${cb.txid.slice(0, 14)}…</div>
            </div>
            <div class="btn-row">
              <button class="btn btn-sm" data-cb-qr="${slot.slotIndex}:${cb.tier}">QR</button>
              <button class="btn btn-sm" data-cb-copy="${slot.slotIndex}:${cb.tier}">Copy Hex</button>
            </div>
          </div>`
        )
        .join("");

      card.innerHTML = `
        <div class="card-header">
          <div>
            <h3 class="card-title">Slot #${slot.slotIndex + 1} · ${fmtBtc(slot.vaultAmountSats)}</h3>
            <div class="small muted mono">Vault (2-of-2): ${escapeHtml(slot.vaultAddress)}</div>
          </div>
          <span class="pill pill-safe">Verified</span>
        </div>
        <div class="grid-2" style="margin-bottom: 12px;">
          <div class="card-subtle">
            <div class="kv-label">Unvault Partial PSBT (Sign w/ Coldcard to start ${slot.csvBlocks}-blk timer)</div>
            <div class="small muted mono" style="margin:4px 0 10px;">Unvault TXID: ${escapeHtml(slot.unvaultTxid.slice(0, 20))}…</div>
            <div class="btn-row">
              <button class="btn btn-sm btn-primary" data-unvault-dl="${slot.slotIndex}">Download .psbt</button>
              <button class="btn btn-sm" data-unvault-qr="${slot.slotIndex}">BBQr QR</button>
              <button class="btn btn-sm" data-unvault-copy="${slot.slotIndex}">Copy Base64</button>
            </div>
          </div>
          <div class="card-subtle">
            <div class="kv-label">Quarantine P2WSH &amp; Miniscript Descriptors (Sparrow / Core)</div>
            <div class="small muted mono" style="margin-top:4px;word-break:break-all;">Quarantine: ${escapeHtml(slot.quarantineAddress)}</div>
            <div class="small muted mono" style="margin-top:4px;word-break:break-all;">Clawback → ${escapeHtml(pkg.clawbackAddress)}</div>
            <div class="btn-row" style="margin-top:8px;">
              <button class="btn btn-sm" data-desc-v="${slot.slotIndex}">Copy Vault Descriptor</button>
              <button class="btn btn-sm" data-desc-q="${slot.slotIndex}">Copy Miniscript Descriptor</button>
            </div>
          </div>
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;">${tiersHtml}</div>
      `;
      cont.appendChild(card);
    });

    cont.querySelectorAll("[data-unvault-dl]").forEach((b) => {
      b.addEventListener("click", () => {
        const s = pkg.slots[Number(b.dataset.unvaultDl)];
        A.downloadPsbtFile(`${pkg.label.toLowerCase().replace(/\s+/g, "-")}-slot${s.slotIndex + 1}-unvault.psbt`, s.unvaultPartialPsbtBase64);
      });
    });
    cont.querySelectorAll("[data-unvault-qr]").forEach((b) => {
      b.addEventListener("click", () => {
        const s = pkg.slots[Number(b.dataset.unvaultQr)];
        openQRModal(
          `Slot #${s.slotIndex + 1} Unvault Partial PSBT`,
          "Scan on Coldcard Q / Sparrow to add your 2nd signature and enter quarantine.",
          C.base64ToBytes(s.unvaultPartialPsbtBase64),
          { fileType: "P", forceBBQr: true }
        );
      });
    });
    cont.querySelectorAll("[data-unvault-copy]").forEach((b) => {
      b.addEventListener("click", () => {
        const s = pkg.slots[Number(b.dataset.unvaultCopy)];
        copyText(s.unvaultPartialPsbtBase64, "Copied Unvault Partial PSBT");
      });
    });
    cont.querySelectorAll("[data-cb-qr]").forEach((b) => {
      b.addEventListener("click", () => {
        const [si, tier] = b.dataset.cbQr.split(":");
        const cb = pkg.slots[Number(si)].clawbacks[tier];
        openQRModal(
          `Slot #${Number(si) + 1} · ${cb.label} Clawback TX`,
          `Finalized raw transaction (${cb.actualRate} sat/vB) — sweeps straight to bunker.`,
          C.hexToBytes(cb.rawHex),
          { fileType: "T", forceBBQr: true }
        );
      });
    });
    cont.querySelectorAll("[data-cb-copy]").forEach((b) => {
      b.addEventListener("click", () => {
        const [si, tier] = b.dataset.cbCopy.split(":");
        copyText(pkg.slots[Number(si)].clawbacks[tier].rawHex, "Copied finalized Clawback raw hex");
      });
    });
    cont.querySelectorAll("[data-desc-v]").forEach((b) => {
      b.addEventListener("click", () => {
        const s = pkg.slots[Number(b.dataset.descV)];
        copyText(s.descriptors.vaultDescriptor, "Copied BIP-380 Vault Descriptor");
      });
    });
    cont.querySelectorAll("[data-desc-q]").forEach((b) => {
      b.addEventListener("click", () => {
        const s = pkg.slots[Number(b.dataset.descQ)];
        copyText(s.descriptors.quarantineDescriptor, "Copied BIP-380 Miniscript Quarantine Descriptor");
      });
    });

    $("vault-output-area").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  $("out-backup-confirm").addEventListener("change", (e) => {
    $("out-funding-panel").classList.toggle("hidden", !e.target.checked);
  });

  $("out-dl-pkg").addEventListener("click", () => {
    if (!lastBuiltPkg) return;
    const slug = lastBuiltPkg.label.toLowerCase().replace(/[^a-z0-9-_]+/g, "-");
    A.downloadBlob(`${slug}-vault-package.json`, JSON.stringify(lastBuiltPkg, null, 2), "application/json");
    showToast("Downloaded full Vault Package JSON");
  });

  $("out-dl-panic").addEventListener("click", () => {
    if (!lastBuiltPkg) return;
    const slug = lastBuiltPkg.label.toLowerCase().replace(/[^a-z0-9-_]+/g, "-");
    const panic = V.exportPanicPackage(lastBuiltPkg);
    A.downloadBlob(`${slug}-panic-only.json`, JSON.stringify(panic, null, 2), "application/json");
    showToast("Downloaded Watch-Only Panic Package JSON");
  });

  $("out-add-watchtower").addEventListener("click", () => {
    if (!lastBuiltPkg) return;
    W.addWatchedVault(V.exportPanicPackage(lastBuiltPkg));
    showToast("Added to Watchtower & Panic tab");
    switchTab("watch");
  });

  $("out-wipe-session").addEventListener("click", () => {
    lastBuiltPkg = null;
    detectedSpendOrigin = null;
    detectedSpendPubHex = "";
    qrModalPayload = null;
    qrModalCopyStr = "";
    builderUtxos = [{ txid: "", vout: 0, amount: "", address: "", scriptPubKeyHex: "" }];
    $("xpub-or-addr-input").value = "";
    $("cfg-spend-pub").value = "";
    $("cfg-clawback-addr").value = "";
    $("cfg-change-addr").value = "";
    $("cfg-entropy").value = "";
    $("cfg-custom-slots").value = "";
    $("cfg-slot-delays").value = "";
    $("out-backup-confirm").checked = false;
    $("out-funding-panel").classList.add("hidden");
    $("vault-output-area").classList.add("hidden");
    $("out-slots-container").innerHTML = "";
    $("out-funding-psbt-preview").textContent = "";
    $("print-sheet").innerHTML = "";
    $("utxo-scan-status").textContent =
      'Offline mode: enter UTXOs manually below or import a PSBT file. Click "Scan UTXOs" only if online or connected to your own node.';
    renderUtxoRows();
    validateBuilderKeyInputs();
    showToast("Session inputs, print sheet & vault buffers cleared from memory");
  });

  $("out-print-panic").addEventListener("click", () => {
    if (!lastBuiltPkg) return;
    const pkg = lastBuiltPkg;
    const sheet = $("print-sheet");
    sheet.innerHTML = `
      <div style="font-family:monospace;padding:24px;color:#111;background:#fff;">
        <h2 style="margin:0 0 6px;">Clawback — Emergency Recovery Sheet (${escapeHtml(pkg.label)})</h2>
        <p style="margin:0 0 14px;font-size:12px;">Network: ${escapeHtml(pkg.network.toUpperCase())} · Bunker: ${escapeHtml(pkg.clawbackAddress)}</p>
        ${pkg.slots
          .map((s) => {
            const cb = s.clawbacks.extreme || s.clawbacks.urgent || s.clawbacks.fast || s.clawbacks.standard;
            return `<div style="border:1px solid #333;padding:12px;margin-bottom:14px;page-break-inside:avoid;">
              <div><strong>Slot #${s.slotIndex + 1}</strong> · Delay: ${escapeHtml(s.csvBlocks)} blocks · Vault: ${escapeHtml(s.vaultAddress)}</div>
              <div style="font-size:11px;margin:4px 0;">Unvault TXID: ${escapeHtml(s.unvaultTxid)}</div>
              <div style="font-size:11px;margin:4px 0;"><strong>${escapeHtml(cb.label)} Clawback TX (${escapeHtml(cb.actualRate)} sat/vB · ${escapeHtml(cb.txid)}):</strong></div>
              <div style="font-size:9px;word-break:break-all;margin:6px 0;">${escapeHtml(cb.rawHex)}</div>
              <div style="font-size:10px;margin:6px 0 2px;">Vault Watch-Only Address QR (for monitoring alerts — DO NOT send extra deposits):</div>
              <canvas id="print-qr-${s.slotIndex}" width="180" height="180"></canvas>
            </div>`;
          })
          .join("")}
      </div>
    `;
    pkg.slots.forEach((s) => {
      const c = document.getElementById(`print-qr-${s.slotIndex}`);
      if (c) BitcoinQR.renderQRToCanvas(c, s.vaultAddress, { bg: "#ffffff", fg: "#000000", quietZone: 2 });
    });
    document.body.classList.add("printing-panic");
    const cleanup = () => document.body.classList.remove("printing-panic");
    window.addEventListener("afterprint", cleanup, { once: true });
    window.print();
    setTimeout(cleanup, 1500);
  });

  $("out-dl-funding-psbt").addEventListener("click", () => {
    if (!lastBuiltPkg) return;
    const slug = lastBuiltPkg.label.toLowerCase().replace(/[^a-z0-9-_]+/g, "-");
    A.downloadPsbtFile(`${slug}-funding.psbt`, lastBuiltPkg.fundingPsbtBase64);
  });

  $("out-qr-funding-psbt").addEventListener("click", () => {
    if (!lastBuiltPkg) return;
    openQRModal(
      "Funding PSBT (Sign on Primary Wallet)",
      "Scan on Coldcard Q / SeedSigner / Sparrow to fund your sealed vault.",
      C.base64ToBytes(lastBuiltPkg.fundingPsbtBase64),
      { fileType: "P", forceBBQr: true }
    );
  });

  $("out-copy-funding-psbt").addEventListener("click", () => {
    if (!lastBuiltPkg) return;
    copyText(lastBuiltPkg.fundingPsbtBase64, "Copied Funding PSBT (Base64)");
  });

  renderUtxoRows();

  // ===========================================================================
  // TAB 3: WATCHTOWER & 1-TAP PANIC MONITOR
  // ===========================================================================
  $("watch-custom-api").value = W.loadCustomEsplora();
  $("watch-save-api").addEventListener("click", () => {
    try {
      const saved = W.saveCustomEsplora($("watch-custom-api").value);
      $("watch-custom-api").value = saved;
      showToast(saved ? "Saved custom Esplora endpoint" : "Reset to default mempool.space");
    } catch (err) {
      showToast(err.message);
    }
  });

  const liveSlotStates = {}; // key: `${vaultId}:${slotIndex}` -> status object
  let watchRefreshing = false;

  function importWatchJsonString(str) {
    try {
      const obj = JSON.parse(str);
      if (!obj || (obj.schema !== "clawback-vault/v1" && obj.schema !== "clawback-panic/v1")) {
        throw new Error("Expected clawback-vault/v1 or clawback-panic/v1 JSON");
      }
      // Cryptographically verify every slot & clawback signature BEFORE saving to Watchtower!
      const audit = V.verifyVaultPackage(obj);
      if (!audit.valid) {
        throw new Error("Verification failed: " + (audit.errors[0] || "Tampered or invalid package"));
      }
      W.addWatchedVault(obj.schema === "clawback-vault/v1" ? V.exportPanicPackage(obj) : obj);
      renderWatchedVaults();
      showToast(`Verified & added "${String(obj.label || "Vault").slice(0, 40)}" to Watchtower`);
    } catch (err) {
      showToast("Import rejected: " + err.message);
    }
  }

  $("watch-file-input").addEventListener("change", async (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    try {
      const res = await A.readUploadedFile(f);
      if (res.kind !== "text") throw new Error("Expected a JSON Vault or Panic file, not a binary PSBT");
      importWatchJsonString(res.text);
    } catch (err) {
      showToast("File error: " + err.message);
    } finally {
      e.target.value = "";
    }
  });

  $("watch-btn-paste").addEventListener("click", () => {
    const val = $("watch-paste-json").value.trim();
    if (!val) return;
    importWatchJsonString(val);
    $("watch-paste-json").value = "";
  });

  $("watch-btn-scan-qr").addEventListener("click", () => {
    openCameraModal("Scan Vault / Panic JSON QR", (text) => importWatchJsonString(text));
  });

  function closeAlertModal() {
    $("alert-setup-modal").classList.remove("open");
  }
  $("alert-modal-close").addEventListener("click", closeAlertModal);
  $("alert-setup-modal").addEventListener("click", (e) => {
    if (e.target === $("alert-setup-modal")) closeAlertModal();
  });

  function posixQuote(s) {
    return "'" + String(s).replace(/'/g, "'\\''") + "'";
  }

  function openAlertSetupModal(vault) {
    const slotsEl = $("alert-modal-slots");
    slotsEl.innerHTML = vault.slots
      .map(
        (s) => `
      <div class="card-subtle" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;">
        <div>
          <strong>Slot #${escapeHtml(Number(s.slotIndex) + 1)} (${escapeHtml(Number(s.csvBlocks).toLocaleString())} blk · ${escapeHtml(fmtBlocksEta(Number(s.csvBlocks)))})</strong>
          <div class="small muted mono" style="word-break:break-all;">${escapeHtml(s.vaultAddress)}</div>
        </div>
        <div class="btn-row">
          <button class="btn btn-sm" data-alert-copy="${escapeHtml(s.vaultAddress)}">Copy</button>
          <button class="btn btn-sm" data-alert-qr="${escapeHtml(s.vaultAddress)}|${escapeHtml(Number(s.slotIndex) + 1)}">QR</button>
        </div>
      </div>`
      )
      .join("");

    slotsEl.querySelectorAll("[data-alert-copy]").forEach((b) => {
      b.addEventListener("click", () => copyText(b.dataset.alertCopy, "Copied public Vault Address for push alerts"));
    });
    slotsEl.querySelectorAll("[data-alert-qr]").forEach((b) => {
      const [addr, num] = b.dataset.alertQr.split("|");
      b.addEventListener("click", () =>
        openQRModal(
          `Slot #${num} Watch-Only Vault Address`,
          "Scan into BlueWallet, Nunchuk, or Sparrow watch-only for instant push alerts.",
          addr
        )
      );
    });

    const apiBase = W.getApiBase(vault.network, W.loadCustomEsplora());
    const safeLabel = String(vault.label || "Vault").replace(/[^a-zA-Z0-9 _.-]/g, "") || "Vault";
    const safeAddrs = vault.slots
      .map((s) => String(s.quarantineAddress || "").replace(/[^a-zA-Z0-9]/g, ""))
      .filter(Boolean)
      .map(posixQuote)
      .join(" ");
    const cronScript =
      `# Run every 15 min via crontab (*/15 * * * *) — alerts if ANY slot enters quarantine:\n` +
      `API=${posixQuote(apiBase)}\n` +
      `for addr in ${safeAddrs}; do\n` +
      `  cnt=$(curl -fsSL "$API/address/$addr/txs" | grep -c '"txid"')\n` +
      `  [ "$cnt" -gt 0 ] && curl -d ${posixQuote(`CLAWBACK ALERT: ${safeLabel} unvault detected!`)} 'https://ntfy.sh/YOUR_PRIVATE_TOPIC'\n` +
      `done`;
    $("alert-cron-box").textContent = cronScript;
    $("alert-copy-cron").onclick = () => copyText(cronScript, "Copied self-hosted watchtower script");
    $("alert-setup-modal").classList.add("open");
  }

  function playAlertChime() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ac = new AC();
      const osc = ac.createOscillator();
      const g = ac.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(660, ac.currentTime);
      osc.frequency.setValueAtTime(880, ac.currentTime + 0.14);
      g.gain.setValueAtTime(0.08, ac.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.42);
      osc.connect(g);
      g.connect(ac.destination);
      osc.start();
      osc.stop(ac.currentTime + 0.44);
    } catch {
      // Ignore autoplay restrictions
    }
  }

  function fireEmergencyNotification(title, body) {
    playAlertChime();
    try {
      if ("Notification" in window && Notification.permission === "granted") {
        new Notification(title, { body });
      }
    } catch {
      // Ignore notification API errors
    }
  }

  function renderWatchedVaults() {
    const list = W.loadWatchedVaults();
    const cont = $("watch-vaults-list");
    if (!list.length) {
      cont.innerHTML = `<div class="card"><div class="muted small">No watched vaults yet. Import a Vault Package or Panic Package JSON above, or create one in Tab 2.</div></div>`;
      return;
    }

    cont.innerHTML = "";
    list.forEach((v) => {
      const card = document.createElement("div");
      card.className = "card";
      const slotsHtml = v.slots
        .map((s) => {
          const sIdx = Number(s.slotIndex);
          const sCsv = Number(s.csvBlocks);
          const st = liveSlotStates[`${v.id}:${sIdx}`];
          const state = st ? st.state : "IDLE";
          const isDanger =
            state === "UNVAULTING" ||
            state === "SPEND_IN_MEMPOOL" ||
            state === "UNMATCHED_DEPOSIT";
          const pillCls = isDanger
            ? "pill-crab"
            : state === "CLAWBACK_PENDING"
              ? "pill-quarantine"
              : state === "SEALED" || state === "CLAWED_BACK"
                ? "pill-safe"
                : "";
          const pillTxt =
            state === "SPEND_IN_MEMPOOL"
              ? "CRITICAL · SPEND IN MEMPOOL"
              : state === "UNVAULTING"
                ? st.blocksLeft === 0
                  ? "URGENT · TIMER EXPIRED"
                  : `ALERT · ${st.blocksLeft} BLOCKS LEFT`
                : state === "CLAWBACK_PENDING"
                  ? `CLAWBACK PENDING · ${st.blocksLeft} BLK LEFT`
                  : state === "UNMATCHED_DEPOSIT"
                    ? "WARNING · TXID MISMATCH"
                    : state === "SEALED"
                      ? "SEALED"
                      : state === "CLAWED_BACK"
                        ? "CLAWED BACK"
                        : state === "UNFUNDED"
                          ? "UNFUNDED"
                          : state === "SPENT"
                            ? "SPENT"
                            : "NOT CHECKED";

          const defaultTier =
            state === "SPEND_IN_MEMPOOL" || (state === "UNVAULTING" && st.blocksLeft <= 36)
              ? s.clawbacks.extreme
                ? "extreme"
                : s.clawbacks.urgent
                  ? "urgent"
                  : "standard"
              : state === "UNVAULTING" || state === "CLAWBACK_PENDING"
                ? s.clawbacks.fast
                  ? "fast"
                  : "standard"
                : "standard";

          const tierOptions = Object.values(s.clawbacks || {})
            .map(
              (cb) =>
                `<option value="${escapeHtml(cb.tier)}" ${cb.tier === defaultTier ? "selected" : ""}>${escapeHtml(cb.label)} (${escapeHtml(cb.actualRate)} sat/vB · ${fmtSats(cb.feeSats)} sat fee)</option>`
            )
            .join("");

          const progressHtml =
            state === "UNVAULTING" || state === "CLAWBACK_PENDING"
              ? `<div class="progress-track"><div class="progress-fill ${state === "UNVAULTING" ? "fill-crab" : ""}" style="width:${Math.min(100, Math.round(((sCsv - st.blocksLeft) / Math.max(1, sCsv)) * 100))}%;"></div></div>`
              : "";

          const explorerHtml =
            st && st.txid
              ? ` · <a href="${escapeHtml(W.getExplorerTxUrl(st.txid, v.network, W.loadCustomEsplora()))}" target="_blank" rel="noopener noreferrer">View TX ↗</a>`
              : "";

          return `
            <div class="card-subtle ${isDanger ? "card-alert" : ""}" style="margin-top:10px;">
              <div class="card-header" style="margin-bottom:6px;">
                <div>
                  <strong>Slot #${escapeHtml(sIdx + 1)} · ${escapeHtml(fmtBtc(s.vaultAmountSats))} <span class="small muted">(${escapeHtml(sCsv.toLocaleString())} blk · ${escapeHtml(fmtBlocksEta(sCsv))})</span></strong>
                  <div class="small muted mono">${escapeHtml(s.vaultAddress)}</div>
                </div>
                <span class="pill ${pillCls}">${escapeHtml(pillTxt)}</span>
              </div>
              ${progressHtml}
              <div class="small muted" style="margin-bottom:10px;">${st ? escapeHtml(st.detail) : "Click Check All Vaults to inspect live mempool & block status."}${explorerHtml}</div>
              <div class="input-row" style="flex-wrap:wrap;">
                <select class="watch-tier-sel" data-v="${escapeHtml(v.id)}" data-s="${escapeHtml(sIdx)}" style="max-width:260px;">
                  ${tierOptions}
                </select>
                <button class="btn btn-sm btn-crab" data-broadcast="${escapeHtml(v.id)}|${escapeHtml(sIdx)}">Broadcast Clawback Now</button>
                <button class="btn btn-sm" data-offline-qr="${escapeHtml(v.id)}|${escapeHtml(sIdx)}">Offline Clawback QR</button>
                <button class="btn btn-sm" data-copy-cb="${escapeHtml(v.id)}|${escapeHtml(sIdx)}">Copy Raw Hex</button>
              </div>
            </div>
          `;
        })
        .join("");

      card.innerHTML = `
        <div class="card-header">
          <div>
            <h3 class="card-title">${escapeHtml(v.label)} <span class="pill" style="margin-left:6px;">${escapeHtml(String(v.network).toUpperCase())}</span></h3>
            <div class="small muted mono">Bunker → ${escapeHtml(v.clawbackAddress)}</div>
          </div>
          <div class="btn-row">
            <button class="btn btn-sm" data-push-setup="${escapeHtml(v.id)}">24/7 Push Alerts</button>
            <button class="btn btn-sm" data-del-vault="${escapeHtml(v.id)}">Remove</button>
          </div>
        </div>
        ${slotsHtml}
      `;
      cont.appendChild(card);
    });

    cont.querySelectorAll("[data-push-setup]").forEach((b) => {
      b.addEventListener("click", () => {
        const vault = W.loadWatchedVaults().find((x) => x.id === b.dataset.pushSetup);
        if (vault) openAlertSetupModal(vault);
      });
    });

    cont.querySelectorAll("[data-del-vault]").forEach((b) => {
      b.addEventListener("click", () => {
        const vid = b.dataset.delVault;
        W.removeWatchedVault(vid);
        for (const k of Object.keys(liveSlotStates)) {
          if (k.startsWith(vid + ":")) delete liveSlotStates[k];
        }
        renderWatchedVaults();
        showToast("Removed vault from Watchtower");
      });
    });

    const getSelectedClawback = (vid, si) => {
      const vault = W.loadWatchedVaults().find((x) => x.id === vid);
      const slot = vault.slots[Number(si)];
      const sel = cont.querySelector(`.watch-tier-sel[data-v="${CSS.escape(vid)}"][data-s="${si}"]`);
      const tier = sel ? sel.value : "fast";
      return { vault, slot, cb: slot.clawbacks[tier] || slot.clawbacks.standard };
    };

    cont.querySelectorAll("[data-broadcast]").forEach((b) => {
      b.addEventListener("click", async () => {
        const [vid, si] = b.dataset.broadcast.split("|");
        const { vault, cb } = getSelectedClawback(vid, si);
        if (!confirm(`Broadcast ${cb.label} Clawback (${cb.actualRate} sat/vB) sweeping ${fmtBtc(cb.outputSats)} to ${vault.clawbackAddress}?`)) {
          return;
        }
        b.disabled = true;
        try {
          const txid = await W.broadcastRawTx(cb.rawHex, vault.network, W.loadCustomEsplora());
          showToast(`Clawback broadcast! TXID: ${txid.slice(0, 14)}…`);
          $("watch-status-bar").textContent = `Clawback TX broadcast accepted by network: ${txid}`;
        } catch (err) {
          showToast(err.message);
          $("watch-status-bar").textContent = `Broadcast notice: ${err.message} (Note: Clawback can only be broadcast after Unvault TX is in mempool/chain.)`;
        } finally {
          b.disabled = false;
        }
      });
    });

    cont.querySelectorAll("[data-offline-qr]").forEach((b) => {
      b.addEventListener("click", () => {
        const [vid, si] = b.dataset.offlineQr.split("|");
        const { cb } = getSelectedClawback(vid, si);
        openQRModal(
          `Offline ${cb.label} Clawback TX`,
          "Scan on another device or broadcast via bitcoin-cli sendrawtransaction.",
          C.hexToBytes(cb.rawHex),
          { fileType: "T", forceBBQr: true }
        );
      });
    });

    cont.querySelectorAll("[data-copy-cb]").forEach((b) => {
      b.addEventListener("click", () => {
        const [vid, si] = b.dataset.copyCb.split("|");
        const { cb } = getSelectedClawback(vid, si);
        copyText(cb.rawHex, `Copied ${cb.label} Clawback raw hex`);
      });
    });
  }

  async function runWatchtowerRefresh(silent = false) {
    if (watchRefreshing) return;
    const list = W.loadWatchedVaults();
    if (!list.length) {
      if (!silent) showToast("Add a vault to Watchtower first");
      return;
    }
    watchRefreshing = true;
    const customApi = W.loadCustomEsplora();
    const statusBar = $("watch-status-bar");
    const btn = $("watch-btn-refresh");
    btn.disabled = true;
    statusBar.textContent = "Checking mempool & chain status…";
    try {
      const tipCache = {};
      for (const v of list) {
        if (tipCache[v.network] == null) {
          tipCache[v.network] = await W.fetchTipHeight(v.network, customApi);
        }
        for (const s of v.slots) {
          const st = await W.inspectVaultSlot(
            s,
            v.network,
            customApi,
            tipCache[v.network],
            v.fundingTxid
          );
          liveSlotStates[`${v.id}:${s.slotIndex}`] = st;
          if (
            st.state === "UNVAULTING" ||
            st.state === "SPEND_IN_MEMPOOL" ||
            st.state === "CLAWBACK_PENDING" ||
            st.state === "UNMATCHED_DEPOSIT"
          ) {
            fireEmergencyNotification(`Clawback Alert: ${v.label} Slot #${Number(s.slotIndex) + 1}`, st.detail);
          }
        }
      }
      renderWatchedVaults();
      statusBar.textContent = `Last checked at ${new Date().toLocaleTimeString()} · ${list.length} vault(s) inspected.`;
      if (!silent) showToast("Watchtower check complete");
    } catch (err) {
      statusBar.textContent = `Check failed: ${err.message}`;
      if (!silent) showToast("Watchtower check failed");
    } finally {
      watchRefreshing = false;
      btn.disabled = false;
    }
  }

  $("watch-btn-refresh").addEventListener("click", () => runWatchtowerRefresh(false));

  let watchAutoTimer = null;
  $("watch-auto-refresh").addEventListener("click", () => {
    if (watchAutoTimer) {
      clearInterval(watchAutoTimer);
      watchAutoTimer = null;
      $("watch-auto-refresh").textContent = "Auto: Off";
      $("watch-auto-refresh").classList.remove("btn-safe");
      showToast("Watchtower auto-refresh disabled");
    } else {
      watchAutoTimer = setInterval(() => runWatchtowerRefresh(true), 60000);
      $("watch-auto-refresh").textContent = "Auto: 60s";
      $("watch-auto-refresh").classList.add("btn-safe");
      if ("Notification" in window && Notification.permission === "default") {
        Notification.requestPermission().catch(() => {});
      }
      showToast("Watchtower auto-refresh enabled (every 60s)");
      runWatchtowerRefresh(true);
    }
  });

  // ===========================================================================
  // TAB 4: INDEPENDENT VERIFIER & POST-QUARANTINE NORMAL SPEND BUILDER
  // ===========================================================================
  let auditedPkg = null;

  function runAudit(rawStr) {
    const out = $("verify-result");
    const spendCard = $("spend-builder-card");
    if (!rawStr) {
      out.classList.remove("hidden");
      spendCard.classList.add("hidden");
      out.innerHTML = `<div class="banner">Paste or load a Vault Package or Panic Package JSON first.</div>`;
      return;
    }
    out.classList.remove("hidden");
    try {
      const pkg = JSON.parse(rawStr);
      const res = V.verifyVaultPackage(pkg);
      if (res.valid) {
        auditedPkg = res.isPanicOnly ? null : pkg;
        const firstCb = pkg.slots[0] && (pkg.slots[0].clawbacks.extreme || pkg.slots[0].clawbacks.urgent || pkg.slots[0].clawbacks.standard);
        out.innerHTML = `
          <div class="banner banner-safe">
            <strong>${res.isPanicOnly ? "PANIC PACKAGE AUDIT PASSED" : "CRYPTOGRAPHIC AUDIT PASSED"}</strong> · Network: ${escapeHtml(String(pkg.network).toUpperCase())} · Bunker: <span class="mono">${escapeHtml(pkg.clawbackAddress)}</span>
            <ul style="margin:8px 0 0;padding-left:18px;">
              ${res.checks.map((c) => `<li>${escapeHtml(c)}</li>`).join("")}
            </ul>
            ${firstCb ? `<div style="margin-top:10px;"><button class="btn btn-sm" id="audit-copy-cli">Copy bitcoin-cli decoderawtransaction Check</button></div>` : ""}
          </div>
        `;
        if (firstCb) {
          $("audit-copy-cli").addEventListener("click", () =>
            copyText(`bitcoin-cli decoderawtransaction "${firstCb.rawHex}"`, "Copied bitcoin-cli verify command")
          );
        }
        if (!res.isPanicOnly) {
          spendCard.classList.remove("hidden");
          const sel = $("spend-slot-select");
          sel.innerHTML = pkg.slots
            .map((s) => `<option value="${escapeHtml(Number(s.slotIndex))}">Slot #${escapeHtml(Number(s.slotIndex) + 1)} (${escapeHtml(fmtBtc(s.quarantineAmountSats))} in quarantine · ${escapeHtml(Number(s.csvBlocks))} blk)</option>`)
            .join("");
        } else {
          spendCard.classList.add("hidden");
        }
      } else {
        auditedPkg = null;
        spendCard.classList.add("hidden");
        out.innerHTML = `
          <div class="banner banner-crab">
            <strong>AUDIT FAILED</strong>
            <ul style="margin:8px 0 0;padding-left:18px;">
              ${res.errors.map((e) => `<li>${escapeHtml(e)}</li>`).join("")}
            </ul>
          </div>
        `;
      }
    } catch (err) {
      auditedPkg = null;
      spendCard.classList.add("hidden");
      out.innerHTML = `<div class="banner banner-crab">Invalid JSON: ${escapeHtml(err.message)}</div>`;
    }
  }

  $("verify-btn-run").addEventListener("click", () => runAudit($("verify-json-input").value.trim()));
  $("verify-file-input").addEventListener("change", async (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    try {
      const res = await A.readUploadedFile(f);
      if (res.kind !== "text") throw new Error("Expected a JSON Vault or Panic file, not a binary PSBT");
      $("verify-json-input").value = res.text;
      runAudit(res.text);
    } catch (err) {
      showToast("File error: " + err.message);
    } finally {
      e.target.value = "";
    }
  });
  $("verify-btn-scan-qr").addEventListener("click", () => {
    openCameraModal("Scan Vault Package QR", (text) => {
      $("verify-json-input").value = text;
      runAudit(text);
    });
  });

  $("spend-scan-dest").addEventListener("click", () => {
    openCameraModal("Scan Destination Address", (text) => {
      $("spend-dest-addr").value = text.replace(/^bitcoin:/i, "").split("?")[0].trim();
    });
  });

  $("spend-btn-build").addEventListener("click", () => {
    if (!auditedPkg) return;
    try {
      const slot = auditedPkg.slots[Number($("spend-slot-select").value)];
      const dest = $("spend-dest-addr").value.trim();
      const rate = Math.max(1, Number($("spend-fee-rate").value) || 10);
      const built = V.buildPostQuarantineSpendPsbt(slot, dest, auditedPkg.network, rate);
      const out = $("spend-output");
      out.classList.remove("hidden");
      out.innerHTML = `
        <div class="card-subtle">
          <div class="small muted" style="margin-bottom:8px;">
            Ready to sign on Coldcard / Sparrow after <strong>${built.sequenceCsvBlocks} blocks</strong>: sends <strong>${fmtBtc(built.outputSats)}</strong> (fee ${fmtSats(built.feeSats)} sats)
          </div>
          <div class="btn-row" style="margin-bottom:8px;">
            <button class="btn btn-sm btn-primary" id="spend-dl-psbt">Download .psbt</button>
            <button class="btn btn-sm" id="spend-qr-psbt">Show BBQr QR</button>
            <button class="btn btn-sm" id="spend-copy-psbt">Copy Base64</button>
          </div>
          <div class="code-box">${built.psbtBase64}</div>
        </div>
      `;
      $("spend-dl-psbt").addEventListener("click", () =>
        A.downloadPsbtFile(`clawback-slot${slot.slotIndex + 1}-normal-spend.psbt`, built.psbtBase64)
      );
      $("spend-qr-psbt").addEventListener("click", () =>
        openQRModal(
          "Post-Quarantine Spend PSBT",
          `Sign on Coldcard / Sparrow (nVersion=2, nSequence=${built.sequenceCsvBlocks}).`,
          C.base64ToBytes(built.psbtBase64),
          { fileType: "P", forceBBQr: true }
        )
      );
      $("spend-copy-psbt").addEventListener("click", () => copyText(built.psbtBase64, "Copied Spend PSBT"));
    } catch (err) {
      showToast("Error: " + err.message);
    }
  });
})();

