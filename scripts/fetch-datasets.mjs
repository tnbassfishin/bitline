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
  fs.writeFileSync(path.join(DATA_DIR, file), JSON.stringify(obj) + "\n", "utf8");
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
  "api.bitcoin-data.com"
]);
const MAX_RESPONSE_BYTES = 20 * 1024 * 1024;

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

  // Spot BTC ETF total holdings (1 endpoint powers all 4 ETF charts)
  const prevEtf = readExisting("etf.json") || { updated: null, holdings: [] };
  try {
    const raw = await fetchJson(bgUrl("etf-btc-total"));
    const series = parseBgScalar(raw, 2);
    if (series.length >= 20) {
      writeJson("etf.json", { updated: new Date().toISOString(), holdings: series });
      console.log(`  ok   etf.holdings: ${series.length} days`);
    } else if (!fs.existsSync(path.join(DATA_DIR, "etf.json"))) {
      writeJson("etf.json", prevEtf);
    }
  } catch (e) {
    console.log(`  warn etf.holdings: ${e.message} (keeping ${prevEtf.holdings.length} cached rows)`);
    if (!fs.existsSync(path.join(DATA_DIR, "etf.json"))) writeJson("etf.json", prevEtf);
  }
}

(async () => {
  if (onlyArg === "all" || onlyArg === "macro") await updateMacro();
  if (onlyArg === "all" || onlyArg === "bgeo") await updateBGeometrics();
})().catch(e => { console.error(e); process.exit(1); });
