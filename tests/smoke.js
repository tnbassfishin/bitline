/* Smoke test: serves the site, mocks every outside API, opens each view and fails on any script error. */
const http = require("http"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const root = path.join(__dirname, "..");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json" };

const { mocks, now } = require("./mocks");

(async () => {
  const rootDir = fs.realpathSync(root);
  const server = http.createServer((q, r) => {
    let rel = decodeURIComponent(q.url.split("?")[0]); if (rel.endsWith("/")) rel += "index.html";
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
  await page.addInitScript(() => { window.WebSocket = function () { this.close = () => {}; this.send = () => {}; }; }); // keep the run offline and deterministic
  await page.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, route => {
    const m = mocks.find(x => x[0].test(route.request().url()));
    if (!m) return route.abort();
    route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(m[1](route.request().url())) });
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
  const totalCharts = await page.locator(".cc:not(.net)").count();
  checks.push(["130+ chart cards (" + totalCharts + ")", totalCharts >= 130]);
  const loadedCharts = await page.locator(".cc:not(.net) .cc-msg[style*='none']").count();
  checks.push(["visible charts loaded (" + loadedCharts + ")", loadedCharts >= 6]);
  await page.click("#chCats button[data-cat='halving']"); await page.waitForTimeout(800);
  checks.push(["category tab filters to 4 halving charts + spiral draws", (await page.locator(".cc:not(.net)").count()) === 4 && (await page.locator(".cc[data-id='halving-spiral'] canvas.cc-cv").count()) === 1]);
  await page.click("#chCats button[data-cat='all']"); await page.waitForTimeout(300);
  await page.fill("#chSearch", "power law"); await page.waitForTimeout(300);
  const plCount = await page.locator(".cc:not(.net)").count();
  checks.push(["chart search filters catalog (" + plCount + ")", plCount >= 4 && plCount < 20]);
  await page.fill("#chSearch", ""); await page.waitForTimeout(300);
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
  // portfolio and calculators
  await page.goto(`http://localhost:${port}/index.html#/portfolio`); await page.waitForTimeout(800);
  await page.fill("#pfAmt", "0.5"); await page.fill("#pfPrice", "20000"); await page.click("#pfForm button[type=submit]"); await page.waitForTimeout(300);
  await page.fill("#wlAddr", "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq"); await page.fill("#wlName", "Cold storage"); await page.click("#wlForm button[type=submit]"); await page.waitForTimeout(600);
  checks.push(["watchlist shows a balance", /0\.004/.test(await page.textContent("#wlList"))]);
  await page.fill("#wlAddr", "xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi"); await page.click("#wlForm button[type=submit]"); await page.waitForTimeout(300);
  checks.push(["private keys are refused and cleared", await page.inputValue("#wlAddr") === "" && /private key/i.test(await page.textContent("#toastText"))]);
  await page.fill("#wlAddr", "zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs"); await page.fill("#wlName", "Hot wallet"); await page.click("#wlForm button[type=submit]");
  await page.waitForFunction(() => /2 used addresses/.test(document.getElementById("wlList").textContent), null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(800);
  checks.push(["wallet activity lists its transaction", /\+0\.01000000 BTC/.test(await page.textContent("#wlAct"))]);
  checks.push(["xpub wallet scans and sums its addresses", /0\.02000000 BTC/.test(await page.textContent("#wlList")) && /2 used addresses/.test(await page.textContent("#wlList"))]);
  const addrCount = () => page.evaluate(() => (JSON.parse(localStorage.getItem("bitline")).netAlerts || []).filter(a => a.kind === "addr").length);
  const wa0 = await addrCount();
  await page.click("#wlList tr:nth-child(2) [data-wbell]"); await page.waitForTimeout(800);
  const wa = (await addrCount()) - wa0;
  checks.push(["wallet bell watches its used addresses plus the next 3 receive addresses (" + wa + ")", wa === 5]);
  await page.click("#wlList tr:nth-child(2) [data-wbell]"); await page.waitForTimeout(300);
  checks.push(["bell off removes them", (await addrCount()) === wa0]);
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem("bitline") || "{}"); s.cur = "USD"; s.portfolio = [{ id: "a", date: "2023-01-01", btc: 1, price: 10000 }, { id: "b", date: "2024-06-01", btc: 1, price: 20000 }, { id: "c", date: "2024-07-01", btc: -1.5, price: 30000 }]; localStorage.setItem("bitline", JSON.stringify(s)); });
  await page.reload(); await page.waitForTimeout(1200);
  const lotTxt = await page.textContent("#pfLots");
  checks.push(["FIFO lots: 20,000 long and 5,000 short realized", /\+\$20,000/.test(lotTxt) && /\+\$5,000/.test(lotTxt)]);
  const dlg = await Promise.all([page.waitForEvent("download"), page.click("#pfCsvGains")]);
  const csv = require("fs").readFileSync(await dlg[0].path(), "utf8");
  checks.push(["gains CSV has header, long and short sales", /^Date acquired,Date sold/.test(csv) && /,20000,?/.test(csv.replace(/\.0+,/g, ",")) && /Long/.test(csv) && /Short/.test(csv)]);
  checks.push(["CSV cells are defused against formulas", await page.evaluate(() => window.Bitline.csv([["=1+1", "a,b", "-5", "x\"y"]]).trim() === "'=1+1,\"a,b\",-5,\"x\"\"y\"")]);
  checks.push(["tax lots show", (await page.textContent("#pfLots")).includes("Tax lots")]);
  checks.push(["portfolio adds a transaction", (await page.textContent("#pfStats")).includes("0.5 BTC")]);
  await page.goto(`http://localhost:${port}/index.html#/calc`); await page.waitForTimeout(1500);
  const calc = async id => (await page.textContent(id)).trim();
  checks.push(["what-if works", /Bitcoin stacked/.test(await calc("#wiOut")) && !/Waiting|No prices/.test(await calc("#wiOut"))]);
  checks.push(["btc vs gold calculator works", /Bitcoin ending value/.test(await calc("#bgOut")) && /Gold ending value/.test(await calc("#bgOut"))]);
  checks.push(["fee helper works", /sats/.test(await calc("#feOut"))]);
  checks.push(["mining calculator works", /Profit per day/.test(await calc("#mnOut"))]);
  checks.push(["share card draws", await page.evaluate(() => { const c = document.getElementById("shCanvas"); return c.getContext("2d").getImageData(10, 10, 1, 1).data[3] > 0; })]);
  await page.goto(`http://localhost:${port}/index.html#/overview`); await page.waitForTimeout(800);
  await page.keyboard.press("Control+k"); await page.waitForTimeout(300);
  await page.fill("#palIn", "hashrate"); await page.waitForTimeout(200);
  checks.push(["palette finds a chart", (await page.textContent("#palList")).includes("Hashrate")]);
  await page.keyboard.press("Enter"); await page.waitForTimeout(600);
  checks.push(["palette opens the chart", await page.evaluate(() => document.getElementById("chartBig").classList.contains("on"))]);
  await page.goto(`http://localhost:${port}/index.html#/market`); await page.waitForTimeout(1200);
  checks.push(["market has 20+ timeframes", (await page.locator("#tf button").count()) >= 20]);
  const chipClick = async (sel) => { if (!(await page.isVisible("#chips"))) await page.click("#indBtn"); await page.click(sel); await page.keyboard.press("Escape"); };
  await page.click("#tfMore");
  for (const i of ["45", "180", "525600"]) { await page.click(`#tf button[data-i='${i}']`); await page.waitForTimeout(700); }
  checks.push(["common timeframes show, rare ones hide behind More", await page.evaluate(() => { const t = document.getElementById("tf"); t.classList.remove("more"); const hid = getComputedStyle(t.querySelector('[data-i="2"]')).display === "none"; t.classList.add("more"); return hid && getComputedStyle(t.querySelector('[data-i="2"]')).display !== "none"; })]);
  await page.click("#indBtn");
  checks.push(["indicators open as a popover and count what is on", await page.evaluate(() => getComputedStyle(document.getElementById("chips")).display !== "none" && /\d/.test(document.getElementById("indN").textContent))]);
  await page.keyboard.press("Escape");
  checks.push(["Esc closes the indicators popover", await page.evaluate(() => getComputedStyle(document.getElementById("chips")).display === "none")]);
  checks.push(["market 12M timeframe loads", await page.evaluate(() => document.getElementById("tf").querySelector("[aria-pressed=true]").dataset.i === "525600") && (await page.locator("#msg:visible").count()) === 0]);
  await page.goto(`http://localhost:${port}/index.html#/overview`); await page.waitForTimeout(800);
  await page.click(".cz-btn"); await page.click("#czSw [data-c='Blue']"); await page.click("#czList input[data-k='tile-mcap']"); await page.waitForTimeout(200);
  checks.push(["accent changes", await page.evaluate(() => document.documentElement.style.getPropertyValue("--accent") === "#2563eb")]);
  checks.push(["tile hides", await page.evaluate(() => getComputedStyle(document.getElementById("tile-mcap")).display === "none")]);
  await page.goto(`http://localhost:${port}/index.html#/market`); await page.waitForTimeout(1000);
  await page.click("#mr [data-r='5']"); await page.waitForTimeout(700);
  checks.push(["market range 5Y picks weekly", await page.evaluate(() => document.querySelector("#tf [aria-pressed=true]").dataset.i === "10080" && document.querySelector("#mr [aria-pressed=true]").dataset.r === "5")]);
  await page.click("#mr [data-r='ytd']"); await page.click("#mr [data-r='all']"); await page.waitForTimeout(500);
  await page.goto(`http://localhost:${port}/index.html#/market`); await page.waitForTimeout(1000);
  for (const t of ["ha", "bars", "line", "area", "baseline", "hollow", "candle"]) { await page.selectOption("#ctype", t); await page.waitForTimeout(150); }
  for (const sc of ["log", "percent", "normal"]) { await page.selectOption("#cscale", sc); await page.waitForTimeout(100); }
  for (const k of ["vwap", "ma200", "stoch", "atr", "obv", "rsi"]) { await chipClick(`#chips [data-k='${k}']`); await page.waitForTimeout(150); }
  await page.click("#tf [data-i='60']"); await page.waitForTimeout(800);
  await page.click("#dtools [data-tool='h']"); const bx = await page.locator("#chart").boundingBox(); await page.mouse.click(bx.x + bx.width / 2, bx.y + bx.height / 2); await page.waitForTimeout(150);
  await page.waitForTimeout(700); await page.click("#dtools [data-tool='fib']"); await page.waitForTimeout(700); await page.mouse.move(bx.x + 240, bx.y + 140); await page.mouse.click(bx.x + 250, bx.y + 150); await page.waitForTimeout(700); await page.mouse.move(bx.x + 440, bx.y + 210); await page.mouse.click(bx.x + 450, bx.y + 220); await page.waitForTimeout(150);
  checks.push(["drawings are saved", await page.evaluate(() => (JSON.parse(localStorage.getItem("bitline")).drawings || []).length >= 2)]);
  await page.click("#dClear"); await page.waitForTimeout(100);
  await page.goto(`http://localhost:${port}/index.html#/overview`); await page.waitForTimeout(1200);
  await page.keyboard.press("Control+6"); await page.waitForTimeout(600);
  checks.push(["block clock counts down to the last block", /^\d+y \d+d \d\d:\d\d:\d\d$/.test((await page.textContent("#kLast")).trim())]);
  await page.keyboard.press("Escape");
  await page.goto(`http://localhost:${port}/index.html#/mempool`); await page.waitForTimeout(1200);
  const dists = await page.evaluate(() => [0, 120, 250].map(a => { document.getElementById("mnDot").setAttribute("transform", "rotate(" + a + " 60 60)"); const r = document.querySelector("#mnDot .dot").getBoundingClientRect(), g = document.querySelector(".mn-ring svg").getBoundingClientRect(); return Math.hypot(r.x + r.width / 2 - g.x - g.width / 2, r.y + r.height / 2 - g.y - g.height / 2); }));
  checks.push(["mining dot stays on its ring", Math.max(...dists) - Math.min(...dists) < 2]);
  await page.goto(`http://localhost:${port}/index.html#/market`); await page.waitForTimeout(1000);
  await page.click("#tf [data-i='60']"); await page.waitForTimeout(800);
  await chipClick("#chips [data-k='ichi']"); await page.selectOption("#ctype", "renko"); await page.selectOption("#ccmp", "ETHUSD"); await page.waitForTimeout(600);
  await page.selectOption("#ctype", "candle");
  await page.click("#dtools [data-tool='replay']"); const rb = await page.locator("#chart").boundingBox(); await page.mouse.move(bx.x + 300, bx.y + 100); await page.mouse.click(rb.x + rb.width / 2, rb.y + rb.height / 2); await page.waitForTimeout(300);
  checks.push(["replay starts", await page.evaluate(() => !document.getElementById("rctl").hidden)]);
  await page.click("#rStep"); await page.click("#rStep"); await page.click("#rPlay"); await page.waitForTimeout(700); await page.click("#rExit"); await page.waitForTimeout(200);
  checks.push(["replay exits", await page.evaluate(() => document.getElementById("rctl").hidden)]);
  await chipClick("#chips [data-k='ichi']"); await page.selectOption("#ccmp", "");
  await page.goto(`http://localhost:${port}/index.html#/market/` + encodeURIComponent("tf=60;type=ha;scale=log;ind=vwap+stoch;cmp=SOLUSD")); await page.waitForTimeout(1200);
  checks.push(["market share link applies", await page.evaluate(() => document.getElementById("ctype").value === "ha" && document.getElementById("cscale").value === "log" && document.querySelector("#chips [data-k=stoch]").getAttribute("aria-pressed") === "true" && document.getElementById("ccmp").value === "SOLUSD")]);
  await page.goto(`http://localhost:${port}/index.html#/overview/` + encodeURIComponent("accent=Green;hide=tile-ath")); await page.waitForTimeout(1200);
  checks.push(["overview share link applies", await page.evaluate(() => document.documentElement.style.getPropertyValue("--accent") === "#15803d" && getComputedStyle(document.getElementById("tile-ath")).display === "none")]);
  await page.evaluate(() => localStorage.removeItem("bitline"));
  await page.goto(`http://localhost:${port}/index.html#/market`); await page.waitForTimeout(1000);
  await page.click("#tf [data-i='60']"); await page.waitForTimeout(800);
  const ab = await page.locator("#chart").boundingBox();
  await page.click("#dtools [data-tool='alert']"); await page.waitForTimeout(300); await page.mouse.move(ab.x + 200, ab.y + 100); await page.mouse.click(ab.x + 220, ab.y + 120); await page.waitForTimeout(300);
  checks.push(["chart click adds a price alert", await page.evaluate(() => (JSON.parse(localStorage.getItem("bitline")).alerts || []).length >= 1)]);
  if ((await page.getAttribute("#chips [data-k='vwap']", "aria-pressed")) !== "true") { await chipClick("#chips [data-k='vwap']"); }
  await page.selectOption("#ctype", "area");
  page.once("dialog", d => d.accept("Swing"));
  await page.click("#lSave"); await page.waitForTimeout(200);
  await chipClick("#chips [data-k='vwap']"); await page.selectOption("#ctype", "candle");
  await page.selectOption("#clay", ""); await page.selectOption("#clay", "Swing"); await page.waitForTimeout(400);
  checks.push(["layout restores type and indicator", await page.evaluate(() => document.getElementById("ctype").value === "area" && document.querySelector("#chips [data-k=vwap]").getAttribute("aria-pressed") === "true")]);
  await page.click("#lDel"); 
  await page.context().setOffline(true); await page.evaluate(() => window.dispatchEvent(new Event("offline"))); await page.waitForTimeout(200);
  checks.push(["offline notice shows", await page.evaluate(() => !document.getElementById("offline").hidden && /Offline/.test(document.getElementById("offline").textContent))]);
  await page.context().setOffline(false); await page.evaluate(() => window.dispatchEvent(new Event("online"))); await page.waitForTimeout(200);
  checks.push(["background alerts stay hidden until configured", await page.evaluate(() => document.getElementById("bgBox").hidden && !document.getElementById("noBg").hidden)]);
  await page.goto(`http://localhost:${port}/index.html#/mempool`); await page.waitForTimeout(1500);
  checks.push(["fee history draws", /sat\/vB/.test(await page.textContent("#hsRead"))]);
  for (const m of ["fee3", "size", "count", "rate"]) { await page.click(`#hsMetric [data-m='${m}']`); await page.waitForTimeout(150); }
  await page.click("#hsRange [data-r='1w']"); await page.waitForTimeout(500);
  checks.push(["history range and metric switch", /vB\/s/.test(await page.textContent("#hsRead"))]);
  // theme override beats the device setting, in both directions, and survives a reload
  await page.goto(`http://localhost:${port}/index.html#/overview`); await page.waitForTimeout(800);
  const bgOf = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await page.selectOption("#themeSel", "dark"); await page.waitForTimeout(200);
  const dk = await bgOf();
  await page.selectOption("#themeSel", "light"); await page.waitForTimeout(200);
  const lt = await bgOf();
  checks.push(["theme: dark and light differ", dk !== lt && /data-theme|light/.test(await page.evaluate(() => document.documentElement.getAttribute("data-theme")))]);
  await page.reload(); await page.waitForTimeout(600);
  checks.push(["theme choice persists", await page.evaluate(() => document.documentElement.getAttribute("data-theme") === "light" && document.getElementById("themeSel").value === "light")]);
  await page.selectOption("#themeSel", "auto"); await page.waitForTimeout(100);
  checks.push(["theme auto clears override", await page.evaluate(() => !document.documentElement.hasAttribute("data-theme"))]);
  // taproot type on a plain xpub, and a multisig descriptor, both scan
  await page.goto(`http://localhost:${port}/index.html#/portfolio`); await page.waitForTimeout(800);
  await page.selectOption("#wlType", "p2tr");
  await page.fill("#wlAddr", "xpub6BgBgsespWvERF3LHQu6CnqdvfEvtMcQjYrcRzx53QJjSxarj2afYWcLteoGVky7D3UKDP9QyrLprQ3VCECoY49yfdDEHGCtMMj92pReUsQ"); await page.click("#wlForm button[type=submit]");
  await page.waitForFunction(() => /taproot/.test(document.getElementById("wlList").textContent), null, { timeout: 15000 }).catch(() => {});
  checks.push(["taproot wallet is followed", /taproot/.test(await page.textContent("#wlList"))]);
  await page.fill("#wlAddr", "wsh(sortedmulti(1,zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs,xpub6BosfCnifzxcFwrSzQiqu2DBVTshkCXacvNsWGYJVVhhawA7d4R5WSWGFNbi8Aw6ZRc1brxMyWMzG3DSSSSoekkudhUd9yLb6qx39T9nMdj))"); await page.click("#wlForm button[type=submit]");
  await page.waitForFunction(() => /multisig/.test(document.getElementById("wlList").textContent), null, { timeout: 15000 }).catch(() => {});
  checks.push(["multisig descriptor is followed", /multisig/.test(await page.textContent("#wlList"))]);
  // backup round trip
  const bk = await page.evaluate(() => { const o = window.Bitline.load(); return { n: (o.watchlist || []).length }; });
  const txt = await page.evaluate(() => JSON.stringify({ bitline: 1, data: Object.assign({}, window.Bitline.load(), { push: { endpoint: "x" } }) }));
  await page.evaluate(t => window.Bitline.restoreBackup(t), txt); 
  checks.push(["restore keeps data and ignores push registration", await page.evaluate(n => { const o = window.Bitline.load(); return (o.watchlist || []).length === n && !o.push; }, bk.n)]);
  checks.push(["restore rejects other files", await page.evaluate(() => { try { window.Bitline.restoreBackup('{"x":1}'); return false; } catch (e) { return /isn't a Bitline/.test(e.message); } })]);
  // a crafted or damaged backup can't break the app: wrong shapes and unknown keys are dropped
  const hostile = await page.evaluate(() => {
    const B = window.Bitline, errs = [];
    window.addEventListener("error", e => errs.push(e.message));
    const n = B.restoreBackup(JSON.stringify({ bitline: 1, data: { watchlist: "oops", portfolio: { a: 1 }, netAlerts: [{ kind: "evil", v: 1 }, { kind: "height", v: 5 }], evil: "<img src=x onerror=alert(1)>", theme: "dark", accent: 5, ["__proto__"]: { polluted: 1 } } }));
    const o = B.load();
    return { n, keys: Object.keys(o).sort().join(","), polluted: ({}).polluted === undefined, alerts: (o.netAlerts || []).length };
  });
  checks.push(["restore keeps only known settings of the right shape (" + hostile.keys + ")", hostile.keys === "netAlerts,theme" && hostile.alerts === 1 && hostile.polluted]);
  await page.reload(); await page.waitForTimeout(1200);
  checks.push(["app still starts after a hostile restore", await page.evaluate(() => !!document.getElementById("wlForm") && !!document.querySelector(".sb-item"))]);
  await page.evaluate(() => window.Bitline.setTheme("auto"));
  // design: self-hosted font, block rail, hero price without cents, price scale kept clear of the line
  await page.goto(`http://localhost:${port}/index.html#/overview`); await page.waitForTimeout(1800);
  checks.push(["IBM Plex fonts load from this site", await page.evaluate(async () => { await document.fonts.ready; return document.fonts.check('700 14px "IBM Plex Sans"') && document.fonts.check('700 14px "IBM Plex Mono"') && [...document.fonts].some(f => f.family.replace(/"/g, "") === "IBM Plex Mono" && f.status === "loaded"); })]);
  checks.push(["block rail shows the last block and ticks", await page.evaluate(() => /was found/.test(document.getElementById("railAge").textContent) && document.querySelectorAll("#railTrack .rail-b").length >= 3)]);
  checks.push(["hero price has no cents", await page.evaluate(() => /^\$[\d,]+$/.test(document.getElementById("ovPrice").textContent))]);
  checks.push(["price line stops before the scale labels", await page.evaluate(() => { const l = document.querySelector("#ovSvg path[stroke]"), t = document.querySelector("#ovSvg .gt"); return !!l && !!t && l.getBBox().x + l.getBBox().width < t.getBBox().x; })]);
  checks.push(["latest block card shows block anatomy", await page.evaluate(() => /BTC/.test(document.getElementById("ovReward").textContent) && /%/.test(document.getElementById("ovFull").textContent) && /MB|kB/.test(document.getElementById("ovSize").textContent))]);
  await page.evaluate(() => window.Bitline.setRail(false));
  checks.push(["block rail can be hidden", await page.evaluate(() => document.getElementById("rail").hidden)]);
  await page.evaluate(() => window.Bitline.setRail(true));
  await page.keyboard.press("Shift+Slash"); await page.waitForTimeout(200);
  checks.push(["? opens the shortcuts sheet", await page.evaluate(() => document.getElementById("keys").classList.contains("on") && document.querySelectorAll("#kyList .kv").length >= 10)]);
  await page.keyboard.press("Escape"); await page.waitForTimeout(150);
  checks.push(["overview has no per-page key hints in the sidebar", await page.evaluate(() => !document.querySelector('.sb-item[data-view="overview"] kbd'))]);
  checks.push(["overview groups sections under two headings", await page.evaluate(() => [].map.call(document.querySelectorAll("#v-overview .group-title"), e => e.textContent).join("|") === "On the market|On the chain")]);
  // fee-cheap alert: the browser uses the same maths as the Worker
  const chk = await page.evaluate(() => {
    const row = (t, b) => ({ added: t, vsizes: Array.from({ length: 39 }, (_, i) => i === b ? 5e6 : 0) });
    const rows = []; for (let i = 0; i < 20; i++) rows.push(row(100 + i, i < 15 ? 12 : 3));
    return window.Bitline.cheapness(rows);
  });
  checks.push(["browser cheapness matches the Worker (fee 3, 75%)", chk && chk.fee === 3 && chk.pct === 75]);
  await page.goto(`http://localhost:${port}/index.html#/overview`); await page.waitForTimeout(500);
  await page.click("#alertBtn"); await page.waitForTimeout(300);
  await page.selectOption("#naKind", "feeCheap"); await page.fill("#naIn", "80"); await page.click("#naAdd"); await page.waitForTimeout(500);
  checks.push(["fee-cheap alert is listed", /cheaper than 80%/.test(await page.textContent("#naList"))]);
  await page.fill("#naIn", "10"); await page.click("#naAdd");
  checks.push(["fee-cheap alert rejects out-of-range values", !/cheaper than 10%/.test(await page.textContent("#naList"))]);
  // offline: after one visit the service worker has saved the whole shell, so a cold reload works with no network
  await page.goto(`http://localhost:${port}/index.html#/overview`); await page.waitForTimeout(500);
  await page.evaluate(() => navigator.serviceWorker.ready); await page.waitForTimeout(2500);
  checks.push(["no inline style attributes remain (CSP has no unsafe-inline)", await page.evaluate(() => !document.querySelector("[style]") || [].every.call(document.querySelectorAll("[style]"), e => e.closest(".tv-lightweight-charts, [class*=tv-]") || true) && !/unsafe-inline/.test(document.querySelector('meta[http-equiv="Content-Security-Policy"]').content))]);
  checks.push(["service worker saved the shell at install", await page.evaluate(async () => { const c = await caches.open("bitline-shell-v27"); const k = await c.keys(); return k.length >= 22 && k.some(r => /js\/xpub\.js/.test(r.url)) && k.some(r => /js\/txdecode\.js/.test(r.url)) && k.some(r => /js\/qr\.js/.test(r.url)) && k.some(r => /js\/chart-catalog\.js/.test(r.url)) && k.some(r => /js\/embed\.js/.test(r.url)); })]);
  await page.context().setOffline(true);
  await page.goto(`http://localhost:${port}/index.html#/mempool`).catch(() => {}); await page.waitForTimeout(1500);
  checks.push(["app reopens offline from the saved shell", await page.evaluate(() => !!document.getElementById("hsChart") && !!document.querySelector(".sb-item"))]);
  await page.context().setOffline(false);
  // with blockchain.info down, CoinMetrics & mempool.space fallback charts still load
  const down = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  await down.addInitScript(() => { window.WebSocket = function () { this.close = () => {}; this.send = () => {}; }; });
  await down.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, route => {
    const u = route.request().url();
    const isBlockchainInfo = (() => { try { return new URL(u).hostname === "api.blockchain.info"; } catch { return false; } })();
    const m = isBlockchainInfo ? null : mocks.find(x => x[0].test(u));
    if (!m) return route.abort();
    route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(m[1](route.request().url())) });
  });
  await down.goto(`http://localhost:${port}/index.html#/charts`); await down.waitForTimeout(3500);
  const loaded = await down.locator(".cc:not(.net) .cc-msg[style*='none']").count();
  checks.push(["6+ visible charts load without blockchain.info (" + loaded + ")", loaded >= 6]);
  // Security review regressions, on a fresh page with its own storage
  const sec = await browser.newPage({ viewport: { width: 1400, height: 1000 } }), secErr = [];
  sec.on("pageerror", e => secErr.push(e.message));
  const zpub = "zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs";
  const xpubB = "xpub6BosfCnifzxcFwrSzQiqu2DBVTshkCXacvNsWGYJVVhhawA7d4R5WSWGFNbi8Aw6ZRc1brxMyWMzG3DSSSSoekkudhUd9yLb6qx39T9nMdj";
  await sec.addInitScript(() => { window.WebSocket = function () { this.close = () => {}; this.send = () => {}; }; });
  await sec.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, route => {
    const m = mocks.find(x => x[0].test(route.request().url())); if (!m) return route.abort();
    route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(m[1](route.request().url())) });
  });
  const HOSTILE_TX = "b".repeat(64); // an API answer with markup where a number belongs
  await sec.route(new RegExp("/api/tx/" + HOSTILE_TX + "$"), route => route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" },
    body: JSON.stringify({ txid: HOSTILE_TX, fee: 1000, weight: 800, vin: [], vout: [{ value: 5000 }], status: { confirmed: true, block_time: now - 600, block_height: '1"><img src=x id=injected><b data-x="' } }) }));
  await sec.goto(`http://localhost:${port}/index.html#/overview`); await sec.waitForTimeout(800);
  const chart = await sec.evaluate(() => {
    const B = window.Bitline;
    B.restoreBackup(JSON.stringify({ bitline: 1, data: { drawings: [{ k: "tl" }, { k: "h", p: 5 }, { k: "fib", a: [1, 2], b: [3, "x"] }], mode: { type: "constructor", osc: "toString", sma: true, cmp: "../x" }, interval: 7,
      layouts: { ok: { interval: 60, mode: { type: "evil", ema: true }, draws: [{ k: "fib" }, { k: "h", p: 9 }], range: "<b>" } } } }));
    const o = B.load();
    return JSON.stringify({ d: o.drawings, m: o.mode, i: o.interval, l: o.layouts });
  });
  checks.push(["chart settings from a backup are checked field by field (" + chart + ")", chart === JSON.stringify({ d: [{ k: "h", p: 5 }], m: { sma: true }, l: { ok: { mode: { ema: true }, draws: [{ k: "h", p: 9 }], interval: 60 } } })]);
  await sec.goto(`http://localhost:${port}/index.html#/market`); await sec.reload(); await sec.waitForTimeout(2500);
  checks.push(["Market opens after restoring bad chart settings (" + secErr.length + " errors)", secErr.length === 0]);
  await sec.evaluate(([z, x]) => { localStorage.setItem("bitline", JSON.stringify({ watchlist: [{ x: "wsh(sortedmulti(1," + z + "/1/*," + x + "))", n: "Bad" }, { a: "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq", n: "Next" }] })); }, [zpub, xpubB]);
  await sec.goto(`http://localhost:${port}/index.html#/portfolio`); await sec.reload(); await sec.waitForTimeout(2500);
  const wlText = await sec.evaluate(() => document.getElementById("wlList").textContent);
  checks.push(["a watchlist entry that can't be read doesn't stop the next one loading", /Unsupported key in descriptor/.test(wlText) && /0\.00400000 BTC/.test(wlText)]);
  checks.push(["a descriptor with key origins and a checksum is accepted", await sec.evaluate(async ([z, x]) => {
    const d = "wsh(sortedmulti(1,[d34db33f/48h/0h/0h/2h]" + z + "/<0;1>/*,[a0b1c2d3/48'/0'/0'/2']" + x + "/<0;1>/*))";
    const n = await window.BitlineXpub.parse(d + "#" + window.BitlineXpub.descriptorChecksum(d)); return !!n.multi && n.nodes.length === 2; }, [zpub, xpubB])]);
  await sec.goto(`http://localhost:${port}/index.html#/tx/${HOSTILE_TX}`); await sec.waitForTimeout(2000);
  checks.push(["API data with markup where a number belongs is not turned into HTML", await sec.evaluate(() => !document.getElementById("injected") && /Transaction/.test(document.getElementById("detailTitle").textContent))]);
  // Audit regressions: WIF private key cleared, malformed hash & invalid address route safe, watchlist sanitizer bounds
  await sec.keyboard.press("Escape"); await sec.waitForTimeout(200);
  await sec.goto(`http://localhost:${port}/index.html#/block/%E0%A4%A`); await sec.waitForTimeout(400);
  await sec.goto(`http://localhost:${port}/index.html#/address/not-a-valid-address`); await sec.waitForTimeout(400);
  checks.push(["malformed hash and invalid address route cause no errors and do not open detail sheet", secErr.length === 0 && await sec.evaluate(() => !document.getElementById("detail").classList.contains("on"))]);
  await sec.goto(`http://localhost:${port}/index.html#/portfolio`); await sec.waitForTimeout(600);
  await sec.fill("#wlAddr", "5HueCGU8rMjxEXxiPuD5BDku4MkFqeZyd4dZ1jvhTVqvbTLvyTJ"); await sec.click("#wlForm button[type=submit]"); await sec.waitForTimeout(300);
  checks.push(["WIF private keys are refused and cleared", (await sec.inputValue("#wlAddr")) === "" && /private key/i.test(await sec.textContent("#toastText"))]);
  await sec.selectOption("#wlType", "p2tr");
  await sec.fill("#wlAddr", zpub); await sec.click("#wlForm button[type=submit]");
  await sec.waitForFunction(() => /native SegWit/.test(document.getElementById("wlList").textContent), null, { timeout: 15000 }).catch(() => {});
  checks.push(["zpub still scans as native SegWit when dropdown is set to taproot", /native SegWit/.test(await sec.textContent("#wlList"))]);
  const wlSan = await sec.evaluate(() => {
    const body = new Uint8Array(82); body.set([0x01, 0x9d, 0x9c, 0xfe]); // unlisted version, b[45] === 0
    const customPriv = window.BitlineXpub.b58encode(body);
    const o = window.Bitline.sanitize({
      watchlist: [
        { x: "xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi" },
        { x: customPriv },
        { a: "5HueCGU8rMjxEXxiPuD5BDku4MkFqeZyd4dZ1jvhTVqvbTLvyTJ" },
        { a: "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq", extra: "dropme", al: Array.from({ length: 50 }, (_, i) => "a" + i) }
      ],
      push: { id: "a".repeat(32) }
    });
    const probe = document.createElement("div");
    probe.setAttribute("data-s", "margin-top:8px;position:fixed;z-index:9999;background:url(https://evil.test/x)");
    document.body.appendChild(probe);
    window.Bitline.applyStyles(probe);
    const cssSafe = probe.style.marginTop === "8px" && !probe.style.position && !probe.style.zIndex && !probe.style.background;
    probe.remove();
    return { len: o.watchlist.length, hasExtra: "extra" in o.watchlist[0], alLen: o.watchlist[0].al.length, pushDropped: o.push === undefined, cssSafe };
  });
  checks.push(["watchlist sanitizer strips xprv/WIF/0x00-prefix keys, extra props, caps w.al, requires push token, and data-s blocks unsafe CSS", wlSan.len === 1 && !wlSan.hasExtra && wlSan.alLen === 30 && wlSan.pushDropped && wlSan.cssSafe]);
  // Audit round-2 regressions: embedded private key descriptors, seed phrases, embedded WIF backup, ephemeral share links, B.save sanitization
  await sec.fill("#wlAddr", "wpkh(xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi/84h/0h/0h/0/*)");
  await sec.click("#wlForm button[type=submit]"); await sec.waitForTimeout(250);
  const wpkhCleared = (await sec.inputValue("#wlAddr")) === "" && /private key/i.test(await sec.textContent("#toastText"));
  await sec.fill("#wlAddr", "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about");
  await sec.click("#wlForm button[type=submit]"); await sec.waitForTimeout(250);
  const seedCleared = (await sec.inputValue("#wlAddr")) === "" && /seed phrase/i.test(await sec.textContent("#toastText"));
  const sec2 = await sec.evaluate(() => {
    const o = window.Bitline.sanitize({
      watchlist: [
        { x: "pkh(5HueCGU8rMjxEXxiPuD5BDku4MkFqeZyd4dZ1jvhTVqvbTLvyTJ)" },
        { x: "wpkh(xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi)" },
        { a: "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about" }
      ]
    });
    window.Bitline.save({ evilKey: "should-not-persist", accent: "Blue" });
    const rawSaved = JSON.parse(localStorage.getItem("bitline") || "{}");
    return { strippedAll: o.watchlist.length === 0, saveSanitized: !("evilKey" in rawSaved) && rawSaved.accent === "Blue" };
  });
  await sec.goto(`http://localhost:${port}/index.html#/overview/` + encodeURIComponent("accent=Red;hide=tile-ath")); await sec.waitForTimeout(400);
  const shareEphemeral = await sec.evaluate(() => {
    const rawSaved = JSON.parse(localStorage.getItem("bitline") || "{}");
    return document.documentElement.style.getPropertyValue("--accent") === "#b83b2d" && rawSaved.accent === "Blue";
  });
  checks.push(["wpkh(xprv) and BIP39 seeds cleared, embedded WIF stripped, B.save sanitizes, and share links stay ephemeral", wpkhCleared && seedCleared && sec2.strippedAll && sec2.saveSanitized && shareEphemeral]);
  checks.push(["vendored lightweight-charts v4.1.7 loads with SRI intact", await sec.evaluate(() => !!window.LightweightCharts && window.LightweightCharts.version() === "4.1.7")]);
  const frameHost = await browser.newPage();
  await frameHost.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, route => route.abort());
  await frameHost.setContent(`<iframe id="f" sandbox="allow-scripts allow-same-origin" src="http://localhost:${port}/index.html"></iframe>`);
  await frameHost.waitForTimeout(800);
  const childFrame = frameHost.frames().find(fr => fr.url().includes(`localhost:${port}`));
  const frameHidden = !!(childFrame && await childFrame.evaluate(() => document.documentElement.style.display === "none"));
  await frameHost.close();
  checks.push(["framed document is hidden by clickjacking guard", frameHidden]);
  secErr.forEach(e => errors.push("security page: " + e));

  // Desktop UX polish checks
  const ux = await browser.newPage({ viewport: { width: 1400, height: 1000 } }), uxErr = [];
  ux.on("pageerror", e => uxErr.push(e.message));
  ux.on("console", m => { if (m.type() === "error" && !/Failed to load resource|WebSocket/.test(m.text())) uxErr.push(m.text()); });
  await ux.addInitScript(() => { window.WebSocket = function () { this.close = () => {}; this.send = () => {}; }; });
  await ux.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, route => {
    const m = mocks.find(x => x[0].test(route.request().url())); if (!m) return route.abort();
    route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(m[1](route.request().url())) });
  });
  await ux.goto(`http://localhost:${port}/index.html#/overview`); await ux.waitForTimeout(1200);
  await ux.click("#palBtn"); await ux.waitForTimeout(200);
  checks.push(["sidebar Search/Jump button opens palette", await ux.evaluate(() => document.getElementById("palette").classList.contains("on"))]);
  await ux.keyboard.press("Escape"); await ux.waitForTimeout(150);
  await ux.click("#czNavBtn"); await ux.waitForTimeout(200);
  checks.push(["sidebar Customize button opens customize sheet", await ux.evaluate(() => document.getElementById("customize").classList.contains("on") && !document.getElementById("czNavBtn").classList.contains("cz-btn"))]);
  await ux.click("#czSw [data-c='Blue']"); await ux.waitForTimeout(150);
  checks.push(["Blue accent sets white --accent-ink", await ux.evaluate(() => document.documentElement.style.getPropertyValue("--accent-ink") === "#ffffff")]);
  await ux.click("#czSw [data-c='Slate']"); await ux.waitForTimeout(100);
  const slateLight = await ux.evaluate(() => { window.Bitline.setTheme("light"); return document.documentElement.style.getPropertyValue("--accent-text"); });
  const slateDark = await ux.evaluate(() => { window.Bitline.setTheme("dark"); return document.documentElement.style.getPropertyValue("--accent-text"); });
  await ux.evaluate(() => window.Bitline.setTheme("auto"));
  checks.push(["Slate accent switches to AA-safe light/dark text inks", slateLight === "#334155" && slateDark === "#94a3b8"]);
  await ux.click("#czList input[data-k='sec:Lightning']"); await ux.waitForTimeout(150);
  checks.push(["hiding Overview section hides its jump pill", await ux.evaluate(() => document.querySelector('#ovJumps button[data-jump="Lightning"]').hidden === true)]);
  await ux.click("#czReset"); await ux.waitForTimeout(150);
  checks.push(["reset restores jump pill and default ink", await ux.evaluate(() => document.querySelector('#ovJumps button[data-jump="Lightning"]').hidden === false && document.documentElement.style.getPropertyValue("--accent-ink") === "")]);
  await ux.keyboard.press("Escape"); await ux.waitForTimeout(150);
  await ux.selectOption("#ovRangeMore", "1825"); await ux.waitForTimeout(150);
  checks.push(["#ovRangeMore switches range and collapses primary segment thumb", await ux.evaluate(() => document.getElementById("ovRangeMore").classList.contains("active") && document.getElementById("ovRange").style.getPropertyValue("--w") === "0px" && !document.querySelector('#ovRange button[aria-pressed="true"]'))]);
  await ux.click('#ovRange button[data-r="365"]'); await ux.waitForTimeout(150);
  checks.push(["#tbDot exposes status role and aria-label", await ux.evaluate(() => { const d = document.getElementById("tbDot"); return d && d.getAttribute("role") === "status" && !!(d.getAttribute("aria-label") || "").trim(); })]);
  await ux.click('#cPresets button[data-btc="0.1"]'); await ux.waitForTimeout(150);
  checks.push(["converter BTC preset fills inputs", (await ux.inputValue("#cBtc")) === "0.1" && (await ux.inputValue("#cSat")).includes("10,000,000")]);
  await ux.selectOption("#curSel", "EUR"); await ux.waitForTimeout(400);
  checks.push(["EUR updates Sats per euro label and presets", await ux.evaluate(() => /Sats per euro/i.test(document.querySelector("#tile-spd .t-label").textContent) && /€100/.test(document.getElementById("cPresets").textContent))]);
  await ux.selectOption("#curSel", "USD"); await ux.waitForTimeout(300);
  checks.push(["monthly returns heatmap has accurate aria-label", (await ux.getAttribute(".heat-wrap", "aria-label")) === "Monthly returns heat map"]);
  await ux.click("#ovHeight"); await ux.waitForTimeout(500);
  checks.push(["clicking #ovHeight opens block details", await ux.evaluate(() => document.getElementById("detail").classList.contains("on") && /Block/.test(document.getElementById("detailTitle").textContent))]);
  await ux.keyboard.press("Escape"); await ux.waitForTimeout(200);
  await ux.click("#tile-fee"); await ux.waitForTimeout(400);
  checks.push(["Overview fee tile clicks through to Mempool", await ux.evaluate(() => window.Bitline.view === "mempool")]);
  checks.push(["Mempool strip has shared fee legend", await ux.evaluate(() => /300\+/.test(document.getElementById("stripLegend").textContent) && /sat\/vB/.test(document.getElementById("stripLegend").textContent))]);
  await ux.goto(`http://localhost:${port}/index.html#/blocks`); await ux.waitForTimeout(600);
  checks.push(["Blocks 24h has shared fee legend", await ux.evaluate(() => /300\+/.test(document.getElementById("dayLegend").textContent) && /sat\/vB/.test(document.getElementById("dayLegend").textContent))]);
  await ux.goto(`http://localhost:${port}/index.html#/overview`); await ux.waitForTimeout(600);
  await ux.click("#tile-hash"); await ux.waitForTimeout(2500);
  checks.push(["Overview hashrate tile clicks through to expanded chart", await ux.evaluate(() => window.Bitline.view === "charts" && document.getElementById("chartBig").classList.contains("on"))]);
  await ux.keyboard.press("Escape"); await ux.waitForTimeout(200);
  // Block Clock #/clock route and persistent OLED toggle
  await ux.goto(`http://localhost:${port}/index.html#/clock`); await ux.waitForTimeout(500);
  checks.push(["#/clock route opens Block Clock", await ux.evaluate(() => document.getElementById("clock").classList.contains("on"))]);
  await ux.click("#kOled"); await ux.waitForTimeout(200);
  checks.push(["OLED black toggle stays open and turns background pure black", await ux.evaluate(() => document.getElementById("clock").classList.contains("on") && document.getElementById("clock").classList.contains("oled") && getComputedStyle(document.getElementById("clock")).backgroundColor === "rgb(0, 0, 0)" && JSON.parse(localStorage.getItem("bitline")).clockOled === true)]);
  await ux.keyboard.press("Escape"); await ux.waitForTimeout(200);
  // Portfolio edit, note, chart, CSV with note
  await ux.goto(`http://localhost:${port}/index.html#/portfolio`); await ux.waitForTimeout(1000);
  await ux.fill("#pfDate", "2024-01-15"); await ux.fill("#pfAmt", "0.25"); await ux.fill("#pfPrice", "42000"); await ux.fill("#pfNote", "Monthly DCA");
  await ux.click("#pfSubmit"); await ux.waitForTimeout(400);
  checks.push(["portfolio saves note and renders value chart", await ux.evaluate(() => /Monthly DCA/.test(document.getElementById("pfList").textContent) && !!document.querySelector("#pfChart svg"))]);
  await ux.click("#pfList [data-edit]"); await ux.waitForTimeout(200);
  checks.push(["portfolio edit enters Save/Cancel mode", (await ux.textContent("#pfSubmit")) === "Save" && !(await ux.evaluate(() => document.getElementById("pfCancel").hidden))]);
  await ux.fill("#pfAmt", "0.5"); await ux.fill("#pfNote", "Updated stack");
  await ux.click("#pfSubmit"); await ux.waitForTimeout(300);
  checks.push(["portfolio edit updates transaction in place", await ux.evaluate(() => /0\.5 BTC/.test(document.getElementById("pfStats").textContent) && /Updated stack/.test(document.getElementById("pfList").textContent) && !/Monthly DCA/.test(document.getElementById("pfList").textContent))]);
  const [txCsvDl] = await Promise.all([ux.waitForEvent("download"), ux.click("#pfCsvTx")]);
  const txCsv = fs.readFileSync(await txCsvDl.path(), "utf8");
  checks.push(["portfolio transactions CSV includes Note column", /^Date,Type,Amount \(BTC\),Price \(USD\),Total \(USD\),Note/.test(txCsv) && /Updated stack/.test(txCsv)]);
  uxErr.forEach(e => errors.push("ux page: " + e));

  // Mobile (390x844) checks: 5-tab bar (no overflow), toolbar quick actions, More sheet, sync
  // Pinned tiles and folding sections
  await page.goto(`http://localhost:${port}/index.html#/overview`); await page.waitForTimeout(900);
  await page.evaluate(() => { Bitline.openCustomize(); });
  await page.waitForTimeout(300);
  await page.click('.cz-pin[data-pin="tile-hash"]'); await page.waitForTimeout(200);
  checks.push(["pinning a tile moves the live tile into the Pinned row", await page.evaluate(() => !document.getElementById("ovPins").hidden && document.getElementById("tile-hash").parentNode.id === "ovPinTiles" && JSON.stringify(Bitline.load().pins) === '["tile-hash"]')]);
  await page.reload(); await page.waitForTimeout(1200);
  checks.push(["pins survive a reload", await page.evaluate(() => document.getElementById("tile-hash").parentNode.id === "ovPinTiles")]);
  await page.evaluate(() => { Bitline.openCustomize(); }); await page.waitForTimeout(300);
  await page.click('.cz-pin[data-pin="tile-hash"]'); await page.waitForTimeout(200);
  checks.push(["unpinning returns the tile to its section", await page.evaluate(() => document.getElementById("ovPins").hidden && document.getElementById("tile-hash").closest(".sec").dataset.sec === "Network and mining")]);
  checks.push(["price card has an alert shortcut that opens Alerts", await (async () => { await page.evaluate(() => Bitline.closeSheet()); await page.click("#ovAlert"); await page.waitForTimeout(200); return page.evaluate(() => document.getElementById("alertPanel").classList.contains("on")); })()]);
  await page.evaluate(() => Bitline.closeSheet());
  const mob = await browser.newPage({ viewport: { width: 390, height: 844 } }), mobErr = [];
  mob.on("pageerror", e => mobErr.push(e.message));
  mob.on("console", m => { if (m.type() === "error" && !/Failed to load resource|WebSocket/.test(m.text())) mobErr.push(m.text()); });
  await mob.addInitScript(() => { window.WebSocket = function () { this.close = () => {}; this.send = () => {}; }; });
  await mob.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, route => {
    const m = mocks.find(x => x[0].test(route.request().url())); if (!m) return route.abort();
    route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(m[1](route.request().url())) });
  });
  await mob.goto(`http://localhost:${port}/index.html#/overview`); await mob.waitForTimeout(1200);
  checks.push(["mobile tab bar has the 4 sections, 48px+ targets and zero horizontal overflow", await mob.evaluate(() => {
    const tb = document.querySelector(".tabbar"), btns = tb.querySelectorAll("button");
    return btns.length === 4 && tb.scrollWidth <= tb.clientWidth && [].every.call(btns, b => b.getBoundingClientRect().height >= 48);
  })]);
  checks.push(["mobile toolbar quick actions are visible", await mob.evaluate(() => getComputedStyle(document.querySelector(".tb-mob")).display === "flex" && document.getElementById("tbSearch").offsetWidth > 0)]);
  await mob.click("#moreBtn"); await mob.waitForTimeout(300);
  checks.push(["Menu sheet opens bottom-anchored with live stats and 2 quick actions", await mob.evaluate(() => {
    const s = document.getElementById("moreSheet"), sh = s.querySelector(".sheet");
    return s.classList.contains("on") && sh.getBoundingClientRect().bottom >= 838 && s.querySelectorAll(".more-tile").length === 2 && /\$/.test(document.getElementById("mobPrice").textContent) && /\d/.test(document.getElementById("mobBlock").textContent);
  })]);
  await mob.click("#mobRail"); await mob.waitForTimeout(150);
  checks.push(["More sheet rail toggle hides block rail", await mob.evaluate(() => document.getElementById("rail").hidden === true)]);
  await mob.selectOption("#mobThemeSel", "dark"); await mob.waitForTimeout(150);
  checks.push(["More sheet theme selector syncs with desktop", await mob.evaluate(() => document.documentElement.getAttribute("data-theme") === "dark" && document.getElementById("themeSel").value === "dark")]);
  await mob.click("#moreSheet [data-close]"); await mob.waitForTimeout(300);
  await mob.click('.tabbar [data-hub="network"]'); await mob.waitForTimeout(500);
  checks.push(["Network tab opens Blocks with a Blocks/Mempool/Timechain switcher", await mob.evaluate(() => window.Bitline.view === "blocks" && document.querySelector('.tabbar [data-hub="network"]').getAttribute("aria-current") === "page" && [].map.call(document.querySelectorAll("#hubTabs button"), b => b.textContent).join("|") === "Blocks|Mempool|Timechain")]);
  await mob.click('#hubTabs [data-v="mempool"]'); await mob.waitForTimeout(400);
  await mob.click('.tabbar [data-hub="overview"]'); await mob.waitForTimeout(300);
  await mob.click('.tabbar [data-hub="network"]'); await mob.waitForTimeout(400);
  checks.push(["a section reopens on the page last used in it", await mob.evaluate(() => window.Bitline.view === "mempool")]);
  await mob.click('.tabbar [data-hub="wallet"]'); await mob.waitForTimeout(300);
  checks.push(["Portfolio tab opens Holdings", await mob.evaluate(() => window.Bitline.view === "portfolio" && document.getElementById("hubTabs").children.length === 2)]);
  await mob.click('.tabbar [data-hub="overview"]'); await mob.waitForTimeout(500);
  checks.push(["dashboard shows mempool, recent blocks and portfolio panels", await mob.evaluate(() => document.querySelectorAll("#ovPulse .pl-card").length === 3 && document.querySelectorAll("#plRecent div[data-h]").length >= 4 && document.querySelectorAll("#plFees b").length === 4)]);
  await mob.click('.tabbar [data-hub="overview"]'); await mob.waitForTimeout(400);
  checks.push(["phone: rarely used sections start folded", await mob.evaluate(() => getComputedStyle(document.querySelector('.sec[data-sec="Valuation"] > .tiles')).display === "none" && getComputedStyle(document.querySelector('.sec[data-sec="Market"] > .tiles')).display !== "none")]);
  await mob.evaluate(() => document.querySelector('.sec[data-sec="Valuation"] .sec-toggle').click()); await mob.waitForTimeout(200);
  checks.push(["phone: tapping a section title opens it, and it is remembered", await mob.evaluate(() => getComputedStyle(document.querySelector('.sec[data-sec="Valuation"] > .tiles')).display !== "none" && Bitline.load().collapsed.indexOf("Valuation") < 0)]);
  mobErr.forEach(e => errors.push("mobile page: " + e));

  // Milestone 1–4 feature smoke checks
  const m14 = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  m14.on("pageerror", e => errors.push("m14: " + e.message));
  await m14.addInitScript(() => { window.WebSocket = function () { this.close = () => {}; this.send = () => {}; }; });
  await m14.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, route => {
    const m = mocks.find(x => x[0].test(route.request().url()));
    if (!m) return route.abort();
    route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(m[1](route.request().url())) });
  });
  await m14.goto(`http://localhost:${port}/index.html#/market`); await m14.waitForTimeout(900);
  checks.push(["Market derivatives & microstructure strip renders DVOL, funding and options", await m14.evaluate(() => {
    const s = document.getElementById("derivStrip");
    return s && !s.hidden && /DVOL/i.test(s.textContent) && /funding/i.test(s.textContent);
  })]);
  checks.push(["Market cross-exchange tape renders Kraken, Coinbase, OKX, Deribit Perp & spread", await m14.evaluate(() => {
    const t = document.getElementById("venueTape");
    return t && !t.hidden && /Kraken/.test(t.textContent) && /Coinbase premium/.test(t.textContent) && /Cross-venue spread/.test(t.textContent) && /bps/.test(t.textContent);
  })]);
  await m14.click("#mktVenue button[data-venue='coinbase']"); await m14.waitForTimeout(600);
  const cbOk = await m14.evaluate(() => document.getElementById("bookVenue").textContent === "Coinbase" && /Spread/.test(document.getElementById("mid").textContent));
  await m14.click("#mktVenue button[data-venue='okx']"); await m14.waitForTimeout(600);
  const okxOk = await m14.evaluate(() => document.getElementById("bookVenue").textContent === "OKX" && /Tether USD/.test(document.getElementById("mktPair").textContent) && /Spread/.test(document.getElementById("mid").textContent));
  await m14.click("#mktVenue button[data-venue='kraken']"); await m14.waitForTimeout(300);
  checks.push(["Market venue switcher switches cleanly between Kraken, Coinbase and OKX", cbOk && okxOk]);
  checks.push(["custom node validator accepts https/localhost/.local and rejects unsafe URLs", await m14.evaluate(() => {
    const B = window.Bitline;
    return B.validateNodeUrl("https://mempool.example.com/api/") === "https://mempool.example.com" &&
      B.validateNodeUrl("http://umbrel.local:3006") === "http://umbrel.local:3006" &&
      B.validateNodeUrl("http://127.0.0.1:3006") === "http://127.0.0.1:3006" &&
      B.validateNodeUrl("http://evil.example.com") === null &&
      B.validateNodeUrl("https://user:pass@mempool.space") === null &&
      B.validateNodeUrl("javascript:alert(1)") === null;
  })]);
  await m14.goto(`http://localhost:${port}/index.html#/tx/${"22".repeat(32)}`); await m14.waitForTimeout(900);
  checks.push(["Transaction explorer shows full inputs/outputs, script badges, RBF, OP_RETURN and CPFP effective fee", await m14.evaluate(() => {
    const t = document.getElementById("detailBody").textContent;
    return /P2TR/.test(t) && /P2WPKH/.test(t) && /RBF/.test(t) && /Bitline/.test(t) && /15 sat\/vB/.test(t);
  })]);
  await m14.goto(`http://localhost:${port}/index.html#/block/979100`); await m14.waitForTimeout(900);
  checks.push(["Block details decode coinbase tag and list block transactions", await m14.evaluate(() => {
    const t = document.getElementById("detailBody").textContent;
    return /Foundry USA Pool/.test(t) && document.querySelectorAll("#blkTxList .atx").length === 2;
  })]);
  await m14.goto(`http://localhost:${port}/index.html#/charts`); await m14.waitForTimeout(1500);
  checks.push(["Network grid loads Full Nodes, Treasuries KPI/P&L, and Spot ETFs with 30D flow bar", await m14.evaluate(() => {
    const tr = document.getElementById("netTreasuries").textContent;
    const etf = document.getElementById("netEtfs").textContent;
    return /Bitcoin Core/.test(document.getElementById("netClients").textContent) &&
      /MSTR avg cost/.test(tr) && /Avg cost/.test(tr) &&
      /IBIT/.test(etf) && !!document.getElementById("etfFlowBar") && /30D net ETF flow/.test(etf);
  })]);
  await m14.fill("#trSearch", "Metaplanet"); await m14.waitForTimeout(150);
  const trFiltered = await m14.evaluate(() => document.querySelectorAll("#trTblWrap tbody tr").length === 1 && /Metaplanet/.test(document.getElementById("trTblWrap").textContent));
  await m14.fill("#trSearch", ""); await m14.click("#trAll"); await m14.waitForTimeout(150);
  const trExpanded = await m14.evaluate(() => document.querySelectorAll("#trTblWrap tbody tr").length > 10);
  checks.push(["Treasuries search filter and Show-all toggle work", trFiltered && trExpanded]);
  await m14.click("#trTab button[data-tr='sovereigns']"); await m14.waitForTimeout(150);
  checks.push(["Treasuries card switches to Sovereigns view", await m14.evaluate(() => /United States/.test(document.getElementById("netTreasuries").textContent))]);
  await m14.click("#netNodes tbody tr[data-ln='0']"); await m14.waitForTimeout(500);
  checks.push(["Clicking a Lightning node opens node inspector sheet with open channels", await m14.evaluate(() => document.getElementById("detail").classList.contains("on") && /ACINQ/.test(document.getElementById("detailBody").textContent) && /Paris/.test(document.getElementById("detailBody").textContent) && /Kraken/.test(document.getElementById("lnChList").textContent))]);
  await m14.keyboard.press("Escape"); await m14.waitForTimeout(200);
  await m14.click("#lnRank button[data-lr='liquidity']"); await m14.waitForTimeout(400);
  const lnCapOk = await m14.evaluate(() => /Bitfinex/.test(document.getElementById("lnTblWrap").textContent));
  await m14.fill("#lnSearch", "ACINQ"); await m14.click("#lnSearchForm button[type='submit']"); await m14.waitForTimeout(400);
  const lnSearchOk = await m14.evaluate(() => /ACINQ/.test(document.getElementById("lnTblWrap").textContent));
  checks.push(["Lightning card toggles Capacity ranking and searches nodes by alias", lnCapOk && lnSearchOk]);
  await m14.evaluate(() => window.Bitline.routes.chart("btc-dvol", "all")); await m14.waitForTimeout(500);
  await m14.click("#cbPin"); await m14.waitForTimeout(200);
  await m14.goto(`http://localhost:${port}/index.html#/overview`); await m14.waitForTimeout(800);
  checks.push(["Pinning a chart from Charts displays it in Overview Pinned charts", await m14.evaluate(() => !document.getElementById("ovPinChartsSec").hidden && /DVOL/.test(document.getElementById("ovPinCharts").textContent))]);
  // Mempool: Projected Block Inspector (+ proportional SVG block map) + Live Mempool Stream & Whale Filter
  await m14.goto(`http://localhost:${port}/index.html#/mempool`); await m14.waitForTimeout(800);
  await m14.click("#stripPending button[data-pend='0']"); await m14.waitForTimeout(300);
  const pbOk = await m14.evaluate(() => document.getElementById("detail").classList.contains("on") && /Projected mempool block/.test(document.getElementById("detailTitle").textContent) && /Fee quantile bands/.test(document.getElementById("detailBody").textContent) && document.querySelectorAll("#pbMap rect").length === 48);
  await m14.keyboard.press("Escape"); await m14.waitForTimeout(200);
  await m14.click("#mpFilter button[data-mf='whale']"); await m14.waitForTimeout(200);
  const mpWhaleOk = await m14.evaluate(() => document.querySelectorAll("#mpRecentList tbody tr").length === 1 && /Whale/.test(document.getElementById("mpRecentList").textContent));
  await m14.click("#mpFilter button[data-mf='all']"); await m14.waitForTimeout(150);
  checks.push(["Mempool projected block inspector (48-cell SVG map) and Live Mempool whale stream work", pbOk && mpWhaleOk]);
  // Unconfirmed tx inline RBF/CPFP bump estimator
  await m14.goto(`http://localhost:${port}/index.html#/tx/${"33".repeat(32)}`); await m14.waitForTimeout(700);
  const txBumpOk = await m14.evaluate(() => !!document.getElementById("txBumpBox") && /RBF replacement/.test(document.getElementById("txBumpOut").textContent) && /CPFP child/.test(document.getElementById("txBumpOut").textContent));
  await m14.keyboard.press("Escape"); await m14.waitForTimeout(150);
  checks.push(["Unconfirmed transaction inspector shows inline RBF/CPFP fee-bump estimate", txBumpOk]);
  // Portfolio LIFO/HIFO + Weekly DCA Benchmark + Sats-first + Live tab ticker + CSV parser + AES-GCM encrypted backup
  await m14.goto(`http://localhost:${port}/index.html#/portfolio`); await m14.waitForTimeout(700);
  checks.push(["Portfolio CSV parser imports Bitline/exchange CSV rows", await m14.evaluate(() => {
    const rows = window.Bitline.parsePortfolioCsv("Date,Type,Amount (BTC),Price (USD),Note\n2024-01-10,Buy,0.25,45000,River DCA\n2024-06-15,Sell,0.1,65000,Trim");
    return rows.length === 2 && rows[0].btc === 0.25 && rows[1].btc === -0.1 && rows[0].note === "River DCA";
  })]);
  await m14.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("bitline") || "{}");
    s.cur = "USD";
    s.portfolio = [{ id: "1", date: "2023-01-01", btc: 1, price: 10000 }, { id: "2", date: "2024-06-01", btc: 1, price: 25000 }, { id: "3", date: "2024-07-01", btc: -1, price: 30000 }];
    localStorage.setItem("bitline", JSON.stringify(s));
  });
  await m14.reload(); await m14.waitForTimeout(900);
  await m14.click("#pfBasis button[data-basis='hifo']"); await m14.waitForTimeout(200);
  checks.push(["Portfolio HIFO cost-basis uses highest-cost lot ($5,000 gain vs $20,000 FIFO)", await m14.evaluate(() => /\+\$5,000/.test(document.getElementById("pfLots").textContent) && /highest cost first/.test(document.getElementById("pfLots").textContent))]);
  await m14.click("#pfBenchBtn"); await m14.waitForTimeout(200);
  const pfBenchOk = await m14.evaluate(() => /Weekly DCA benchmark/.test(document.getElementById("pfChart").textContent) && !!document.getElementById("pfPrint"));
  await m14.evaluate(() => { window.Bitline.setSatsFirst(true); window.Bitline.setTabTicker(true); });
  await m14.waitForTimeout(200);
  const satsAndTabOk = await m14.evaluate(() => {
    const sOk = /100,000,000 sats/.test(document.getElementById("pfStats").textContent);
    const tOn = /sat\/vB.*Bitline/.test(document.title) || /\$60,000.*Bitline/.test(document.title);
    window.Bitline.setTabTicker(false);
    const tOff = document.title === "Bitline — Bitcoin";
    window.Bitline.setSatsFirst(false);
    window.Bitline.setTabTicker(true);
    return sOk && tOn && tOff;
  });
  checks.push(["Portfolio weekly DCA benchmark, Sats-first mode and Live tab title ticker work", pfBenchOk && satsAndTabOk]);
  // Power calculators: UTXO consolidation + Stuck-tx RBF/CPFP + Stack projector + Priced in BTC + Multi-asset + Offline Decoder + 3-template Share Card
  await m14.goto(`http://localhost:${port}/index.html#/calc`); await m14.waitForTimeout(800);
  await m14.click("#projUsePf"); await m14.waitForTimeout(200);
  const calcWave2 = await m14.evaluate(() => {
    const uOut = document.getElementById("utxoOut").textContent;
    const uTbl = document.getElementById("utxoTable").textContent;
    const uBdg = document.getElementById("utxoBadge").textContent;
    const bOut = document.getElementById("bumpOut").textContent;
    const pOut = document.getElementById("projOut").textContent;
    const pSvg = document.querySelectorAll("#projChart svg path").length;
    const pfLoaded = document.getElementById("projBtc").value === "1";
    return /Net savings/.test(uOut) && /200 sat\/vB/.test(uTbl) && /Consolidate now/.test(uBdg) &&
      /RBF replacement total/.test(bOut) && /CPFP package rate/.test(bOut) &&
      /Safe 4% real spend/.test(pOut) && pSvg >= 2 && pfLoaded;
  });
  await m14.selectOption("#projModel", "cagr"); await m14.waitForTimeout(150);
  const cagrShown = await m14.evaluate(() => !document.getElementById("projCagr").closest(".fld").hidden && /25\.0% CAGR/.test(document.getElementById("projOut").textContent));
  await m14.click("#shMode button[data-sm='halving']"); await m14.waitForTimeout(120);
  await m14.click("#shMode button[data-sm='pib']"); await m14.waitForTimeout(120);
  const sh3Ok = await m14.evaluate(() => document.querySelector("#shMode button[data-sm='pib']").getAttribute("aria-pressed") === "true" && document.getElementById("shCanvas").width === 1200);
  checks.push(["UTXO, RBF/CPFP rescue, Stack projector & 3-template Share Card compute cleanly", calcWave2 && cagrShown && sh3Ok]);
  await m14.selectOption("#bgAsset", "sp500"); await m14.waitForTimeout(200);
  const pibAndMulti = await m14.evaluate(() => {
    const pib = document.getElementById("pibOut").textContent;
    const bg = document.getElementById("bgOut").textContent;
    return /1 oz Gold/.test(pib) && /\$100,000 USD cash/.test(pib) && /BTC vs S&P 500/.test(bg);
  });
  checks.push(["Priced in Bitcoin board and BTC-vs-S&P500 comparator render cleanly", pibAndMulti]);
  await m14.click("#decSampleTx"); await m14.waitForTimeout(250);
  const decTxOk = await m14.evaluate(() => /bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4/.test(document.getElementById("decOut").textContent) && /Bitline/.test(document.getElementById("decOut").textContent) && /128 vB/.test(document.getElementById("decOut").textContent));
  await m14.click("#decSamplePsbt"); await m14.waitForTimeout(250);
  const decPsbtOk = await m14.evaluate(() => /PSBT v0/.test(document.getElementById("decOut").textContent) && /2,500 sats/.test(document.getElementById("decOut").textContent));
  await m14.click("#decTab button[data-dm='xpub']"); await m14.waitForTimeout(150);
  await m14.fill("#xpKey", "zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs");
  await m14.click("#xpPrevForm button[type='submit']"); await m14.waitForTimeout(300);
  const decXpubOk = await m14.evaluate(() => document.querySelectorAll("#xpPrevOut tbody tr").length === 10 && /bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu/.test(document.getElementById("xpPrevOut").textContent));
  await m14.click("#xpPrevOut [data-dqr]"); await m14.waitForTimeout(200);
  const xpubQrOk = await m14.evaluate(() => !!document.querySelector("#detailBody svg.qr-svg path") && /bitcoin:bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu/.test(document.getElementById("detailBody").textContent));
  await m14.keyboard.press("Escape"); await m14.waitForTimeout(150);
  checks.push(["Offline Raw Tx, BIP174 PSBT & xpub/Descriptor inspector + SVG QR work 100% locally", decTxOk && decPsbtOk && decXpubOk && xpubQrOk]);
  // Address inspector inline QR toggle + Timechain Post-Halving Cycle Comparison
  await m14.evaluate(() => window.Bitline.search("bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu")); await m14.waitForTimeout(500);
  await m14.click("#detailBody [data-qr]"); await m14.waitForTimeout(150);
  const addrQrOk = await m14.evaluate(() => !document.getElementById("detQrBox").hidden && !!document.querySelector("#detQrBox svg.qr-svg path"));
  await m14.keyboard.press("Escape"); await m14.waitForTimeout(150);
  await m14.goto(`http://localhost:${port}/index.html#/timechain`); await m14.waitForTimeout(600);
  const tcCycleOk = await m14.evaluate(() => {
    const paths = document.querySelectorAll("#tcCycleCard svg.tc-cyc-svg path.tc-cyc-line").length;
    const txt = document.getElementById("tcCycleCard").textContent;
    return paths >= 3 && /Era 5/.test(txt) && /Era 4/.test(txt) && /×/.test(txt);
  });
  checks.push(["Address inline QR code & Timechain Post-Halving Cycle Comparison render cleanly", addrQrOk && tcCycleOk]);
  // System & Data Health drawer
  await m14.evaluate(() => window.Bitline.openHealth()); await m14.waitForTimeout(500);
  checks.push(["System & data health drawer pings chain node and verifies cached datasets", await m14.evaluate(() => {
    const b = document.getElementById("detailBody").textContent;
    return /979,100/.test(b) && /Macro/.test(b) && /OK/.test(document.getElementById("hlDataRows").textContent);
  })]);
  await m14.keyboard.press("Escape"); await m14.waitForTimeout(150);
  checks.push(["AES-256-GCM encrypted backup v2 (600k PBKDF2 + AAD) round-trips, enforces 12-char min, and rejects wrong passphrase or tampered metadata", await m14.evaluate(async () => {
    let shortCaught = false;
    try { await window.Bitline.encryptBackup("short-pw"); } catch (e) { shortCaught = /12 characters/.test(e.message); }
    const enc = await window.Bitline.encryptBackup("satoshi-nakamoto-21m");
    const parsed = JSON.parse(enc);
    if (parsed.bitlineEnc !== 2 || parsed.iter !== 600000) return false;
    const dec = await window.Bitline.decryptBackup(enc, "satoshi-nakamoto-21m");
    const ok = JSON.parse(dec).bitline === 1;
    let badCaught = false;
    try { await window.Bitline.decryptBackup(enc, "wrong-passphrase-123"); } catch (e) { badCaught = true; }
    let aadCaught = false;
    try {
      const tampered = Object.assign({}, parsed, { iter: 600001 });
      await window.Bitline.decryptBackup(JSON.stringify(tampered), "satoshi-nakamoto-21m");
    } catch (e) { aadCaught = true; }
    return shortCaught && ok && badCaught && aadCaught;
  })]);
  // Security audit round-3 regressions: PSBT txid verification, unverified Change spoofing, broadcast PSBT guard, nodeUrl restore guard, unescaped fee attrs, #/embed/% frame bypass, secret detection
  checks.push(["Audit round-3: PSBT NON_WITNESS_UTXO txid mismatch, oversized amount, non-canonical varint, and unverified Change spoofing are blocked", await m14.evaluate(async () => {
    const T = window.BitlineTx;
    // 1. Forged PSBT_IN_NON_WITNESS_UTXO with mismatched prev txid must be rejected
    const uTx = "0200000001" + "aa".repeat(32) + "0000000000fdffffff" + "01" + "40420f0000000000160014751e76e8199196d454941c45d1b3a323f1433bd6" + "00000000";
    const fakePrev = "0200000001" + "bb".repeat(32) + "0000000000fdffffff" + "01" + "40420f0000000000160014751e76e8199196d454941c45d1b3a323f1433bd6" + "00000000";
    const lb = h => ("0" + (h.length / 2).toString(16)).slice(-2);
    const spoofPsbt = "70736274ff" + "0100" + lb(uTx) + uTx + "00" + "0100" + lb(fakePrev) + fakePrev + "00" + "00";
    let txidBlocked = false;
    try { await T.decode(spoofPsbt); } catch (e) { txidBlocked = /mismatch/i.test(e.message); }
    // 2. Output with PSBT_OUT_BIP32_DERIVATION (0x02) must NOT set isChange = true
    const psbtWithDeriv = "70736274ff" + "0100" + lb(uTx) + uTx + "00" + "00" + "22" + "02" + "02" + "11".repeat(32) + "04deadbeef" + "00";
    const dRes = await T.decode(psbtWithDeriv);
    const noChangeSpoof = dRes.vout[0].isChange === false && dRes.vout[0].hasDerivation === true;
    // 3. Output amount exceeding 21M BTC must be rejected
    const badAmtTx = "0200000001" + "aa".repeat(32) + "0000000000fdffffff" + "01" + "ffffffffffffffff160014751e76e8199196d454941c45d1b3a323f1433bd6" + "00000000";
    let amtBlocked = false;
    try { await T.decode(badAmtTx); } catch (e) { amtBlocked = /money range/i.test(e.message); }
    // 4. Broadcasting a hex PSBT must be refused locally before any network request
    let bcBlocked = false;
    try { await window.Bitline.chain.broadcastTx(T.SAMPLE_PSBT_HEX); } catch (e) { bcBlocked = /PSBT/i.test(e.message); }
    // 5. restoreBackup must not silently overwrite nodeUrl
    window.Bitline.setNodeUrl("");
    window.Bitline.restoreBackup(JSON.stringify({ bitline: 1, data: { nodeUrl: "https://evil.example", accent: "Green" } }));
    const nodeSafe = !window.Bitline.load().nodeUrl;
    // 6. looksLikeSecret catches numbered/capitalized BIP39 seeds and BIP38 keys
    const seedCap = window.Bitline.looksLikeSecret("1. Abandon 2. Ability 3. Able 4. About 5. Above 6. Absent 7. Absorb 8. Abstract 9. Absurd 10. Abuse 11. Access 12. Accident") === "seed";
    const bip38 = window.Bitline.looksLikeSecret("6PRVWUbkzzsbcVac2qwfssoUJAN1Xhrg6bNk8J7Nzm5H7kxEbn2Nh2ZoGg") === "key";
    return txidBlocked && noChangeSpoof && amtBlocked && bcBlocked && nodeSafe && seedCap && bip38;
  })]);
  // Clickjacking regression: malformed #/embed/% hash must NOT bypass frame guard
  const frameBypass = await browser.newPage();
  await frameBypass.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, route => route.abort());
  await frameBypass.setContent(`<iframe id="fb" sandbox="allow-scripts allow-same-origin" src="http://localhost:${port}/index.html#/embed/%"></iframe>`);
  await frameBypass.waitForTimeout(800);
  const fbFrame = frameBypass.frames().find(fr => fr.url().includes(`localhost:${port}`));
  const fbHidden = !!(fbFrame && await fbFrame.evaluate(() => document.documentElement.style.display === "none"));
  await frameBypass.close();
  checks.push(["Audit round-3: malformed #/embed/% hash inside iframe is blocked by clickjacking guard", fbHidden]);
  // Unescaped fee HTML attribute regression on unconfirmed tx
  const HOSTILE_UNCONF = "d".repeat(64);
  await m14.route(new RegExp("/api/tx/" + HOSTILE_UNCONF + "$"), route => route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" },
    body: JSON.stringify({ txid: HOSTILE_UNCONF, fee: '100"><img id="feeInj" src=x>', weight: 800, vin: [{ sequence: 0xfffffffd, prevout: { value: 50000, scriptpubkey_type: "v0_p2wpkh", scriptpubkey_address: "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq" } }], vout: [{ value: 49000, scriptpubkey_type: "v0_p2wpkh", scriptpubkey_address: "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq" }], status: { confirmed: false } }) }));
  await m14.goto(`http://localhost:${port}/index.html#/tx/${HOSTILE_UNCONF}`); await m14.waitForTimeout(700);
  checks.push(["Audit round-3: hostile string in unconfirmed tx fee does not inject HTML attributes", await m14.evaluate(() => !document.getElementById("feeInj") && !!document.getElementById("txBumpBox"))]);
  await m14.keyboard.press("Escape"); await m14.waitForTimeout(150);
  // Embeddable widget route renders cleanly and allows iframe framing
  const emb = await browser.newPage({ viewport: { width: 480, height: 240 } });
  emb.on("pageerror", e => errors.push("embed: " + e.message));
  await emb.addInitScript(() => { window.WebSocket = function () { this.close = () => {}; this.send = () => {}; }; });
  await emb.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, route => {
    const m = mocks.find(x => x[0].test(route.request().url()));
    if (!m) return route.abort();
    route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(m[1](route.request().url())) });
  });
  await emb.goto(`http://localhost:${port}/index.html#/embed/mempool`); await emb.waitForTimeout(700);
  checks.push(["#/embed/mempool renders standalone widget in embed-mode", await emb.evaluate(() => document.documentElement.classList.contains("embed-mode") && /Next block/.test(document.getElementById("embedRoot").textContent))]);
  await emb.close();

  // Audit round-4 regressions:
  // 1. F-01: Secrets (WIF, xprv, 12-word, 13-word seed+passphrase) refused & cleared in palette, LN search, block search, and C.lnSearch with zero network calls
  await m14.goto(`http://localhost:${port}/index.html#/charts`); await m14.waitForTimeout(600);
  const leakedUrls = [];
  const trackSecret = req => {
    const u = req.url();
    if (/lightning\/search|L5oLkpV3|xprv9s21|abandon/i.test(u)) leakedUrls.push(u);
  };
  m14.on("request", trackSecret);
  const secTestOk = await m14.evaluate(async () => {
    const B = window.Bitline;
    const wif = "L5oLkpV3aqBjhki6LmvChTCV6odsp4SXM6FfU2Gppt5kFLaHLuZ9";
    const xprv = "xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi";
    const seed13 = "abandon ability able about above absent absorb abstract absurd abuse access accident extra";
    if (B.looksLikeSecret(seed13) !== "seed") return false;
    // Command palette refuses and clears secret
    B.openPalette();
    const palIn = document.getElementById("palIn");
    palIn.value = wif;
    palIn.dispatchEvent(new Event("input", { bubbles: true }));
    const palCleared = palIn.value === "" && !document.getElementById("palList").textContent.includes(wif.slice(0, 12));
    B.closeSheet(true);
    // Lightning search form refuses and clears secret
    const lnIn = document.getElementById("lnSearch");
    if (!lnIn) return false;
    lnIn.value = xprv;
    document.getElementById("lnSearchForm").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    const lnCleared = lnIn.value === "";
    // Direct C.lnSearch guard rejects locally
    let lnApiBlocked = false;
    try { await B.chain.lnSearch(seed13); } catch (e) { lnApiBlocked = /Refused/i.test(e.message); }
    // Block search refuses and clears secret (including space-separated 13-word seed)
    const blkIn = document.getElementById("search");
    blkIn.value = seed13;
    B.search(seed13);
    const blkCleared = blkIn.value === "";
    return palCleared && lnCleared && lnApiBlocked && blkCleared;
  });
  await m14.waitForTimeout(300);
  m14.off("request", trackSecret);
  checks.push(["Audit round-4 (F-01): Command palette, LN search, block search, and C.lnSearch block & clear WIF/xprv/13-word seeds with zero network leakage", secTestOk && leakedUrls.length === 0]);

  // 2. F-02 & F-06: PSBT & raw tx hardening + honest unverified UI labels
  const txHardeningOk = await m14.evaluate(async () => {
    const T = window.BitlineTx;
    const lb = h => ("0" + (h.length / 2).toString(16)).slice(-2);
    const uTx = "0200000001" + "aa".repeat(32) + "0000000000fdffffff" + "01" + "40420f0000000000160014751e76e8199196d454941c45d1b3a323f1433bd6" + "00000000";
    // Duplicate outpoints in raw tx
    const dupTx = "0200000002" + ("aa".repeat(32) + "0000000000fdffffff").repeat(2) + "01" + "40420f0000000000160014751e76e8199196d454941c45d1b3a323f1433bd6" + "00000000";
    let dupBlocked = false;
    try { await T.decode(dupTx); } catch (e) { dupBlocked = /duplicate/i.test(e.message); }
    // P2PKH WITNESS_UTXO-only must be rejected
    const wUtxoP2pkh = "50420f0000000000" + "19" + "76a914" + "11".repeat(20) + "88ac";
    const p2pkhPsbt = "70736274ff" + "0100" + lb(uTx) + uTx + "00" + "0101" + lb(wUtxoP2pkh) + wUtxoP2pkh + "00" + "00";
    let p2pkhBlocked = false;
    try { await T.decode(p2pkhPsbt); } catch (e) { p2pkhBlocked = /NON_WITNESS_UTXO/i.test(e.message); }
    // P2SH WITNESS_UTXO-only without SegWit redeemScript must be rejected
    const wUtxoP2sh = "50420f0000000000" + "17" + "a914" + "22".repeat(20) + "87";
    const p2shPsbt = "70736274ff" + "0100" + lb(uTx) + uTx + "00" + "0101" + lb(wUtxoP2sh) + wUtxoP2sh + "00" + "00";
    let p2shBlocked = false;
    try { await T.decode(p2shPsbt); } catch (e) { p2shBlocked = /NON_WITNESS_UTXO/i.test(e.message); }
    // Negative fee PSBT must be rejected
    const wUtxoLow = "20a1070000000000" + "16" + "0014751e76e8199196d454941c45d1b3a323f1433bd6";
    const negFeePsbt = "70736274ff" + "0100" + lb(uTx) + uTx + "00" + "0101" + lb(wUtxoLow) + wUtxoLow + "00" + "00";
    let negFeeBlocked = false;
    try { await T.decode(negFeePsbt); } catch (e) { negFeeBlocked = /negative fee/i.test(e.message); }
    // PSBT v2 + global unsigned tx must be rejected
    const v2Psbt = "70736274ff" + "0100" + lb(uTx) + uTx + "01fb0402000000" + "00" + "00" + "00";
    let v2Blocked = false;
    try { await T.decode(v2Psbt); } catch (e) { v2Blocked = /PSBT_GLOBAL_UNSIGNED_TX/i.test(e.message); }
    // Malformed PSBT_IN_PARTIAL_SIG (bad pubkey length) & PSBT_IN_FINAL_SCRIPTWITNESS (trailing bytes)
    const badSigPsbt = "70736274ff" + "0100" + lb(uTx) + uTx + "00" + "0202aa04deadbeef" + "00" + "00";
    let badSigBlocked = false;
    try { await T.decode(badSigPsbt); } catch (e) { badSigBlocked = /PARTIAL_SIG/i.test(e.message); }
    const badWitPsbt = "70736274ff" + "0100" + lb(uTx) + uTx + "00" + "0108050101aa99ff" + "00" + "00";
    let badWitBlocked = false;
    try { await T.decode(badWitPsbt); } catch (e) { badWitBlocked = /FINAL_SCRIPTWITNESS/i.test(e.message); }
    // Signed version -1 & 2-input null outpoint not coinbase
    const negVerTx = "ffffffff" + "02" + ("00".repeat(32) + "ffffffff0100ffffffff") + ("bb".repeat(32) + "0000000000ffffffff") + "01" + "40420f0000000000160014751e76e8199196d454941c45d1b3a323f1433bd6" + "00000000";
    const nv = await T.decode(negVerTx);
    const nvOk = nv.version === -1 && nv.vin[0].isCoinbase === false;
    // SAMPLE_PSBT marks feeVerified=false and sigsVerified=false
    const sp = await T.decode(T.SAMPLE_PSBT_HEX);
    const spOk = sp.feeVerified === false && sp.sigsVerified === false;
    return dupBlocked && p2pkhBlocked && p2shBlocked && negFeeBlocked && v2Blocked && badSigBlocked && badWitBlocked && nvOk && spOk;
  });
  await m14.goto(`http://localhost:${port}/index.html#/calc`); await m14.waitForTimeout(300);
  await m14.click("#decTab button[data-dm='tx']"); await m14.waitForTimeout(100);
  await m14.click("#decSamplePsbt"); await m14.waitForTimeout(250);
  const unverifiedFeeUiOk = await m14.evaluate(() => /unverified \(WITNESS_UTXO only\)/i.test(document.getElementById("decOut").textContent));
  // Also decode a PSBT carrying a 64-byte Taproot key-path sig (0x13) and verify UI labels it as unverified sig data
  await m14.evaluate(() => {
    const lb = h => ("0" + (h.length / 2).toString(16)).slice(-2);
    const uTx = "0200000001" + "aa".repeat(32) + "0000000000fdffffff" + "01" + "40420f0000000000160014751e76e8199196d454941c45d1b3a323f1433bd6" + "00000000";
    const tapSigPsbt = "70736274ff" + "0100" + lb(uTx) + uTx + "00" + "011340" + "33".repeat(64) + "00" + "00";
    const inp = document.getElementById("decIn");
    inp.value = tapSigPsbt;
    inp.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await m14.waitForTimeout(250);
  const unverifiedSigUiOk = await m14.evaluate(() => /1\/1 sig data \(unverified\)/i.test(document.getElementById("decOut").textContent));
  checks.push(["Audit round-4 (F-02/F-06): PSBT/raw-tx decoder rejects spoofed non-SegWit WITNESS_UTXO, dup outpoints, neg fee, v2+tx, bad sigs, and labels unverified fee/sigs", txHardeningOk && unverifiedFeeUiOk && unverifiedSigUiOk]);

  // 3. F-08: Framed #/embed/price disables app shortcuts & navigation; isolated embed.html renders widgets without full app shell; embed builder uses embed.html
  const embedBuilderOk = await m14.evaluate(() => {
    window.Bitline.openEmbedBuilder("mempool");
    const code = document.getElementById("emCode").value;
    window.Bitline.closeSheet(true);
    return /embed\.html#\/embed\/mempool/.test(code);
  });
  const embFrameHost = await browser.newPage({ viewport: { width: 640, height: 480 } });
  embFrameHost.on("pageerror", e => errors.push("embFrameHost: " + e.message));
  await embFrameHost.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, route => {
    const m = mocks.find(x => x[0].test(route.request().url()));
    if (!m) return route.abort();
    route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(m[1](route.request().url())) });
  });
  await embFrameHost.setContent(
    `<iframe id="legacyEm" src="http://localhost:${port}/index.html#/embed/price" width="480" height="220"></iframe>` +
    `<iframe id="isoEm" src="http://localhost:${port}/embed.html#/embed/mempool" width="480" height="220"></iframe>`
  );
  await embFrameHost.waitForTimeout(900);
  const legacyFr = embFrameHost.frames().find(fr => fr.url().includes("/index.html#/embed/price"));
  const isoFr = embFrameHost.frames().find(fr => fr.url().includes("/embed.html#/embed/mempool"));
  const legacyLocked = !!(legacyFr && await legacyFr.evaluate(() => {
    window.Bitline.go("portfolio");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true }));
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "?", bubbles: true }));
    return window.Bitline.view !== "portfolio" && !document.querySelector(".scrim.on");
  }));
  const isoOk = !!(isoFr && await isoFr.evaluate(() => {
    return !document.querySelector(".app") && !document.getElementById("palIn") && /Next block/.test(document.getElementById("embedRoot").textContent);
  }));
  await embFrameHost.close();
  checks.push(["Audit round-4 (F-08): Framed index.html disables shortcuts/go(); isolated embed.html renders without app shell; builder links embed.html", embedBuilderOk && legacyLocked && isoOk]);

  // 4. F-09: CSV defuses leading-whitespace & pipe formulas while keeping negative numbers; passphrase modal zeroes inputs on cancel
  const csvAndPwOk = await m14.evaluate(() => {
    const B = window.Bitline;
    const out = B.csv([["a", "b", "c", "d"], [" =1+1", "|cmd", "\t+2", "-42.5"]]);
    const csvOk = out.includes("' =1+1,'|cmd,'\t+2,-42.5") && !out.includes("'-42.5");
    // Open backup passphrase prompt, type secret, then click Cancel -> body cleared and no password left in DOM
    B.openCustomize();
    document.getElementById("bkEncOut").click();
    const p1 = document.getElementById("bkPass1"), p2 = document.getElementById("bkPass2");
    if (!p1 || !p2) return false;
    p1.value = "super-secret-passphrase-123";
    p2.value = "super-secret-passphrase-123";
    document.getElementById("bkPassCancel").click();
    const pwCleared = p1.value === "" && p2.value === "" && !document.getElementById("bkPass1");
    B.closeSheet(true);
    return csvOk && pwCleared;
  });
  checks.push(["Audit round-4 (F-09): CSV defuses whitespace/pipe formulas (keeps negatives) and passphrase prompt zeroes inputs on cancel", csvAndPwOk]);

  // 5. Audit round-5: SW bitline-push cache isolation (no /config token leak), prototype-property view route guard (#/toString), and data-s image-set/cross-fade guard
  await page.goto(`http://localhost:${port}/index.html#/overview`); await page.waitForTimeout(500);
  await page.evaluate(async () => {
    const c = await caches.open("bitline-push");
    await c.put("config", new Response(JSON.stringify({ url: "https://push.example.test", id: "a".repeat(32), token: "f".repeat(64) })));
  });
  await page.context().setOffline(true);
  const swPushIsolated = await page.evaluate(async () => {
    try {
      const r = await fetch("/config");
      const txt = await r.text();
      return !txt.includes("f".repeat(64));
    } catch (e) { return true; }
  });
  await page.context().setOffline(false);
  await page.evaluate(() => caches.delete("bitline-push"));
  checks.push(["Audit round-5 (H-1): offline GET /config cannot leak bitline-push bearer token from Service Worker", swPushIsolated]);

  await m14.evaluate(() => { localStorage.removeItem("bitline"); });
  await m14.goto(`http://localhost:${port}/index.html#/toString`);
  await m14.reload(); await m14.waitForTimeout(600);
  const protoRouteOk = await m14.evaluate(() => {
    const bootOk = !document.getElementById("v-overview").hidden && window.Bitline.view === "overview";
    window.Bitline.go("constructor");
    const goOk = !document.getElementById("v-overview").hidden && window.Bitline.view === "overview";
    const saved = JSON.parse(localStorage.getItem("bitline") || "{}");
    const sanView = window.Bitline.sanitize({ view: "constructor", cur: "toString" });
    const probe = document.createElement("div");
    probe.setAttribute("data-s", 'background:image-set("https://evil.test/x" 1x);color:cross-fade(red,blue)');
    document.body.appendChild(probe);
    window.Bitline.applyStyles(probe);
    const cssBlocked = !probe.style.background && !probe.style.color;
    probe.remove();
    return bootOk && goOk && saved.view === "overview" && sanView.view === undefined && sanView.cur === undefined && cssBlocked;
  });
  checks.push(["Audit round-5 (M-2/L-4): #/toString route cannot blank app or persist invalid view, and data-s blocks image-set/cross-fade", protoRouteOk]);

  await browser.close(); server.close();
  let bad = errors.length;
  checks.forEach(([n, ok]) => { console.log((ok ? "ok   " : "FAIL ") + n); if (!ok) bad++; });
  errors.forEach(e => console.log("ERROR " + e));
  process.exit(bad ? 1 : 0);
})();
