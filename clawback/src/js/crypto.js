/* Clawback — Pure-JS Bitcoin Cryptography Engine (Offline, Zero Dependencies)
 * Implements: SHA-256, HASH256, RIPEMD-160, HASH160, HMAC-SHA256/512,
 * secp256k1 (Jacobian), RFC 6979 Low-S ECDSA sign/verify, Base58Check,
 * Bech32/Bech32m, BIP-32 public key derivation, and Bitcoin script/address codecs.
 */
(function (global) {
  "use strict";

  // ---------------------------------------------------------------------------
  // Byte & Encoding Utilities
  // ---------------------------------------------------------------------------
  function hexToBytes(hex) {
    const clean = hex.replace(/\s+/g, "").toLowerCase();
    if (clean.length % 2 !== 0 || !/^[0-9a-f]*$/.test(clean)) {
      throw new Error("Invalid hex string");
    }
    const out = new Uint8Array(clean.length / 2);
    for (let i = 0; i < out.length; i++) {
      out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
  }

  function bytesToHex(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i++) {
      s += bytes[i].toString(16).padStart(2, "0");
    }
    return s;
  }

  function concatBytes(...arrays) {
    let total = 0;
    for (const a of arrays) total += a.length;
    const out = new Uint8Array(total);
    let offset = 0;
    for (const a of arrays) {
      out.set(a, offset);
      offset += a.length;
    }
    return out;
  }

  function equalBytes(a, b) {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
    return diff === 0;
  }

  function compareBytes(a, b) {
    const len = Math.min(a.length, b.length);
    for (let i = 0; i < len; i++) {
      if (a[i] !== b[i]) return a[i] - b[i];
    }
    return a.length - b.length;
  }

  function reverseBytes(b) {
    const out = new Uint8Array(b.length);
    for (let i = 0; i < b.length; i++) out[i] = b[b.length - 1 - i];
    return out;
  }

  function wipeBytes(arr) {
    if (!arr || typeof arr.length !== "number") return;
    for (let i = 0; i < arr.length; i++) arr[i] = 0;
  }

  function utf8ToBytes(str) {
    return new TextEncoder().encode(str);
  }

  function bytesToBase64(bytes) {
    if (typeof Buffer !== "undefined") {
      return Buffer.from(bytes).toString("base64");
    }
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function base64ToBytes(b64) {
    const clean = b64.replace(/\s+/g, "");
    if (typeof Buffer !== "undefined") {
      return new Uint8Array(Buffer.from(clean, "base64"));
    }
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function writeUInt32LE(n) {
    const b = new Uint8Array(4);
    b[0] = n & 0xff;
    b[1] = (n >>> 8) & 0xff;
    b[2] = (n >>> 16) & 0xff;
    b[3] = (n >>> 24) & 0xff;
    return b;
  }

  function writeUInt32BE(n) {
    const b = new Uint8Array(4);
    b[0] = (n >>> 24) & 0xff;
    b[1] = (n >>> 16) & 0xff;
    b[2] = (n >>> 8) & 0xff;
    b[3] = n & 0xff;
    return b;
  }

  function readUInt32LE(b, off = 0) {
    return (b[off] | (b[off + 1] << 8) | (b[off + 2] << 16) | (b[off + 3] << 24)) >>> 0;
  }

  function readUInt32BE(b, off = 0) {
    return ((b[off] << 24) | (b[off + 1] << 16) | (b[off + 2] << 8) | b[off + 3]) >>> 0;
  }

  function writeUInt64LE(n) {
    const v = BigInt(n);
    const b = new Uint8Array(8);
    for (let i = 0; i < 8; i++) b[i] = Number((v >> BigInt(i * 8)) & 0xffn);
    return b;
  }

  function readUInt64LE(b, off = 0) {
    let v = 0n;
    for (let i = 0; i < 8; i++) v |= BigInt(b[off + i]) << BigInt(i * 8);
    return Number(v);
  }

  function encodeVarInt(n) {
    if (n < 0xfd) return new Uint8Array([n]);
    if (n <= 0xffff) return new Uint8Array([0xfd, n & 0xff, (n >> 8) & 0xff]);
    if (n <= 0xffffffff) return concatBytes(new Uint8Array([0xfe]), writeUInt32LE(n));
    return concatBytes(new Uint8Array([0xff]), writeUInt64LE(n));
  }

  function readVarInt(buf, off) {
    if (off < 0 || off >= buf.length) throw new Error("Unexpected EOF reading VarInt");
    const first = buf[off];
    if (first < 0xfd) return { value: first, next: off + 1 };
    if (first === 0xfd) {
      if (off + 3 > buf.length) throw new Error("Truncated uint16 VarInt");
      const val = buf[off + 1] | (buf[off + 2] << 8);
      if (val < 0xfd) throw new Error("Non-minimal VarInt");
      return { value: val, next: off + 3 };
    }
    if (first === 0xfe) {
      if (off + 5 > buf.length) throw new Error("Truncated uint32 VarInt");
      const val = readUInt32LE(buf, off + 1);
      if (val <= 0xffff) throw new Error("Non-minimal VarInt");
      return { value: val, next: off + 5 };
    }
    if (off + 9 > buf.length) throw new Error("Truncated uint64 VarInt");
    const val = readUInt64LE(buf, off + 1);
    if (val <= 0xffffffff) throw new Error("Non-minimal VarInt");
    return { value: val, next: off + 9 };
  }

  function pushData(data) {
    const len = data.length;
    if (len < 0x4c) return concatBytes(new Uint8Array([len]), data);
    if (len <= 0xff) return concatBytes(new Uint8Array([0x4c, len]), data);
    if (len <= 0xffff) return concatBytes(new Uint8Array([0x4d, len & 0xff, (len >> 8) & 0xff]), data);
    return concatBytes(new Uint8Array([0x4e]), writeUInt32LE(len), data);
  }

  // Minimal Bitcoin CScriptNum encoding (used for OP_CHECKSEQUENCEVERIFY)
  function encodeScriptNum(n) {
    if (n === 0) return new Uint8Array([]);
    const neg = n < 0;
    let abs = Math.abs(n);
    const out = [];
    while (abs > 0) {
      out.push(abs & 0xff);
      abs = Math.floor(abs / 256);
    }
    if (out[out.length - 1] & 0x80) {
      out.push(neg ? 0x80 : 0x00);
    } else if (neg) {
      out[out.length - 1] |= 0x80;
    }
    return new Uint8Array(out);
  }

  function pushScriptInt(n) {
    if (n === -1) return new Uint8Array([0x4f]); // OP_1NEGATE
    if (n === 0) return new Uint8Array([0x00]);
    if (n >= 1 && n <= 16) return new Uint8Array([0x50 + n]);
    return pushData(encodeScriptNum(n));
  }

  // ---------------------------------------------------------------------------
  // SHA-256 & HMAC-SHA256 / SHA-512 & HMAC-SHA512 & RIPEMD-160
  // ---------------------------------------------------------------------------
  const SHA256_K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);

  function rotr32(x, n) {
    return (x >>> n) | (x << (32 - n));
  }

  function sha256(msg) {
    const data = msg instanceof Uint8Array ? msg : utf8ToBytes(msg);
    const bitLen = data.length * 8;
    const padLen = ((data.length + 9 + 63) >> 6) << 6;
    const buf = new Uint8Array(padLen);
    buf.set(data);
    buf[data.length] = 0x80;
    const dv = new DataView(buf.buffer);
    dv.setUint32(padLen - 8, Math.floor(bitLen / 0x100000000), false);
    dv.setUint32(padLen - 4, bitLen >>> 0, false);

    let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
    let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
    const w = new Uint32Array(64);

    for (let off = 0; off < padLen; off += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
      for (let i = 16; i < 64; i++) {
        const s0 = rotr32(w[i - 15], 7) ^ rotr32(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        const s1 = rotr32(w[i - 2], 17) ^ rotr32(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (let i = 0; i < 64; i++) {
        const S1 = rotr32(e, 6) ^ rotr32(e, 11) ^ rotr32(e, 25);
        const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
        const S0 = rotr32(a, 2) ^ rotr32(a, 13) ^ rotr32(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0;
        d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
      h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
    }

    const out = new Uint8Array(32);
    const ov = new DataView(out.buffer);
    ov.setUint32(0, h0, false); ov.setUint32(4, h1, false);
    ov.setUint32(8, h2, false); ov.setUint32(12, h3, false);
    ov.setUint32(16, h4, false); ov.setUint32(20, h5, false);
    ov.setUint32(24, h6, false); ov.setUint32(28, h7, false);
    return out;
  }

  function hash256(msg) {
    return sha256(sha256(msg));
  }

  function hmacSha256(key, data) {
    let k = key.length > 64 ? sha256(key) : key;
    const ipad = new Uint8Array(64);
    const opad = new Uint8Array(64);
    ipad.fill(0x36);
    opad.fill(0x5c);
    for (let i = 0; i < k.length; i++) {
      ipad[i] ^= k[i];
      opad[i] ^= k[i];
    }
    return sha256(concatBytes(opad, sha256(concatBytes(ipad, data))));
  }

  // SHA-512 (BigInt — clean and compact for BIP-32 HMAC-SHA512)
  const MASK64 = 0xffffffffffffffffn;
  const SHA512_K = [
    0x428a2f98d728ae22n, 0x7137449123ef65cdn, 0xb5c0fbcfec4d3b2fn, 0xe9b5dba58189dbbcn,
    0x3956c25bf348b538n, 0x59f111f1b605d019n, 0x923f82a4af194f9bn, 0xab1c5ed5da6d8118n,
    0xd807aa98a3030242n, 0x12835b0145706fben, 0x243185be4ee4b28cn, 0x550c7dc3d5ffb4e2n,
    0x72be5d74f27b896fn, 0x80deb1fe3b1696b1n, 0x9bdc06a725c71235n, 0xc19bf174cf692694n,
    0xe49b69c19ef14ad2n, 0xefbe4786384f25e3n, 0x0fc19dc68b8cd5b5n, 0x240ca1cc77ac9c65n,
    0x2de92c6f592b0275n, 0x4a7484aa6ea6e483n, 0x5cb0a9dcbd41fbd4n, 0x76f988da831153b5n,
    0x983e5152ee66dfabn, 0xa831c66d2db43210n, 0xb00327c898fb213fn, 0xbf597fc7beef0ee4n,
    0xc6e00bf33da88fc2n, 0xd5a79147930aa725n, 0x06ca6351e003826fn, 0x142929670a0e6e70n,
    0x27b70a8546d22ffcn, 0x2e1b21385c26c926n, 0x4d2c6dfc5ac42aedn, 0x53380d139d95b3dfn,
    0x650a73548baf63den, 0x766a0abb3c77b2a8n, 0x81c2c92e47edaee6n, 0x92722c851482353bn,
    0xa2bfe8a14cf10364n, 0xa81a664bbc423001n, 0xc24b8b70d0f89791n, 0xc76c51a30654be30n,
    0xd192e819d6ef5218n, 0xd69906245565a910n, 0xf40e35855771202an, 0x106aa07032bbd1b8n,
    0x19a4c116b8d2d0c8n, 0x1e376c085141ab53n, 0x2748774cdf8eeb99n, 0x34b0bcb5e19b48a8n,
    0x391c0cb3c5c95a63n, 0x4ed8aa4ae3418acbn, 0x5b9cca4f7763e373n, 0x682e6ff3d6b2b8a3n,
    0x748f82ee5defb2fcn, 0x78a5636f43172f60n, 0x84c87814a1f0ab72n, 0x8cc702081a6439ecn,
    0x90befffa23631e28n, 0xa4506cebde82bde9n, 0xbef9a3f7b2c67915n, 0xc67178f2e372532bn,
    0xca273eceea26619cn, 0xd186b8c721c0c207n, 0xeada7dd6cde0eb1en, 0xf57d4f7fee6ed178n,
    0x06f067aa72176fban, 0x0a637dc5a2c898a6n, 0x113f9804bef90daen, 0x1b710b35131c471bn,
    0x28db77f523047d84n, 0x32caab7b40c72493n, 0x3c9ebe0a15c9bebcn, 0x431d67c49c100d4cn,
    0x4cc5d4becb3e42b6n, 0x597f299cfc657e2an, 0x5fcb6fab3ad6faecn, 0x6c44198c4a475817n,
  ];

  function rotr64(x, n) {
    return ((x >> BigInt(n)) | (x << BigInt(64 - n))) & MASK64;
  }

  function sha512(msg) {
    const data = msg instanceof Uint8Array ? msg : utf8ToBytes(msg);
    const padLen = ((data.length + 17 + 127) >> 7) << 7;
    const buf = new Uint8Array(padLen);
    buf.set(data);
    buf[data.length] = 0x80;
    const bitLen = BigInt(data.length) * 8n;
    for (let i = 0; i < 8; i++) {
      buf[padLen - 1 - i] = Number((bitLen >> BigInt(i * 8)) & 0xffn);
    }

    let h = [
      0x6a09e667f3bcc908n, 0xbb67ae8584caa73bn, 0x3c6ef372fe94f82bn, 0xa54ff53a5f1d36f1n,
      0x510e527fade682d1n, 0x9b05688c2b3e6c1fn, 0x1f83d9abfb41bd6bn, 0x5be0cd19137e2179n,
    ];
    const w = new Array(80);

    for (let off = 0; off < padLen; off += 128) {
      for (let i = 0; i < 16; i++) {
        let v = 0n;
        for (let j = 0; j < 8; j++) v = (v << 8n) | BigInt(buf[off + i * 8 + j]);
        w[i] = v;
      }
      for (let i = 16; i < 80; i++) {
        const s0 = rotr64(w[i - 15], 1) ^ rotr64(w[i - 15], 8) ^ (w[i - 15] >> 7n);
        const s1 = rotr64(w[i - 2], 19) ^ rotr64(w[i - 2], 61) ^ (w[i - 2] >> 6n);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) & MASK64;
      }
      let [a, b, c, d, e, f, g, hh] = h;
      for (let i = 0; i < 80; i++) {
        const S1 = rotr64(e, 14) ^ rotr64(e, 18) ^ rotr64(e, 41);
        const ch = (e & f) ^ ((~e & MASK64) & g);
        const t1 = (hh + S1 + ch + SHA512_K[i] + w[i]) & MASK64;
        const S0 = rotr64(a, 28) ^ rotr64(a, 34) ^ rotr64(a, 39);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) & MASK64;
        hh = g; g = f; f = e; e = (d + t1) & MASK64;
        d = c; c = b; b = a; a = (t1 + t2) & MASK64;
      }
      h = [
        (h[0] + a) & MASK64, (h[1] + b) & MASK64, (h[2] + c) & MASK64, (h[3] + d) & MASK64,
        (h[4] + e) & MASK64, (h[5] + f) & MASK64, (h[6] + g) & MASK64, (h[7] + hh) & MASK64,
      ];
    }

    const out = new Uint8Array(64);
    for (let i = 0; i < 8; i++) {
      for (let j = 0; j < 8; j++) {
        out[i * 8 + (7 - j)] = Number((h[i] >> BigInt(j * 8)) & 0xffn);
      }
    }
    return out;
  }

  function hmacSha512(key, data) {
    let k = key.length > 128 ? sha512(key) : key;
    const ipad = new Uint8Array(128);
    const opad = new Uint8Array(128);
    ipad.fill(0x36);
    opad.fill(0x5c);
    for (let i = 0; i < k.length; i++) {
      ipad[i] ^= k[i];
      opad[i] ^= k[i];
    }
    return sha512(concatBytes(opad, sha512(concatBytes(ipad, data))));
  }

  // RIPEMD-160
  const RMD_RL = [
    0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,
    7,4,13,1,10,6,15,3,12,0,9,5,2,14,11,8,
    3,10,14,4,9,15,8,1,2,7,0,6,13,11,5,12,
    1,9,11,10,0,8,12,4,13,3,7,15,14,5,6,2,
    4,0,5,9,7,12,2,10,14,1,3,8,11,6,15,13,
  ];
  const RMD_RR = [
    5,14,7,0,9,2,11,4,13,6,15,8,1,10,3,12,
    6,11,3,7,0,13,5,10,14,15,8,12,4,9,1,2,
    15,5,1,3,7,14,6,9,11,8,12,2,10,0,4,13,
    8,6,4,1,3,11,15,0,5,12,2,13,9,7,10,14,
    12,15,10,4,1,5,8,7,6,2,13,14,0,3,9,11,
  ];
  const RMD_SL = [
    11,14,15,12,5,8,7,9,11,13,14,15,6,7,9,8,
    7,6,8,13,11,9,7,15,7,12,15,9,11,7,13,12,
    11,13,6,7,14,9,13,15,14,8,13,6,5,12,7,5,
    11,12,14,15,14,15,9,8,9,14,5,6,8,6,5,12,
    9,15,5,11,6,8,13,12,5,12,13,14,11,8,5,6,
  ];
  const RMD_SR = [
    8,9,9,11,13,15,15,5,7,7,8,11,14,14,12,6,
    9,13,15,7,12,8,9,11,7,7,12,7,6,15,13,11,
    9,7,15,11,8,6,6,14,12,13,5,14,13,13,7,5,
    15,5,8,11,14,14,6,14,6,9,12,9,12,5,15,8,
    8,5,12,9,12,5,14,6,8,13,6,5,15,13,11,11,
  ];
  const RMD_KL = [0x00000000, 0x5a827999, 0x6ed9eba1, 0x8f1bbcdc, 0xa953fd4e];
  const RMD_KR = [0x50a28be6, 0x5c4dd124, 0x6d703ef3, 0x7a6d76e9, 0x00000000];

  function rotl32(x, n) {
    return ((x << n) | (x >>> (32 - n))) >>> 0;
  }

  function rmdF(j, x, y, z) {
    if (j < 16) return (x ^ y ^ z) >>> 0;
    if (j < 32) return ((x & y) | (~x & z)) >>> 0;
    if (j < 48) return ((x | ~y) ^ z) >>> 0;
    if (j < 64) return ((x & z) | (y & ~z)) >>> 0;
    return (x ^ (y | ~z)) >>> 0;
  }

  function ripemd160(msg) {
    const data = msg instanceof Uint8Array ? msg : utf8ToBytes(msg);
    const bitLen = data.length * 8;
    const padLen = ((data.length + 9 + 63) >> 6) << 6;
    const buf = new Uint8Array(padLen);
    buf.set(data);
    buf[data.length] = 0x80;
    const dv = new DataView(buf.buffer);
    dv.setUint32(padLen - 8, bitLen >>> 0, true);
    dv.setUint32(padLen - 4, Math.floor(bitLen / 0x100000000), true);

    let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0;
    const x = new Uint32Array(16);

    for (let off = 0; off < padLen; off += 64) {
      for (let i = 0; i < 16; i++) x[i] = dv.getUint32(off + i * 4, true);
      let al = h0, bl = h1, cl = h2, dl = h3, el = h4;
      let ar = h0, br = h1, cr = h2, dr = h3, er = h4;
      for (let j = 0; j < 80; j++) {
        const round = (j / 16) | 0;
        let tl = (al + rmdF(j, bl, cl, dl) + x[RMD_RL[j]] + RMD_KL[round]) >>> 0;
        tl = (rotl32(tl, RMD_SL[j]) + el) >>> 0;
        al = el; el = dl; dl = rotl32(cl, 10); cl = bl; bl = tl;

        let tr = (ar + rmdF(79 - j, br, cr, dr) + x[RMD_RR[j]] + RMD_KR[round]) >>> 0;
        tr = (rotl32(tr, RMD_SR[j]) + er) >>> 0;
        ar = er; er = dr; dr = rotl32(cr, 10); cr = br; br = tr;
      }
      const t = (h1 + cl + dr) >>> 0;
      h1 = (h2 + dl + er) >>> 0;
      h2 = (h3 + el + ar) >>> 0;
      h3 = (h4 + al + br) >>> 0;
      h4 = (h0 + bl + cr) >>> 0;
      h0 = t;
    }

    const out = new Uint8Array(20);
    const ov = new DataView(out.buffer);
    ov.setUint32(0, h0, true); ov.setUint32(4, h1, true);
    ov.setUint32(8, h2, true); ov.setUint32(12, h3, true);
    ov.setUint32(16, h4, true);
    return out;
  }

  function hash160(msg) {
    return ripemd160(sha256(msg));
  }

  // ---------------------------------------------------------------------------
  // secp256k1 Elliptic Curve + RFC 6979 Low-S ECDSA
  // ---------------------------------------------------------------------------
  const P = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2fn;
  const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
  const HALF_N = N >> 1n;
  const GX = 0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n;
  const GY = 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n;

  function mod(a, m = P) {
    const r = a % m;
    return r >= 0n ? r : r + m;
  }

  function modPow(base, exp, m = P) {
    let res = 1n;
    let b = mod(base, m);
    let e = exp;
    while (e > 0n) {
      if (e & 1n) res = (res * b) % m;
      b = (b * b) % m;
      e >>= 1n;
    }
    return res;
  }

  function modInv(a, m = P) {
    let lm = 1n, hm = 0n;
    let low = mod(a, m), high = m;
    while (low > 1n) {
      const r = high / low;
      const nm = hm - lm * r;
      const nw = high - low * r;
      hm = lm; high = low;
      lm = nm; low = nw;
    }
    if (low === 0n) throw new Error("Non-invertible modular element");
    return mod(lm, m);
  }

  function bytesToBigInt(b) {
    let v = 0n;
    for (let i = 0; i < b.length; i++) v = (v << 8n) | BigInt(b[i]);
    return v;
  }

  function bigIntToBytes32(v) {
    const out = new Uint8Array(32);
    let x = v;
    for (let i = 31; i >= 0; i--) {
      out[i] = Number(x & 0xffn);
      x >>= 8n;
    }
    return out;
  }

  // Jacobian point [X, Y, Z]; Z === 0n is infinity
  function jDouble(pt) {
    const [X1, Y1, Z1] = pt;
    if (Z1 === 0n || Y1 === 0n) return [0n, 1n, 0n];
    const A = mod(X1 * X1);
    const B = mod(Y1 * Y1);
    const C = mod(B * B);
    const D = mod(2n * (mod((X1 + B) * (X1 + B)) - A - C));
    const E = mod(3n * A);
    const F = mod(E * E);
    const X3 = mod(F - 2n * D);
    const Y3 = mod(E * (D - X3) - 8n * C);
    const Z3 = mod(2n * Y1 * Z1);
    return [X3, Y3, Z3];
  }

  function jAdd(p1, p2) {
    const [X1, Y1, Z1] = p1;
    const [X2, Y2, Z2] = p2;
    if (Z1 === 0n) return p2;
    if (Z2 === 0n) return p1;
    const Z1Z1 = mod(Z1 * Z1);
    const Z2Z2 = mod(Z2 * Z2);
    const U1 = mod(X1 * Z2Z2);
    const U2 = mod(X2 * Z1Z1);
    const S1 = mod(Y1 * Z2 * Z2Z2);
    const S2 = mod(Y2 * Z1 * Z1Z1);
    const H = mod(U2 - U1);
    const R = mod(S2 - S1);
    if (H === 0n) {
      if (R === 0n) return jDouble(p1);
      return [0n, 1n, 0n];
    }
    const HH = mod(H * H);
    const HHH = mod(H * HH);
    const V = mod(U1 * HH);
    const X3 = mod(R * R - HHH - 2n * V);
    const Y3 = mod(R * (V - X3) - S1 * HHH);
    const Z3 = mod(H * Z1 * Z2);
    return [X3, Y3, Z3];
  }

  function jToAffine(pt) {
    const [X, Y, Z] = pt;
    if (Z === 0n) return null;
    const zInv = modInv(Z);
    const zInv2 = mod(zInv * zInv);
    const zInv3 = mod(zInv2 * zInv);
    return [mod(X * zInv2), mod(Y * zInv3)];
  }

  function pointMultiply(k, pt = [GX, GY, 1n]) {
    let scalar = mod(k, N);
    let R = [0n, 1n, 0n];
    let Q = pt;
    while (scalar > 0n) {
      if (scalar & 1n) R = jAdd(R, Q);
      Q = jDouble(Q);
      scalar >>= 1n;
    }
    return jToAffine(R);
  }

  function pointCompress(aff) {
    const [x, y] = aff;
    const prefix = (y & 1n) === 0n ? 0x02 : 0x03;
    return concatBytes(new Uint8Array([prefix]), bigIntToBytes32(x));
  }

  function pointDecompress(pubBytes) {
    if (pubBytes.length === 33 && (pubBytes[0] === 0x02 || pubBytes[0] === 0x03)) {
      const x = bytesToBigInt(pubBytes.slice(1));
      if (x >= P) throw new Error("Invalid public key X");
      const y2 = mod(modPow(x, 3n) + 7n);
      let y = modPow(y2, (P + 1n) / 4n);
      if (mod(y * y) !== y2) throw new Error("Point not on secp256k1");
      const wantOdd = pubBytes[0] === 0x03;
      if (((y & 1n) === 1n) !== wantOdd) y = P - y;
      return [x, y];
    }
    if (pubBytes.length === 65 && pubBytes[0] === 0x04) {
      const x = bytesToBigInt(pubBytes.slice(1, 33));
      const y = bytesToBigInt(pubBytes.slice(33, 65));
      if (x >= P || y >= P) throw new Error("Public key coordinate >= P");
      if (mod(y * y) !== mod(modPow(x, 3n) + 7n)) throw new Error("Point not on secp256k1");
      return [x, y];
    }
    throw new Error("Invalid public key format");
  }

  function isValidCompressedPubKey(pubBytes) {
    try {
      if (!(pubBytes instanceof Uint8Array) || pubBytes.length !== 33) return false;
      pointDecompress(pubBytes);
      return true;
    } catch {
      return false;
    }
  }

  function privToPub(privBytes) {
    const d = bytesToBigInt(privBytes);
    if (d <= 0n || d >= N) throw new Error("Private key out of range");
    return pointCompress(pointMultiply(d));
  }

  function getRandomBytes(n) {
    const out = new Uint8Array(n);
    if (typeof crypto !== "undefined" && crypto.getRandomValues) {
      crypto.getRandomValues(out);
      return out;
    }
    // Node.js fallback
    const nodeCrypto = require("crypto");
    const buf = nodeCrypto.randomBytes(n);
    out.set(buf);
    return out;
  }

  function generatePrivateKey(extraEntropyBytes = null) {
    while (true) {
      let raw = getRandomBytes(32);
      if (extraEntropyBytes && extraEntropyBytes.length > 0) {
        raw = sha256(concatBytes(raw, extraEntropyBytes, getRandomBytes(16)));
      }
      const d = bytesToBigInt(raw);
      if (d > 0n && d < N) return raw;
    }
  }

  function encodeDerInt(v) {
    const raw = bigIntToBytes32(v);
    let i = 0;
    while (i < 31 && raw[i] === 0) i++;
    const slice = raw.slice(i);
    if (slice[0] & 0x80) {
      return concatBytes(new Uint8Array([0x02, slice.length + 1, 0x00]), slice);
    }
    return concatBytes(new Uint8Array([0x02, slice.length]), slice);
  }

  // Strict BIP-66 DER decoder (exact length, no negative integers, no redundant 0x00)
  function decodeDerSig(der) {
    if (!(der instanceof Uint8Array) || der.length < 9 || der.length > 73) {
      throw new Error("Invalid DER signature length");
    }
    if (der[0] !== 0x30) throw new Error("Invalid DER signature header");
    const totalLen = der[1];
    if (totalLen >= 0x80 || der.length !== totalLen + 2) {
      throw new Error("Invalid DER outer length");
    }
    if (der[2] !== 0x02) throw new Error("Invalid DER R marker");
    const rLen = der[3];
    if (rLen === 0 || 4 + rLen + 2 > der.length) throw new Error("Invalid DER R length");
    const rBytes = der.slice(4, 4 + rLen);
    if (rBytes[0] & 0x80) throw new Error("Negative DER R");
    if (rLen > 1 && rBytes[0] === 0x00 && !(rBytes[1] & 0x80)) {
      throw new Error("Non-minimal DER R padding");
    }

    const sIdx = 4 + rLen;
    if (der[sIdx] !== 0x02) throw new Error("Invalid DER S marker");
    const sLen = der[sIdx + 1];
    if (sLen === 0 || sIdx + 2 + sLen !== der.length) throw new Error("Invalid DER S length");
    const sBytes = der.slice(sIdx + 2, sIdx + 2 + sLen);
    if (sBytes[0] & 0x80) throw new Error("Negative DER S");
    if (sLen > 1 && sBytes[0] === 0x00 && !(sBytes[1] & 0x80)) {
      throw new Error("Non-minimal DER S padding");
    }
    return { r: bytesToBigInt(rBytes), s: bytesToBigInt(sBytes) };
  }

  // RFC 6979 deterministic Low-S ECDSA signing with proper DRBG retry & secret wiping
  function ecdsaSignDer(privBytes, msgHash32) {
    if (!(privBytes instanceof Uint8Array) || privBytes.length !== 32) {
      throw new Error("Private key must be 32 bytes");
    }
    if (!(msgHash32 instanceof Uint8Array) || msgHash32.length !== 32) {
      throw new Error("Message hash must be 32 bytes");
    }
    const d = bytesToBigInt(privBytes);
    if (d <= 0n || d >= N) throw new Error("Private key out of range");
    const z = bytesToBigInt(msgHash32);
    const h1 = mod(z, N);
    const xBytes = bigIntToBytes32(d);
    const hBytes = bigIntToBytes32(h1);
    let V = new Uint8Array(32).fill(0x01);
    let K = new Uint8Array(32).fill(0x00);

    try {
      K = hmacSha256(K, concatBytes(V, new Uint8Array([0x00]), xBytes, hBytes));
      V = hmacSha256(K, V);
      K = hmacSha256(K, concatBytes(V, new Uint8Array([0x01]), xBytes, hBytes));
      V = hmacSha256(K, V);

      while (true) {
        V = hmacSha256(K, V);
        const k = bytesToBigInt(V);
        if (k >= 1n && k < N) {
          const R = pointMultiply(k);
          const r = R ? mod(R[0], N) : 0n;
          if (r !== 0n) {
            let s = mod(modInv(k, N) * mod(z + r * d, N), N);
            if (s !== 0n) {
              // Enforce Low-S (BIP-62 / BIP-146)
              if (s > HALF_N) s = N - s;
              const rEnc = encodeDerInt(r);
              const sEnc = encodeDerInt(s);
              const body = concatBytes(rEnc, sEnc);
              return concatBytes(new Uint8Array([0x30, body.length]), body);
            }
          }
        }
        K = hmacSha256(K, concatBytes(V, new Uint8Array([0x00])));
        V = hmacSha256(K, V);
      }
    } finally {
      wipeBytes(xBytes);
      wipeBytes(hBytes);
      wipeBytes(K);
      wipeBytes(V);
    }
  }

  function ecdsaVerifyDer(pubBytes, msgHash32, derSig, enforceLowS = true) {
    try {
      if (!(msgHash32 instanceof Uint8Array) || msgHash32.length !== 32) return false;
      const { r, s } = decodeDerSig(derSig);
      if (r <= 0n || r >= N || s <= 0n || s >= N) return false;
      if (enforceLowS && s > HALF_N) return false;
      const Q = pointDecompress(pubBytes);
      const z = bytesToBigInt(msgHash32);
      const w = modInv(s, N);
      const u1 = mod(z * w, N);
      const u2 = mod(r * w, N);
      const p2 = pointMultiply(u2, [Q[0], Q[1], 1n]);
      if (!p2) return false;
      let sum;
      if (u1 === 0n) {
        sum = p2;
      } else {
        const p1 = pointMultiply(u1);
        if (!p1) return false;
        sum = jToAffine(jAdd([p1[0], p1[1], 1n], [p2[0], p2[1], 1n]));
      }
      if (!sum) return false;
      return mod(sum[0], N) === r;
    } catch {
      return false;
    }
  }

  // ---------------------------------------------------------------------------
  // Base58Check & Bech32 / Bech32m
  // ---------------------------------------------------------------------------
  const B58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const B58_MAP = {};
  for (let i = 0; i < B58_ALPHABET.length; i++) B58_MAP[B58_ALPHABET[i]] = BigInt(i);

  function base58Encode(bytes) {
    let x = bytesToBigInt(bytes);
    let out = "";
    while (x > 0n) {
      out = B58_ALPHABET[Number(x % 58n)] + out;
      x /= 58n;
    }
    for (let i = 0; i < bytes.length && bytes[i] === 0; i++) out = "1" + out;
    return out;
  }

  function base58Decode(str) {
    let x = 0n;
    for (const ch of str) {
      if (!(ch in B58_MAP)) throw new Error("Invalid Base58 character");
      x = x * 58n + B58_MAP[ch];
    }
    const bytes = [];
    while (x > 0n) {
      bytes.push(Number(x & 0xffn));
      x >>= 8n;
    }
    bytes.reverse();
    let zeros = 0;
    while (zeros < str.length && str[zeros] === "1") zeros++;
    return concatBytes(new Uint8Array(zeros), new Uint8Array(bytes));
  }

  function base58CheckEncode(payload) {
    const chk = hash256(payload).slice(0, 4);
    return base58Encode(concatBytes(payload, chk));
  }

  function base58CheckDecode(str) {
    const raw = base58Decode(str);
    if (raw.length < 5) throw new Error("Base58Check too short");
    const payload = raw.slice(0, raw.length - 4);
    const chk = raw.slice(raw.length - 4);
    if (!equalBytes(chk, hash256(payload).slice(0, 4))) {
      throw new Error("Invalid Base58Check checksum");
    }
    return payload;
  }

  const BECH32_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
  const BECH32_GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  const BECH32_CONST = 1;
  const BECH32M_CONST = 0x2bc830a3;

  function bech32Polymod(values) {
    let chk = 1;
    for (const v of values) {
      const top = chk >>> 25;
      chk = ((chk & 0x1ffffff) << 5) ^ v;
      for (let i = 0; i < 5; i++) {
        if ((top >>> i) & 1) chk ^= BECH32_GEN[i];
      }
    }
    return chk >>> 0;
  }

  function bech32HrpExpand(hrp) {
    const ret = [];
    for (let i = 0; i < hrp.length; i++) ret.push(hrp.charCodeAt(i) >> 5);
    ret.push(0);
    for (let i = 0; i < hrp.length; i++) ret.push(hrp.charCodeAt(i) & 31);
    return ret;
  }

  function convertBits(data, fromBits, toBits, pad) {
    let acc = 0;
    let bits = 0;
    const ret = [];
    const maxv = (1 << toBits) - 1;
    for (const value of data) {
      if (value < 0 || (value >> fromBits) !== 0) throw new Error("Invalid bit group");
      acc = (acc << fromBits) | value;
      bits += fromBits;
      while (bits >= toBits) {
        bits -= toBits;
        ret.push((acc >> bits) & maxv);
      }
    }
    if (pad) {
      if (bits > 0) ret.push((acc << (toBits - bits)) & maxv);
    } else if (bits >= fromBits || ((acc << (toBits - bits)) & maxv)) {
      throw new Error("Invalid Bech32 padding");
    }
    return ret;
  }

  function encodeSegwitAddress(hrp, version, program) {
    const words = [version].concat(convertBits(program, 8, 5, true));
    const specConst = version === 0 ? BECH32_CONST : BECH32M_CONST;
    const values = bech32HrpExpand(hrp).concat(words).concat([0, 0, 0, 0, 0, 0]);
    const modv = bech32Polymod(values) ^ specConst;
    const chk = [];
    for (let i = 0; i < 6; i++) chk.push((modv >>> (5 * (5 - i))) & 31);
    return hrp + "1" + words.concat(chk).map((w) => BECH32_CHARSET[w]).join("");
  }

  function decodeSegwitAddress(addr) {
    if (typeof addr !== "string" || addr.length < 8 || addr.length > 90) {
      throw new Error("Invalid Bech32 address length");
    }
    const lower = addr.toLowerCase();
    const upper = addr.toUpperCase();
    if (addr !== lower && addr !== upper) throw new Error("Mixed case Bech32 address");
    const pos = lower.lastIndexOf("1");
    if (pos < 1 || pos + 7 > lower.length) throw new Error("Invalid Bech32 separator");
    const hrp = lower.slice(0, pos);
    const data = [];
    for (let i = pos + 1; i < lower.length; i++) {
      const idx = BECH32_CHARSET.indexOf(lower[i]);
      if (idx === -1) throw new Error("Invalid Bech32 character");
      data.push(idx);
    }
    const check = bech32Polymod(bech32HrpExpand(hrp).concat(data));
    if (check !== BECH32_CONST && check !== BECH32M_CONST) {
      throw new Error("Invalid Bech32 checksum");
    }
    const version = data[0];
    if (version > 16) throw new Error("Invalid SegWit witness version (>16)");
    if (version === 0 && check !== BECH32_CONST) throw new Error("SegWit v0 requires Bech32");
    if (version > 0 && check !== BECH32M_CONST) throw new Error("SegWit v1+ requires Bech32m");
    const prog = new Uint8Array(convertBits(data.slice(1, data.length - 6), 5, 8, false));
    if (prog.length < 2 || prog.length > 40) throw new Error("Invalid witness program length");
    if (version === 0 && prog.length !== 20 && prog.length !== 32) {
      throw new Error("Invalid SegWit v0 program length");
    }
    if (version === 1 && prog.length !== 32) {
      throw new Error("Invalid SegWit v1 (Taproot) program length");
    }
    return { hrp, version, program: prog };
  }

  // ---------------------------------------------------------------------------
  // Network & Address Codecs (Mainnet / Signet / Testnet4 / Regtest)
  // ---------------------------------------------------------------------------
  const NETWORKS = {
    mainnet: {
      id: "mainnet",
      label: "Mainnet",
      hrp: "bc",
      pubKeyHash: 0x00,
      scriptHash: 0x05,
      esplora: "https://mempool.space/api",
      explorer: "https://mempool.space",
    },
    signet: {
      id: "signet",
      label: "Signet",
      hrp: "tb",
      pubKeyHash: 0x6f,
      scriptHash: 0xc4,
      esplora: "https://mempool.space/signet/api",
      explorer: "https://mempool.space/signet",
    },
    testnet4: {
      id: "testnet4",
      label: "Testnet4",
      hrp: "tb",
      pubKeyHash: 0x6f,
      scriptHash: 0xc4,
      esplora: "https://mempool.space/testnet4/api",
      explorer: "https://mempool.space/testnet4",
    },
    regtest: {
      id: "regtest",
      label: "Regtest",
      hrp: "bcrt",
      pubKeyHash: 0x6f,
      scriptHash: 0xc4,
      esplora: "http://127.0.0.1:3002",
      explorer: "http://127.0.0.1:3002",
    },
  };

  function getNetwork(netId = "mainnet") {
    if (!Object.prototype.hasOwnProperty.call(NETWORKS, netId)) {
      throw new Error(`Unsupported Bitcoin network: ${netId}`);
    }
    return NETWORKS[netId];
  }

  function addressToScriptPubKey(address, expectedNetwork = null) {
    const clean = address.trim().replace(/^bitcoin:/i, "").split("?")[0];
    const lower = clean.toLowerCase();

    if (lower.startsWith("bc1") || lower.startsWith("tb1") || lower.startsWith("bcrt1")) {
      const dec = decodeSegwitAddress(clean);
      if (expectedNetwork) {
        const net = getNetwork(expectedNetwork);
        if (dec.hrp !== net.hrp) {
          throw new Error(`Address network (${dec.hrp}) does not match ${net.label} (${net.hrp})`);
        }
      }
      const opVer = dec.version === 0 ? 0x00 : 0x50 + dec.version;
      return concatBytes(new Uint8Array([opVer, dec.program.length]), dec.program);
    }

    const payload = base58CheckDecode(clean);
    if (payload.length !== 21) throw new Error("Invalid Base58 address length");
    const ver = payload[0];
    const h = payload.slice(1);
    const isMain = ver === 0x00 || ver === 0x05;
    const isTest = ver === 0x6f || ver === 0xc4;
    if (!isMain && !isTest) throw new Error("Unsupported address version byte");
    if (expectedNetwork) {
      const net = getNetwork(expectedNetwork);
      if (net.id === "mainnet" && !isMain) throw new Error("Testnet address on Mainnet");
      if (net.id !== "mainnet" && !isTest) throw new Error("Mainnet address on " + net.label);
    }
    if (ver === 0x00 || ver === 0x6f) {
      // P2PKH: OP_DUP OP_HASH160 <20> OP_EQUALVERIFY OP_CHECKSIG
      return concatBytes(new Uint8Array([0x76, 0xa9, 0x14]), h, new Uint8Array([0x88, 0xac]));
    }
    // P2SH: OP_HASH160 <20> OP_EQUAL
    return concatBytes(new Uint8Array([0xa9, 0x14]), h, new Uint8Array([0x87]));
  }

  function scriptPubKeyToAddress(spk, networkId = "mainnet") {
    const net = getNetwork(networkId);
    // P2WPKH
    if (spk.length === 22 && spk[0] === 0x00 && spk[1] === 0x14) {
      return encodeSegwitAddress(net.hrp, 0, spk.slice(2));
    }
    // P2WSH
    if (spk.length === 34 && spk[0] === 0x00 && spk[1] === 0x20) {
      return encodeSegwitAddress(net.hrp, 0, spk.slice(2));
    }
    // P2TR
    if (spk.length === 34 && spk[0] === 0x51 && spk[1] === 0x20) {
      return encodeSegwitAddress(net.hrp, 1, spk.slice(2));
    }
    // P2PKH
    if (spk.length === 25 && spk[0] === 0x76 && spk[1] === 0xa9 && spk[2] === 0x14 && spk[23] === 0x88 && spk[24] === 0xac) {
      return base58CheckEncode(concatBytes(new Uint8Array([net.pubKeyHash]), spk.slice(3, 23)));
    }
    // P2SH
    if (spk.length === 23 && spk[0] === 0xa9 && spk[1] === 0x14 && spk[22] === 0x87) {
      return base58CheckEncode(concatBytes(new Uint8Array([net.scriptHash]), spk.slice(2, 22)));
    }
    throw new Error("Unsupported scriptPubKey");
  }

  function p2wpkhAddressFromPubKey(pubBytes, networkId = "mainnet") {
    const net = getNetwork(networkId);
    return encodeSegwitAddress(net.hrp, 0, hash160(pubBytes));
  }

  function p2wshScriptPubKey(witnessScript) {
    return concatBytes(new Uint8Array([0x00, 0x20]), sha256(witnessScript));
  }

  function p2wshAddress(witnessScript, networkId = "mainnet") {
    const net = getNetwork(networkId);
    return encodeSegwitAddress(net.hrp, 0, sha256(witnessScript));
  }

  // Strictly checks for Native SegWit (P2WPKH, P2WSH, or P2TR) where scriptSig is always empty
  function isNativeSegwitScriptPubKey(spk) {
    if (!(spk instanceof Uint8Array)) return false;
    // P2WPKH: OP_0 <20>
    if (spk.length === 22 && spk[0] === 0x00 && spk[1] === 0x14) return true;
    // P2WSH: OP_0 <32>
    if (spk.length === 34 && spk[0] === 0x00 && spk[1] === 0x20) return true;
    // P2TR: OP_1 <32>
    if (spk.length === 34 && spk[0] === 0x51 && spk[1] === 0x20) return true;
    return false;
  }

  function parseDerivationPath(pathStr) {
    if (!pathStr) return [];
    const clean = pathStr.trim().replace(/^m\/?/i, "").replace(/^\/+|\/+$/g, "");
    if (!clean) return [];
    return clean.split("/").map((seg) => {
      const hardened = seg.endsWith("'") || seg.endsWith("h") || seg.endsWith("H");
      const numStr = hardened ? seg.slice(0, -1) : seg;
      if (!/^\d+$/.test(numStr)) {
        throw new Error(`Invalid BIP-32 path segment: ${seg}`);
      }
      const n = Number(numStr);
      if (!Number.isInteger(n) || n < 0 || n >= 0x80000000) {
        throw new Error(`Invalid BIP-32 path segment: ${seg}`);
      }
      return (hardened ? (n | 0x80000000) : n) >>> 0;
    });
  }

  function formatDerivationPath(indices) {
    if (!indices || !indices.length) return "";
    return indices
      .map((i) => ((i & 0x80000000) ? `${(i & 0x7fffffff)}h` : `${i}`))
      .join("/");
  }

  // BIP-380 Output Descriptor Checksum (exact Bitcoin Core implementation)
  const DESC_INPUT_CHARSET =
    "0123456789()[],'/*abcdefgh@:$%{}" +
    "IJKLMNOPQRSTUVWXYZ&+-.;<=>?!^_|~" +
    "ijklmnopqrstuvwxyzABCDEFGH`#\"\\ ";
  const DESC_CHECKSUM_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";

  function descPolymod(c, val) {
    const c0 = c >> 35n;
    let out = ((c & 0x7ffffffffn) << 5n) ^ BigInt(val);
    if (c0 & 1n) out ^= 0xf5dee51989n;
    if (c0 & 2n) out ^= 0xa9fdca3312n;
    if (c0 & 4n) out ^= 0x1bab10e32dn;
    if (c0 & 8n) out ^= 0x3706b1677an;
    if (c0 & 16n) out ^= 0x644d626ffdn;
    return out;
  }

  function descriptorChecksum(desc) {
    let c = 1n;
    let cls = 0;
    let clscount = 0;
    for (let i = 0; i < desc.length; i++) {
      const pos = DESC_INPUT_CHARSET.indexOf(desc[i]);
      if (pos === -1) throw new Error(`Invalid descriptor character: ${desc[i]}`);
      c = descPolymod(c, pos & 31);
      cls = cls * 3 + (pos >> 5);
      clscount++;
      if (clscount === 3) {
        c = descPolymod(c, cls);
        cls = 0;
        clscount = 0;
      }
    }
    if (clscount > 0) c = descPolymod(c, cls);
    for (let j = 0; j < 8; j++) c = descPolymod(c, 0);
    c ^= 1n;
    let chk = "";
    for (let j = 0; j < 8; j++) {
      chk += DESC_CHECKSUM_CHARSET[Number((c >> BigInt(5 * (7 - j))) & 31n)];
    }
    return chk;
  }

  function addDescriptorChecksum(desc) {
    const body = desc.split("#")[0];
    return `${body}#${descriptorChecksum(body)}`;
  }

  // ---------------------------------------------------------------------------
  // BIP-32 Public Key Derivation (xpub / ypub / zpub / tpub / upub / vpub)
  // ---------------------------------------------------------------------------
  const XPUB_VERSIONS = {
    0x0488b21e: { prefix: "xpub", network: "mainnet", script: "p2pkh" },
    0x049d7cb2: { prefix: "ypub", network: "mainnet", script: "p2sh-p2wpkh" },
    0x04b24746: { prefix: "zpub", network: "mainnet", script: "p2wpkh" },
    0x043587cf: { prefix: "tpub", network: "testnet", script: "p2pkh" },
    0x044a5262: { prefix: "upub", network: "testnet", script: "p2sh-p2wpkh" },
    0x045f1cf6: { prefix: "vpub", network: "testnet", script: "p2wpkh" },
  };

  function parseExtendedPubKey(str) {
    const clean = str.trim();
    // Also support Sparrow/Coldcard key origin wrapper like [a1b2c3d4/84h/0h/0h]xpub...
    let originFingerprint = null;
    let originPath = null;
    let keyStr = clean;
    const match = clean.match(/^\[([0-9a-fA-F]{8})([^\]]*)\](.+)$/);
    if (match) {
      originFingerprint = match[1].toLowerCase();
      originPath = match[2];
      keyStr = match[3].trim();
    }
    // Strip trailing descriptor suffixes like /0/* or )
    keyStr = keyStr.split("/")[0].replace(/[)\s]+$/, "");

    const raw = base58CheckDecode(keyStr);
    if (raw.length !== 78) throw new Error("Extended public key must be 78 bytes");
    const version = readUInt32BE(raw, 0);
    const meta = XPUB_VERSIONS[version];
    if (!meta) throw new Error("Unsupported extended key prefix (expected xpub/zpub/tpub/vpub)");

    const depth = raw[4];
    const parentFp = bytesToHex(raw.slice(5, 9));
    const childIndex = readUInt32BE(raw, 9);
    const chainCode = raw.slice(13, 45);
    const pubKey = raw.slice(45, 78);
    if (!isValidCompressedPubKey(pubKey)) throw new Error("Invalid public key in extended key");

    return {
      version,
      meta,
      depth,
      parentFp,
      childIndex,
      chainCode,
      pubKey,
      originFingerprint,
      originPath,
      fingerprint: bytesToHex(hash160(pubKey).slice(0, 4)),
    };
  }

  function deriveChildPubKey(node, index) {
    if (!Number.isInteger(index) || index < 0 || index >= 0x80000000) {
      throw new Error("Child index must be a non-hardened integer (0..2147483647)");
    }
    if (node.depth >= 255) throw new Error("Maximum BIP-32 derivation depth (255) reached");
    const data = concatBytes(node.pubKey, writeUInt32BE(index));
    const I = hmacSha512(node.chainCode, data);
    const IL = bytesToBigInt(I.slice(0, 32));
    if (IL >= N) throw new Error("Invalid BIP-32 child scalar");
    const childChain = I.slice(32, 64);
    const P2 = pointDecompress(node.pubKey);
    let sum;
    if (IL === 0n) {
      sum = P2;
    } else {
      const P1 = pointMultiply(IL);
      if (!P1) throw new Error("Derived point at infinity");
      sum = jToAffine(jAdd([P1[0], P1[1], 1n], [P2[0], P2[1], 1n]));
    }
    if (!sum) throw new Error("Derived point at infinity");
    const childPub = pointCompress(sum);
    return {
      ...node,
      depth: node.depth + 1,
      parentFp: node.fingerprint,
      childIndex: index,
      chainCode: childChain,
      pubKey: childPub,
      fingerprint: bytesToHex(hash160(childPub).slice(0, 4)),
    };
  }

  function derivePubKeyPath(node, pathIndices) {
    let cur = node;
    for (const idx of pathIndices) cur = deriveChildPubKey(cur, idx);
    return cur;
  }

  const ClawCrypto = {
    hexToBytes,
    bytesToHex,
    concatBytes,
    equalBytes,
    compareBytes,
    reverseBytes,
    wipeBytes,
    utf8ToBytes,
    bytesToBase64,
    base64ToBytes,
    writeUInt32LE,
    writeUInt32BE,
    readUInt32LE,
    readUInt32BE,
    writeUInt64LE,
    readUInt64LE,
    encodeVarInt,
    readVarInt,
    pushData,
    encodeScriptNum,
    pushScriptInt,
    sha256,
    hash256,
    ripemd160,
    hash160,
    hmacSha256,
    hmacSha512,
    privToPub,
    isValidCompressedPubKey,
    generatePrivateKey,
    getRandomBytes,
    ecdsaSignDer,
    ecdsaVerifyDer,
    base58Encode,
    base58Decode,
    base58CheckEncode,
    base58CheckDecode,
    encodeSegwitAddress,
    decodeSegwitAddress,
    NETWORKS,
    getNetwork,
    addressToScriptPubKey,
    scriptPubKeyToAddress,
    p2wpkhAddressFromPubKey,
    p2wshScriptPubKey,
    p2wshAddress,
    isNativeSegwitScriptPubKey,
    parseDerivationPath,
    formatDerivationPath,
    descriptorChecksum,
    addDescriptorChecksum,
    parseExtendedPubKey,
    deriveChildPubKey,
    derivePubKeyPath,
  };

  global.ClawCrypto = ClawCrypto;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = ClawCrypto;
  }
})(typeof window !== "undefined" ? window : globalThis);

