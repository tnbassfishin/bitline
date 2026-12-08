/* Bitline xpub: derive receive and change addresses from an extended PUBLIC key (xpub, ypub, zpub).
   Pure functions, no network. Private keys (xprv...) are refused. Works in the browser and in Node (tests). */
(function (root) {
  "use strict";
  var subtle = (root.crypto || {}).subtle;
  var P = 2n ** 256n - 2n ** 32n - 977n;
  var N = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141n;
  var GX = 0x79BE667EF9DCBBAC55A06295CE870B07029BFCDB2DCE28D959F2815B16F81798n;
  var GY = 0x483ADA7726A3C4655DA4FBFC0E1108A8FD17B448A68554199C47D08FFB10D4B8n;

  // Note: BigInt EC arithmetic below is variable-time and strictly for public-key derivation (never private scalars).
  function mod(a, m) { a %= m; return a < 0n ? a + m : a; }
  function inv(a, m) { // extended Euclid
    var r0 = mod(a, m), r1 = m, s0 = 1n, s1 = 0n;
    while (r1 !== 0n) { var q = r0 / r1, t = r0 - q * r1; r0 = r1; r1 = t; t = s0 - q * s1; s0 = s1; s1 = t; }
    return mod(s0, m);
  }
  function pow(b, e, m) { var r = 1n; b = mod(b, m); while (e > 0n) { if (e & 1n) r = r * b % m; b = b * b % m; e >>= 1n; } return r; }

  // Jacobian points [X, Y, Z]; infinity is Z = 0
  var INF = [0n, 1n, 0n];
  function dbl(p) {
    if (p[2] === 0n || p[1] === 0n) return INF;
    var X = p[0], Y = p[1], Z = p[2];
    var S = 4n * X * Y * Y % P, M = 3n * X * X % P;
    var X2 = mod(M * M - 2n * S, P);
    return [X2, mod(M * (S - X2) - 8n * Y * Y * Y * Y, P), 2n * Y * Z % P];
  }
  function add(p, q) {
    if (p[2] === 0n) return q;
    if (q[2] === 0n) return p;
    var Z1 = p[2] * p[2] % P, Z2 = q[2] * q[2] % P;
    var U1 = p[0] * Z2 % P, U2 = q[0] * Z1 % P, S1 = p[1] * q[2] * Z2 % P, S2 = q[1] * p[2] * Z1 % P;
    if (U1 === U2) return S1 === S2 ? dbl(p) : INF;
    var H = mod(U2 - U1, P), R = mod(S2 - S1, P), H2 = H * H % P, H3 = H * H2 % P, V = U1 * H2 % P;
    var X3 = mod(R * R - H3 - 2n * V, P);
    return [X3, mod(R * (V - X3) - S1 * H3, P), H * p[2] * q[2] % P];
  }
  function mul(k, p) {
    var r = INF;
    while (k > 0n) { if (k & 1n) r = add(r, p); p = dbl(p); k >>= 1n; }
    return r;
  }
  function affine(p) {
    if (p[2] === 0n) return null;
    var zi = inv(p[2], P), zi2 = zi * zi % P;
    return [p[0] * zi2 % P, p[1] * zi2 * zi % P];
  }

  function toBytes(n, len) { var out = new Uint8Array(len); for (var i = len - 1; i >= 0; i--) { out[i] = Number(n & 255n); n >>= 8n; } return out; }
  function toBig(b) { var n = 0n; for (var i = 0; i < b.length; i++) n = (n << 8n) | BigInt(b[i]); return n; }
  function concat() { var len = 0, i; for (i = 0; i < arguments.length; i++) len += arguments[i].length; var o = new Uint8Array(len), at = 0; for (i = 0; i < arguments.length; i++) { o.set(arguments[i], at); at += arguments[i].length; } return o; }
  function hex(b) { return Array.prototype.map.call(b, function (x) { return (x < 16 ? "0" : "") + x.toString(16); }).join(""); }

  function decompress(b) { // 33-byte SEC1 compressed key -> Jacobian point, or throws
    if (b.length !== 33 || (b[0] !== 2 && b[0] !== 3)) throw new Error("Not a compressed public key");
    var x = toBig(b.subarray(1));
    if (x >= P) throw new Error("Public key is not on the curve");
    var y = pow(mod(x * x * x + 7n, P), (P + 1n) / 4n, P);
    if (mod(y * y, P) !== mod(x * x * x + 7n, P)) throw new Error("Public key is not on the curve");
    if ((y & 1n) !== BigInt(b[0] & 1)) y = P - y;
    return [x, y, 1n];
  }
  function compress(p) {
    var a = affine(p);
    return concat(new Uint8Array([a[1] & 1n ? 3 : 2]), toBytes(a[0], 32));
  }

  // ── Hashes ──
  function sha256(b) { return subtle.digest("SHA-256", b).then(function (d) { return new Uint8Array(d); }); }
  function hmac512(key, data) {
    return subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-512" }, false, ["sign"])
      .then(function (k) { return subtle.sign("HMAC", k, data); })
      .then(function (d) { return new Uint8Array(d); });
  }
  var R1 = [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,7,4,13,1,10,6,15,3,12,0,9,5,2,14,11,8,3,10,14,4,9,15,8,1,2,7,0,6,13,11,5,12,1,9,11,10,0,8,12,4,13,3,7,15,14,5,6,2,4,0,5,9,7,12,2,10,14,1,3,8,11,6,15,13];
  var R2 = [5,14,7,0,9,2,11,4,13,6,15,8,1,10,3,12,6,11,3,7,0,13,5,10,14,15,8,12,4,9,1,2,15,5,1,3,7,14,6,9,11,8,12,2,10,0,4,13,8,6,4,1,3,11,15,0,5,12,2,13,9,7,10,14,12,15,10,4,1,5,8,7,6,2,13,14,0,3,9,11];
  var S1 = [11,14,15,12,5,8,7,9,11,13,14,15,6,7,9,8,7,6,8,13,11,9,7,15,7,12,15,9,11,7,13,12,11,13,6,7,14,9,13,15,14,8,13,6,5,12,7,5,11,12,14,15,14,15,9,8,9,14,5,6,8,6,5,12,9,15,5,11,6,8,13,12,5,12,13,14,11,8,5,6];
  var S2 = [8,9,9,11,13,15,15,5,7,7,8,11,14,14,12,6,9,13,15,7,12,8,9,11,7,7,12,7,6,15,13,11,9,7,15,11,8,6,6,14,12,13,5,14,13,13,7,5,15,5,8,11,14,14,6,14,6,9,12,9,12,5,15,8,8,5,12,9,12,5,14,6,8,13,6,5,15,13,11,11];
  var K1 = [0, 0x5A827999, 0x6ED9EBA1, 0x8F1BBCDC, 0xA953FD4E], K2 = [0x50A28BE6, 0x5C4DD124, 0x6D703EF3, 0x7A6D76E9, 0];
  function rol(x, n) { return ((x << n) | (x >>> (32 - n))) >>> 0; }
  function rf(j, x, y, z) {
    return j < 16 ? (x ^ y ^ z) >>> 0 : j < 32 ? ((x & y) | (~x & z)) >>> 0 : j < 48 ? ((x | ~y) ^ z) >>> 0 : j < 64 ? ((x & z) | (y & ~z)) >>> 0 : (x ^ (y | ~z)) >>> 0;
  }
  function ripemd160(msg) {
    var len = msg.length, padLen = ((len + 9 + 63) >> 6) << 6, m = new Uint8Array(padLen), i, j;
    m.set(msg); m[len] = 0x80;
    var bits = len * 8; for (i = 0; i < 8; i++) m[padLen - 8 + i] = i < 4 ? (bits >>> (8 * i)) & 255 : 0; // lengths here stay far below 2^32 bits
    var h = [0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476, 0xC3D2E1F0];
    for (var off = 0; off < padLen; off += 64) {
      var X = []; for (i = 0; i < 16; i++) X[i] = (m[off + 4 * i] | (m[off + 4 * i + 1] << 8) | (m[off + 4 * i + 2] << 16) | (m[off + 4 * i + 3] << 24)) >>> 0;
      var a1 = h[0], b1 = h[1], c1 = h[2], d1 = h[3], e1 = h[4], a2 = a1, b2 = b1, c2 = c1, d2 = d1, e2 = e1, t;
      for (j = 0; j < 80; j++) {
        t = (rol((a1 + rf(j, b1, c1, d1) + X[R1[j]] + K1[j >> 4]) >>> 0, S1[j]) + e1) >>> 0;
        a1 = e1; e1 = d1; d1 = rol(c1, 10); c1 = b1; b1 = t;
        t = (rol((a2 + rf(79 - j, b2, c2, d2) + X[R2[j]] + K2[j >> 4]) >>> 0, S2[j]) + e2) >>> 0;
        a2 = e2; e2 = d2; d2 = rol(c2, 10); c2 = b2; b2 = t;
      }
      t = (h[1] + c1 + d2) >>> 0; h[1] = (h[2] + d1 + e2) >>> 0; h[2] = (h[3] + e1 + a2) >>> 0; h[3] = (h[4] + a1 + b2) >>> 0; h[4] = (h[0] + b1 + c2) >>> 0; h[0] = t;
    }
    var out = new Uint8Array(20); for (i = 0; i < 5; i++) for (j = 0; j < 4; j++) out[4 * i + j] = (h[i] >>> (8 * j)) & 255;
    return out;
  }
  function hash160(b) { return sha256(b).then(ripemd160); }

  // ── Base58Check and Bech32 ──
  var B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  function b58decode(s) {
    var n = 0n, i;
    for (i = 0; i < s.length; i++) { var d = B58.indexOf(s[i]); if (d < 0) throw new Error("Not a valid extended key"); n = n * 58n + BigInt(d); }
    var bytes = []; while (n > 0n) { bytes.unshift(Number(n & 255n)); n >>= 8n; }
    for (i = 0; i < s.length && s[i] === "1"; i++) bytes.unshift(0);
    return new Uint8Array(bytes);
  }
  function b58encode(b) {
    var n = toBig(b), s = "", i;
    while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
    for (i = 0; i < b.length && b[i] === 0; i++) s = "1" + s;
    return s;
  }
  function b58check(s) {
    var b = b58decode(s);
    if (b.length < 5) throw new Error("Not a valid extended key");
    var body = b.subarray(0, b.length - 4);
    return sha256(body).then(sha256).then(function (c) {
      for (var i = 0; i < 4; i++) if (c[i] !== b[b.length - 4 + i]) throw new Error("Checksum failed: check the key for typos");
      return body;
    });
  }
  function b58checkEncode(body) {
    return sha256(body).then(sha256).then(function (c) { return b58encode(concat(body, c.subarray(0, 4))); });
  }
  var BECH = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
  function polymod(v) {
    var G = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3], c = 1;
    for (var i = 0; i < v.length; i++) { var b = c >>> 25; c = ((c & 0x1ffffff) << 5) ^ v[i]; for (var j = 0; j < 5; j++) if ((b >>> j) & 1) c ^= G[j]; }
    return c >>> 0;
  }
  function bech32(hrp, ver, prog) {
    var data = [ver], acc = 0, bits = 0, i;
    for (i = 0; i < prog.length; i++) { acc = (acc << 8) | prog[i]; bits += 8; while (bits >= 5) { bits -= 5; data.push((acc >> bits) & 31); } acc &= (1 << bits) - 1; }
    if (bits) data.push((acc << (5 - bits)) & 31);
    var hv = []; for (i = 0; i < hrp.length; i++) hv.push(hrp.charCodeAt(i) >> 5); hv.push(0); for (i = 0; i < hrp.length; i++) hv.push(hrp.charCodeAt(i) & 31);
    var pm = polymod(hv.concat(data, [0, 0, 0, 0, 0, 0])) ^ (ver === 0 ? 1 : 0x2bc830a3), out = hrp + "1";
    for (i = 0; i < data.length; i++) out += BECH[data[i]];
    for (i = 0; i < 6; i++) out += BECH[(pm >>> (5 * (5 - i))) & 31];
    return out;
  }

  // ── Extended keys ──
  var VERSIONS = { "0488b21e": "p2pkh", "049d7cb2": "p2sh-p2wpkh", "04b24746": "p2wpkh" }; // xpub, ypub, zpub
  var PRIVATE = /^[xyzXYZ]prv|^[tuvTUV]prv/;
  // Version bytes of every extended PRIVATE key in use (BIP32, BIP49/84 and SLIP-132, mainnet and testnet, single and multisig).
  // Checked after decoding too, so a private key is refused with a clear warning whatever its text looks like.
  var PRIVATE_VERSIONS = { "0488ade4": 1, "049d7878": 1, "04b2430c": 1, "0295b005": 1, "02aa7a99": 1, "04358394": 1, "044a4e28": 1, "045f18bc": 1, "024285b5": 1, "02575048": 1 };
  function privateKeyError() { var e = new Error("That is a private key. Never paste it anywhere. Use the matching xpub, ypub or zpub instead."); e.privateKey = true; return e; }
  var TYPES = { p2pkh: 1, "p2sh-p2wpkh": 1, p2wpkh: 1, p2tr: 1 };
  // One extended public key. `as` picks the address type for a plain xpub (taproot has no version of its own).
  function parseKey(str, as) {
    str = String(str || "").trim();
    if (PRIVATE.test(str)) return Promise.reject(privateKeyError());
    return Promise.resolve().then(function () { return b58check(str); }).then(function (b) {
      if (b.length !== 78) throw new Error("Not a valid extended key");
      var ver = hex(b.subarray(0, 4));
      if (PRIVATE_VERSIONS[ver] || b[45] === 0) throw privateKeyError();
      var type = VERSIONS[ver];
      if (!type) throw new Error("Only xpub, ypub and zpub keys are supported");
      if (b[4] === 0) {
        for (var j = 5; j < 13; j++) if (b[j] !== 0) throw new Error("Not a valid extended key");
      }
      if (as && ver === "0488b21e" && TYPES[as]) type = as;
      return { type: type, chain: b.slice(13, 45), key: decompress(b.slice(45, 78)) };
    });
  }
  // Multisig keys are often exported as Zpub / Ypub; accept those versions inside a descriptor
  var MULTI_VERSIONS = { "0488b21e": 1, "02aa7ed3": 1, "0295b43f": 1, "049d7cb2": 1, "04b24746": 1 };
  function parseMultiKey(str) {
    return parseKey(str).catch(function (e) {
      if (!/supported/.test(e.message)) throw e;
      return b58check(str).then(function (b) {
        if (b.length !== 78 || !MULTI_VERSIONS[hex(b.subarray(0, 4))]) throw e;
        if (b[4] === 0) {
          for (var j = 5; j < 13; j++) if (b[j] !== 0) throw new Error("Not a valid extended key");
        }
        return { type: "multi-key", chain: b.slice(13, 45), key: decompress(b.slice(45, 78)) };
      });
    });
  }
  // wsh(sortedmulti(2,xpubA,xpubB,xpubC)), sh(wsh(...)), sh(...); also multi() when the order is fixed.
  // Each key is read as an account key and derived at /0/* (receive) and /1/* (change).
  // BIP380 descriptor checksum (8 characters after #). A wrong one means the text was mistyped or altered.
  var IN_CHARS = "0123456789()[],'/*abcdefgh@:$%{}IJKLMNOPQRSTUVWXYZ&+-.;<=>?!^_|~ijklmnopqrstuvwxyzABCDEFGH`#\"\\ ";
  var CK_CHARS = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
  var GEN = [0xf5dee51989n, 0xa9fdca3312n, 0x1bab10e32dn, 0x3706b1677an, 0x644d626ffdn];
  function polyMod(c, v) {
    var c0 = c >> 35n; c = ((c & 0x7ffffffffn) << 5n) ^ BigInt(v);
    for (var i = 0; i < 5; i++) if ((c0 >> BigInt(i)) & 1n) c ^= GEN[i];
    return c;
  }
  function descriptorChecksum(s) {
    var c = 1n, cls = 0, n = 0, i;
    for (i = 0; i < s.length; i++) {
      var pos = IN_CHARS.indexOf(s[i]); if (pos < 0) return "";
      c = polyMod(c, pos & 31); cls = cls * 3 + (pos >> 5); n++;
      if (n === 3) { c = polyMod(c, cls); cls = 0; n = 0; }
    }
    if (n) c = polyMod(c, cls);
    for (i = 0; i < 8; i++) c = polyMod(c, 0);
    c ^= 1n;
    var out = ""; for (i = 0; i < 8; i++) out += CK_CHARS[Number((c >> BigInt(5 * (7 - i))) & 31n)];
    return out;
  }
  function hasEmbeddedPrivateKey(raw) {
    if (/(?:^|[^1-9A-HJ-NP-Za-km-z])[xyztuvXYZTUV]prv[1-9A-HJ-NP-Za-km-z]{20,}/.test(raw)) return true;
    var tokens = raw.match(/[1-9A-HJ-NP-Za-km-z]{100,120}/g) || [];
    for (var i = 0; i < tokens.length; i++) {
      try {
        var b = b58decode(tokens[i]);
        if (b.length === 82 && (PRIVATE_VERSIONS[hex(b.subarray(0, 4))] || b[45] === 0)) return true;
      } catch (e) {}
    }
    return false;
  }
  // Always returns a promise: every problem, including an unsupported key, comes back as a rejection with a message.
  function parseDescriptor(str) {
    return Promise.resolve().then(function () {
      var raw = String(str || "").trim();
      // Check for embedded private keys BEFORE checksum/syntax validation so typos never hide a private-key warning.
      if (hasEmbeddedPrivateKey(raw)) throw privateKeyError();
      var hashAt = raw.indexOf("#");
      var d = raw;
      if (hashAt >= 0) {
        var want = raw.slice(hashAt + 1);
        d = raw.slice(0, hashAt);
        if (descriptorChecksum(d) !== want) throw new Error("The descriptor checksum doesn't match. Check it for typos.");
      }
      d = d.replace(/\s+/g, "");
      var m = /^(sh\(wsh|wsh|sh)\((sorted)?multi\((\d+),([^()]+)\)(\)+)$/.exec(d);
      // exactly one closing bracket per opening one: sh(wsh(...)) needs two after multi(...), wsh(...) and sh(...) need one
      if (!m || m[5].length !== (m[1] === "sh(wsh" ? 2 : 1)) throw new Error("Unsupported descriptor. Use wsh(sortedmulti(...)), sh(wsh(sortedmulti(...))) or sh(sortedmulti(...)).");
      var need = +m[3], seenKeys = {}, anyRecvOnly = false, anyMultiBranch = false;
      var keys = m[4].split(",").map(function (k) {
        // An optional key origin ([fingerprint/48h/0h/0h/2h], as Bitcoin Core and Sparrow export) is read past; the key must be the account key.
        var km = /^(?:\[[0-9a-fA-F]{8}(?:\/\d+['hH]?)*\])?([1-9A-HJ-NP-Za-km-z]+)(?:\/(0|<0;1>)\/\*)?$/.exec(k);
        if (!km) throw new Error("Unsupported key in descriptor. Each key must be an account xpub, optionally with [origin] and /0/* or /<0;1>/*.");
        if (km[2] === "0") anyRecvOnly = true;
        else anyMultiBranch = true;
        if (Object.prototype.hasOwnProperty.call(seenKeys, km[1])) throw new Error("Duplicate key in multisig descriptor");
        seenKeys[km[1]] = 1;
        return km[1];
      });
      if (anyRecvOnly && anyMultiBranch) throw new Error("Inconsistent derivation paths in multisig descriptor: all keys must use /0/* or all must support /<0;1>/*");
      if (need < 1 || keys.length < need || keys.length > 15) throw new Error("Invalid multisig threshold");
      return Promise.all(keys.map(parseMultiKey)).then(function (nodes) {
        var seenPubs = Object.create(null);
        for (var i = 0; i < nodes.length; i++) {
          var pubHex = hex(compress(nodes[i].key));
          if (seenPubs[pubHex]) throw new Error("Duplicate key in multisig descriptor");
          seenPubs[pubHex] = true;
        }
        return { multi: true, wrap: m[1], sorted: !!m[2], need: need, nodes: nodes, recvOnly: anyRecvOnly };
      });
    });
  }
  // Base58 decoding is quadratic in the length of the text, so refuse anything longer than a real key or descriptor.
  var MAX_KEY = 120, MAX_DESC = 2000;
  function parse(str, as) {
    var t = String(str || "").trim(), isDesc = /^(sh|wsh)\(/i.test(t.replace(/\s+/g, ""));
    if (t.length > (isDesc ? MAX_DESC : MAX_KEY)) return Promise.reject(new Error("That is too long to be a wallet key"));
    return Promise.resolve().then(function () { return isDesc ? parseDescriptor(str) : parseKey(str, as); });
  }
  // BIP32 public child derivation (non-hardened only: 0 <= index < 2^31)
  function child(node, index) {
    if (!Number.isInteger(index) || index < 0 || index >= 0x80000000) return Promise.reject(new Error("Invalid child index"));
    var data = concat(compress(node.key), toBytes(BigInt(index), 4));
    return hmac512(node.chain, data).then(function (I) {
      var il = toBig(I.subarray(0, 32));
      if (il >= N) throw new Error("Invalid child key, try the next index");
      var k = add(mul(il, [GX, GY, 1n]), node.key);
      if (k[2] === 0n) throw new Error("Invalid child key, try the next index");
      return { type: node.type, chain: I.slice(32), key: k };
    });
  }
  function tagged(tag, msg) {
    return sha256(enc(tag)).then(function (th) { return sha256(concat(th, th, msg)); });
  }
  function enc(str) { var o = new Uint8Array(str.length); for (var i = 0; i < str.length; i++) o[i] = str.charCodeAt(i); return o; }
  function taproot(node) { // BIP86: key-path only, no script tree
    var a = affine(node.key);
    if (!a) return Promise.reject(new Error("Invalid public key"));
    var x = a[0], y = a[1] & 1n ? P - a[1] : a[1], xb = toBytes(x, 32);
    return tagged("TapTweak", xb).then(function (t) {
      var tw = toBig(t);
      if (tw >= N) throw new Error("Invalid tweak");
      var q = affine(add(mul(tw, [GX, GY, 1n]), [x, y, 1n]));
      if (!q) throw new Error("Invalid tweak");
      return bech32("bc", 1, toBytes(q[0], 32));
    });
  }
  function p2sh(script) { return hash160(script).then(function (h) { return b58checkEncode(concat(new Uint8Array([5]), h)); }); }
  function toAddress(node) {
    if (node.type === "p2tr") return taproot(node);
    var pub = compress(node.key);
    return hash160(pub).then(function (h) {
      if (node.type === "p2wpkh") return bech32("bc", 0, h);
      if (node.type === "p2pkh") return b58checkEncode(concat(new Uint8Array([0]), h));
      return p2sh(concat(new Uint8Array([0, 20]), h)); // p2sh-p2wpkh
    });
  }
  function multiScript(node, pubs) {
    pubs = pubs.slice();
    if (node.sorted) pubs.sort(function (a, b) { var ha = hex(a), hb = hex(b); return ha < hb ? -1 : ha > hb ? 1 : 0; }); // BIP67: lexicographic on the compressed keys
    var parts = [new Uint8Array([0x50 + node.need])];
    pubs.forEach(function (k) { parts.push(new Uint8Array([33]), k); });
    parts.push(new Uint8Array([0x50 + pubs.length, 0xae]));
    return concat.apply(null, parts);
  }
  function multiAddress(node, pubs) {
    var script = multiScript(node, pubs);
    if (node.wrap === "sh") return p2sh(script);
    return sha256(script).then(function (h) {
      if (node.wrap === "wsh") return bech32("bc", 0, h);
      return p2sh(concat(new Uint8Array([0, 32]), h)); // sh(wsh(...))
    });
  }
  // Addresses [from, from+count) on the receive (0) or change (1) chain
  function addresses(node, change, from, count) {
    if (node.recvOnly && change !== 0) return Promise.reject(new Error("This descriptor is receive-only (/0/*) and cannot derive change addresses"));
    var nodes = node.multi ? node.nodes : [node];
    return Promise.all(nodes.map(function (n) { return child(n, change); })).then(function (branches) {
      var out = [], p = Promise.resolve();
      for (var i = from; i < from + count; i++) (function (idx) {
        p = p.then(function () { return Promise.all(branches.map(function (b) { return child(b, idx); })); })
          .then(function (kids) { return node.multi ? multiAddress(node, kids.map(function (k) { return compress(k.key); })) : toAddress(kids[0]); })
          .then(function (a) { out.push({ address: a, change: change, index: idx }); });
      })(i);
      return p.then(function () { return out; });
    });
  }

  // Synchronous Bitcoin mainnet address validator: BIP173/BIP350 Bech32/Bech32m and Base58Check.
  var SHA_K = [
    0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
    0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
    0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
    0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
    0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
    0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
    0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
    0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
  ];
  function sha256Sync(msg) {
    var len = msg.length, padLen = ((len + 9 + 63) >> 6) << 6, m = new Uint8Array(padLen), i, j;
    m.set(msg); m[len] = 0x80;
    var bits = len * 8;
    for (i = 0; i < 4; i++) m[padLen - 1 - i] = (bits >>> (8 * i)) & 255;
    var H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
    var W = new Uint32Array(64);
    function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }
    for (var off = 0; off < padLen; off += 64) {
      for (i = 0; i < 16; i++) W[i] = ((m[off + 4 * i] << 24) | (m[off + 4 * i + 1] << 16) | (m[off + 4 * i + 2] << 8) | m[off + 4 * i + 3]) >>> 0;
      for (i = 16; i < 64; i++) {
        var s0 = (rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3)) >>> 0;
        var s1 = (rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10)) >>> 0;
        W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
      }
      var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (i = 0; i < 64; i++) {
        var S1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
        var ch = ((e & f) ^ (~e & g)) >>> 0;
        var t1 = (h + S1 + ch + SHA_K[i] + W[i]) >>> 0;
        var S0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
        var maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
        var t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    var out = new Uint8Array(32);
    for (i = 0; i < 8; i++) for (j = 0; j < 4; j++) out[4 * i + j] = (H[i] >>> (24 - 8 * j)) & 255;
    return out;
  }
  function normalizeAddress(raw) {
    if (typeof raw !== "string" || raw.length < 14 || raw.length > 90) return null;
    if (/^(bc1|BC1)/.test(raw)) {
      if (raw !== raw.toLowerCase() && raw !== raw.toUpperCase()) return null;
      var s = raw.toLowerCase(), rest = s.slice(3), data = [], i;
      if (rest.length < 7) return null;
      for (i = 0; i < rest.length; i++) { var v = BECH.indexOf(rest[i]); if (v < 0) return null; data.push(v); }
      var ver = data[0];
      if (ver > 16) return null;
      if (polymod([3, 3, 0, 2, 3].concat(data)) !== (ver === 0 ? 1 : 0x2bc830a3)) return null;
      var prog5 = data.slice(1, -6), acc = 0, bits = 0, progLen = 0;
      for (i = 0; i < prog5.length; i++) { acc = (acc << 5) | prog5[i]; bits += 5; while (bits >= 8) { bits -= 8; progLen++; } }
      if (bits >= 5 || (acc & ((1 << bits) - 1)) !== 0) return null;
      if (progLen < 2 || progLen > 40) return null;
      if (ver === 0 && progLen !== 20 && progLen !== 32) return null;
      if (ver === 1 && progLen !== 32) return null;
      return s;
    }
    if (/^[13][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(raw)) {
      var bytes; try { bytes = b58decode(raw); } catch (e) { return null; }
      if (bytes.length !== 25) return null;
      if ((raw[0] === "1" && bytes[0] !== 0) || (raw[0] === "3" && bytes[0] !== 5)) return null;
      var chk = sha256Sync(sha256Sync(bytes.subarray(0, 21)));
      for (var k = 0; k < 4; k++) if (chk[k] !== bytes[21 + k]) return null;
      return raw;
    }
    return null;
  }

  root.BitlineXpub = { parse: parse, descriptorChecksum: descriptorChecksum, multiScript: multiScript, multiAddress: multiAddress, child: child, addresses: addresses, toAddress: toAddress, ripemd160: ripemd160, hex: hex, b58encode: b58encode, b58decode: b58decode, compress: compress, normalizeAddress: normalizeAddress };
  if (typeof module !== "undefined") module.exports = root.BitlineXpub;
})(typeof window !== "undefined" ? window : globalThis);
