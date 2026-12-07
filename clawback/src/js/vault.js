/* Clawback — Real Bitcoin SegWit v0 Pre-Signed CSV Clawback Vault & BIP-174 PSBT Engine
 * Builds consensus-valid:
 *  - Multi-input Funding PSBTs (single UTXO or whole-wallet sweep -> 1..N Vault Slots)
 *  - 2-of-2 P2WSH Vault Scripts (BIP-67 sorted: User Spend PubKey + Ephemeral Key)
 *  - P2WSH CSV Quarantine Scripts (OP_IF <csv> CSV DROP <user> CHECKSIG OP_ELSE <ephem> CHECKSIG OP_ENDIF)
 *  - Pre-signed Unvault Partial PSBTs (BIP-174 with ephemeral PARTIAL_SIG + WITNESS_SCRIPT)
 *  - 3-Tier Finalized Emergency Clawback TXs (Standard 15 / Fast 50 / Urgent 200 sat/vB, RBF-ready)
 *  - Post-Quarantine Spend PSBT builder & independent cryptographic verifier
 */
(function (global) {
  "use strict";

  const C = typeof ClawCrypto !== "undefined" ? ClawCrypto : require("./crypto.js");

  const DUST_LIMIT = 546;
  const SIGHASH_ALL = 0x01;
  const DEFAULT_CLAWBACK_TIERS = [
    { id: "standard", label: "Standard", rate: 15 },
    { id: "fast", label: "Fast", rate: 50 },
    { id: "urgent", label: "Urgent", rate: 200 },
    { id: "extreme", label: "Extreme", rate: 500 },
  ];

  // Exact vSize estimates for our P2WSH vault transactions
  // Unvault TX: 1 P2WSH 2-of-2 input (~96.5 vB) + 1 P2WSH output (43 vB) + overhead (10.5 vB) ≈ 151 vB
  const UNVAULT_VSIZE = 152;
  // Clawback TX: 1 P2WSH OP_ELSE input (~82 vB) + 1 P2WPKH/P2WSH/P2TR output (~31-43 vB) + overhead (~10.5 vB) ≈ 136 vB
  const CLAWBACK_VSIZE = 138;

  // ---------------------------------------------------------------------------
  // Raw Bitcoin Transaction Serialization & Parsing
  // ---------------------------------------------------------------------------
  function serializeTx(tx, includeWitness = true) {
    const hasWitness =
      includeWitness &&
      tx.inputs.some((inp) => inp.witness && inp.witness.length > 0);
    const parts = [C.writeUInt32LE(tx.version >>> 0)];
    if (hasWitness) parts.push(new Uint8Array([0x00, 0x01]));

    parts.push(C.encodeVarInt(tx.inputs.length));
    for (const inp of tx.inputs) {
      parts.push(C.reverseBytes(C.hexToBytes(inp.txid)));
      parts.push(C.writeUInt32LE(inp.vout >>> 0));
      const scriptSig = inp.scriptSig || new Uint8Array(0);
      parts.push(C.encodeVarInt(scriptSig.length));
      parts.push(scriptSig);
      parts.push(C.writeUInt32LE(inp.sequence >>> 0));
    }

    parts.push(C.encodeVarInt(tx.outputs.length));
    for (const out of tx.outputs) {
      parts.push(C.writeUInt64LE(out.amount));
      parts.push(C.encodeVarInt(out.scriptPubKey.length));
      parts.push(out.scriptPubKey);
    }

    if (hasWitness) {
      for (const inp of tx.inputs) {
        const w = inp.witness || [];
        parts.push(C.encodeVarInt(w.length));
        for (const item of w) {
          parts.push(C.encodeVarInt(item.length));
          parts.push(item);
        }
      }
    }

    parts.push(C.writeUInt32LE((tx.locktime || 0) >>> 0));
    return C.concatBytes(...parts);
  }

  function computeTxid(tx) {
    const base = serializeTx(tx, false);
    return C.bytesToHex(C.reverseBytes(C.hash256(base)));
  }

  function computeTxVsize(tx) {
    const base = serializeTx(tx, false).length;
    const full = serializeTx(tx, true).length;
    const weight = base * 3 + full;
    return Math.ceil(weight / 4);
  }

  function parseTx(bytes) {
    let off = 0;
    const version = C.readUInt32LE(bytes, off);
    off += 4;
    let hasWitness = false;
    if (bytes[off] === 0x00 && bytes[off + 1] === 0x01) {
      hasWitness = true;
      off += 2;
    }

    const inCount = C.readVarInt(bytes, off);
    off = inCount.next;
    const inputs = [];
    for (let i = 0; i < inCount.value; i++) {
      const txid = C.bytesToHex(C.reverseBytes(bytes.slice(off, off + 32)));
      off += 32;
      const vout = C.readUInt32LE(bytes, off);
      off += 4;
      const sLen = C.readVarInt(bytes, off);
      off = sLen.next;
      const scriptSig = bytes.slice(off, off + sLen.value);
      off += sLen.value;
      const sequence = C.readUInt32LE(bytes, off);
      off += 4;
      inputs.push({ txid, vout, scriptSig, sequence, witness: [] });
    }

    const outCount = C.readVarInt(bytes, off);
    off = outCount.next;
    const outputs = [];
    for (let i = 0; i < outCount.value; i++) {
      const amount = C.readUInt64LE(bytes, off);
      off += 8;
      const sLen = C.readVarInt(bytes, off);
      off = sLen.next;
      const scriptPubKey = bytes.slice(off, off + sLen.value);
      off += sLen.value;
      outputs.push({ amount, scriptPubKey });
    }

    if (hasWitness) {
      for (let i = 0; i < inputs.length; i++) {
        const wCount = C.readVarInt(bytes, off);
        off = wCount.next;
        const witness = [];
        for (let j = 0; j < wCount.value; j++) {
          const itemLen = C.readVarInt(bytes, off);
          off = itemLen.next;
          witness.push(bytes.slice(off, off + itemLen.value));
          off += itemLen.value;
        }
        inputs[i].witness = witness;
      }
    }

    if (off + 4 !== bytes.length) {
      throw new Error("Invalid transaction length (truncated or trailing bytes)");
    }
    const locktime = C.readUInt32LE(bytes, off);
    return { version, inputs, outputs, locktime };
  }

  // ---------------------------------------------------------------------------
  // BIP-143 SegWit v0 Sighash
  // ---------------------------------------------------------------------------
  function sighashSegwitV0(tx, inputIndex, scriptCode, amountSats, sighashType = SIGHASH_ALL) {
    const prevouts = [];
    const sequences = [];
    for (const inp of tx.inputs) {
      prevouts.push(C.reverseBytes(C.hexToBytes(inp.txid)), C.writeUInt32LE(inp.vout >>> 0));
      sequences.push(C.writeUInt32LE(inp.sequence >>> 0));
    }
    const hashPrevouts = C.hash256(C.concatBytes(...prevouts));
    const hashSequence = C.hash256(C.concatBytes(...sequences));

    const outs = [];
    for (const out of tx.outputs) {
      outs.push(
        C.writeUInt64LE(out.amount),
        C.encodeVarInt(out.scriptPubKey.length),
        out.scriptPubKey
      );
    }
    const hashOutputs = C.hash256(C.concatBytes(...outs));

    const inp = tx.inputs[inputIndex];
    const preimage = C.concatBytes(
      C.writeUInt32LE(tx.version >>> 0),
      hashPrevouts,
      hashSequence,
      C.reverseBytes(C.hexToBytes(inp.txid)),
      C.writeUInt32LE(inp.vout >>> 0),
      C.encodeVarInt(scriptCode.length),
      scriptCode,
      C.writeUInt64LE(amountSats),
      C.writeUInt32LE(inp.sequence >>> 0),
      hashOutputs,
      C.writeUInt32LE((tx.locktime || 0) >>> 0),
      C.writeUInt32LE(sighashType >>> 0)
    );
    return C.hash256(preimage);
  }

  // ---------------------------------------------------------------------------
  // BIP-174 PSBT v0 Encoder & Decoder
  // ---------------------------------------------------------------------------
  const PSBT_MAGIC = new Uint8Array([0x70, 0x73, 0x62, 0x74, 0xff]);

  function writePsbtKV(keyBytes, valBytes) {
    return C.concatBytes(
      C.encodeVarInt(keyBytes.length),
      keyBytes,
      C.encodeVarInt(valBytes.length),
      valBytes
    );
  }

  function encodePsbt(unsignedTx, inputMaps = [], outputMaps = []) {
    const parts = [PSBT_MAGIC];
    // Global map: 0x00 = PSBT_GLOBAL_UNSIGNED_TX
    const unsignedBytes = serializeTx(unsignedTx, false);
    parts.push(writePsbtKV(new Uint8Array([0x00]), unsignedBytes));
    parts.push(new Uint8Array([0x00])); // end global map

    // Input maps
    for (let i = 0; i < unsignedTx.inputs.length; i++) {
      const m = inputMaps[i] || {};
      if (m.nonWitnessUtxo) {
        parts.push(writePsbtKV(new Uint8Array([0x00]), m.nonWitnessUtxo));
      }
      if (m.witnessUtxo) {
        const utxoVal = C.concatBytes(
          C.writeUInt64LE(m.witnessUtxo.amount),
          C.encodeVarInt(m.witnessUtxo.scriptPubKey.length),
          m.witnessUtxo.scriptPubKey
        );
        parts.push(writePsbtKV(new Uint8Array([0x01]), utxoVal));
      }
      if (m.partialSigs && m.partialSigs.length) {
        for (const ps of m.partialSigs) {
          parts.push(writePsbtKV(C.concatBytes(new Uint8Array([0x02]), ps.pubKey), ps.signature));
        }
      }
      if (m.sighashType != null) {
        parts.push(writePsbtKV(new Uint8Array([0x03]), C.writeUInt32LE(m.sighashType)));
      }
      if (m.witnessScript) {
        parts.push(writePsbtKV(new Uint8Array([0x05]), m.witnessScript));
      }
      if (m.bip32Derivations && m.bip32Derivations.length) {
        for (const d of m.bip32Derivations) {
          const pubBytes = d.pubKey instanceof Uint8Array ? d.pubKey : C.hexToBytes(d.pubKey);
          const fpBytes = d.masterFingerprint instanceof Uint8Array
            ? d.masterFingerprint
            : C.hexToBytes(d.masterFingerprint);
          const valParts = [fpBytes];
          for (const idx of (d.path || [])) valParts.push(C.writeUInt32LE(idx >>> 0));
          parts.push(
            writePsbtKV(C.concatBytes(new Uint8Array([0x06]), pubBytes), C.concatBytes(...valParts))
          );
        }
      }
      parts.push(new Uint8Array([0x00])); // end input map
    }

    // Output maps
    for (let i = 0; i < unsignedTx.outputs.length; i++) {
      const m = outputMaps[i] || {};
      if (m.witnessScript) {
        parts.push(writePsbtKV(new Uint8Array([0x01]), m.witnessScript));
      }
      if (m.bip32Derivations && m.bip32Derivations.length) {
        for (const d of m.bip32Derivations) {
          const pubBytes = d.pubKey instanceof Uint8Array ? d.pubKey : C.hexToBytes(d.pubKey);
          const fpBytes = d.masterFingerprint instanceof Uint8Array
            ? d.masterFingerprint
            : C.hexToBytes(d.masterFingerprint);
          const valParts = [fpBytes];
          for (const idx of (d.path || [])) valParts.push(C.writeUInt32LE(idx >>> 0));
          parts.push(
            writePsbtKV(C.concatBytes(new Uint8Array([0x02]), pubBytes), C.concatBytes(...valParts))
          );
        }
      }
      parts.push(new Uint8Array([0x00])); // end output map
    }

    return C.concatBytes(...parts);
  }

  function decodePsbt(bytes) {
    if (bytes.length < 5 || !C.equalBytes(bytes.slice(0, 5), PSBT_MAGIC)) {
      throw new Error("Invalid PSBT magic header");
    }
    let off = 5;

    function readMap() {
      const entries = [];
      let terminated = false;
      while (off < bytes.length) {
        const kLen = C.readVarInt(bytes, off);
        off = kLen.next;
        if (kLen.value === 0) {
          terminated = true;
          break;
        }
        if (off + kLen.value > bytes.length) throw new Error("Truncated PSBT key");
        const key = bytes.slice(off, off + kLen.value);
        off += kLen.value;
        const vLen = C.readVarInt(bytes, off);
        off = vLen.next;
        if (off + vLen.value > bytes.length) throw new Error("Truncated PSBT value");
        const value = bytes.slice(off, off + vLen.value);
        off += vLen.value;
        entries.push({ type: key[0], keyData: key.slice(1), value });
      }
      if (!terminated) throw new Error("Unterminated PSBT map");
      return entries;
    }

    const globalEntries = readMap();
    const txEntry = globalEntries.find((e) => e.type === 0x00);
    if (!txEntry) throw new Error("PSBT missing unsigned transaction");
    const unsignedTx = parseTx(txEntry.value);

    const inputs = [];
    for (let i = 0; i < unsignedTx.inputs.length; i++) {
      const entries = readMap();
      const info = { partialSigs: [], bip32Derivations: [] };
      for (const e of entries) {
        if (e.type === 0x01) {
          const amount = C.readUInt64LE(e.value, 0);
          const sLen = C.readVarInt(e.value, 8);
          const scriptPubKey = e.value.slice(sLen.next, sLen.next + sLen.value);
          info.witnessUtxo = { amount, scriptPubKey };
        } else if (e.type === 0x00) {
          info.nonWitnessUtxo = e.value;
          const prevTx = parseTx(e.value);
          if (computeTxid(prevTx) !== unsignedTx.inputs[i].txid) {
            throw new Error(`PSBT input #${i + 1} nonWitnessUtxo txid mismatch`);
          }
          const prevOut = prevTx.outputs[unsignedTx.inputs[i].vout];
          if (!prevOut) throw new Error(`PSBT input #${i + 1} vout out of range in nonWitnessUtxo`);
          if (!info.witnessUtxo) info.witnessUtxo = prevOut;
        } else if (e.type === 0x02) {
          info.partialSigs.push({ pubKey: e.keyData, signature: e.value });
        } else if (e.type === 0x05) {
          info.witnessScript = e.value;
        } else if (e.type === 0x06) {
          const path = [];
          for (let p = 4; p + 4 <= e.value.length; p += 4) {
            path.push(C.readUInt32LE(e.value, p));
          }
          info.bip32Derivations.push({
            pubKey: e.keyData,
            pubKeyHex: C.bytesToHex(e.keyData),
            masterFingerprint: C.bytesToHex(e.value.slice(0, 4)),
            path,
          });
        }
      }
      inputs.push(info);
    }

    const outputs = [];
    for (let i = 0; i < unsignedTx.outputs.length; i++) {
      outputs.push(readMap());
    }

    return { unsignedTx, inputs, outputs };
  }

  function parsePsbtString(str) {
    const clean = str.trim();
    if (/^[0-9a-fA-F]+$/.test(clean) && clean.toLowerCase().startsWith("70736274ff")) {
      return decodePsbt(C.hexToBytes(clean));
    }
    return decodePsbt(C.base64ToBytes(clean));
  }

  // ---------------------------------------------------------------------------
  // Vault & Quarantine Witness Scripts
  // ---------------------------------------------------------------------------

  // BIP-67 lexicographically sorted 2-of-2 multisig witnessScript:
  // OP_2 <pub0> <pub1> OP_2 OP_CHECKMULTISIG
  function buildVault2of2Script(userPubBytes, ephemPubBytes) {
    const sorted = [userPubBytes, ephemPubBytes].sort(C.compareBytes);
    return {
      sortedKeys: sorted,
      witnessScript: C.concatBytes(
        new Uint8Array([0x52]), // OP_2
        C.pushData(sorted[0]),
        C.pushData(sorted[1]),
        new Uint8Array([0x52, 0xae]) // OP_2 OP_CHECKMULTISIG
      ),
    };
  }

  // Canonical Miniscript Quarantine Script (P2WSH):
  // Miniscript: wsh(or_i(and_v(v:pk(USER),older(CSV)),pk(EPHEM)))
  // Script:
  //   OP_IF
  //     <userPub> OP_CHECKSIGVERIFY
  //     <csvBlocks> OP_CHECKSEQUENCEVERIFY
  //   OP_ELSE
  //     <ephemPub> OP_CHECKSIG
  //   OP_ENDIF
  function buildQuarantineScript(userPubBytes, ephemPubBytes, csvBlocks) {
    if (!Number.isInteger(csvBlocks) || csvBlocks < 1 || csvBlocks > 65535) {
      throw new Error("Quarantine delay must be between 1 and 65,535 blocks");
    }
    return C.concatBytes(
      new Uint8Array([0x63]), // OP_IF
      C.pushData(userPubBytes),
      new Uint8Array([0xad]), // OP_CHECKSIGVERIFY
      C.pushScriptInt(csvBlocks),
      new Uint8Array([0xb2]), // OP_CHECKSEQUENCEVERIFY (leaves positive csvBlocks on stack = truthy)
      new Uint8Array([0x67]), // OP_ELSE
      C.pushData(ephemPubBytes),
      new Uint8Array([0xac]), // OP_CHECKSIG
      new Uint8Array([0x68]) // OP_ENDIF
    );
  }

  function formatScriptAsm(userPubHex, ephemPubHex, csvBlocks) {
    const uShort = userPubHex.slice(0, 10) + "..." + userPubHex.slice(-8);
    const eShort = ephemPubHex.slice(0, 10) + "..." + ephemPubHex.slice(-8);
    return {
      vault2of2: `OP_2 <${uShort}> <${eShort}> OP_2 OP_CHECKMULTISIG`,
      quarantine: `OP_IF <${uShort}> OP_CHECKSIGVERIFY ${csvBlocks} OP_CHECKSEQUENCEVERIFY OP_ELSE <${eShort}> OP_CHECKSIG OP_ENDIF`,
    };
  }

  function buildSlotDescriptors(userPubHex, ephemPubHex, csvBlocks, userOrigin = null) {
    let userKeyExpr = userPubHex.toLowerCase();
    if (userOrigin && userOrigin.masterFingerprint && Array.isArray(userOrigin.path) && userOrigin.path.length) {
      const pathStr = C.formatDerivationPath(userOrigin.path);
      userKeyExpr = `[${String(userOrigin.masterFingerprint).toLowerCase()}/${pathStr}]${userKeyExpr}`;
    }
    const ephemKeyExpr = ephemPubHex.toLowerCase();
    return {
      vaultDescriptor: C.addDescriptorChecksum(`wsh(sortedmulti(2,${userKeyExpr},${ephemKeyExpr}))`),
      quarantineDescriptor: C.addDescriptorChecksum(
        `wsh(or_i(and_v(v:pk(${userKeyExpr}),older(${csvBlocks})),pk(${ephemKeyExpr})))`
      ),
    };
  }

  // ---------------------------------------------------------------------------
  // Multi-Slot Pre-Signed Vault Creator (1 UTXO or Whole Wallet -> 1..N Slots)
  // ---------------------------------------------------------------------------
  function createVaultPackage(params) {
    const {
      network = "mainnet",
      utxos, // [{ txid, vout, amount, scriptPubKeyHex?, address?, bip32Derivations?, nonWitnessUtxoHex?, witnessScriptHex? }]
      userSpendPubHex, // 33-byte compressed hex pubkey from Coldcard/wallet
      userSpendOrigin = null, // Optional { masterFingerprint: "a1b2c3d4", path: [0x80000054, ...] } for Coldcard/SeedSigner PSBT signing
      clawbackAddress, // Destination bunker address (e.g., SeedSigner)
      changeAddress = null,
      csvBlocks = 1008, // Default 7 days (1,008 blocks)
      slotDelays = null, // Optional per-slot CSV block delays, e.g. [432, 2016, 12960]
      fundingFeeRate = 5, // sat/vB
      unvaultFeeRate = 15, // sat/vB
      slotAmounts = null, // Optional array of sat amounts (multi-slot). If null -> 1 slot (max)
      extraEntropy = null,
      label = "Primary Vault",
      clawbackTiers = DEFAULT_CLAWBACK_TIERS,
    } = params;

    if (!utxos || utxos.length === 0) throw new Error("At least one funding UTXO is required");
    C.getNetwork(network); // Throws on unknown network
    if (!Number.isFinite(Number(fundingFeeRate)) || Number(fundingFeeRate) < 1) {
      throw new Error("Funding fee rate must be a finite number >= 1 sat/vB");
    }
    if (!Number.isFinite(Number(unvaultFeeRate)) || Number(unvaultFeeRate) < 1) {
      throw new Error("Unvault fee rate must be a finite number >= 1 sat/vB");
    }
    const userPubBytes = C.hexToBytes(userSpendPubHex);
    if (!C.isValidCompressedPubKey(userPubBytes)) {
      throw new Error("Invalid 33-byte compressed user spending public key");
    }
    const clawbackSpk = C.addressToScriptPubKey(clawbackAddress, network);

    // Prevent clawing back to the exact same key (P2WPKH, P2PKH, or P2SH-P2WPKH) as Primary Spend Key
    const userPkh = C.hash160(userPubBytes);
    const primarySelfAddr = C.p2wpkhAddressFromPubKey(userPubBytes, network);
    const selfP2wpkhSpk = C.concatBytes(new Uint8Array([0x00, 0x14]), userPkh);
    const selfP2pkhSpk = C.concatBytes(new Uint8Array([0x76, 0xa9, 0x14]), userPkh, new Uint8Array([0x88, 0xac]));
    const selfP2shP2wpkhSpk = C.concatBytes(new Uint8Array([0xa9, 0x14]), C.hash160(selfP2wpkhSpk), new Uint8Array([0x87]));
    if (
      C.equalBytes(clawbackSpk, selfP2wpkhSpk) ||
      C.equalBytes(clawbackSpk, selfP2pkhSpk) ||
      C.equalBytes(clawbackSpk, selfP2shP2wpkhSpk)
    ) {
      throw new Error(
        "Clawback Bunker Address belongs to your Primary Spending Key! Your bunker must belong to a completely separate seed/device."
      );
    }

    // Resolve UTXO scripts, enforce Native SegWit ONLY & block duplicate outpoints
    let totalIn = 0;
    const seenOutpoints = new Set();
    const resolvedUtxos = utxos.map((u, idx) => {
      if (!u.txid || !/^[0-9a-fA-F]{64}$/.test(u.txid.trim())) {
        throw new Error(`UTXO #${idx + 1} has an invalid 64-char txid`);
      }
      const normTxid = u.txid.trim().toLowerCase();
      const normVout = Number(u.vout) >>> 0;
      const outKey = `${normTxid}:${normVout}`;
      if (seenOutpoints.has(outKey)) {
        throw new Error(`Duplicate funding UTXO detected (${normTxid.slice(0, 12)}…:${normVout})`);
      }
      seenOutpoints.add(outKey);
      const amt = Math.round(Number(u.amount));
      if (!Number.isFinite(amt) || amt <= DUST_LIMIT) {
        throw new Error(`UTXO #${idx + 1} amount must be > ${DUST_LIMIT} sats`);
      }
      let spk;
      if (u.scriptPubKeyHex) {
        spk = C.hexToBytes(u.scriptPubKeyHex);
      } else if (u.address) {
        spk = C.addressToScriptPubKey(u.address, network);
      } else {
        // Default to P2WPKH of userSpendPubBytes if omitted
        spk = C.addressToScriptPubKey(primarySelfAddr, network);
      }
      if (!C.isNativeSegwitScriptPubKey(spk)) {
        throw new Error(
          `UTXO #${idx + 1} is NOT Native SegWit (bc1q/bc1p/tb1q/tb1p). Legacy 1... and 3... inputs change funding TXID when signed and would invalidate pre-signed vaults.`
        );
      }
      totalIn += amt;
      return {
        txid: normTxid,
        vout: normVout,
        amount: amt,
        scriptPubKey: spk,
        bip32Derivations: u.bip32Derivations || [],
        nonWitnessUtxo: u.nonWitnessUtxoHex ? C.hexToBytes(u.nonWitnessUtxoHex) : null,
        witnessScript: u.witnessScriptHex ? C.hexToBytes(u.witnessScriptHex) : null,
      };
    });

    // Determine slot count & funding fee (only reserve 31 vB for change output if change will actually exist)
    const numSlots = slotAmounts && slotAmounts.length > 0 ? slotAmounts.length : 1;
    const baseFundingVsize = Math.ceil(11 + resolvedUtxos.length * 68 + numSlots * 43);
    const noChangeFee = Math.max(200, Math.ceil(baseFundingVsize * fundingFeeRate));
    let fundingFee = noChangeFee;
    if (slotAmounts && slotAmounts.length > 0 && changeAddress) {
      const requestedSum = slotAmounts.reduce((a, b) => a + Math.round(Number(b)), 0);
      if (totalIn - noChangeFee - requestedSum >= DUST_LIMIT) {
        fundingFee = Math.max(200, Math.ceil((baseFundingVsize + 31) * fundingFeeRate));
      }
    }
    const availableForVault = totalIn - fundingFee;
    if (availableForVault < 50000) {
      throw new Error(
        `Available balance (${availableForVault} sats after ${fundingFee} sat fee) is too small for a vault with multi-tier clawbacks (minimum 50,000 sats)`
      );
    }

    let finalSlotAmounts;
    let changeAmount = 0;
    if (slotAmounts && slotAmounts.length > 0) {
      finalSlotAmounts = slotAmounts.map((s, idx) => {
        const n = Math.round(Number(s));
        if (!Number.isFinite(n) || n < 40000) {
          throw new Error(`Vault slot #${idx + 1} (${s} sats) must be a finite amount >= 40,000 sats`);
        }
        return n;
      });
      const sumSlots = finalSlotAmounts.reduce((a, b) => a + b, 0);
      if (sumSlots > availableForVault) {
        throw new Error(`Requested vault slots (${sumSlots} sats) exceed available balance (${availableForVault} sats)`);
      }
      changeAmount = availableForVault - sumSlots;
      if (changeAmount > 0 && changeAmount < DUST_LIMIT) {
        // Fold sub-dust change into miner fee
        changeAmount = 0;
      }
      if (changeAmount >= DUST_LIMIT && !changeAddress) {
        throw new Error("A change address is required when vault slots do not sweep the full balance");
      }
    } else {
      finalSlotAmounts = [availableForVault];
    }

    // Validate all slot delays & change address BEFORE generating any ephemeral keys
    const resolvedSlotDelays = [];
    for (let i = 0; i < numSlots; i++) {
      const slotCsv =
        slotDelays && slotDelays[i] != null ? Math.round(Number(slotDelays[i])) : Math.round(Number(csvBlocks));
      if (!Number.isInteger(slotCsv) || slotCsv < 1 || slotCsv > 65535) {
        throw new Error(`Slot #${i + 1} quarantine delay (${slotCsv}) must be between 1 and 65,535 blocks`);
      }
      if (finalSlotAmounts[i] < 40000) {
        throw new Error(`Vault slot #${i + 1} (${finalSlotAmounts[i]} sats) must be at least 40,000 sats`);
      }
      resolvedSlotDelays.push(slotCsv);
    }
    const changeSpk = changeAmount >= DUST_LIMIT && changeAddress ? C.addressToScriptPubKey(changeAddress, network) : null;

    // Generate ephemeral keypair per slot inside try/finally so ANY throw wipes EVERY key in RAM!
    const ephemRecords = [];
    const fundingOutputs = [];
    const slots = [];
    const destructionReceipts = [];
    let fundingTxid = "";
    let fundingPsbtBytes = null;

    try {
      for (let i = 0; i < numSlots; i++) {
        const slotAmt = finalSlotAmounts[i];
        const slotCsv = resolvedSlotDelays[i];
        const priv = C.generatePrivateKey(extraEntropy);
        const pub = C.privToPub(priv);
        const vaultScriptObj = buildVault2of2Script(userPubBytes, pub);
        const vaultSpk = C.p2wshScriptPubKey(vaultScriptObj.witnessScript);
        const vaultAddr = C.p2wshAddress(vaultScriptObj.witnessScript, network);
        const quarantineScript = buildQuarantineScript(userPubBytes, pub, slotCsv);
        const quarantineSpk = C.p2wshScriptPubKey(quarantineScript);
        const quarantineAddr = C.p2wshAddress(quarantineScript, network);

        fundingOutputs.push({ amount: slotAmt, scriptPubKey: vaultSpk });
        ephemRecords.push({
          slotIndex: i,
          vout: i,
          amount: slotAmt,
          csvBlocks: slotCsv,
          priv,
          pub,
          vaultScript: vaultScriptObj.witnessScript,
          vaultSpk,
          vaultAddr,
          quarantineScript,
          quarantineSpk,
          quarantineAddr,
        });
      }

      if (changeSpk) {
        fundingOutputs.push({ amount: changeAmount, scriptPubKey: changeSpk });
      }

      // Construct deterministic unsigned Funding TX (Native SegWit -> txid 100% fixed before signing!)
      // Non-RBF (0xffffffff) prevents accidental wallet RBF fee-bumping that would change fundingTxid
      const fundingTx = {
        version: 2,
        inputs: resolvedUtxos.map((u) => ({
          txid: u.txid,
          vout: u.vout,
          scriptSig: new Uint8Array(0),
          sequence: 0xffffffff,
          witness: [],
        })),
        outputs: fundingOutputs,
        locktime: 0,
      };

      fundingTxid = computeTxid(fundingTx);
      const userPsbtDerivations =
        userSpendOrigin && userSpendOrigin.masterFingerprint && Array.isArray(userSpendOrigin.path) && userSpendOrigin.path.length
          ? [
              {
                pubKey: userPubBytes,
                masterFingerprint: String(userSpendOrigin.masterFingerprint).toLowerCase(),
                path: userSpendOrigin.path,
              },
            ]
          : undefined;

      fundingPsbtBytes = encodePsbt(
        fundingTx,
        resolvedUtxos.map((u) => ({
          witnessUtxo: { amount: u.amount, scriptPubKey: u.scriptPubKey },
          nonWitnessUtxo: u.nonWitnessUtxo || undefined,
          witnessScript: u.witnessScript || undefined,
          bip32Derivations: u.bip32Derivations && u.bip32Derivations.length ? u.bip32Derivations : undefined,
        })),
        fundingOutputs.map((_, idx) =>
          idx < numSlots
            ? { witnessScript: ephemRecords[idx].vaultScript, bip32Derivations: userPsbtDerivations }
            : {}
        )
      );

      for (const rec of ephemRecords) {
        const unvaultFee = Math.max(300, Math.ceil(UNVAULT_VSIZE * unvaultFeeRate));
        const quarantineAmount = rec.amount - unvaultFee;
        if (quarantineAmount <= DUST_LIMIT) {
          throw new Error(`Slot #${rec.slotIndex + 1} too small after unvault fee`);
        }

        // 1. Unvault TX (Vault 2-of-2 -> Quarantine CSV P2WSH)
        const unvaultTx = {
          version: 2,
          inputs: [
            {
              txid: fundingTxid,
              vout: rec.vout,
              scriptSig: new Uint8Array(0),
              sequence: 0xfffffffd,
              witness: [],
            },
          ],
          outputs: [{ amount: quarantineAmount, scriptPubKey: rec.quarantineSpk }],
          locktime: 0,
        };
        const unvaultTxid = computeTxid(unvaultTx);
        const unvaultSighash = sighashSegwitV0(unvaultTx, 0, rec.vaultScript, rec.amount, SIGHASH_ALL);
        const ephemUnvaultDer = C.ecdsaSignDer(rec.priv, unvaultSighash);
        const ephemUnvaultSig = C.concatBytes(ephemUnvaultDer, new Uint8Array([SIGHASH_ALL]));

        // Verify ephemeral unvault signature immediately
        if (!C.ecdsaVerifyDer(rec.pub, unvaultSighash, ephemUnvaultDer)) {
          throw new Error("Internal verification failed: ephemeral unvault signature invalid");
        }

        // Build BIP-174 Partial PSBT for Unvault TX (user's Coldcard adds the 2nd signature)
        const unvaultPartialPsbt = encodePsbt(
          unvaultTx,
          [
            {
              witnessUtxo: { amount: rec.amount, scriptPubKey: rec.vaultSpk },
              witnessScript: rec.vaultScript,
              sighashType: SIGHASH_ALL,
              partialSigs: [{ pubKey: rec.pub, signature: ephemUnvaultSig }],
              bip32Derivations: userPsbtDerivations,
            },
          ],
          [{ witnessScript: rec.quarantineScript }]
        );

        // 2. Multi-Tier Pre-Signed Finalized Emergency Clawback TXs (15 / 50 / 200 / 500 sat/vB)
        const estClawbackVsize = 99 + clawbackSpk.length; // ~121 vB for P2WPKH, ~133 vB for P2TR/P2WSH
        const clawbacks = {};
        for (const tier of clawbackTiers) {
          const cbFee = Math.max(300, Math.ceil(estClawbackVsize * tier.rate));
          const cbAmount = quarantineAmount - cbFee;
          // Skip ultra-high fee tiers (e.g. 500 sat/vB) if they would consume >35% of a small slot
          if (cbAmount <= DUST_LIMIT) continue;
          if (tier.id === "extreme" && cbFee > quarantineAmount * 0.35) continue;

          const cbTx = {
            version: 2,
            inputs: [
              {
                txid: unvaultTxid,
                vout: 0,
                scriptSig: new Uint8Array(0),
                sequence: 0xfffffffd, // RBF replaceable by higher tier
                witness: [],
              },
            ],
            outputs: [{ amount: cbAmount, scriptPubKey: clawbackSpk }],
            locktime: 0,
          };

          const cbSighash = sighashSegwitV0(cbTx, 0, rec.quarantineScript, quarantineAmount, SIGHASH_ALL);
          const cbDer = C.ecdsaSignDer(rec.priv, cbSighash);
          const cbSig = C.concatBytes(cbDer, new Uint8Array([SIGHASH_ALL]));

          if (!C.ecdsaVerifyDer(rec.pub, cbSighash, cbDer)) {
            throw new Error(`Internal verification failed: clawback (${tier.id}) signature invalid`);
          }

          // OP_ELSE witness stack: [ <sig_ephem>, <empty>, <quarantineScript> ]
          cbTx.inputs[0].witness = [cbSig, new Uint8Array(0), rec.quarantineScript];
          const cbRawBytes = serializeTx(cbTx, true);
          const actualVsize = computeTxVsize(cbTx);

          clawbacks[tier.id] = {
            tier: tier.id,
            label: tier.label,
            targetRate: tier.rate,
            actualRate: Number((cbFee / actualVsize).toFixed(1)),
            feeSats: cbFee,
            outputSats: cbAmount,
            vsize: actualVsize,
            txid: computeTxid(cbTx),
            rawHex: C.bytesToHex(cbRawBytes),
          };
        }

        if (!clawbacks.standard) {
          throw new Error(`Slot #${rec.slotIndex + 1} could not build standard clawback tx`);
        }

        const ephemPubHex = C.bytesToHex(rec.pub);
        const descriptors = buildSlotDescriptors(userSpendPubHex.toLowerCase(), ephemPubHex, rec.csvBlocks, userSpendOrigin);
        slots.push({
          slotIndex: rec.slotIndex,
          fundingOutpoint: `${fundingTxid}:${rec.vout}`,
          vout: rec.vout,
          vaultAmountSats: rec.amount,
          vaultAddress: rec.vaultAddr,
          vaultWitnessScriptHex: C.bytesToHex(rec.vaultScript),
          quarantineAddress: rec.quarantineAddr,
          quarantineAmountSats: quarantineAmount,
          quarantineWitnessScriptHex: C.bytesToHex(rec.quarantineScript),
          ephemeralPubKeyHex: ephemPubHex,
          userSpendPubKeyHex: userSpendPubHex.toLowerCase(),
          userSpendOrigin: userSpendOrigin || null,
          csvBlocks: rec.csvBlocks,
          unvaultTxid,
          unvaultFeeSats: unvaultFee,
          unvaultUnsignedHex: C.bytesToHex(serializeTx(unvaultTx, false)),
          unvaultEphemSigHex: C.bytesToHex(ephemUnvaultSig),
          unvaultPartialPsbtBase64: C.bytesToBase64(unvaultPartialPsbt),
          clawbacks,
          descriptors,
          asm: formatScriptAsm(userSpendPubHex.toLowerCase(), ephemPubHex, rec.csvBlocks),
        });
      }
    } finally {
      // PERMANENTLY DESTROY EVERY EPHEMERAL PRIVATE KEY IN RAM
      for (const rec of ephemRecords) {
        C.wipeBytes(rec.priv);
        const allZero = rec.priv.every((b) => b === 0);
        destructionReceipts.push({
          slotIndex: rec.slotIndex,
          ephemeralPubKeyHex: C.bytesToHex(rec.pub),
          zeroed: allZero,
          wipedBufferHash: C.bytesToHex(C.sha256(rec.priv)),
        });
      }
    }

    const actualFundingFee = totalIn - fundingOutputs.reduce((a, o) => a + o.amount, 0);
    const pkg = {
      schema: "clawback-vault/v1",
      createdAt: new Date().toISOString(),
      label,
      network,
      csvBlocks: resolvedSlotDelays[0],
      userSpendPubKeyHex: userSpendPubHex.toLowerCase(),
      clawbackAddress,
      changeAddress: changeAmount >= DUST_LIMIT ? changeAddress : null,
      totalVaultedSats: finalSlotAmounts.reduce((a, b) => a + b, 0),
      fundingFeeSats: actualFundingFee,
      fundingTxid,
      fundingPsbtBase64: C.bytesToBase64(fundingPsbtBytes),
      slots,
      keyDestruction: {
        allKeysZeroed: destructionReceipts.every((r) => r.zeroed),
        receipts: destructionReceipts,
      },
    };

    // Run independent full cryptographic self-audit before returning
    pkg.audit = verifyVaultPackage(pkg);
    if (!pkg.audit.valid) {
      throw new Error("Vault self-audit failed: " + pkg.audit.errors.join("; "));
    }
    return pkg;
  }

  // ---------------------------------------------------------------------------
  // Complete Unvault TX (For Simulator or When User Signs 2nd Half of 2-of-2)
  // ---------------------------------------------------------------------------
  function finalizeUnvaultWithUserPrivKey(slot, userPrivBytes) {
    const userPub = C.privToPub(userPrivBytes);
    const ephemPub = C.hexToBytes(slot.ephemeralPubKeyHex);
    const vaultScript = C.hexToBytes(slot.vaultWitnessScriptHex);
    const tx = parseTx(C.hexToBytes(slot.unvaultUnsignedHex));
    const sighash = sighashSegwitV0(tx, 0, vaultScript, slot.vaultAmountSats, SIGHASH_ALL);
    const userDer = C.ecdsaSignDer(userPrivBytes, sighash);
    const userSig = C.concatBytes(userDer, new Uint8Array([SIGHASH_ALL]));
    const ephemSig = C.hexToBytes(slot.unvaultEphemSigHex);

    // BIP-67 order matching witnessScript
    const userFirst = C.compareBytes(userPub, ephemPub) < 0;
    tx.inputs[0].witness = userFirst
      ? [new Uint8Array(0), userSig, ephemSig, vaultScript]
      : [new Uint8Array(0), ephemSig, userSig, vaultScript];

    return {
      txid: computeTxid(tx),
      rawHex: C.bytesToHex(serializeTx(tx, true)),
      vsize: computeTxVsize(tx),
    };
  }

  // Build Post-Quarantine Normal Spend PSBT (Path 1: OP_IF <csv> CSV DROP <user> CHECKSIG)
  function buildPostQuarantineSpendPsbt(slot, destinationAddress, network = "mainnet", feeRate = 10) {
    const destSpk = C.addressToScriptPubKey(destinationAddress, network);
    const fee = Math.max(250, Math.ceil(145 * feeRate));
    const outAmt = slot.quarantineAmountSats - fee;
    if (outAmt <= DUST_LIMIT) throw new Error("Quarantine output too small after fee");

    const spendTx = {
      version: 2, // REQUIRED for BIP-68 CSV
      inputs: [
        {
          txid: slot.unvaultTxid,
          vout: 0,
          scriptSig: new Uint8Array(0),
          sequence: slot.csvBlocks, // BIP-68 block-based relative timelock
          witness: [],
        },
      ],
      outputs: [{ amount: outAmt, scriptPubKey: destSpk }],
      locktime: 0,
    };

    const qScript = C.hexToBytes(slot.quarantineWitnessScriptHex);
    const qSpk = C.p2wshScriptPubKey(qScript);
    const spendDeriv =
      slot.userSpendOrigin && slot.userSpendOrigin.masterFingerprint && slot.userSpendOrigin.path && slot.userSpendPubKeyHex
        ? [
            {
              pubKey: C.hexToBytes(slot.userSpendPubKeyHex),
              masterFingerprint: slot.userSpendOrigin.masterFingerprint,
              path: slot.userSpendOrigin.path,
            },
          ]
        : undefined;
    const psbtBytes = encodePsbt(spendTx, [
      {
        witnessUtxo: { amount: slot.quarantineAmountSats, scriptPubKey: qSpk },
        witnessScript: qScript,
        sighashType: SIGHASH_ALL,
        bip32Derivations: spendDeriv,
      },
    ]);

    return {
      txid: computeTxid(spendTx),
      feeSats: fee,
      outputSats: outAmt,
      sequenceCsvBlocks: slot.csvBlocks,
      psbtBase64: C.bytesToBase64(psbtBytes),
      unsignedTx: spendTx,
    };
  }

  // Finalize Post-Quarantine Spend TX (for Simulator verification)
  function finalizeNormalSpendWithUserPrivKey(slot, userPrivBytes, destinationAddress, network = "mainnet", feeRate = 10) {
    const built = buildPostQuarantineSpendPsbt(slot, destinationAddress, network, feeRate);
    const qScript = C.hexToBytes(slot.quarantineWitnessScriptHex);
    const tx = built.unsignedTx;
    const sighash = sighashSegwitV0(tx, 0, qScript, slot.quarantineAmountSats, SIGHASH_ALL);
    const userDer = C.ecdsaSignDer(userPrivBytes, sighash);
    const userSig = C.concatBytes(userDer, new Uint8Array([SIGHASH_ALL]));

    // OP_IF witness stack: [ <sig_user>, <0x01>, <quarantineScript> ]
    tx.inputs[0].witness = [userSig, new Uint8Array([0x01]), qScript];
    return {
      txid: computeTxid(tx),
      rawHex: C.bytesToHex(serializeTx(tx, true)),
      feeSats: built.feeSats,
      outputSats: built.outputSats,
      vsize: computeTxVsize(tx),
    };
  }

  // ---------------------------------------------------------------------------
  // Independent Cryptographic Vault Package Verifier
  // ---------------------------------------------------------------------------
  function verifyVaultPackage(pkg) {
    const errors = [];
    const checks = [];

    try {
      if (!pkg || typeof pkg !== "object") {
        errors.push("Empty vault package");
        return { valid: false, checks, errors };
      }

      // Strict network validation (never allow unknown networks to fall back to mainnet)
      C.getNetwork(pkg.network);
      if (!Array.isArray(pkg.slots) || pkg.slots.length === 0) {
        errors.push("Vault package contains no slots");
        return { valid: false, checks, errors };
      }

      // Support auditing Panic-Only watch packages (clawback-panic/v1) with full ECDSA + locktime checks
      if (pkg.schema === "clawback-panic/v1") {
        const expectedClawbackSpk = C.addressToScriptPubKey(pkg.clawbackAddress, pkg.network);
        checks.push(`Panic-Only Package · Network: ${pkg.network.toUpperCase()} · Funding TXID: ${String(pkg.fundingTxid || "").slice(0, 12)}…`);
        for (const slot of pkg.slots) {
          if (!Number.isInteger(slot.slotIndex) || slot.slotIndex < 0) {
            errors.push("Invalid slotIndex in panic package");
            continue;
          }
          if (!Number.isInteger(slot.csvBlocks) || slot.csvBlocks < 1 || slot.csvBlocks > 65535) {
            errors.push(`Slot #${slot.slotIndex + 1}: Invalid csvBlocks`);
          }
          let verifiedTiers = 0;
          for (const tierKey of Object.keys(slot.clawbacks || {})) {
            const cb = slot.clawbacks[tierKey];
            const cbTx = parseTx(C.hexToBytes(cb.rawHex));
            if (cbTx.inputs.length !== 1 || cbTx.outputs.length !== 1) {
              errors.push(`Slot #${slot.slotIndex + 1} (${tierKey}): Clawback TX must have 1 input and 1 output`);
              continue;
            }
            if (cbTx.locktime !== 0) {
              errors.push(`Slot #${slot.slotIndex + 1} (${tierKey}): Clawback TX has non-zero nLockTime (${cbTx.locktime})`);
            }
            if (cbTx.inputs[0].txid !== slot.unvaultTxid || cbTx.inputs[0].vout !== 0) {
              errors.push(`Slot #${slot.slotIndex + 1} (${tierKey}): Clawback input does not match unvaultTxid`);
            }
            if (!C.equalBytes(cbTx.outputs[0].scriptPubKey, expectedClawbackSpk)) {
              errors.push(`Slot #${slot.slotIndex + 1} (${tierKey}): Clawback output does NOT match bunker address`);
            }
            if (cbTx.outputs[0].amount !== cb.outputSats || cb.outputSats <= DUST_LIMIT || cb.outputSats >= slot.quarantineAmountSats) {
              errors.push(`Slot #${slot.slotIndex + 1} (${tierKey}): Clawback output amount mismatch or out of range`);
            }
            if (computeTxid(cbTx) !== cb.txid) {
              errors.push(`Slot #${slot.slotIndex + 1} (${tierKey}): Clawback TXID mismatch`);
            }
            const w = cbTx.inputs[0].witness;
            if (!w || w.length !== 3 || w[1].length !== 0 || w[0].length < 10 || w[0][w[0].length - 1] !== SIGHASH_ALL) {
              errors.push(`Slot #${slot.slotIndex + 1} (${tierKey}): Invalid OP_ELSE clawback witness or sighash`);
              continue;
            }
            const qScript = w[2];
            if (C.p2wshAddress(qScript, pkg.network) !== slot.quarantineAddress) {
              errors.push(`Slot #${slot.slotIndex + 1} (${tierKey}): Witness script hash does not match quarantineAddress`);
            }
            // Extract ephemPub from canonical OP_ELSE tail: OP_ELSE (1) + 0x21 (1) + ephemPub (33) + OP_CHECKSIG (1) + OP_ENDIF (1) = 37 bytes
            const tail = qScript.length - 37;
            if (tail < 37 || qScript[tail] !== 0x67 || qScript[tail + 1] !== 0x21 || qScript[qScript.length - 2] !== 0xac || qScript[qScript.length - 1] !== 0x68) {
              errors.push(`Slot #${slot.slotIndex + 1} (${tierKey}): Quarantine witness script is not canonical Miniscript`);
              continue;
            }
            const ephemPub = qScript.slice(tail + 2, tail + 35);
            const cbSighash = sighashSegwitV0(cbTx, 0, qScript, slot.quarantineAmountSats, SIGHASH_ALL);
            if (!C.isValidCompressedPubKey(ephemPub) || !C.ecdsaVerifyDer(ephemPub, cbSighash, w[0].slice(0, -1), true)) {
              errors.push(`Slot #${slot.slotIndex + 1} (${tierKey}): Clawback ECDSA signature INVALID`);
            } else {
              verifiedTiers++;
            }
          }
          if (verifiedTiers === 0) errors.push(`Slot #${slot.slotIndex + 1}: No valid Clawback TXs found`);
          checks.push(`Slot #${slot.slotIndex + 1}: ${verifiedTiers} Clawback tier(s) ECDSA-verified & locked exclusively to bunker`);
        }
        return { valid: errors.length === 0, checks, errors, isPanicOnly: true };
      }

      if (pkg.schema !== "clawback-vault/v1") {
        errors.push("Unknown vault package schema");
        return { valid: false, checks, errors };
      }

      const fundingPsbt = parsePsbtString(pkg.fundingPsbtBase64);
      const calcFundingTxid = computeTxid(fundingPsbt.unsignedTx);
      if (calcFundingTxid !== pkg.fundingTxid) {
        errors.push("Funding PSBT txid mismatch");
      } else {
        checks.push(`Funding TXID verified (${calcFundingTxid.slice(0, 12)}…)`);
      }
      if (fundingPsbt.unsignedTx.locktime !== 0) {
        errors.push(`Funding TX has non-zero nLockTime (${fundingPsbt.unsignedTx.locktime})`);
      }

      // Enforce Native SegWit funding inputs, non-RBF sequence, and totalIn >= totalOut
      let sumIn = 0;
      for (let i = 0; i < fundingPsbt.inputs.length; i++) {
        const wUtxo = fundingPsbt.inputs[i].witnessUtxo;
        if (!wUtxo || !C.isNativeSegwitScriptPubKey(wUtxo.scriptPubKey)) {
          errors.push(`Funding input #${i + 1} is not Native SegWit — unsafe TXID malleability`);
        } else {
          sumIn += wUtxo.amount;
        }
        if (fundingPsbt.unsignedTx.inputs[i].sequence !== 0xffffffff) {
          errors.push(`Funding input #${i + 1} has RBF enabled (expected non-RBF 0xffffffff)`);
        }
      }
      const sumOut = fundingPsbt.unsignedTx.outputs.reduce((a, o) => a + o.amount, 0);
      if (sumIn < sumOut) {
        errors.push(`Funding outputs (${sumOut} sats) exceed inputs (${sumIn} sats)`);
      }
      checks.push(`All ${fundingPsbt.inputs.length} funding input(s) verified Native SegWit & non-RBF`);

      const expectedClawbackSpk = C.addressToScriptPubKey(pkg.clawbackAddress, pkg.network);
      const userPubBytes = C.hexToBytes(pkg.userSpendPubKeyHex);
      if (!C.isValidCompressedPubKey(userPubBytes)) {
        errors.push("Invalid 33-byte compressed userSpendPubKeyHex");
        return { valid: false, checks, errors };
      }

      const seenVouts = new Set();
      for (const slot of pkg.slots) {
        if (!Number.isInteger(slot.slotIndex) || slot.slotIndex < 0) {
          errors.push("Invalid slotIndex");
          continue;
        }
        if (!Number.isInteger(slot.vout) || slot.vout < 0 || seenVouts.has(slot.vout)) {
          errors.push(`Slot #${slot.slotIndex + 1}: Duplicate or invalid vout`);
          continue;
        }
        seenVouts.add(slot.vout);

        const vScript = C.hexToBytes(slot.vaultWitnessScriptHex);
        const qScript = C.hexToBytes(slot.quarantineWitnessScriptHex);
        const ephemPub = C.hexToBytes(slot.ephemeralPubKeyHex);

        if (!C.isValidCompressedPubKey(ephemPub) || C.equalBytes(userPubBytes, ephemPub)) {
          errors.push(`Slot #${slot.slotIndex + 1}: Invalid or duplicate ephemeralPubKeyHex`);
          continue;
        }

        // CRITICAL: Verify 2-of-2 Vault script byte-for-byte against canonical BIP-67 2-of-2
        const expectedVScript = buildVault2of2Script(userPubBytes, ephemPub).witnessScript;
        if (!C.equalBytes(vScript, expectedVScript)) {
          errors.push(`Slot #${slot.slotIndex + 1}: Vault script does NOT match canonical BIP-67 2-of-2`);
        }

        // Verify canonical Miniscript Quarantine Script byte-for-byte
        const expectedQScript = buildQuarantineScript(userPubBytes, ephemPub, slot.csvBlocks);
        if (!C.equalBytes(qScript, expectedQScript)) {
          errors.push(`Slot #${slot.slotIndex + 1}: Quarantine script does not match canonical Miniscript`);
        }

        // Verify derived Vault & Quarantine addresses and fundingOutpoint
        if (C.p2wshAddress(vScript, pkg.network) !== slot.vaultAddress) {
          errors.push(`Slot #${slot.slotIndex + 1}: vaultAddress does not match vaultWitnessScript`);
        }
        if (C.p2wshAddress(qScript, pkg.network) !== slot.quarantineAddress) {
          errors.push(`Slot #${slot.slotIndex + 1}: quarantineAddress does not match quarantineWitnessScript`);
        }
        if (slot.fundingOutpoint !== `${calcFundingTxid}:${slot.vout}`) {
          errors.push(`Slot #${slot.slotIndex + 1}: fundingOutpoint mismatch`);
        }

        // Verify BIP-380 descriptors match BOTH exact body AND checksum
        if (slot.descriptors) {
          const expectedDesc = buildSlotDescriptors(
            pkg.userSpendPubKeyHex,
            slot.ephemeralPubKeyHex,
            slot.csvBlocks,
            slot.userSpendOrigin || null
          );
          if (slot.descriptors.vaultDescriptor !== expectedDesc.vaultDescriptor) {
            errors.push(`Slot #${slot.slotIndex + 1}: vaultDescriptor mismatch`);
          }
          if (slot.descriptors.quarantineDescriptor !== expectedDesc.quarantineDescriptor) {
            errors.push(`Slot #${slot.slotIndex + 1}: quarantineDescriptor mismatch`);
          }
        }

        // 1. Check Funding output matches Vault 2-of-2 P2WSH
        const fOut = fundingPsbt.unsignedTx.outputs[slot.vout];
        const expectedVSpk = C.p2wshScriptPubKey(vScript);
        if (!fOut || !C.equalBytes(fOut.scriptPubKey, expectedVSpk) || fOut.amount !== slot.vaultAmountSats) {
          errors.push(`Slot #${slot.slotIndex + 1}: Funding output does not match vault witnessScript`);
        }

        // 2. Check Unvault TX: strictly 1 input, 1 output, locktime 0, exact amount, valid Low-S ECDSA + SIGHASH_ALL
        const unvaultTx = parseTx(C.hexToBytes(slot.unvaultUnsignedHex));
        if (
          unvaultTx.version !== 2 ||
          unvaultTx.locktime !== 0 ||
          unvaultTx.inputs.length !== 1 ||
          unvaultTx.outputs.length !== 1 ||
          unvaultTx.inputs[0].txid !== calcFundingTxid ||
          unvaultTx.inputs[0].vout !== slot.vout
        ) {
          errors.push(`Slot #${slot.slotIndex + 1}: Unvault TX structure/outpoint/locktime invalid`);
        }
        const expectedQSpk = C.p2wshScriptPubKey(qScript);
        if (
          !C.equalBytes(unvaultTx.outputs[0].scriptPubKey, expectedQSpk) ||
          unvaultTx.outputs[0].amount !== slot.quarantineAmountSats ||
          slot.quarantineAmountSats <= DUST_LIMIT ||
          slot.quarantineAmountSats >= slot.vaultAmountSats
        ) {
          errors.push(`Slot #${slot.slotIndex + 1}: Unvault TX output script or amount invalid`);
        }
        const calcUnvaultTxid = computeTxid(unvaultTx);
        if (calcUnvaultTxid !== slot.unvaultTxid) {
          errors.push(`Slot #${slot.slotIndex + 1}: Unvault TXID mismatch`);
        }
        const uSighash = sighashSegwitV0(unvaultTx, 0, vScript, slot.vaultAmountSats, SIGHASH_ALL);
        const ephemSigFull = C.hexToBytes(slot.unvaultEphemSigHex);
        if (ephemSigFull.length < 10 || ephemSigFull[ephemSigFull.length - 1] !== SIGHASH_ALL) {
          errors.push(`Slot #${slot.slotIndex + 1}: Ephemeral Unvault signature missing SIGHASH_ALL`);
        } else if (!C.ecdsaVerifyDer(ephemPub, uSighash, ephemSigFull.slice(0, -1), true)) {
          errors.push(`Slot #${slot.slotIndex + 1}: Ephemeral Unvault ECDSA signature INVALID`);
        }

        // Verify Unvault Partial PSBT matches unvaultTx, vScript, and ephemeral partial sig
        const uPsbt = parsePsbtString(slot.unvaultPartialPsbtBase64);
        if (
          computeTxid(uPsbt.unsignedTx) !== calcUnvaultTxid ||
          !uPsbt.inputs[0].witnessScript ||
          !C.equalBytes(uPsbt.inputs[0].witnessScript, vScript) ||
          !uPsbt.inputs[0].partialSigs.some((ps) => C.equalBytes(ps.pubKey, ephemPub) && C.equalBytes(ps.signature, ephemSigFull))
        ) {
          errors.push(`Slot #${slot.slotIndex + 1}: Unvault Partial PSBT does not match verified Unvault TX`);
        }

        // 3. Check EVERY Clawback TX tier: 1-in 1-out, locktime 0, exact amount & txid, pays ONLY bunker, Low-S ECDSA
        let verifiedTiers = 0;
        for (const tierKey of Object.keys(slot.clawbacks || {})) {
          const cb = slot.clawbacks[tierKey];
          const cbTx = parseTx(C.hexToBytes(cb.rawHex));
          if (cbTx.inputs.length !== 1 || cbTx.outputs.length !== 1 || cbTx.locktime !== 0) {
            errors.push(`Slot #${slot.slotIndex + 1} (${tierKey}): Clawback TX structure or locktime invalid`);
            continue;
          }
          if (cbTx.inputs[0].txid !== calcUnvaultTxid || cbTx.inputs[0].vout !== 0) {
            errors.push(`Slot #${slot.slotIndex + 1} (${tierKey}): Clawback input does not spend Unvault TX`);
          }
          if (!C.equalBytes(cbTx.outputs[0].scriptPubKey, expectedClawbackSpk)) {
            errors.push(`Slot #${slot.slotIndex + 1} (${tierKey}): Clawback output does NOT match bunker address`);
          }
          if (cbTx.outputs[0].amount !== cb.outputSats || cb.outputSats <= DUST_LIMIT || cb.outputSats >= slot.quarantineAmountSats) {
            errors.push(`Slot #${slot.slotIndex + 1} (${tierKey}): Clawback output amount invalid`);
          }
          if (computeTxid(cbTx) !== cb.txid) {
            errors.push(`Slot #${slot.slotIndex + 1} (${tierKey}): Clawback TXID mismatch`);
          }
          const w = cbTx.inputs[0].witness;
          if (!w || w.length !== 3 || w[1].length !== 0 || !C.equalBytes(w[2], qScript) || w[0].length < 10 || w[0][w[0].length - 1] !== SIGHASH_ALL) {
            errors.push(`Slot #${slot.slotIndex + 1} (${tierKey}): Invalid OP_ELSE clawback witness stack`);
          } else {
            const cbSighash = sighashSegwitV0(cbTx, 0, qScript, slot.quarantineAmountSats, SIGHASH_ALL);
            if (!C.ecdsaVerifyDer(ephemPub, cbSighash, w[0].slice(0, -1), true)) {
              errors.push(`Slot #${slot.slotIndex + 1} (${tierKey}): Clawback ECDSA signature INVALID`);
            } else {
              verifiedTiers++;
            }
          }
        }
        if (verifiedTiers === 0) errors.push(`Slot #${slot.slotIndex + 1}: No valid Clawback TXs found`);
        checks.push(
          `Slot #${slot.slotIndex + 1}: 2-of-2 Vault, ${slot.csvBlocks}-block CSV Quarantine, Unvault PSBT & ${verifiedTiers} Clawback tier(s) verified`
        );
      }

      if (pkg.keyDestruction && pkg.keyDestruction.allKeysZeroed) {
        checks.push("Ephemeral vault key(s) confirmed zeroed in memory");
      }
    } catch (err) {
      errors.push(err.message || String(err));
    }

    return { valid: errors.length === 0, checks, errors };
  }

  // Export a safe Watch-Only / Panic-Button JSON (strips funding PSBT if user only wants watch + clawback)
  function exportPanicPackage(pkg) {
    return {
      schema: "clawback-panic/v1",
      label: pkg.label,
      network: pkg.network,
      csvBlocks: pkg.csvBlocks,
      clawbackAddress: pkg.clawbackAddress,
      fundingTxid: pkg.fundingTxid,
      slots: pkg.slots.map((s) => ({
        slotIndex: s.slotIndex,
        fundingOutpoint: s.fundingOutpoint || `${pkg.fundingTxid}:${s.vout}`,
        vout: s.vout,
        vaultAmountSats: s.vaultAmountSats,
        vaultAddress: s.vaultAddress,
        quarantineAddress: s.quarantineAddress,
        quarantineAmountSats: s.quarantineAmountSats,
        unvaultTxid: s.unvaultTxid,
        csvBlocks: s.csvBlocks,
        clawbacks: s.clawbacks,
      })),
    };
  }

  const ClawVault = {
    DUST_LIMIT,
    DEFAULT_CLAWBACK_TIERS,
    serializeTx,
    parseTx,
    computeTxid,
    computeTxVsize,
    sighashSegwitV0,
    encodePsbt,
    decodePsbt,
    parsePsbtString,
    buildVault2of2Script,
    buildQuarantineScript,
    createVaultPackage,
    finalizeUnvaultWithUserPrivKey,
    buildPostQuarantineSpendPsbt,
    finalizeNormalSpendWithUserPrivKey,
    verifyVaultPackage,
    exportPanicPackage,
  };

  global.ClawVault = ClawVault;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = ClawVault;
  }
})(typeof window !== "undefined" ? window : globalThis);

