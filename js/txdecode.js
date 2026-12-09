/* Bitline offline Raw Bitcoin Transaction & BIP174 PSBT decoder (zero network, client-side only). */
(function () {
  "use strict";
  var B = window.Bitline;

  var B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  var BECH = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
  var BECH_GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

  function hexToBytes(hex) {
    var s = String(hex || "").trim().replace(/\s+/g, "");
    if (!s || s.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(s)) throw new Error("Invalid hex string.");
    var out = new Uint8Array(s.length / 2);
    for (var i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
    return out;
  }
  function bytesToHex(b) {
    var s = "";
    for (var i = 0; i < b.length; i++) s += (b[i] < 16 ? "0" : "") + b[i].toString(16);
    return s;
  }
  function revHex(b) {
    var s = "";
    for (var i = b.length - 1; i >= 0; i--) s += (b[i] < 16 ? "0" : "") + b[i].toString(16);
    return s;
  }
  function b64ToBytes(str) {
    var clean = String(str || "").trim().replace(/\s+/g, "");
    var bin = atob(clean);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function sha256(bytes) {
    return crypto.subtle.digest("SHA-256", bytes).then(function (buf) { return new Uint8Array(buf); });
  }
  function hash256(bytes) { return sha256(bytes).then(sha256); }

  function base58Encode(bytes) {
    var zeros = 0;
    while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
    var digits = [0];
    for (var i = zeros; i < bytes.length; i++) {
      var carry = bytes[i];
      for (var j = 0; j < digits.length; j++) {
        carry += digits[j] << 8;
        digits[j] = carry % 58;
        carry = (carry / 58) | 0;
      }
      while (carry > 0) { digits.push(carry % 58); carry = (carry / 58) | 0; }
    }
    var out = "";
    for (var z = 0; z < zeros; z++) out += "1";
    for (var k = digits.length - 1; k >= 0; k--) out += B58[digits[k]];
    return out;
  }
  function base58Check(versionByte, payload) {
    var data = new Uint8Array(1 + payload.length);
    data[0] = versionByte;
    data.set(payload, 1);
    return hash256(data).then(function (h) {
      var full = new Uint8Array(data.length + 4);
      full.set(data, 0);
      full.set(h.subarray(0, 4), data.length);
      return base58Encode(full);
    });
  }

  function polymod(values) {
    var chk = 1;
    for (var p = 0; p < values.length; p++) {
      var top = chk >>> 25;
      chk = ((chk & 0x1ffffff) << 5) ^ values[p];
      for (var i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= BECH_GEN[i];
    }
    return chk;
  }
  function hrpExpand(hrp) {
    var ret = [];
    for (var i = 0; i < hrp.length; i++) ret.push(hrp.charCodeAt(i) >>> 5);
    ret.push(0);
    for (var j = 0; j < hrp.length; j++) ret.push(hrp.charCodeAt(j) & 31);
    return ret;
  }
  function convertBits(data, fromBits, toBits, pad) {
    var acc = 0, bits = 0, ret = [], maxv = (1 << toBits) - 1;
    for (var i = 0; i < data.length; i++) {
      acc = (acc << fromBits) | data[i];
      bits += fromBits;
      while (bits >= toBits) { bits -= toBits; ret.push((acc >>> bits) & maxv); }
    }
    if (pad && bits > 0) ret.push((acc << (toBits - bits)) & maxv);
    return ret;
  }
  function bech32Encode(hrp, version, program) {
    var data = [version].concat(convertBits(program, 8, 5, true));
    var spec = version === 0 ? 1 : 0x2bc830a3;
    var vals = hrpExpand(hrp).concat(data).concat([0, 0, 0, 0, 0, 0]);
    var mod = polymod(vals) ^ spec;
    var cs = [];
    for (var i = 0; i < 6; i++) cs.push((mod >>> (5 * (5 - i))) & 31);
    return hrp + "1" + data.concat(cs).map(function (d) { return BECH[d]; }).join("");
  }

  function asciiOf(bytes) {
    var out = "";
    for (var i = 0; i < bytes.length; i++) {
      var c = bytes[i];
      if (c >= 32 && c <= 126) out += String.fromCharCode(c);
      else if (out.length && out[out.length - 1] !== " ") out += " ";
    }
    return out.replace(/\s+/g, " ").trim().slice(0, 120);
  }

  function classifyScript(spk) {
    var len = spk.length, hex = bytesToHex(spk);
    // P2WPKH: OP_0 PUSH20 <20>
    if (len === 22 && spk[0] === 0x00 && spk[1] === 0x14) {
      return Promise.resolve({ type: "P2WPKH", address: bech32Encode("bc", 0, spk.subarray(2, 22)), hex: hex });
    }
    // P2WSH: OP_0 PUSH32 <32>
    if (len === 34 && spk[0] === 0x00 && spk[1] === 0x20) {
      return Promise.resolve({ type: "P2WSH", address: bech32Encode("bc", 0, spk.subarray(2, 34)), hex: hex });
    }
    // P2TR: OP_1 PUSH32 <32>
    if (len === 34 && spk[0] === 0x51 && spk[1] === 0x20) {
      return Promise.resolve({ type: "P2TR", address: bech32Encode("bc", 1, spk.subarray(2, 34)), hex: hex });
    }
    // P2PKH: OP_DUP OP_HASH160 PUSH20 <20> OP_EQUALVERIFY OP_CHECKSIG
    if (len === 25 && spk[0] === 0x76 && spk[1] === 0xa9 && spk[2] === 0x14 && spk[23] === 0x88 && spk[24] === 0xac) {
      return base58Check(0x00, spk.subarray(3, 23)).then(function (a) { return { type: "P2PKH", address: a, hex: hex }; });
    }
    // P2SH: OP_HASH160 PUSH20 <20> OP_EQUAL
    if (len === 23 && spk[0] === 0xa9 && spk[1] === 0x14 && spk[22] === 0x87) {
      return base58Check(0x05, spk.subarray(2, 22)).then(function (a) { return { type: "P2SH", address: a, hex: hex }; });
    }
    // OP_RETURN
    if (len >= 1 && spk[0] === 0x6a) {
      var payload = spk.subarray(1), data = payload;
      if (payload.length >= 1) {
        var op = payload[0];
        if (op >= 1 && op <= 75 && payload.length >= 1 + op) {
          data = payload.subarray(1, 1 + op);
        } else if (op === 0x4c && payload.length >= 2 && payload.length >= 2 + payload[1]) {
          data = payload.subarray(2, 2 + payload[1]);
        } else if (op === 0x4d && payload.length >= 3) {
          var l2 = payload[1] | (payload[2] << 8);
          if (payload.length >= 3 + l2) data = payload.subarray(3, 3 + l2);
        } else if (op === 0x4e && payload.length >= 5) {
          var l4 = (payload[1] | (payload[2] << 8) | (payload[3] << 16) | (payload[4] << 24)) >>> 0;
          if (payload.length >= 5 + l4) data = payload.subarray(5, 5 + l4);
        }
      }
      return Promise.resolve({ type: "OP_RETURN", address: "", opReturn: asciiOf(data), hex: hex });
    }
    return Promise.resolve({ type: "NONSTANDARD", address: "", hex: hex });
  }

  var MAX_INPUT_BYTES = 1048576; // 1 MiB cap to prevent client-side memory exhaustion
  var MAX_MONEY = 2100000000000000n; // 21,000,000 BTC in satoshis (fits safely in IEEE-754 integer range)

  function Reader(bytes) {
    this.b = bytes;
    this.o = 0;
  }
  Reader.prototype.left = function () { return this.b.length - this.o; };
  Reader.prototype.need = function (n) {
    if (!Number.isInteger(n) || n < 0 || this.o + n > this.b.length) throw new Error("Unexpected end of transaction data.");
  };
  Reader.prototype.u8 = function () { this.need(1); return this.b[this.o++]; };
  Reader.prototype.u16 = function () { this.need(2); var v = this.b[this.o] | (this.b[this.o + 1] << 8); this.o += 2; return v >>> 0; };
  Reader.prototype.u32 = function () {
    this.need(4);
    var v = (this.b[this.o] | (this.b[this.o + 1] << 8) | (this.b[this.o + 2] << 16) | (this.b[this.o + 3] << 24)) >>> 0;
    this.o += 4;
    return v;
  };
  Reader.prototype.u64Big = function () {
    var lo = BigInt(this.u32()), hi = BigInt(this.u32());
    return (hi << 32n) | lo;
  };
  Reader.prototype.amount = function () {
    var v = this.u64Big();
    if (v > MAX_MONEY) throw new Error("Output amount exceeds 21,000,000 BTC money range.");
    return v;
  };
  Reader.prototype.varint = function () {
    var f = this.u8();
    if (f < 0xfd) return f;
    if (f === 0xfd) {
      var v16 = this.u16();
      if (v16 < 0xfd) throw new Error("Non-canonical CompactSize integer.");
      return v16;
    }
    if (f === 0xfe) {
      var v32 = this.u32();
      if (v32 <= 0xffff) throw new Error("Non-canonical CompactSize integer.");
      return v32;
    }
    var v64 = this.u64Big();
    if (v64 <= 0xffffffffn) throw new Error("Non-canonical CompactSize integer.");
    if (v64 > BigInt(MAX_INPUT_BYTES)) throw new Error("CompactSize length exceeds maximum supported size.");
    return Number(v64);
  };
  Reader.prototype.slice = function (n) {
    this.need(n);
    var s = this.b.subarray(this.o, this.o + n);
    this.o += n;
    return s;
  };

  function concatBytes(parts) {
    var len = 0;
    for (var i = 0; i < parts.length; i++) len += parts[i].length;
    var out = new Uint8Array(len), pos = 0;
    for (var j = 0; j < parts.length; j++) { out.set(parts[j], pos); pos += parts[j].length; }
    return out;
  }

  function decodeRawTxBytes(bytes) {
    if (bytes.length > MAX_INPUT_BYTES) throw new Error("Transaction exceeds 1 MB decoder limit.");
    var r = new Reader(bytes);
    var verStart = r.o;
    var version = r.u32() | 0;
    var verBytes = bytes.subarray(verStart, r.o);

    var isSegwit = false;
    if (r.left() >= 2 && bytes[r.o] === 0x00) {
      if (bytes[r.o + 1] !== 0x01) throw new Error("Invalid SegWit flag byte (expected 0x01).");
      isSegwit = true;
      r.o += 2;
    }

    var bodyStart = r.o;
    var vinCount = r.varint();
    if (vinCount < 1 || vinCount > 10000) throw new Error("Implausible input count.");
    var vin = [], seenOutpoints = Object.create(null);
    for (var i = 0; i < vinCount; i++) {
      var prevHash = revHex(r.slice(32));
      var voutIdx = r.u32();
      var scriptLen = r.varint();
      var scriptSig = r.slice(scriptLen);
      var seq = r.u32();
      var isCoinbase = vinCount === 1 && /^0{64}$/.test(prevHash) && voutIdx === 0xffffffff;
      if (!isCoinbase) {
        var outKey = prevHash + ":" + voutIdx;
        if (seenOutpoints[outKey]) throw new Error("Duplicate transaction input outpoint.");
        seenOutpoints[outKey] = true;
      }
      vin.push({
        txid: prevHash,
        vout: voutIdx,
        scriptSigHex: bytesToHex(scriptSig),
        sequence: seq,
        isCoinbase: isCoinbase,
        rbf: !isCoinbase && seq < 0xfffffffe,
        witness: []
      });
    }

    var voutCount = r.varint();
    if (voutCount < 1 || voutCount > 10000) throw new Error("Implausible output count.");
    var rawVouts = [];
    var totalOutBig = 0n;
    for (var j = 0; j < voutCount; j++) {
      var valBig = r.amount();
      var spkLen = r.varint();
      var spk = r.slice(spkLen);
      totalOutBig += valBig;
      if (totalOutBig > MAX_MONEY) throw new Error("Total transaction output exceeds 21,000,000 BTC.");
      rawVouts.push({ value: Number(valBig), spk: spk });
    }
    var bodyEnd = r.o;

    if (isSegwit) {
      var anyWitness = false;
      for (var w = 0; w < vinCount; w++) {
        var stackCount = r.varint();
        if (stackCount > 1000) throw new Error("Implausible witness stack.");
        if (stackCount > 0) anyWitness = true;
        var items = [];
        for (var s = 0; s < stackCount; s++) {
          var ilen = r.varint();
          items.push(bytesToHex(r.slice(ilen)));
        }
        vin[w].witness = items;
      }
      if (!anyWitness) throw new Error("Non-canonical SegWit transaction with empty witness.");
    }

    var ltStart = r.o;
    var locktime = r.u32();
    var ltBytes = bytes.subarray(ltStart, r.o);
    if (r.left() !== 0) throw new Error("Trailing bytes after transaction (" + r.left() + " bytes).");

    var stripped = isSegwit ? concatBytes([verBytes, bytes.subarray(bodyStart, bodyEnd), ltBytes]) : bytes;
    var size = bytes.length;
    var baseSize = stripped.length;
    var weight = baseSize * 3 + size;
    var vsize = Math.ceil(weight / 4);
    var isRbf = vin.some(function (x) { return x.rbf; });

    return Promise.all([
      hash256(stripped).then(revHex),
      Promise.all(rawVouts.map(function (o) {
        return classifyScript(o.spk).then(function (sc) {
          return { value: o.value, type: sc.type, address: sc.address, opReturn: sc.opReturn || "", scriptHex: sc.hex };
        });
      }))
    ]).then(function (res) {
      return {
        kind: "tx",
        txid: res[0],
        version: version,
        isSegwit: isSegwit,
        isRbf: isRbf,
        locktime: locktime,
        locktimeLabel: locktime === 0 ? "None (0)" : locktime < 500000000 ? "Block " + locktime.toLocaleString("en-US") : new Date(locktime * 1000).toISOString().slice(0, 19).replace("T", " ") + " UTC",
        vin: vin,
        vout: res[1],
        totalOutSats: Number(totalOutBig),
        size: size,
        baseSize: baseSize,
        weight: weight,
        vsize: vsize
      };
    });
  }

  function readPsbtMap(r) {
    var entries = [], seen = Object.create(null), terminated = false;
    while (r.left() > 0) {
      var klen = r.varint();
      if (klen === 0) { terminated = true; break; }
      var key = r.slice(klen);
      var kHex = bytesToHex(key);
      if (seen[kHex]) throw new Error("Duplicate key in PSBT map.");
      seen[kHex] = true;
      var vlen = r.varint();
      var val = r.slice(vlen);
      entries.push({ type: key[0], key: key, val: val });
    }
    if (!terminated) throw new Error("Unterminated PSBT map (missing 0x00 separator).");
    return entries;
  }

  function isNativeSegwitSpk(spk) {
    return (spk.length === 22 && spk[0] === 0x00 && spk[1] === 0x14) ||
      (spk.length === 34 && spk[0] === 0x00 && spk[1] === 0x20) ||
      (spk.length === 34 && spk[0] === 0x51 && spk[1] === 0x20);
  }
  function isSegwitV0Program(spk) {
    return (spk.length === 22 && spk[0] === 0x00 && spk[1] === 0x14) ||
      (spk.length === 34 && spk[0] === 0x00 && spk[1] === 0x20);
  }
  function isValidDerSigWithHashType(val) {
    return val.length >= 9 && val.length <= 73 && val[0] === 0x30 && val[1] === val.length - 3;
  }
  function hash160(bytes) {
    if (window.BitlineXpub && window.BitlineXpub.ripemd160) {
      return sha256(bytes).then(window.BitlineXpub.ripemd160);
    }
    return Promise.resolve(null);
  }

  function decodePsbtBytes(bytes) {
    if (bytes.length > MAX_INPUT_BYTES) throw new Error("PSBT exceeds 1 MB decoder limit.");
    if (bytes.length < 10 || bytes[0] !== 0x70 || bytes[1] !== 0x73 || bytes[2] !== 0x62 || bytes[3] !== 0x74 || bytes[4] !== 0xff) {
      throw new Error("Not a valid PSBT (missing 0x70736274ff magic).");
    }
    var r = new Reader(bytes);
    r.o = 5;
    var globalMap = readPsbtMap(r);
    var unsignedBytes = null, psbtVersion = 0, xpubCount = 0;
    globalMap.forEach(function (kv) {
      if (kv.type === 0x00) {
        if (kv.key.length !== 1) throw new Error("Invalid PSBT_GLOBAL_UNSIGNED_TX key.");
        unsignedBytes = kv.val;
      } else if (kv.type === 0x01) {
        xpubCount++;
      } else if (kv.type === 0xfb) {
        if (kv.key.length !== 1 || kv.val.length !== 4) throw new Error("Invalid PSBT_GLOBAL_VERSION entry.");
        psbtVersion = (kv.val[0] | (kv.val[1] << 8) | (kv.val[2] << 16) | (kv.val[3] << 24)) >>> 0;
      }
    });
    if (psbtVersion !== 0 && unsignedBytes) {
      throw new Error("Invalid PSBT: version " + psbtVersion + " must not contain PSBT_GLOBAL_UNSIGNED_TX.");
    }
    if (!unsignedBytes) throw new Error("PSBT v2 without global unsigned tx is not supported yet.");
    return decodeRawTxBytes(unsignedBytes).then(function (tx) {
      if (tx.isSegwit) throw new Error("Invalid PSBT: global unsigned transaction must not contain witness data.");
      if (tx.vin.some(function (i) { return i.scriptSigHex.length > 0; })) {
        throw new Error("Invalid PSBT: global unsigned transaction must have empty scriptSigs.");
      }
      var inMaps = [], outMaps = [];
      for (var i = 0; i < tx.vin.length; i++) inMaps.push(readPsbtMap(r));
      for (var j = 0; j < tx.vout.length; j++) outMaps.push(readPsbtMap(r));
      if (r.left() !== 0) throw new Error("Trailing bytes after PSBT (" + r.left() + " bytes).");

      var inJobs = inMaps.map(function (map, idx) {
        var info = { value: null, type: "", address: "", signed: false, sigCount: 0, finalized: false, utxoVerified: false, sigsVerified: false };
        var witJob = null, nonWitJob = null, redeemScript = null;
        map.forEach(function (kv) {
          if (kv.type === 0x01) {
            if (kv.key.length !== 1) throw new Error("Invalid PSBT_IN_WITNESS_UTXO key.");
            // PSBT_IN_WITNESS_UTXO: 8-byte value + varint + scriptPubKey (exact length)
            var ur = new Reader(kv.val);
            var wVal = Number(ur.amount());
            var sl = ur.varint();
            var spk = ur.slice(sl);
            if (ur.left() !== 0) throw new Error("Trailing bytes in PSBT_IN_WITNESS_UTXO.");
            witJob = classifyScript(spk).then(function (sc) {
              return { value: wVal, type: sc.type, address: sc.address, scriptHex: sc.hex, spk: spk };
            });
          } else if (kv.type === 0x00) {
            if (kv.key.length !== 1) throw new Error("Invalid PSBT_IN_NON_WITNESS_UTXO key.");
            // PSBT_IN_NON_WITNESS_UTXO: full prev tx — MUST match input outpoint txid (BIP174 / CVE-2020-14199)
            nonWitJob = decodeRawTxBytes(kv.val).then(function (prevTx) {
              if (prevTx.txid !== tx.vin[idx].txid) {
                throw new Error("PSBT input #" + idx + " NON_WITNESS_UTXO txid mismatch (possible fee-spoofing attack).");
              }
              var po = prevTx.vout[tx.vin[idx].vout];
              if (!po) throw new Error("PSBT input #" + idx + " vout index out of range in NON_WITNESS_UTXO.");
              return { value: po.value, type: po.type, address: po.address, scriptHex: po.scriptHex };
            });
          } else if (kv.type === 0x04) {
            if (kv.key.length !== 1) throw new Error("Invalid PSBT_IN_REDEEM_SCRIPT key.");
            redeemScript = kv.val;
          } else if (kv.type === 0x02) {
            var validPub = (kv.key.length === 34 && (kv.key[1] === 0x02 || kv.key[1] === 0x03)) ||
              (kv.key.length === 66 && kv.key[1] === 0x04);
            if (!validPub || !isValidDerSigWithHashType(kv.val)) {
              throw new Error("Invalid PSBT_IN_PARTIAL_SIG entry on input #" + idx + ".");
            }
            info.signed = true;
            info.sigCount++;
          } else if (kv.type === 0x13) {
            if (kv.key.length !== 1 || (kv.val.length !== 64 && kv.val.length !== 65)) {
              throw new Error("Invalid PSBT_IN_TAP_KEY_SIG entry on input #" + idx + ".");
            }
            info.signed = true;
            info.sigCount++;
          } else if (kv.type === 0x14) {
            if (kv.key.length !== 65 || (kv.val.length !== 64 && kv.val.length !== 65)) {
              throw new Error("Invalid PSBT_IN_TAP_SCRIPT_SIG entry on input #" + idx + ".");
            }
            info.signed = true;
            info.sigCount++;
          } else if (kv.type === 0x07) {
            if (kv.key.length !== 1 || kv.val.length < 1) {
              throw new Error("Invalid PSBT_IN_FINAL_SCRIPTSIG entry on input #" + idx + ".");
            }
            info.signed = true;
            info.finalized = true;
          } else if (kv.type === 0x08) {
            if (kv.key.length !== 1 || kv.val.length < 1) {
              throw new Error("Invalid PSBT_IN_FINAL_SCRIPTWITNESS entry on input #" + idx + ".");
            }
            var wr = new Reader(kv.val);
            var wCount = wr.varint();
            if (wCount < 1 || wCount > 1000) throw new Error("Invalid PSBT_IN_FINAL_SCRIPTWITNESS stack on input #" + idx + ".");
            for (var wi = 0; wi < wCount; wi++) wr.slice(wr.varint());
            if (wr.left() !== 0) throw new Error("Trailing bytes in PSBT_IN_FINAL_SCRIPTWITNESS on input #" + idx + ".");
            info.signed = true;
            info.finalized = true;
          }
        });
        return Promise.all([witJob, nonWitJob]).then(function (pair) {
          var w = pair[0], nw = pair[1];
          if (w && nw && (w.value !== nw.value || w.scriptHex !== nw.scriptHex)) {
            throw new Error("PSBT input #" + idx + " WITNESS_UTXO and NON_WITNESS_UTXO disagree.");
          }
          // BIP174: WITNESS_UTXO without NON_WITNESS_UTXO is only valid for native SegWit or P2SH-wrapped SegWit (with matching redeemScript).
          if (w && !nw && !isNativeSegwitSpk(w.spk)) {
            if (w.type === "P2SH" && redeemScript && isSegwitV0Program(redeemScript)) {
              return hash160(redeemScript).then(function (h160) {
                if (!h160 || bytesToHex(h160) !== bytesToHex(w.spk.subarray(2, 22))) {
                  throw new Error("PSBT input #" + idx + " P2SH redeemScript does not match WITNESS_UTXO scriptPubKey.");
                }
                info.value = w.value; info.type = w.type; info.address = w.address; info.utxoVerified = false;
                return info;
              });
            }
            throw new Error("PSBT input #" + idx + " requires NON_WITNESS_UTXO for non-SegWit scripts.");
          }
          var u = nw || w;
          if (u) { info.value = u.value; info.type = u.type; info.address = u.address; info.utxoVerified = !!nw; }
          return info;
        });
      });

      var derivFlags = outMaps.map(function (map) {
        return map.some(function (kv) { return kv.type === 0x02 || kv.type === 0x07; }); // Unverified BIP32 / Taproot derivation metadata
      });

      return Promise.all(inJobs).then(function (inInfo) {
        var totalInBig = 0n, knownAll = inInfo.length > 0, allVerified = inInfo.length > 0, signedCount = 0;
        for (var k = 0; k < inInfo.length; k++) {
          if (inInfo[k].value == null) { knownAll = false; allVerified = false; }
          else {
            totalInBig += BigInt(inInfo[k].value);
            if (totalInBig > MAX_MONEY) throw new Error("Total PSBT input amount exceeds 21,000,000 BTC.");
            if (!inInfo[k].utxoVerified) allVerified = false;
          }
          if (inInfo[k].signed) signedCount++;
          tx.vin[k].prevValue = inInfo[k].value;
          tx.vin[k].prevType = inInfo[k].type;
          tx.vin[k].prevAddress = inInfo[k].address;
          tx.vin[k].signed = inInfo[k].signed;
          tx.vin[k].finalized = inInfo[k].finalized;
          tx.vin[k].utxoVerified = inInfo[k].utxoVerified;
          tx.vin[k].sigsVerified = false;
        }
        if (knownAll && totalInBig < BigInt(tx.totalOutSats)) {
          throw new Error("Invalid PSBT: total outputs exceed total inputs (negative fee).");
        }
        // Never mark outputs as verified change solely from PSBT derivation tags without checking against the user's own wallet keys.
        for (var m = 0; m < tx.vout.length; m++) {
          tx.vout[m].hasDerivation = !!derivFlags[m];
          tx.vout[m].isChange = false;
        }
        // Estimate signed vSize if unsigned (add typical SegWit/Taproot witness weight per input)
        var estVsize = tx.vsize;
        if (!tx.isSegwit && inInfo.some(function (x) { return x.type === "P2WPKH" || x.type === "P2TR"; })) {
          var witBytes = 2 + inInfo.reduce(function (s, x) { return s + (x.type === "P2TR" ? 66 : 108); }, 0);
          estVsize = Math.ceil((tx.baseSize * 4 + witBytes) / 4);
        }
        var totalIn = knownAll ? Number(totalInBig) : null;
        var feeSats = knownAll ? Number(totalInBig - BigInt(tx.totalOutSats)) : null;
        tx.kind = "psbt";
        tx.psbtVersion = psbtVersion;
        tx.xpubCount = xpubCount;
        tx.totalInSats = totalIn;
        tx.feeSats = feeSats;
        tx.feeVerified = knownAll && allVerified;
        tx.estVsize = estVsize;
        tx.feeRate = feeSats != null && estVsize > 0 ? feeSats / estVsize : null;
        tx.signedCount = signedCount;
        tx.sigsVerified = false;
        return tx;
      });
    });
  }

  function decodeAny(raw) {
    var s = String(raw || "").trim().replace(/\s+/g, "");
    if (!s) return Promise.reject(new Error("Paste a raw Bitcoin transaction (hex) or PSBT (base64 / hex)."));
    if (s.length > MAX_INPUT_BYTES * 2) return Promise.reject(new Error("Input exceeds 1 MB decoder limit."));
    if (/^cHNidP/i.test(s)) {
      try { return decodePsbtBytes(b64ToBytes(s)); }
      catch (e) { return Promise.reject(new Error(e.message || "Invalid base64 PSBT.")); }
    }
    if (/^70736274ff/i.test(s)) {
      try { return decodePsbtBytes(hexToBytes(s)); }
      catch (e) { return Promise.reject(new Error(e.message || "Invalid hex PSBT.")); }
    }
    if (/^[0-9a-fA-F]+$/.test(s)) {
      try { return decodeRawTxBytes(hexToBytes(s)); }
      catch (e) { return Promise.reject(new Error(e.message || "Invalid raw transaction hex.")); }
    }
    try {
      var b = b64ToBytes(s);
      if (b.length >= 5 && b[0] === 0x70 && b[1] === 0x73 && b[2] === 0x62 && b[3] === 0x74 && b[4] === 0xff) {
        return decodePsbtBytes(b);
      }
    } catch (e) {}
    return Promise.reject(new Error("Unrecognized format. Paste raw transaction hex or a BIP174 PSBT."));
  }

  // Verified minimal sample fixtures (1-in 2-out P2WPKH SegWit tx + matching 1-in 2-out BIP174 PSBT with witness UTXO)
  var SAMPLE_TX = "02000000000101" +
    "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f900000000000fdffffff" +
    "02" +
    "40420f0000000000160014751e76e8199196d454941c45d1b3a323f1433bd6" +
    "0000000000000000096a074269746c696e65" +
    "024730440220" + "11".repeat(32) + "0220" + "22".repeat(32) + "01210279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798" +
    "e0ee0d00";
  // Unsigned tx inside PSBT (same tx without witness) + witness_utxo of 1,002,500 sats (fee = 2,500 sats)
  var SAMPLE_UNSIGNED = "0200000001" +
    "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f900000000000fdffffff" +
    "02" +
    "40420f0000000000160014751e76e8199196d454941c45d1b3a323f1433bd6" +
    "0000000000000000096a074269746c696e65" +
    "e0ee0d00";
  var SAMPLE_WUTXO = "044c0f0000000000160014751e76e8199196d454941c45d1b3a323f1433bd6";
  function lenByte(h) { return ("0" + (h.length / 2).toString(16)).slice(-2); }
  var SAMPLE_PSBT_HEX = "70736274ff" +
    "0100" + lenByte(SAMPLE_UNSIGNED) + SAMPLE_UNSIGNED +
    "00" +
    "0101" + lenByte(SAMPLE_WUTXO) + SAMPLE_WUTXO +
    "00" + "00" + "00";
  var SAMPLE_PSBT = (function () {
    var b = hexToBytes(SAMPLE_PSBT_HEX), s = "";
    for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    return typeof btoa === "function" ? btoa(s) : SAMPLE_PSBT_HEX;
  })();

  window.BitlineTx = {
    decode: decodeAny,
    decodeRawTx: function (hex) { return decodeRawTxBytes(hexToBytes(hex)); },
    decodePsbt: function (s) { return decodeAny(s); },
    SAMPLE_TX: SAMPLE_TX,
    SAMPLE_PSBT: SAMPLE_PSBT,
    SAMPLE_PSBT_HEX: SAMPLE_PSBT_HEX
  };
  if (B) B.decodeTx = decodeAny;
})();
