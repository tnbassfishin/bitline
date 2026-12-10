#!/usr/bin/env node
/* Fetch daily public Macro, On-Chain (UTXO-age), HODL Waves, and Spot ETF datasets into data/*.json.
 * Designed to run daily via .github/workflows/update-datasets.yml with zero paid keys.
 * Usage:
 *   node scripts/fetch-datasets.mjs                # fetch all datasets
 *   node scripts/fetch-datasets.mjs --only=macro   # fetch only macro.json
 *   node scripts/fetch-datasets.mjs --only=bgeo    # fetch only BGeometrics datasets
 */
import fs from "node:fs";
import https from "node:https";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "..", "data");
fs.mkdirSync(DATA_DIR, { recursive: true });

const args = process.argv.slice(2);
const onlyArg = (args.find(a => a.startsWith("--only=")) || "").split("=")[1] || "all";
const UA = "Mozilla/5.0";

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function readExisting(file) {
  try { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), "utf8")); }
  catch { return null; }
}

function writeJson(file, obj) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    throw new Error(`Refusing to write malformed dataset object for ${file}`);
  }
  const serialized = JSON.stringify(obj) + "\n";
  const byteLen = Buffer.byteLength(serialized, "utf8");
  if (byteLen > MAX_RESPONSE_BYTES) {
    throw new Error(`Refusing to write oversized dataset ${file} (${byteLen} bytes)`);
  }
  fs.writeFileSync(path.join(DATA_DIR, file), serialized, "utf8");
  const kb = (fs.statSync(path.join(DATA_DIR, file)).size / 1024).toFixed(1);
  console.log(`wrote data/${file} (${kb} KB)`);
}

function round(v, d = 4) {
  if (!Number.isFinite(v)) return null;
  const p = Math.pow(10, d);
  return Math.round(v * p) / p;
}

function dayTs(sec) {
  return Math.floor(sec / 86400) * 86400;
}

function dedupePairs(pairs, decimals = 4) {
  const map = new Map();
  for (const [t, v] of pairs) {
    if (!Number.isFinite(t) || !Number.isFinite(v)) continue;
    const d = dayTs(t);
    if (d < 1230940800) continue; // before Genesis (2009-01-03)
    map.set(d, round(v, decimals));
  }
  return Array.from(map.entries()).sort((a, b) => a[0] - b[0]);
}

const ALLOWED_HOSTS = new Set([
  "query1.finance.yahoo.com",
  "fred.stlouisfed.org",
  "freegoldapi.com",
  "bitcoin-data.com",
  "api.bitcoin-data.com",
  "www.deribit.com",
  "www.okx.com",
  "api.exchange.coinbase.com",
  "api.kraken.com",
  "bitnodes.io",
  "btcnodes.io",
  "api.blockchain.info",
  "mempool.space",
  "api.coingecko.com"
]);
const MAX_RESPONSE_BYTES = 25 * 1024 * 1024;

function safeUrlForLog(url) {
  try { const u = new URL(url); return u.origin + u.pathname; }
  catch { return "[invalid-url]"; }
}

function assertAllowedUrl(url) {
  const u = new URL(url);
  if (u.protocol !== "https:" || !ALLOWED_HOSTS.has(u.hostname.toLowerCase())) {
    throw new Error(`Disallowed host or protocol: ${safeUrlForLog(url)}`);
  }
  return u;
}

function fetchText(url, headers = {}, redirects = 0) {
  return new Promise((resolve, reject) => {
    let parsed;
    try { parsed = assertAllowedUrl(url); } catch (e) { reject(e); return; }
    const req = https.get(parsed.href, {
      family: 4,
      headers: { "user-agent": UA, accept: "*/*", ...headers }
    }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 5) {
        res.resume();
        let nextUrl;
        try {
          const next = assertAllowedUrl(new URL(res.headers.location, parsed.href).href);
          if (parsed.searchParams.has("token") && next.origin !== parsed.origin) {
            throw new Error(`Refused cross-origin redirect for tokenized request: ${safeUrlForLog(url)}`);
          }
          nextUrl = next.href;
        } catch (e) {
          reject(e);
          return;
        }
        const sameOrigin = new URL(nextUrl).origin === parsed.origin;
        resolve(fetchText(nextUrl, sameOrigin ? headers : {}, redirects + 1));
        return;
      }
      const chunks = [];
      let totalBytes = 0;
      res.on("data", c => {
        totalBytes += c.length;
        if (totalBytes > MAX_RESPONSE_BYTES) {
          req.destroy(new Error(`Response too large for ${safeUrlForLog(url)}`));
          return;
        }
        chunks.push(c);
      });
      res.on("end", () => {
        const body = Buffer.concat(chunks).toString("utf8");
        if (res.statusCode < 200 || res.statusCode >= 300) {
          const err = new Error(`HTTP ${res.statusCode} for ${safeUrlForLog(url)}`);
          err.status = res.statusCode;
          reject(err);
          return;
        }
        resolve(body);
      });
    });
    req.setTimeout(25000, () => { req.destroy(new Error(`Timeout for ${safeUrlForLog(url)}`)); });
    req.on("error", reject);
  });
}

async function fetchJson(url, headers = {}) {
  return JSON.parse(await fetchText(url, { accept: "application/json", ...headers }));
}

// ── 1. Macro & Traditional Markets (Gold, Silver, S&P 500, DXY, MSTR) ──
async function fetchYahoo(symbol, period1 = 1279411200) {
  const period2 = Math.floor(Date.now() / 1000) + 86400;
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=${period1}&period2=${period2}&interval=1d`;
  const j = await fetchJson(url);
  const res = j && j.chart && j.chart.result && j.chart.result[0];
  if (!res || !Array.isArray(res.timestamp)) throw new Error("empty yahoo response");
  const closes = res.indicators && res.indicators.quote && res.indicators.quote[0] && res.indicators.quote[0].close || [];
  const pairs = [];
  for (let i = 0; i < res.timestamp.length; i++) {
    const v = closes[i];
    if (v != null && Number.isFinite(v) && v > 0) pairs.push([res.timestamp[i], v]);
  }
  return dedupePairs(pairs, 2);
}

async function fetchFred(seriesId) {
  const txt = await fetchText(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${encodeURIComponent(seriesId)}`);
  const pairs = [];
  for (const line of txt.split(/\r?\n/).slice(1)) {
    const [d, val] = line.split(",");
    if (!d || !val || val === ".") continue;
    const t = Date.parse(d + "T00:00:00Z") / 1000;
    const v = Number(val);
    if (Number.isFinite(t) && Number.isFinite(v) && v > 0) pairs.push([t, v]);
  }
  return dedupePairs(pairs, 2);
}

async function fetchFreeGold() {
  const arr = await fetchJson("https://freegoldapi.com/data/latest.json");
  const pairs = [];
  for (const row of arr || []) {
    if (!row || !row.date || !(row.price > 0)) continue;
    const t = Date.parse(row.date + "T00:00:00Z") / 1000;
    if (t >= 1279411200) pairs.push([t, +row.price]);
  }
  return dedupePairs(pairs, 2);
}

async function updateMacro() {
  console.log("Fetching macro datasets...");
  const prev = readExisting("macro.json") || {};
  const out = {
    updated: new Date().toISOString(),
    gold: prev.gold || [],
    silver: prev.silver || [],
    sp500: prev.sp500 || [],
    dxy: prev.dxy || [],
    mstr: prev.mstr || []
  };

  const jobs = [
    ["gold", () => fetchYahoo("GC=F").catch(fetchFreeGold)],
    ["silver", () => fetchYahoo("SI=F")],
    ["sp500", () => fetchYahoo("^GSPC").catch(() => fetchFred("SP500"))],
    ["dxy", () => fetchYahoo("DX-Y.NYB").catch(() => fetchFred("DTWEXBGS"))],
    ["mstr", () => fetchYahoo("MSTR")]
  ];

  for (const [key, fn] of jobs) {
    try {
      const series = await fn();
      if (series.length >= 100) {
        out[key] = series;
        console.log(`  ok   macro.${key}: ${series.length} days`);
      } else {
        console.log(`  skip macro.${key}: too few rows (${series.length})`);
      }
    } catch (e) {
      console.log(`  warn macro.${key}: ${e.message} (keeping ${out[key].length} cached rows)`);
    }
    await sleep(400);
  }

  writeJson("macro.json", out);
}

// ── 2. BGeometrics UTXO-age On-Chain, HODL Waves, and Spot ETFs (10 endpoints total) ──
function bgUrl(endpoint) {
  const token = process.env.BGEOMETRICS_TOKEN;
  if (token) return `https://api.bitcoin-data.com/v1/${endpoint}?token=${encodeURIComponent(token)}`;
  return `https://bitcoin-data.com/v1/${endpoint}`;
}

function parseBgScalar(rows, decimals = 4) {
  const pairs = [];
  for (const r of rows || []) {
    if (!r || typeof r !== "object") continue;
    const t = r.unixTs != null ? Number(r.unixTs) : (r.d ? Date.parse(r.d + "T00:00:00Z") / 1000 : NaN);
    let val = NaN;
    for (const k of Object.keys(r)) {
      if (k === "d" || k === "unixTs" || k === "theDay") continue;
      const n = Number(r[k]);
      if (Number.isFinite(n)) { val = n; break; }
    }
    if (Number.isFinite(t) && Number.isFinite(val)) pairs.push([t, val]);
  }
  return dedupePairs(pairs, decimals);
}

const HODL_KEYS = [
  "age_0d_1d", "age_1d_1w", "age_1w_1m", "age_1m_3m", "age_3m_6m",
  "age_6m_1y", "age_1y_2y", "age_2y_3y", "age_3y_4y", "age_4y_5y",
  "age_5y_7y", "age_7y_10y", "age_10y"
];

function parseBgHodl(rows) {
  const byDay = new Map();
  for (const r of rows || []) {
    if (!r || typeof r !== "object") continue;
    const t = r.unixTs != null ? Number(r.unixTs) : (r.d ? Date.parse(r.d + "T00:00:00Z") / 1000 : NaN);
    if (!Number.isFinite(t)) continue;
    const d = dayTs(t);
    if (d < 1230940800) continue; // before Genesis (2009-01-03)
    const vals = HODL_KEYS.map(k => Math.round(Number(r[k]) || 0));
    const sum = vals.reduce((a, b) => a + b, 0);
    if (sum > 0) byDay.set(d, vals);
  }
  const days = Array.from(byDay.keys()).sort((a, b) => a - b);
  const cols = HODL_KEYS.map(() => []);
  for (const d of days) {
    const vals = byDay.get(d);
    for (let i = 0; i < vals.length; i++) cols[i].push(vals[i]);
  }
  return { updated: new Date().toISOString(), keys: HODL_KEYS, t: days, bands: cols };
}

async function updateBGeometrics() {
  console.log("Fetching BGeometrics on-chain, HODL waves, and ETF datasets...");
  const prevOn = readExisting("onchain.json") || {};
  const onchain = {
    updated: prevOn.updated || null,
    sthRp: prevOn.sthRp || [],
    lthRp: prevOn.lthRp || [],
    sopr: prevOn.sopr || [],
    sthSopr: prevOn.sthSopr || [],
    lthSopr: prevOn.lthSopr || [],
    cdd: prevOn.cdd || [],
    vdd: prevOn.vdd || [],
    supplyProfit: prevOn.supplyProfit || []
  };

  let onchainChanged = false;
  const scalarJobs = [
    ["sthRp", "sth-realized-price", 2],
    ["lthRp", "lth-realized-price", 2],
    ["sopr", "sopr", 4],
    ["sthSopr", "sth-sopr", 4],
    ["lthSopr", "lth-sopr", 4],
    ["cdd", "cdd", 0],
    ["vdd", "vdd-multiple", 4],
    ["supplyProfit", "supply-profit", 0]
  ];

  for (const [key, ep, dec] of scalarJobs) {
    try {
      const raw = await fetchJson(bgUrl(ep));
      const series = parseBgScalar(raw, dec);
      if (series.length >= 30) {
        onchain[key] = series;
        onchainChanged = true;
        console.log(`  ok   onchain.${key}: ${series.length} days`);
      } else {
        console.log(`  skip onchain.${key}: too few rows (${series.length})`);
      }
    } catch (e) {
      console.log(`  warn onchain.${key}: ${e.message} (keeping ${onchain[key].length} cached rows)`);
      if (e.status === 429) { console.log("  rate-limited; stopping BGeometrics batch."); break; }
    }
    await sleep(1200);
  }
  if (onchainChanged || !fs.existsSync(path.join(DATA_DIR, "onchain.json"))) {
    if (onchainChanged) onchain.updated = new Date().toISOString();
    writeJson("onchain.json", onchain);
  }

  // HODL waves (1 endpoint powers 15+ charts)
  const prevHodl = readExisting("hodl.json") || { updated: null, keys: HODL_KEYS, t: [], bands: HODL_KEYS.map(() => []) };
  try {
    const raw = await fetchJson(bgUrl("hodl-waves-supply"));
    const parsed = parseBgHodl(raw);
    if (parsed.t.length >= 30) {
      writeJson("hodl.json", parsed);
      console.log(`  ok   hodl: ${parsed.t.length} days`);
    } else if (!fs.existsSync(path.join(DATA_DIR, "hodl.json"))) {
      writeJson("hodl.json", prevHodl);
    }
  } catch (e) {
    console.log(`  warn hodl: ${e.message} (keeping ${prevHodl.t.length} cached rows)`);
    if (!fs.existsSync(path.join(DATA_DIR, "hodl.json"))) writeJson("hodl.json", prevHodl);
  }
  await sleep(1200);

  // Spot BTC ETF total holdings + daily net BTC flows
  const prevEtf = readExisting("etf.json") || { updated: null, holdings: [], flows: [] };
  let etfHoldings = prevEtf.holdings || [];
  let etfFlows = prevEtf.flows || [];
  try {
    const raw = await fetchJson(bgUrl("etf-btc-total"));
    const series = parseBgScalar(raw, 2);
    if (series.length >= 20) {
      etfHoldings = series;
      console.log(`  ok   etf.holdings: ${series.length} days`);
    }
  } catch (e) {
    console.log(`  warn etf.holdings: ${e.message} (keeping ${etfHoldings.length} cached rows)`);
  }
  await sleep(1200);
  try {
    const raw = await fetchJson(bgUrl("etf-flow-btc"));
    const series = parseBgScalar(raw, 2);
    if (series.length >= 20) {
      etfFlows = series;
      console.log(`  ok   etf.flows: ${series.length} days`);
    }
  } catch (e) {
    console.log(`  warn etf.flows: ${e.message} (keeping ${etfFlows.length} cached rows)`);
  }
  writeJson("etf.json", { updated: new Date().toISOString(), holdings: etfHoldings, flows: etfFlows });
}

// ── 3. Derivatives (Deribit DVOL/Futures/Options, OKX Funding & OI, Coinbase Premium) ──
async function updateDerivatives() {
  console.log("Fetching derivatives datasets...");
  const prev = readExisting("derivatives.json") || {};
  const out = {
    updated: new Date().toISOString(),
    snapshot: Object.assign({
      fundingRate8h: null,
      fundingAnnualized: null,
      futuresOiUsd: null,
      futuresBasisPct: null,
      dvol: null,
      optionsOiBtc: null,
      callOiBtc: null,
      putOiBtc: null,
      putCallRatio: null,
      coinbasePremiumPct: null
    }, prev.snapshot || {}),
    funding: prev.funding || [],
    oi: prev.oi || [],
    dvol: prev.dvol || [],
    premium: prev.premium || []
  };

  // Deribit DVOL (daily implied volatility index, up to 3 years)
  try {
    const endMs = Date.now();
    const startMs = endMs - 1095 * 86400 * 1000;
    const j = await fetchJson(`https://www.deribit.com/api/v2/public/get_volatility_index_data?currency=BTC&start_timestamp=${startMs}&end_timestamp=${endMs}&resolution=1D`);
    const rows = (j && j.result && j.result.data) || [];
    const pairs = rows.map(r => [Math.floor(r[0] / 1000), Number(r[4])]).filter(p => Number.isFinite(p[1]) && p[1] > 0);
    if (pairs.length >= 30) {
      out.dvol = dedupePairs(pairs, 2);
      out.snapshot.dvol = out.dvol[out.dvol.length - 1][1];
      console.log(`  ok   derivatives.dvol: ${out.dvol.length} days (now ${out.snapshot.dvol})`);
    }
  } catch (e) { console.log(`  warn derivatives.dvol: ${e.message}`); }

  // Deribit Futures summary (perp funding, total futures OI, annualized basis)
  try {
    const j = await fetchJson("https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=BTC&kind=future");
    const list = (j && j.result) || [];
    const perp = list.find(x => x.instrument_name === "BTC-PERPETUAL");
    let totalOiUsd = 0;
    const bases = [];
    const nowMs = Date.now();
    for (const x of list) {
      if (Number.isFinite(x.open_interest)) totalOiUsd += x.open_interest;
      const spotRef = x.underlying_price || x.estimated_delivery_price;
      if (x.instrument_name !== "BTC-PERPETUAL" && x.mark_price > 0 && spotRef > 0 && x.open_interest > 5e6) {
        const m = /^BTC-(\d{1,2})([A-Z]{3})(\d{2})$/.exec(x.instrument_name);
        if (m) {
          const mon = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 }[m[2]];
          if (mon != null) {
            const expMs = Date.UTC(2000 + Number(m[3]), mon, Number(m[1]), 8, 0, 0);
            const daysLeft = (expMs - nowMs) / 86400000;
            if (daysLeft >= 14 && daysLeft <= 180) {
              const ann = ((x.mark_price / spotRef) - 1) * (365 / daysLeft) * 100;
              if (Number.isFinite(ann)) bases.push([x.open_interest, ann]);
            }
          }
        }
      }
    }
    if (perp && Number.isFinite(perp.funding_8h)) {
      out.snapshot.fundingRate8h = round(perp.funding_8h * 100, 4); // % per 8h
      out.snapshot.fundingAnnualized = round(perp.funding_8h * 3 * 365 * 100, 2);
    }
    if (totalOiUsd > 0) out.snapshot.futuresOiUsd = Math.round(totalOiUsd);
    if (bases.length) {
      const wSum = bases.reduce((s, b) => s + b[0], 0);
      out.snapshot.futuresBasisPct = round(bases.reduce((s, b) => s + b[0] * b[1], 0) / wSum, 2);
    }
    console.log(`  ok   derivatives.futures: funding8h=${out.snapshot.fundingRate8h}% basis=${out.snapshot.futuresBasisPct}%`);
  } catch (e) { console.log(`  warn derivatives.futures: ${e.message}`); }

  // Deribit Options OI (calls vs puts)
  try {
    const j = await fetchJson("https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=BTC&kind=option");
    const list = (j && j.result) || [];
    let callOi = 0, putOi = 0;
    for (const x of list) {
      const oi = Number(x.open_interest) || 0;
      if (oi <= 0) continue;
      if (/-C$/.test(x.instrument_name)) callOi += oi;
      else if (/-P$/.test(x.instrument_name)) putOi += oi;
    }
    if (callOi + putOi > 0) {
      out.snapshot.callOiBtc = round(callOi, 1);
      out.snapshot.putOiBtc = round(putOi, 1);
      out.snapshot.optionsOiBtc = round(callOi + putOi, 1);
      out.snapshot.putCallRatio = round(putOi / (callOi || 1), 3);
      console.log(`  ok   derivatives.options: total=${out.snapshot.optionsOiBtc} BTC P/C=${out.snapshot.putCallRatio}`);
    }
  } catch (e) { console.log(`  warn derivatives.options: ${e.message}`); }

  // OKX perpetual funding rate history (merge with cached history)
  try {
    const j = await fetchJson("https://www.okx.com/api/v5/public/funding-rate-history?instId=BTC-USDT-SWAP&limit=100");
    const rows = (j && j.data) || [];
    const byDay = new Map();
    for (const r of rows) {
      const t = dayTs(Number(r.fundingTime) / 1000);
      const ann = Number(r.fundingRate) * 3 * 365 * 100;
      if (!Number.isFinite(t) || !Number.isFinite(ann)) continue;
      const cur = byDay.get(t) || [0, 0];
      cur[0] += ann; cur[1] += 1;
      byDay.set(t, cur);
    }
    const fresh = Array.from(byDay.entries()).map(([t, [s, n]]) => [t, s / n]);
    if (fresh.length >= 5) {
      out.funding = dedupePairs((out.funding || []).concat(fresh), 2);
      if (out.snapshot.fundingAnnualized == null) {
        out.snapshot.fundingAnnualized = out.funding[out.funding.length - 1][1];
        out.snapshot.fundingRate8h = round(out.snapshot.fundingAnnualized / (3 * 365), 4);
      }
      console.log(`  ok   derivatives.funding: ${out.funding.length} days`);
    }
  } catch (e) { console.log(`  warn derivatives.funding: ${e.message}`); }

  // OKX daily futures open interest history (USD)
  try {
    const j = await fetchJson("https://www.okx.com/api/v5/rubik/stat/contracts/open-interest-volume?ccy=BTC&period=1D");
    const rows = (j && j.data) || [];
    const fresh = rows.map(r => [Math.floor(Number(r[0]) / 1000), Number(r[1])]).filter(p => Number.isFinite(p[1]) && p[1] > 0);
    if (fresh.length >= 5) {
      out.oi = dedupePairs((out.oi || []).concat(fresh), 0);
      if (out.oi.length) out.snapshot.futuresOiUsd = out.oi[out.oi.length - 1][1];
      console.log(`  ok   derivatives.oi: ${out.oi.length} days`);
    }
  } catch (e) { console.log(`  warn derivatives.oi: ${e.message}`); }

  // Coinbase vs Kraken spot premium (%)
  try {
    const [cb, kr] = await Promise.all([
      fetchJson("https://api.exchange.coinbase.com/products/BTC-USD/ticker"),
      fetchJson("https://api.kraken.com/0/public/Ticker?pair=XBTUSD")
    ]);
    const cbP = Number(cb && cb.price);
    const krRec = kr && kr.result && Object.values(kr.result)[0];
    const krP = Number(krRec && krRec.c && krRec.c[0]);
    if (cbP > 0 && krP > 0) {
      const prem = round(((cbP - krP) / krP) * 100, 4);
      out.snapshot.coinbasePremiumPct = prem;
      out.premium = dedupePairs((out.premium || []).concat([[Math.floor(Date.now() / 1000), prem]]), 4);
      console.log(`  ok   derivatives.premium: ${prem}%`);
    }
  } catch (e) { console.log(`  warn derivatives.premium: ${e.message}`); }

  writeJson("derivatives.json", out);
}

// ── 4. Node & Protocol Health (Bitnodes client versions & transport, UTXO set, SegWit weight) ──
async function updateProtocol() {
  console.log("Fetching protocol & node health datasets...");
  const prev = readExisting("protocol.json") || {};
  const out = {
    updated: new Date().toISOString(),
    nodes: prev.nodes || null,
    utxoCount: prev.utxoCount || [],
    segwitPct: prev.segwitPct || [],
    nodeHistory: prev.nodeHistory || []
  };

  // Bitnodes latest crawl snapshot
  try {
    const j = await fetchJson("https://bitnodes.io/api/v1/snapshots/latest/");
    const nodes = j && j.nodes && typeof j.nodes === "object" ? j.nodes : null;
    if (nodes) {
      const entries = Object.entries(nodes);
      let tor = 0, ipv4 = 0, ipv6 = 0, i2p = 0, core = 0, knots = 0, other = 0;
      const verCounts = new Map();
      for (const [addr, info] of entries) {
        if (/\.onion:/i.test(addr)) tor++;
        else if (/\.b32\.i2p:/i.test(addr)) i2p++;
        else if (addr.startsWith("[")) ipv6++;
        else ipv4++;

        const ua = String((info && info[1]) || "").replace(/[^\x20-\x7e]/g, "");
        let label = "Other";
        const km = /Knots:([0-9a-zA-Z._-]+)/i.exec(ua);
        const sm = /\/Satoshi:(\d+\.\d+)/i.exec(ua);
        if (km) {
          knots++;
          label = "Bitcoin Knots " + km[1].slice(0, 8);
        } else if (sm) {
          core++;
          label = "Bitcoin Core " + sm[1] + ".x";
        } else {
          other++;
          const clean = ua.replace(/^\/|\/$/g, "").split(":")[0].trim();
          if (clean) label = clean.slice(0, 24);
        }
        verCounts.set(label, (verCounts.get(label) || 0) + 1);
      }
      const total = entries.length || Number(j.total_nodes) || 0;
      if (total > 100) {
        const clients = Array.from(verCounts.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 10)
          .map(([name, count]) => [name, round((count / total) * 100, 1), count]);
        out.nodes = {
          total,
          height: Number(j.latest_height) || null,
          tor, ipv4, ipv6, i2p,
          core, knots, other,
          clients
        };
        const ts = Number(j.timestamp) || Math.floor(Date.now() / 1000);
        out.nodeHistory = dedupePairs((out.nodeHistory || []).concat([[ts, total]]), 0);
        console.log(`  ok   protocol.nodes: ${total} reachable (Core ${core}, Knots ${knots}, Tor ${tor})`);
      }
    }
  } catch (e) { console.log(`  warn protocol.nodes: ${e.message}`); }

  // UTXO set count (Blockchain.info)
  try {
    const j = await fetchJson("https://api.blockchain.info/charts/utxo-count?timespan=all&sampled=true&format=json");
    const pairs = ((j && j.values) || []).map(p => [Number(p.x), Number(p.y)]).filter(p => p[1] > 0);
    if (pairs.length >= 30) {
      out.utxoCount = dedupePairs(pairs, 0);
      console.log(`  ok   protocol.utxoCount: ${out.utxoCount.length} days`);
    }
  } catch (e) { console.log(`  warn protocol.utxoCount: ${e.message}`); }

  // Witness discount / SegWit adoption proxy from mempool sizes-weights (1y/3y)
  try {
    const j = await fetchJson("https://mempool.space/api/v1/mining/blocks/sizes-weights/3y");
    const sizes = (j && j.sizes) || [];
    const weights = (j && j.weights) || [];
    const wMap = new Map(weights.map(w => [dayTs(w.timestamp), Number(w.avgWeight)]));
    const pairs = [];
    for (const s of sizes) {
      const d = dayTs(s.timestamp);
      const sz = Number(s.avgSize);
      const wt = wMap.get(d);
      if (sz > 0 && wt > 0) {
        // Weight = 3*base + total => witnessRatio = (4*sz - wt) / (3*sz)
        const witShare = Math.max(0, Math.min(100, ((4 * sz - wt) / (3 * sz)) * 100));
        pairs.push([d, witShare]);
      }
    }
    if (pairs.length >= 20) {
      out.segwitPct = dedupePairs(pairs, 1);
      console.log(`  ok   protocol.segwitPct: ${out.segwitPct.length} days`);
    }
  } catch (e) { console.log(`  warn protocol.segwitPct: ${e.message}`); }

  writeJson("protocol.json", out);
}

// ── 5. Institutional Treasuries & Per-Issuer Spot Bitcoin ETFs ──
const ETF_META = [
  { ticker: "IBIT", name: "iShares Bitcoin Trust", issuer: "BlackRock", feePct: 0.25 },
  { ticker: "FBTC", name: "Fidelity Wise Origin", issuer: "Fidelity", feePct: 0.25 },
  { ticker: "GBTC", name: "Grayscale Bitcoin Trust", issuer: "Grayscale", feePct: 1.50 },
  { ticker: "BTC", name: "Grayscale Bitcoin Mini", issuer: "Grayscale", feePct: 0.15 },
  { ticker: "ARKB", name: "ARK 21Shares Bitcoin", issuer: "ARK / 21Shares", feePct: 0.21 },
  { ticker: "BITB", name: "Bitwise Bitcoin ETF", issuer: "Bitwise", feePct: 0.20 },
  { ticker: "HODL", name: "VanEck Bitcoin ETF", issuer: "VanEck", feePct: 0.20 },
  { ticker: "BTCO", name: "Invesco Galaxy Bitcoin", issuer: "Invesco", feePct: 0.25 },
  { ticker: "EZBC", name: "Franklin Bitcoin ETF", issuer: "Franklin", feePct: 0.19 },
  { ticker: "BRRR", name: "CoinShares Valkyrie", issuer: "CoinShares", feePct: 0.25 }
];

const SOVEREIGN_REF = [
  { name: "United States", country: "US", btc: 198012, note: "Seized / Strategic Reserve" },
  { name: "China", country: "CN", btc: 190000, note: "Seized (PlusToken est.)" },
  { name: "United Kingdom", country: "GB", btc: 61245, note: "Seized holdings" },
  { name: "Bhutan", country: "BT", btc: 11286, note: "Hydro-mined sovereign reserve" },
  { name: "El Salvador", country: "SV", btc: 6100, note: "Daily 1 BTC treasury program" }
];

async function updateTreasuriesAndEtfs() {
  console.log("Fetching corporate treasuries & spot ETF issuers...");
  const prevT = readExisting("treasuries.json") || {};
  const treasuries = {
    updated: new Date().toISOString(),
    totalPublicBtc: prevT.totalPublicBtc || 0,
    totalPublicUsd: prevT.totalPublicUsd || 0,
    marketCapDominance: prevT.marketCapDominance || 0,
    companies: prevT.companies || [],
    sovereigns: SOVEREIGN_REF
  };

  try {
    const j = await fetchJson("https://api.coingecko.com/api/v3/companies/public_treasury/bitcoin");
    if (j && Array.isArray(j.companies) && j.companies.length) {
      treasuries.totalPublicBtc = round(Number(j.total_holdings) || 0, 2);
      treasuries.totalPublicUsd = Math.round(Number(j.total_value_usd) || 0);
      treasuries.marketCapDominance = round(Number(j.market_cap_dominance) || 0, 2);
      treasuries.companies = j.companies.slice(0, 30).map(c => ({
        name: String(c.name || "").slice(0, 50),
        symbol: String(c.symbol || "").slice(0, 20),
        country: String(c.country || "").slice(0, 8),
        btc: round(Number(c.total_holdings) || 0, 2),
        entryUsd: Math.round(Number(c.total_entry_value_usd) || 0),
        valueUsd: Math.round(Number(c.total_current_value_usd) || 0),
        pctSupply: round(Number(c.percentage_of_total_supply) || 0, 3)
      })).filter(c => c.btc > 0);
      console.log(`  ok   treasuries: ${treasuries.companies.length} public companies (${treasuries.totalPublicBtc} BTC)`);
    }
  } catch (e) { console.log(`  warn treasuries: ${e.message}`); }
  writeJson("treasuries.json", treasuries);

  // Per-issuer Spot BTC ETF quotes & volume from Yahoo Finance
  const prevIss = readExisting("etf-issuers.json") || {};
  const prevByT = new Map((prevIss.issuers || []).map(x => [x.ticker, x]));
  const issuers = [];
  for (const meta of ETF_META) {
    try {
      const j = await fetchJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(meta.ticker)}?range=5d&interval=1d`);
      const m = j && j.chart && j.chart.result && j.chart.result[0] && j.chart.result[0].meta;
      if (m && m.regularMarketPrice > 0) {
        const price = round(Number(m.regularMarketPrice), 2);
        const vol = Math.round(Number(m.regularMarketVolume) || 0);
        const chg = Number.isFinite(Number(m.regularMarketChangePercent))
          ? round(Number(m.regularMarketChangePercent), 2)
          : (m.chartPreviousClose > 0 ? round(((price - m.chartPreviousClose) / m.chartPreviousClose) * 100, 2) : null);
        issuers.push({
          ticker: meta.ticker,
          name: meta.name,
          issuer: meta.issuer,
          feePct: meta.feePct,
          price,
          changePct: chg,
          volume: vol,
          dollarVolUsd: Math.round(price * vol)
        });
      } else if (prevByT.has(meta.ticker)) {
        issuers.push(prevByT.get(meta.ticker));
      }
    } catch (e) {
      if (prevByT.has(meta.ticker)) issuers.push(prevByT.get(meta.ticker));
      console.log(`  warn etf.${meta.ticker}: ${e.message}`);
    }
    await sleep(250);
  }
  issuers.sort((a, b) => (b.dollarVolUsd || 0) - (a.dollarVolUsd || 0));
  console.log(`  ok   etf-issuers: ${issuers.length} US spot Bitcoin ETFs`);
  writeJson("etf-issuers.json", { updated: new Date().toISOString(), issuers });
}

(async () => {
  if (onlyArg === "all" || onlyArg === "macro") await updateMacro();
  if (onlyArg === "all" || onlyArg === "bgeo") await updateBGeometrics();
  if (onlyArg === "all" || onlyArg === "derivatives") await updateDerivatives();
  if (onlyArg === "all" || onlyArg === "protocol") await updateProtocol();
  if (onlyArg === "all" || onlyArg === "treasuries") await updateTreasuriesAndEtfs();
})().catch(e => { console.error(e); process.exit(1); });
