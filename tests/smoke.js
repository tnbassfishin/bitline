/* Smoke test: serves the site, mocks every outside API, opens each view and fails on any script error. */
const http = require("http"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const root = path.join(__dirname, "..");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json" };

const now = Math.floor(Date.now() / 1000);
const daily = n => Array.from({ length: n }, (_, i) => ({ x: now - (n - i) * 86400, y: 30000 + i * 20 + Math.sin(i / 9) * 900 }));
const block = h => ({ id: h.toString(16).padStart(64, "0"), height: h, timestamp: now - (979100 - h) * 600, tx_count: 2500, size: 1.6e6, weight: 3.9e6, difficulty: 1.4e14, extras: { medianFee: 3, feeRange: [1, 2, 3, 5, 9, 20, 80], totalFees: 2e7, reward: 3.145e8, pool: { name: "Foundry USA" } } });
const mocks = [
  [/kraken\.com\/0\/public\/OHLC/, () => ({ error: [], result: { XXBTZUSD: Array.from({ length: 300 }, (_, i) => [now - (300 - i) * 3600, "60000", "60100", "59900", String(60000 + i * 3), "60000", "5", 10]), last: 1 } })],
  [/kraken\.com\/0\/public\/Ticker/, () => ({ error: [], result: { XXBTZUSD: { c: ["60000", "1"] }, XXBTZEUR: { c: ["55000", "1"] } } })],
  [/api\.blockchain\.info\/charts\//, () => ({ values: daily(200) })],
  [/mempool\.space\/api\/v1\/mining\/blocks\/rewards/, () => daily(120).map((p, i) => ({ avgHeight: 900000 + i * 144, timestamp: p.x, avgRewards: 3.2e8, USD: p.y }))],
  [/mempool\.space\/api\/v1\/mining\/blocks\/fees/, () => daily(120).map((p, i) => ({ avgHeight: 900000 + i * 144, timestamp: p.x, avgFees: 2e6, USD: p.y }))],
  [/mempool\.space\/api\/v1\/mining\/blocks\/sizes-weights/, () => ({ sizes: daily(120).map((p, i) => ({ avgHeight: 900000 + i * 144, timestamp: p.x, avgSize: 1.5e6 })), weights: [] })],
  [/api\.blockchain\.info\/stats/, () => ({})],
  [/mempool\.space\/api\/v1\/blocks/, () => Array.from({ length: 15 }, (_, i) => block(979100 - i))],
  [/mempool\.space\/api\/v1\/lightning\/statistics/, () => Array.from({ length: 50 }, (_, i) => ({ added: now - (50 - i) * 86400, total_capacity: 4e11, channel_count: 5e4, tor_nodes: 7e3, clearnet_nodes: 4e3, unannounced_nodes: 2e3, clearnet_tor_nodes: 1e3 }))],
  [/mempool\.space\/api\/v1\/mining\/pools/, () => ({ blockCount: 1000, pools: [{ name: "Foundry USA", blockCount: 300 }, { name: "AntPool", blockCount: 200 }] })],
  [/mempool\.space\/api\/v1\/mining\/difficulty-adjustments/, () => Array.from({ length: 30 }, (_, i) => [now - i * 1e6, 979000 - i * 2016, 1.4e14, 1 + Math.sin(i) / 20])],
  [/mempool\.space\/api\/v1\/mining\/hashrate/, () => ({ hashrates: [{ timestamp: now - 86400, avgHashrate: 9e20 }, { timestamp: now, avgHashrate: 9.5e20 }], difficulty: [], currentHashrate: 9.5e20, currentDifficulty: 1.4e14 })],
  [/mempool\.space\/api\/v1\/lightning\/nodes/, () => [{ alias: "ACINQ", channels: 1700, capacity: 3e10 }]],
  [/mempool\.space\/api\/mempool/, () => ({ count: 50000, vsize: 3e7, total_fee: 5e6, fee_histogram: [[1, 5e5], [5, 3e5], [20, 1e5]] })],
  [/mempool\.space\/api\/v1\/fees\/mempool-blocks/, () => [{ blockSize: 1.4e6, blockVSize: 1e6, nTx: 2800, totalFees: 3e7, medianFee: 4, feeRange: [1, 2, 4, 9, 30] }]],
  [/mempool\.space\/api\/v1\/fees\/recommended/, () => ({ fastestFee: 5, halfHourFee: 4, hourFee: 3, economyFee: 1, minimumFee: 1 })],
  [/mempool\.space\/api\/v1\/difficulty-adjustment/, () => ({ progressPercent: 40, difficultyChange: 1.5, estimatedRetargetDate: Date.now() + 8e8, remainingBlocks: 1200, timeAvg: 600000, previousRetarget: 2 })],
  [/mempool\.space\/api\/address\/.*\/txs/, () => []],
  [/mempool\.space\/api\/address\//, () => ({ chain_stats: { funded_txo_sum: 5e5, spent_txo_sum: 1e5, funded_txo_count: 2, spent_txo_count: 1, tx_count: 3 }, mempool_stats: { funded_txo_sum: 0, spent_txo_sum: 0, funded_txo_count: 0, spent_txo_count: 0, tx_count: 0 } })],
  [/coingecko\.com\/api\/v3\/global/, () => ({ data: { market_cap_percentage: { btc: 55 } } })],
  [/coingecko\.com\/api\/v3\/coins/, () => ({ market_data: { current_price: { usd: 60000 }, market_cap: { usd: 1.2e12 }, total_volume: { usd: 3e10 }, ath: { usd: 73000 }, ath_date: { usd: "2024-03-14T00:00:00Z" }, high_24h: { usd: 61000 }, low_24h: { usd: 59000 } } })],
  [/alternative\.me/, () => ({ data: [{ value: "60", value_classification: "Greed" }] })]
];

(async () => {
  const server = http.createServer((q, r) => {
    let f = path.join(root, decodeURIComponent(q.url.split("?")[0])); if (f.endsWith("/")) f += "index.html";
    fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" }); r.end(d); });
  }).listen(0);
  const port = server.address().port;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (m.type() === "error" && !/Failed to load resource|WebSocket/.test(m.text())) errors.push(m.text()); });
  await page.addInitScript(() => { window.WebSocket = function () { this.close = () => {}; this.send = () => {}; }; }); // keep the run offline and deterministic
  await page.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, route => {
    const m = mocks.find(x => x[0].test(route.request().url()));
    if (!m) return route.abort();
    route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(m[1]()) });
  });
  await page.goto(`http://localhost:${port}/index.html`);
  await page.waitForTimeout(1200);
  const checks = [];
  for (const [key, view] of [["1", "overview"], ["2", "timechain"], ["3", "market"], ["4", "blocks"], ["5", "mempool"], ["7", "charts"]]) {
    await page.keyboard.press("Control+" + key);
    await page.waitForTimeout(view === "charts" ? 2500 : 700);
    const shown = await page.evaluate(v => !document.getElementById("v-" + v).hidden && Bitline.view === v, view);
    checks.push([view + " opens", shown]);
  }
  checks.push(["17 chart cards", (await page.locator(".cc:not(.net)").count()) === 17]);
  checks.push(["charts loaded", (await page.locator(".cc:not(.net) .cc-msg[style*='none']").count()) === 17]);
  checks.push(["network cards loaded", (await page.locator(".net .loading").count()) === 0]);
  await page.selectOption("#curSel", "EUR"); await page.waitForTimeout(400);
  checks.push(["currency switches", (await page.textContent("#sbPrice")).includes("€") || (await page.textContent("#sbPrice")).includes("—")]);
  await page.keyboard.press("Control+4"); await page.waitForTimeout(400);
  await page.fill("#search", "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq"); await page.press("#search", "Enter"); await page.waitForTimeout(800);
  checks.push(["address lookup", (await page.textContent("#detailBody")).includes("Total received")]);
  // links: a shared URL opens the right page, chart and sheet
  await page.goto(`http://localhost:${port}/index.html#/mempool`); await page.waitForTimeout(800);
  checks.push(["link opens a page", await page.evaluate(() => Bitline.view === "mempool")]);
  await page.goto(`http://localhost:${port}/index.html#/chart/hash/1year`); await page.waitForTimeout(3500);
  checks.push(["link opens an expanded chart", await page.evaluate(() => Bitline.view === "charts" && document.getElementById("chartBig").classList.contains("on"))]);
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#cbCsv")]);
  checks.push(["chart CSV downloads", /\.csv$/.test(dl.suggestedFilename())]);
  await page.keyboard.press("Escape"); await page.waitForTimeout(300);
  checks.push(["closing a sheet resets the link", (await page.evaluate(() => location.hash)) === "#/charts"]);
  await page.goto(`http://localhost:${port}/index.html#/address/bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq`); await page.waitForTimeout(1500);
  checks.push(["link opens an address", (await page.textContent("#detailBody")).includes("Total received")]);
  await page.click("[data-watch-addr]"); await page.waitForTimeout(500);
  checks.push(["address can be watched", await page.evaluate(() => (JSON.parse(localStorage.getItem("bitline") || "{}").netAlerts || []).length > 0)]);
  // with blockchain.info down, the charts that have a mempool.space fallback still load
  const down = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  await down.addInitScript(() => { window.WebSocket = function () { this.close = () => {}; this.send = () => {}; }; });
  await down.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, route => {
    const u = route.request().url();
    const m = /blockchain\.info/.test(u) ? null : mocks.find(x => x[0].test(u));
    if (!m) return route.abort();
    route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(m[1]()) });
  });
  await down.goto(`http://localhost:${port}/index.html#/charts`); await down.waitForTimeout(5000);
  const loaded = await down.locator(".cc:not(.net) .cc-msg[style*='none']").count();
  checks.push(["8+ charts load without blockchain.info (" + loaded + ")", loaded >= 8]);
  await browser.close(); server.close();
  let bad = errors.length;
  checks.forEach(([n, ok]) => { console.log((ok ? "ok   " : "FAIL ") + n); if (!ok) bad++; });
  errors.forEach(e => console.log("ERROR " + e));
  process.exit(bad ? 1 : 0);
})();
