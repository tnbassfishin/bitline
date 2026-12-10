// Pure rule checks for background alerts. Shared by the Worker and the tests.
// state: { price, fee, height, tx: { [id]: true when confirmed }, addr: { [address]: tx count } }
const FEE_LEVELS = [0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 30, 40, 50, 60, 70, 80, 90, 100, 125, 150, 175, 200, 250, 300, 350, 400, 500, 600, 700, 800, 900, 1000, 1200, 1400, 1600, 1800, 2000];
// Fee that gets into the first `blocks` blocks: walk down from the most expensive bucket until enough vsize is covered.
export function feeFor(vsizes, blocks) {
  const need = blocks * 1e6; let sum = 0;
  for (let i = vsizes.length - 1; i >= 0; i--) { sum += vsizes[i]; if (sum >= need) return Math.max(FEE_LEVELS[i], 1); }
  return 1;
}
// How cheap is the latest next-block fee compared with the rest of the window? pct = share of samples that cost more.
export function cheapness(rows) {
  const vals = (rows || []).filter(r => r && Array.isArray(r.vsizes) && r.vsizes.length === FEE_LEVELS.length && r.added).sort((a, b) => a.added - b.added).map(r => feeFor(r.vsizes, 1));
  if (vals.length < 8) return null;
  const fee = vals[vals.length - 1];
  return { fee, pct: Math.round(vals.filter(v => v > fee).length / vals.length * 100), n: vals.length };
}

export function neededState(rules) {
  return {
    cheap: rules.some(r => r.t === "feeCheap"),
    tx: [...new Set(rules.filter(r => r.t === "tx").map(r => r.v))],
    addr: [...new Set(rules.filter(r => r.t === "addr").map(r => r.v))]
  };
}

export const ADDR_COOLDOWN_SEC = 600; // at most one push per watched address every 10 minutes
export function evaluate(rules, state, now = Math.floor(Date.now() / 1000)) {
  const fired = [], keep = [];
  for (const r of rules) {
    if (r.t === "price" && state.price != null && (r.dir === "above" ? state.price >= r.v : state.price <= r.v)) {
      fired.push({ title: "Bitline price alert", body: "Bitcoin " + (r.dir === "above" ? "rose above $" : "fell below $") + Math.round(r.v).toLocaleString("en-US") + ". Now $" + Math.round(state.price).toLocaleString("en-US") + "." });
    } else if ((r.t === "feeBelow" || r.t === "feeAbove") && state.fee != null && (r.t === "feeBelow" ? state.fee <= r.v : state.fee >= r.v)) {
      fired.push({ title: "Bitline fee alert", body: "The fastest fee " + (r.t === "feeBelow" ? "fell below " : "rose above ") + r.v + " sat/vB. Now " + state.fee + " sat/vB." });
    } else if (r.t === "feeCheap" && state.cheap && state.cheap.pct >= r.v) {
      fired.push({ title: "Bitline fee alert", body: "Fees are cheap: " + state.cheap.fee + " sat/vB for the next block, lower than " + state.cheap.pct + "% of the last 24 hours." });
    } else if (r.t === "height" && state.height != null && state.height >= r.v) {
      fired.push({ title: "Bitline block alert", body: "Block " + r.v.toLocaleString("en-US") + " has been mined." });
    } else if (r.t === "tx" && state.tx && state.tx[r.v]) {
      fired.push({ title: "Bitline transaction alert", body: "Transaction " + r.v.slice(0, 8) + "… has confirmed." });
    } else if (r.t === "addr" && state.addr && state.addr[r.v] != null && state.addr[r.v] > r.n) {
      const cooling = typeof r.lastFired === "number" && Number.isFinite(r.lastFired) && (now - r.lastFired) < ADDR_COOLDOWN_SEC;
      if (cooling) {
        keep.push({ ...r, n: state.addr[r.v] });
      } else {
        fired.push({ title: "Bitline address alert", body: "New activity on " + r.v.slice(0, 8) + "…" });
        keep.push({ ...r, n: state.addr[r.v], lastFired: now }); // keep watching, with the new count & cooldown
      }
    } else if (r.t === "block" && state.height != null) {
      if (r.last != null && state.height > r.last) fired.push({ title: "New Bitcoin block", body: "Block " + state.height.toLocaleString("en-US") + " was just mined." });
      keep.push({ ...r, last: state.height });
    } else keep.push(r);
  }
  return { fired, keep };
}

// Strict Bitcoin mainnet address validation: full BIP173/BIP350 Bech32/Bech32m checksum and Base58Check checksum.
const BECH = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const SHA_K = [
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
  const len = msg.length, padLen = ((len + 9 + 63) >> 6) << 6, m = new Uint8Array(padLen);
  m.set(msg); m[len] = 0x80;
  const bits = len * 8;
  for (let i = 0; i < 4; i++) m[padLen - 1 - i] = (bits >>> (8 * i)) & 255;
  const H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  const W = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < padLen; off += 64) {
    for (let i = 0; i < 16; i++) W[i] = ((m[off + 4 * i] << 24) | (m[off + 4 * i + 1] << 16) | (m[off + 4 * i + 2] << 8) | m[off + 4 * i + 3]) >>> 0;
    for (let i = 16; i < 64; i++) {
      const s0 = (rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3)) >>> 0;
      const s1 = (rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10)) >>> 0;
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
      const ch = ((e & f) ^ (~e & g)) >>> 0;
      const t1 = (h + S1 + ch + SHA_K[i] + W[i]) >>> 0;
      const S0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
      const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 8; i++) for (let j = 0; j < 4; j++) out[4 * i + j] = (H[i] >>> (24 - 8 * j)) & 255;
  return out;
}
function bech32Polymod(values) {
  const G = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let c = 1;
  for (let i = 0; i < values.length; i++) {
    const b = c >>> 25;
    c = ((c & 0x1ffffff) << 5) ^ values[i];
    for (let j = 0; j < 5; j++) if ((b >>> j) & 1) c ^= G[j];
  }
  return c >>> 0;
}
export function normalizeAddress(raw) {
  if (typeof raw !== "string" || raw.length < 14 || raw.length > 90) return null;
  if (/^(bc1|BC1)/.test(raw)) {
    if (raw !== raw.toLowerCase() && raw !== raw.toUpperCase()) return null; // BIP173/350 forbids mixed case
    const s = raw.toLowerCase();
    const rest = s.slice(3);
    if (rest.length < 7) return null;
    const data = [];
    for (let i = 0; i < rest.length; i++) {
      const v = BECH.indexOf(rest[i]);
      if (v < 0) return null;
      data.push(v);
    }
    const ver = data[0];
    if (ver > 16) return null;
    const hrpExp = [3, 3, 0, 2, 3]; // hrp "bc"
    const pm = bech32Polymod(hrpExp.concat(data));
    if (pm !== (ver === 0 ? 1 : 0x2bc830a3)) return null;
    const prog5 = data.slice(1, -6);
    let acc = 0, bits = 0, progLen = 0;
    for (let i = 0; i < prog5.length; i++) {
      acc = (acc << 5) | prog5[i]; bits += 5;
      while (bits >= 8) { bits -= 8; progLen++; }
    }
    if (bits >= 5 || (acc & ((1 << bits) - 1)) !== 0) return null;
    if (progLen < 2 || progLen > 40) return null;
    if (ver === 0 && progLen !== 20 && progLen !== 32) return null;
    if (ver === 1 && progLen !== 32) return null;
    return s;
  }
  if (/^[13][1-9A-HJ-NP-Za-km-z]{25,34}$/.test(raw)) {
    let n = 0n;
    for (let i = 0; i < raw.length; i++) {
      const d = B58.indexOf(raw[i]);
      if (d < 0) return null;
      n = n * 58n + BigInt(d);
    }
    const bytes = [];
    while (n > 0n) { bytes.unshift(Number(n & 255n)); n >>= 8n; }
    for (let i = 0; i < raw.length && raw[i] === "1"; i++) bytes.unshift(0);
    if (bytes.length !== 25) return null;
    if ((raw[0] === "1" && bytes[0] !== 0x00) || (raw[0] === "3" && bytes[0] !== 0x05)) return null;
    const body = new Uint8Array(bytes.slice(0, 21));
    const chk = sha256Sync(sha256Sync(body));
    for (let i = 0; i < 4; i++) if (chk[i] !== bytes[21 + i]) return null;
    return raw;
  }
  return null;
}

export function ruleKey(r) {
  if (r.t === "price") return "price:" + r.dir + ":" + r.v;
  if (r.t === "block") return "block";
  return r.t + ":" + r.v;
}

// Accepts only what the app sends, with sane limits, so strangers can't store junk.
export const MAX_LOOKUPS = { tx: 10, addr: 30 }; // addresses: enough for a followed wallet
export function cleanRules(input) {
  if (!Array.isArray(input)) return [];
  const out = [], seen = { tx: new Set(), addr: new Set(), other: new Set() };
  const addOther = (r) => {
    const k = ruleKey(r);
    if (!seen.other.has(k)) { seen.other.add(k); out.push(r); }
  };
  for (const r of input) {
    if (out.length >= 50) break;
    if (!r || typeof r !== "object") continue;
    const v = Number(r.v);
    if (r.t === "price" && (r.dir === "above" || r.dir === "below") && Number.isFinite(v) && v > 0 && v < 1e9) addOther({ t: "price", dir: r.dir, v });
    else if ((r.t === "feeBelow" || r.t === "feeAbove") && Number.isFinite(v) && v >= 0 && v < 1e6) addOther({ t: r.t, v });
    else if (r.t === "feeCheap" && Number.isFinite(v) && v >= 50 && v <= 95) addOther({ t: "feeCheap", v: Math.round(v) });
    else if (r.t === "height" && Number.isInteger(v) && v > 0 && v < 1e8) addOther({ t: "height", v });
    else if (r.t === "tx" && /^[0-9a-f]{64}$/i.test(String(r.v))) {
      const txid = String(r.v).toLowerCase();
      if (seen.tx.size < MAX_LOOKUPS.tx && !seen.tx.has(txid)) { seen.tx.add(txid); out.push({ t: "tx", v: txid }); }
    } else if (r.t === "addr") {
      const addr = normalizeAddress(String(r.v || ""));
      if (addr && seen.addr.size < MAX_LOOKUPS.addr && !seen.addr.has(addr)) {
        seen.addr.add(addr);
        const n = Number(r.n);
        out.push({ t: "addr", v: addr, n: Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0 });
      }
    } else if (r.t === "block") addOther({ t: "block" });
  }
  return out;
}

// Only real web-push services may be used as a push address. Otherwise anyone could point the Worker at a stranger's website
// and have it send requests there. `extra` lets a deployment or a test add hosts.
const PUSH_HOSTS = ["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com", "wns.windows.com"];
const PUSH_SUFFIXES = [".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com"];
export function normalizePushEndpoint(endpoint, extra = []) {
  if (typeof endpoint !== "string" || endpoint.length > 1000) return null;
  let u; try { u = new URL(endpoint); } catch { return null; }
  if (u.protocol !== "https:" || u.username || u.password || u.hash || (u.port && u.port !== "443")) return null;
  const h = u.hostname.toLowerCase();
  if (!(PUSH_HOSTS.includes(h) || PUSH_SUFFIXES.some(x => h.endsWith(x)) || extra.includes(h))) return null;
  return u.href;
}
export function pushEndpointOk(endpoint, extra = []) {
  return !!normalizePushEndpoint(endpoint, extra);
}
