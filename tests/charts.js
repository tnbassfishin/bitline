/* Verifies all 140 charts in Bitline.chartCatalog compute cleanly with zero NaN/empty/runtime errors,
   and that every custom renderer (spiral, stacked HODL waves, era overlay, realized zones) and multi-series type renders in the expanded sheet. */
const http = require("http"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const root = path.join(__dirname, "..");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json" };
const { mocks, now } = require("./mocks");

// Synthetic daily payloads for static local datasets so every single one of the 140 charts is tested end-to-end
const N = 400;
const days = Array.from({ length: N }, (_, i) => Math.floor((now - (N - i) * 86400) / 86400) * 86400);
const mockOnchain = {
  updated: new Date().toISOString(),
  sthRp: days.map((t, i) => [t, 42000 + i * 35]),
  lthRp: days.map((t, i) => [t, 22000 + i * 15]),
  sopr: days.map((t, i) => [t, 0.98 + Math.sin(i / 10) * 0.08]),
  sthSopr: days.map((t, i) => [t, 0.99 + Math.sin(i / 7) * 0.06]),
  lthSopr: days.map((t, i) => [t, 1.45 + Math.cos(i / 15) * 0.4]),
  cdd: days.map((t, i) => [t, 5e6 + (i % 30) * 2e5]),
  vdd: days.map((t, i) => [t, 1.1 + Math.sin(i / 20) * 0.6]),
  supplyProfit: days.map((t, i) => [t, 15000000 + Math.sin(i / 18) * 1500000])
};
const HODL_KEYS = ["age_0d_1d", "age_1d_1w", "age_1w_1m", "age_1m_3m", "age_3m_6m", "age_6m_1y", "age_1y_2y", "age_2y_3y", "age_3y_4y", "age_4y_5y", "age_5y_7y", "age_7y_10y", "age_10y"];
const mockHodl = {
  updated: new Date().toISOString(),
  keys: HODL_KEYS,
  t: days,
  bands: HODL_KEYS.map((_, b) => days.map((__, i) => Math.round((b === 12 ? 3200000 : 1200000) + Math.sin((i + b * 5) / 20) * 40000 + i * (b === 12 ? 350 : 10))))
};
const mockEtf = {
  updated: new Date().toISOString(),
  holdings: days.map((t, i) => [t, 800000 + i * 900 + Math.sin(i / 8) * 1500])
};

(async () => {
  const rootDir = fs.realpathSync(root);
  const server = http.createServer((q, r) => {
    const cleanUrl = decodeURIComponent(q.url.split("?")[0]);
    if (cleanUrl === "/data/onchain.json") { r.writeHead(200, { "content-type": "application/json" }); r.end(JSON.stringify(mockOnchain)); return; }
    if (cleanUrl === "/data/hodl.json") { r.writeHead(200, { "content-type": "application/json" }); r.end(JSON.stringify(mockHodl)); return; }
    if (cleanUrl === "/data/etf.json") { r.writeHead(200, { "content-type": "application/json" }); r.end(JSON.stringify(mockEtf)); return; }
    let rel = cleanUrl; if (rel.endsWith("/")) rel += "index.html";
    let f;
    try { f = fs.realpathSync(path.resolve(rootDir, "." + rel)); } catch { r.writeHead(404); r.end(); return; }
    if (!f.startsWith(rootDir + path.sep)) { r.writeHead(403); r.end(); return; }
    fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" }); r.end(d); });
  }).listen(0);
  const port = server.address().port;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (m.type() === "error" && !/Failed to load resource|WebSocket/.test(m.text())) errors.push(m.text()); });
  await page.addInitScript(() => { window.WebSocket = function () { this.close = () => {}; this.send = () => {}; }; });
  await page.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, route => {
    const m = mocks.find(x => x[0].test(route.request().url()));
    if (!m) return route.abort();
    route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(m[1](route.request().url())) });
  });

  await page.goto(`http://localhost:${port}/index.html#/charts`);
  await page.waitForTimeout(1000);

  const report = await page.evaluate(async () => {
    const B = window.Bitline;
    const cat = B.chartCatalog || [];
    const results = [];
    for (const c of cat) {
      try {
        const res = await c.compute("all");
        const isCustom = res && ["spiral", "stacked", "era", "zones"].includes(res.kind);
        const primaryLen = res && Array.isArray(res.primary) ? res.primary.length : 0;
        const badPrimary = primaryLen > 0 && res.primary.some(p => !isFinite(p[0]) || !isFinite(p[1]));
        const ok = !!res && (isCustom || primaryLen >= 2) && !badPrimary;
        results.push({ id: c.id, ok, kind: res && res.kind, len: primaryLen, err: ok ? null : (badPrimary ? "NaN in primary" : "too few points: " + primaryLen) });
      } catch (e) {
        results.push({ id: c.id, ok: false, err: e && e.message || String(e) });
      }
    }
    return { total: cat.length, failed: results.filter(r => !r.ok) };
  });

  // Also test expanding representative charts of every rendering mode
  const expandIds = ["halving-spiral", "hodl-waves", "reward-era-comparison", "realized-movement-zones", "rainbow", "colored-power-law", "yearly-candles", "dxy-btc", "etf-flows-vs-new-btc-raw"];
  const expandFails = [];
  for (const id of expandIds) {
    await page.evaluate(cid => window.Bitline.routes.chart(cid, "all"), id);
    await page.waitForTimeout(350);
    const ok = await page.evaluate(() => {
      const sheet = document.getElementById("chartBig");
      const plot = document.getElementById("cbPlot");
      return sheet.classList.contains("on") && !!plot.querySelector("canvas");
    });
    if (!ok) expandFails.push(id);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
  }

  await browser.close();
  server.close();

  if (report.failed.length || expandFails.length || errors.length) {
    report.failed.forEach(f => console.log(`FAIL chart ${f.id}: ${f.err}`));
    expandFails.forEach(id => console.log(`FAIL expand ${id}: no canvas rendered`));
    errors.forEach(e => console.log(`ERROR ${e}`));
    process.exit(1);
  }
  console.log(`ok   charts: all ${report.total} charts computed cleanly and ${expandIds.length} render modes expanded with 0 errors`);
})().catch(e => { console.error(e); process.exit(1); });
