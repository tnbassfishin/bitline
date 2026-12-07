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

export function evaluate(rules, state) {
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
      fired.push({ title: "Bitline address alert", body: "New activity on " + r.v.slice(0, 8) + "…" });
      keep.push({ ...r, n: state.addr[r.v] }); // keep watching, with the new count
    } else if (r.t === "block" && state.height != null) {
      if (r.last != null && state.height > r.last) fired.push({ title: "New Bitcoin block", body: "Block " + state.height.toLocaleString("en-US") + " was just mined." });
      keep.push({ ...r, last: state.height });
    } else keep.push(r);
  }
  return { fired, keep };
}

// Accepts only what the app sends, with sane limits, so strangers can't store junk.
export const MAX_LOOKUPS = { tx: 10, addr: 30 }; // addresses: enough for a followed wallet
export function cleanRules(input) {
  if (!Array.isArray(input)) return [];
  const out = [], seen = { tx: 0, addr: 0 };
  for (const r of input.slice(0, 50)) {
    if (!r || typeof r !== "object") continue;
    const v = Number(r.v);
    // Each transaction or address rule costs one request to mempool.space every minute, so a device gets only a few.
    if ((r.t === "tx" || r.t === "addr") && seen[r.t] >= MAX_LOOKUPS[r.t]) continue;
    if (r.t === "tx" || r.t === "addr") seen[r.t]++;
    if (r.t === "price" && (r.dir === "above" || r.dir === "below") && v > 0 && v < 1e9) out.push({ t: "price", dir: r.dir, v });
    else if ((r.t === "feeBelow" || r.t === "feeAbove") && v >= 0 && v < 1e6) out.push({ t: r.t, v });
    else if (r.t === "feeCheap" && v >= 50 && v <= 95) out.push({ t: "feeCheap", v: Math.round(v) });
    else if (r.t === "height" && Number.isInteger(v) && v > 0 && v < 1e8) out.push({ t: "height", v });
    else if (r.t === "tx" && /^[0-9a-f]{64}$/i.test(String(r.v))) out.push({ t: "tx", v: String(r.v).toLowerCase() });
    else if (r.t === "addr" && /^(bc1[0-9a-z]{11,87}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/i.test(String(r.v))) out.push({ t: "addr", v: String(r.v), n: Math.max(0, Math.floor(Number(r.n) || 0)) });
    else if (r.t === "block") out.push({ t: "block" });
  }
  return out;
}

// Only real web-push services may be used as a push address. Otherwise anyone could point the Worker at a stranger's website
// and have it send requests there. `extra` lets a deployment or a test add hosts.
const PUSH_HOSTS = ["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com", "wns.windows.com"];
const PUSH_SUFFIXES = [".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com"];
export function pushEndpointOk(endpoint, extra = []) {
  let u; try { u = new URL(endpoint); } catch { return false; }
  if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443") || endpoint.length > 1000) return false;
  const h = u.hostname.toLowerCase();
  return PUSH_HOSTS.includes(h) || PUSH_SUFFIXES.some(x => h.endsWith(x)) || extra.includes(h);
}
