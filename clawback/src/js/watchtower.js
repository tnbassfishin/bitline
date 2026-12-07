/* Clawback — Hardened Watch-Only Esplora Monitor, Whole-Wallet xpub Scanner & Broadcaster */
(function (global) {
  "use strict";

  const C = typeof ClawCrypto !== "undefined" ? ClawCrypto : require("./crypto.js");

  const STORAGE_KEY = "clawback_watched_vaults_v1";
  const CUSTOM_API_KEY = "clawback_custom_esplora_v1";
  const FETCH_TIMEOUT_MS = 12000;

  function validateHttpUrl(url) {
    const clean = (url || "").trim().replace(/\/+$/, "");
    if (!clean) return "";
    let parsed;
    try {
      parsed = new URL(clean);
    } catch {
      throw new Error("Invalid custom Esplora URL");
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("Custom Esplora URL must start with http:// or https://");
    }
    return clean;
  }

  function getApiBase(networkId, customUrl = "") {
    const clean = (customUrl || "").trim().replace(/\/+$/, "");
    if (clean) return validateHttpUrl(clean);
    return C.getNetwork(networkId).esplora;
  }

  function getExplorerTxUrl(txid, networkId, customUrl = "") {
    const clean = (customUrl || "").trim().replace(/\/+$/, "");
    if (clean) {
      const safe = validateHttpUrl(clean);
      const base = safe.replace(/\/api$/, "");
      return `${base}/tx/${encodeURIComponent(txid)}`;
    }
    return `${C.getNetwork(networkId).explorer}/tx/${encodeURIComponent(txid)}`;
  }

  async function fetchWithTimeout(url, options = {}, timeoutMs = FETCH_TIMEOUT_MS) {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      return await fetch(url, ctrl ? { ...options, signal: ctrl.signal } : options);
    } catch (err) {
      if (err && err.name === "AbortError") {
        throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s`);
      }
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function apiGetJson(url, retries = 1) {
    for (let attempt = 0; attempt <= retries; attempt++) {
      const res = await fetchWithTimeout(url, { method: "GET" });
      if ((res.status === 429 || res.status >= 500) && attempt < retries) {
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
        continue;
      }
      const body = await res.text().catch(() => "");
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${body.slice(0, 120) || res.statusText}`);
      }
      try {
        return JSON.parse(body);
      } catch {
        if (body.trim().startsWith("<")) {
          throw new Error("Received HTML instead of Esplora JSON — append /api to mempool.space or Umbrel/Start9 URLs");
        }
        throw new Error("Invalid JSON response from Esplora endpoint");
      }
    }
  }

  async function apiGetText(url) {
    const res = await fetchWithTimeout(url, { method: "GET" });
    const body = await res.text().catch(() => "");
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${body.slice(0, 120) || res.statusText}`);
    }
    return body;
  }

  async function fetchTipHeight(networkId, customUrl = "") {
    const base = getApiBase(networkId, customUrl);
    const txt = (await apiGetText(`${base}/blocks/tip/height`)).trim();
    if (!/^\d+$/.test(txt)) {
      throw new Error("Invalid tip height response — append /api for mempool.space or Umbrel/Start9 Mempool");
    }
    const h = Number(txt);
    if (!Number.isSafeInteger(h) || h < 0) throw new Error("Tip height out of range");
    return h;
  }

  async function fetchRecommendedFees(networkId, customUrl = "") {
    const base = getApiBase(networkId, customUrl);
    return apiGetJson(`${base}/v1/fees/recommended`);
  }

  async function fetchAddressUtxos(address, networkId, customUrl = "") {
    // Validate address & network BEFORE sending any HTTP request
    const spk = C.addressToScriptPubKey(address, networkId);
    const spkHex = C.bytesToHex(spk);
    const base = getApiBase(networkId, customUrl);
    const utxos = await apiGetJson(`${base}/address/${encodeURIComponent(address)}/utxo`);
    return utxos.map((u) => ({
      txid: u.txid,
      vout: u.vout,
      amount: u.value,
      confirmed: Boolean(u.status && u.status.confirmed),
      blockHeight: u.status ? u.status.block_height : null,
      address,
      scriptPubKeyHex: spkHex,
    }));
  }

  async function fetchTxOrNull(txid, networkId, customUrl = "") {
    const base = getApiBase(networkId, customUrl);
    const res = await fetchWithTimeout(`${base}/tx/${encodeURIComponent(txid)}`);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  // Whole-wallet read-only Native SegWit xpub/zpub/tpub/vpub UTXO scanner
  async function scanExtendedPubKeyUtxos(xpubStr, networkId, customUrl = "", onProgress = null) {
    const node = C.parseExtendedPubKey(xpubStr);

    // Enforce network match (prevent mainnet zpub on Signet or testnet vpub on Mainnet!)
    const expectMain = networkId === "mainnet";
    if ((node.meta.network === "mainnet") !== expectMain) {
      throw new Error(
        `${node.meta.prefix} is a ${node.meta.network} key, which does not match selected network (${C.getNetwork(networkId).label})`
      );
    }
    // Reject BIP-49 ypub/upub (P2SH-P2WPKH) or explicit 44h/49h legacy origins
    if (node.meta.script === "p2sh-p2wpkh") {
      throw new Error(`${node.meta.prefix} is wrapped P2SH-SegWit (BIP-49). Use a Native SegWit zpub/vpub or BIP-84 xpub/tpub.`);
    }
    if (node.originPath && /(?:^|\/)(44|49)[h']/i.test(node.originPath)) {
      throw new Error("Legacy/Wrapped derivation path (44h/49h) is unsupported. Use BIP-84 Native SegWit (84h).");
    }

    const extChain = C.deriveChildPubKey(node, 0);
    const intChain = C.deriveChildPubKey(node, 1);
    const hasFullOrigin = Boolean(node.originFingerprint && node.originPath);
    const baseFp = hasFullOrigin ? node.originFingerprint : null;
    const basePath = hasFullOrigin ? C.parseDerivationPath(node.originPath) : [];

    const foundUtxos = [];
    let firstUnusedReceivePubHex = null;
    let firstUnusedReceiveOrigin = null;
    let firstUnusedChangeAddr = null;
    let extLastIdx = 0;
    let intLastIdx = 0;
    const base = getApiBase(networkId, customUrl);

    // Receive branch: BIP-44 gap limit 20, cap 100
    let gap = 0;
    for (let i = 0; i < 100 && gap < 20; i++) {
      extLastIdx = i + 1;
      const child = C.deriveChildPubKey(extChain, i);
      const addr = C.p2wpkhAddressFromPubKey(child.pubKey, networkId);
      if (onProgress) onProgress(`Scanning receive #${i} (${addr.slice(0, 12)}…)`);
      const info = await apiGetJson(`${base}/address/${encodeURIComponent(addr)}`);
      const cStats = info.chain_stats || {};
      const mStats = info.mempool_stats || {};
      const txCount = (cStats.tx_count || 0) + (mStats.tx_count || 0);
      const unspentCount =
        ((cStats.funded_txo_count || 0) - (cStats.spent_txo_count || 0)) +
        ((mStats.funded_txo_count || 0) - (mStats.spent_txo_count || 0));

      if (txCount === 0) {
        if (!firstUnusedReceivePubHex) {
          firstUnusedReceivePubHex = C.bytesToHex(child.pubKey);
          firstUnusedReceiveOrigin = hasFullOrigin
            ? { masterFingerprint: baseFp, path: basePath.concat([0, i]) }
            : null;
        }
        gap++;
      } else {
        gap = 0;
        if (unspentCount > 0) {
          const utxos = await fetchAddressUtxos(addr, networkId, customUrl);
          const pubHex = C.bytesToHex(child.pubKey);
          for (const u of utxos) {
            foundUtxos.push({
              ...u,
              derivation: `0/${i}`,
              pubKeyHex: pubHex,
              bip32Derivations: hasFullOrigin
                ? [{ pubKey: pubHex, masterFingerprint: baseFp, path: basePath.concat([0, i]) }]
                : [],
            });
          }
        }
      }
    }

    // Change branch: gap limit 10, cap 50
    gap = 0;
    for (let i = 0; i < 50 && gap < 10; i++) {
      intLastIdx = i + 1;
      const child = C.deriveChildPubKey(intChain, i);
      const addr = C.p2wpkhAddressFromPubKey(child.pubKey, networkId);
      if (onProgress) onProgress(`Scanning change #${i} (${addr.slice(0, 12)}…)`);
      const info = await apiGetJson(`${base}/address/${encodeURIComponent(addr)}`);
      const cStats = info.chain_stats || {};
      const mStats = info.mempool_stats || {};
      const txCount = (cStats.tx_count || 0) + (mStats.tx_count || 0);
      const unspentCount =
        ((cStats.funded_txo_count || 0) - (cStats.spent_txo_count || 0)) +
        ((mStats.funded_txo_count || 0) - (mStats.spent_txo_count || 0));

      if (txCount === 0) {
        if (!firstUnusedChangeAddr) firstUnusedChangeAddr = addr;
        gap++;
      } else {
        gap = 0;
        if (unspentCount > 0) {
          const utxos = await fetchAddressUtxos(addr, networkId, customUrl);
          const pubHex = C.bytesToHex(child.pubKey);
          for (const u of utxos) {
            foundUtxos.push({
              ...u,
              derivation: `1/${i}`,
              pubKeyHex: pubHex,
              bip32Derivations: hasFullOrigin
                ? [{ pubKey: pubHex, masterFingerprint: baseFp, path: basePath.concat([1, i]) }]
                : [],
            });
          }
        }
      }
    }

    // If cap hit with no unused address, derive NEXT index (never wrap back to 0!)
    if (!firstUnusedReceivePubHex) {
      const nextChild = C.deriveChildPubKey(extChain, extLastIdx);
      firstUnusedReceivePubHex = C.bytesToHex(nextChild.pubKey);
      firstUnusedReceiveOrigin = hasFullOrigin
        ? { masterFingerprint: baseFp, path: basePath.concat([0, extLastIdx]) }
        : null;
    }
    if (!firstUnusedChangeAddr) {
      firstUnusedChangeAddr = C.p2wpkhAddressFromPubKey(C.deriveChildPubKey(intChain, intLastIdx).pubKey, networkId);
    }

    return {
      utxos: foundUtxos,
      recommendedSpendPubHex: firstUnusedReceivePubHex,
      recommendedSpendOrigin: firstUnusedReceiveOrigin,
      recommendedChangeAddress: firstUnusedChangeAddr,
      missingMasterOrigin: !hasFullOrigin,
    };
  }

  async function broadcastRawTx(rawHex, networkId, customUrl = "") {
    const base = getApiBase(networkId, customUrl);
    const res = await fetchWithTimeout(`${base}/tx`, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: rawHex.trim(),
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Broadcast rejected (${res.status}): ${text}`);
    }
    return text.trim();
  }

  // Dust-immune, pagination-immune Vault Slot state inspector
  async function inspectVaultSlot(slot, networkId, customUrl = "", tipHeight = null, fallbackFundingTxid = null) {
    const tip = tipHeight != null ? tipHeight : await fetchTipHeight(networkId, customUrl);
    const base = getApiBase(networkId, customUrl);
    const expectedOutpoint =
      slot.fundingOutpoint || (fallbackFundingTxid ? `${fallbackFundingTxid}:${slot.vout}` : null);

    // 1. Check Quarantine Address transactions (200 OK even when empty — zero 404 noise while sealed/unfunded)
    const qTxs = await apiGetJson(`${base}/address/${encodeURIComponent(slot.quarantineAddress)}/txs`);
    let unvaultTx = Array.isArray(qTxs) ? qTxs.find((t) => t.txid === slot.unvaultTxid) : null;

    // Pagination fallback: if >=25 txs exist at quarantineAddress (e.g. dust spam) without finding unvaultTx, check O(1) /tx
    if (!unvaultTx && Array.isArray(qTxs) && qTxs.length >= 25) {
      unvaultTx = await fetchTxOrNull(slot.unvaultTxid, networkId, customUrl);
    }

    if (unvaultTx) {
      const uConfirmed = Boolean(unvaultTx.status && unvaultTx.status.confirmed);
      const confHeight = uConfirmed && Number.isInteger(unvaultTx.status.block_height) ? unvaultTx.status.block_height : null;
      const effectiveTip = confHeight != null ? Math.max(tip, confHeight) : tip;
      const confs = confHeight != null ? Math.max(1, effectiveTip - confHeight + 1) : 0;
      const blocksLeft = Math.max(0, slot.csvBlocks - confs);

      // Check authoritative O(1) outspend of unvaultTxid:0 (immune to >25 tx pagination & dust!)
      const outspend = await apiGetJson(`${base}/tx/${encodeURIComponent(slot.unvaultTxid)}/outspend/0`);
      if (outspend && outspend.spent && outspend.txid) {
        const spentConfirmed = Boolean(outspend.status && outspend.status.confirmed);
        // Is the spender one of our pre-signed Clawback TXs?
        for (const tierKey of Object.keys(slot.clawbacks || {})) {
          const cb = slot.clawbacks[tierKey];
          if (cb.txid === outspend.txid) {
            if (spentConfirmed) {
              return {
                state: "CLAWED_BACK",
                confirmed: true,
                txid: cb.txid,
                tier: tierKey,
                tipHeight: effectiveTip,
                detail: `Clawback (${cb.label}) confirmed in block #${outspend.status.block_height}. Funds secured in bunker.`,
              };
            }
            return {
              state: "CLAWBACK_PENDING",
              confirmed: false,
              txid: cb.txid,
              tier: tierKey,
              tipHeight: effectiveTip,
              confirmations: confs,
              blocksLeft,
              detail: `Clawback (${cb.label}) in mempool (unconfirmed)! Quarantine: ${confs}/${slot.csvBlocks} blocks (${blocksLeft} left). RBF with a higher tier if congested!`,
            };
          }
        }

        // Spender is NOT a Clawback TX (normal spend OR thief spend!)
        if (!spentConfirmed) {
          return {
            state: "SPEND_IN_MEMPOOL",
            confirmed: false,
            txid: outspend.txid,
            tipHeight: effectiveTip,
            confirmations: confs,
            blocksLeft: 0,
            detail: `CRITICAL RACE: Unconfirmed spend ${outspend.txid.slice(0, 14)}… detected in mempool! Broadcast Urgent/Extreme Clawback immediately to RBF!`,
          };
        }
        return {
          state: "SPENT",
          confirmed: true,
          txid: outspend.txid,
          tipHeight: effectiveTip,
          detail: `Quarantine output confirmed spent in block #${outspend.status.block_height} (${outspend.txid.slice(0, 14)}…).`,
        };
      }

      // Unvault active and unspent in quarantine
      return {
        state: "UNVAULTING",
        confirmed: uConfirmed,
        csvExpired: blocksLeft === 0,
        txid: unvaultTx.txid,
        tipHeight: effectiveTip,
        confirmations: confs,
        blocksLeft,
        estMinutesLeft: blocksLeft * 10,
        detail:
          blocksLeft === 0
            ? `URGENT: Quarantine timer EXPIRED (${confs}/${slot.csvBlocks} blocks)! Primary key can spend now — broadcast Extreme/Urgent Clawback immediately if unauthorized!`
            : uConfirmed
              ? `ALERT: Unvault confirmed at #${confHeight} (${confs}/${slot.csvBlocks} blocks). ${blocksLeft} blocks left to claw back!`
              : `ALERT: Unvault TX detected in mempool (0/${slot.csvBlocks} blocks). Trigger Clawback immediately!`,
      };
    }

    // 2. Check Vault Address UTXOs (strictly require exact expectedOutpoint for SEALED!)
    const vaultUtxos = await fetchAddressUtxos(slot.vaultAddress, networkId, customUrl);
    if (!expectedOutpoint) {
      return {
        state: "UNMATCHED_DEPOSIT",
        confirmed: false,
        tipHeight: tip,
        detail: "WARNING: Slot is missing expected fundingOutpoint metadata — cannot safely verify sealed status.",
      };
    }

    const exactMatch = vaultUtxos.find((u) => `${u.txid}:${u.vout}` === expectedOutpoint);
    if (exactMatch) {
      const extraCount = vaultUtxos.length - 1;
      const extraNote =
        extraCount > 0
          ? ` (Note: ${extraCount} extra unlinked UTXO(s) detected at vault address — never reuse a sealed vault address!)`
          : "";
      return {
        state: "SEALED",
        confirmed: exactMatch.confirmed,
        txid: exactMatch.txid,
        tipHeight: tip,
        extraUtxos: extraCount,
        detail:
          (exactMatch.confirmed
            ? `Vault sealed & confirmed in block #${exactMatch.blockHeight} (exact Funding TXID matched). Protected by ${slot.csvBlocks}-block quarantine.`
            : `Exact Funding TX seen in mempool. Vault sealing on next block.`) + extraNote,
      };
    }

    if (vaultUtxos.length > 0) {
      // Pick the largest UTXO so dust doesn't hide an accidentally RBF'd funding deposit
      const largest = vaultUtxos.slice().sort((a, b) => b.amount - a.amount)[0];
      return {
        state: "UNMATCHED_DEPOSIT",
        confirmed: largest.confirmed,
        txid: largest.txid,
        tipHeight: tip,
        detail: `WARNING: Found ${vaultUtxos.length} UTXO(s) (largest ${largest.amount.toLocaleString()} sats at ${largest.txid.slice(0, 14)}…:${largest.vout}) that do NOT match expected fundingOutpoint ${expectedOutpoint.slice(0, 14)}…`,
      };
    }

    return {
      state: "UNFUNDED",
      confirmed: false,
      tipHeight: tip,
      detail: "Awaiting Funding TX broadcast from your primary wallet.",
    };
  }

  // LocalStorage persistence for Watch-Only Vaults (NEVER holds private keys)
  function loadWatchedVaults() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveWatchedVaults(list) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch {
      // Ignore private-mode storage quota errors
    }
  }

  function addWatchedVault(pkg) {
    if (!pkg || !pkg.fundingTxid || !pkg.network || !Array.isArray(pkg.slots) || !pkg.slots.length) {
      throw new Error("Invalid vault/panic object for Watchtower");
    }
    C.getNetwork(pkg.network);
    const list = loadWatchedVaults();
    const id = `${pkg.network}:${pkg.fundingTxid}`;
    const clean = {
      id,
      schema: pkg.schema,
      label: String(pkg.label || "Vault").slice(0, 80),
      network: pkg.network,
      csvBlocks: pkg.csvBlocks,
      clawbackAddress: pkg.clawbackAddress,
      fundingTxid: pkg.fundingTxid,
      totalVaultedSats: pkg.totalVaultedSats || pkg.slots.reduce((a, s) => a + s.vaultAmountSats, 0),
      createdAt: pkg.createdAt || new Date().toISOString(),
      slots: pkg.slots,
    };
    const idx = list.findIndex((v) => v.id === id);
    if (idx >= 0) list[idx] = clean;
    else list.unshift(clean);
    saveWatchedVaults(list);
    return list;
  }

  function removeWatchedVault(id) {
    const list = loadWatchedVaults().filter((v) => v.id !== id);
    saveWatchedVaults(list);
    return list;
  }

  function loadCustomEsplora() {
    try {
      const val = localStorage.getItem(CUSTOM_API_KEY) || "";
      return val ? validateHttpUrl(val) : "";
    } catch {
      return "";
    }
  }

  function saveCustomEsplora(url) {
    const safe = validateHttpUrl(url);
    try {
      localStorage.setItem(CUSTOM_API_KEY, safe);
    } catch {
      // ignore
    }
    return safe;
  }

  const ClawWatchtower = {
    validateHttpUrl,
    getApiBase,
    getExplorerTxUrl,
    fetchTipHeight,
    fetchRecommendedFees,
    fetchAddressUtxos,
    fetchTxOrNull,
    scanExtendedPubKeyUtxos,
    broadcastRawTx,
    inspectVaultSlot,
    loadWatchedVaults,
    saveWatchedVaults,
    addWatchedVault,
    removeWatchedVault,
    loadCustomEsplora,
    saveCustomEsplora,
  };

  global.ClawWatchtower = ClawWatchtower;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = ClawWatchtower;
  }
})(typeof window !== "undefined" ? window : globalThis);

