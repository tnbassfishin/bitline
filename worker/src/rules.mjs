// Pure rule checks for background alerts. Shared by the Worker and the tests.
// state: { price, fee, height, tx: { [id]: true when confirmed }, addr: { [address]: tx count } }
export function neededState(rules) {
  return {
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
export function cleanRules(input) {
  if (!Array.isArray(input)) return [];
  const out = [];
  for (const r of input.slice(0, 50)) {
    if (!r || typeof r !== "object") continue;
    const v = Number(r.v);
    if (r.t === "price" && (r.dir === "above" || r.dir === "below") && v > 0 && v < 1e9) out.push({ t: "price", dir: r.dir, v });
    else if ((r.t === "feeBelow" || r.t === "feeAbove") && v >= 0 && v < 1e6) out.push({ t: r.t, v });
    else if (r.t === "height" && Number.isInteger(v) && v > 0 && v < 1e8) out.push({ t: "height", v });
    else if (r.t === "tx" && /^[0-9a-f]{64}$/i.test(String(r.v))) out.push({ t: "tx", v: String(r.v).toLowerCase() });
    else if (r.t === "addr" && /^(bc1[0-9a-z]{11,87}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/i.test(String(r.v))) out.push({ t: "addr", v: String(r.v), n: Math.max(0, Math.floor(Number(r.n) || 0)) });
    else if (r.t === "block") out.push({ t: "block" });
  }
  return out;
}
