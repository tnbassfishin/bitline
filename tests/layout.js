/* Layout test: opens every page at phone, tablet and desktop widths and fails on the kind of bug a script-error test misses:
   sideways scrolling, a bottom tab bar that doesn't span the screen, controls pushed off screen, tap targets too small. */
const http = require("http"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const root = path.join(__dirname, "..");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json" };
const { mocks } = require("./mocks");

const SIZES = [[320, 640], [390, 844], [768, 1024], [1024, 768], [1440, 900]];
const ROUTES = ["overview", "market", "charts", "blocks", "mempool", "timechain", "portfolio", "calc"];
const SCROLLERS = ".seg, .jumps, .strip, .ov-jumps, .tbl-x, .tb-tools, #tf, .heat-wrap, .chips, .rail, #hsMetric, .marks, #ovRange, #chRange, .ch-cats, .ch-cats-wrap, .timeline, .mtools, svg, .table-wrap, .tabs, .pc-changes";

(async () => {
  const server = http.createServer((q, r) => {
    let f = path.join(root, decodeURIComponent(q.url.split("?")[0])); if (f.endsWith("/")) f += "index.html";
    fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" }); r.end(d); });
  }).listen(0);
  const port = server.address().port, browser = await chromium.launch(), problems = [];
  const outDir = process.env.SHOTS; if (outDir) fs.mkdirSync(outDir, { recursive: true });
  for (const [w, h] of SIZES) {
    for (const scheme of w === 390 || w === 1440 ? ["dark", "light"] : ["dark"]) {
      const page = await browser.newPage({ viewport: { width: w, height: h } });
      page.on("pageerror", e => problems.push(`${w}px ${scheme}: script error: ${e.message}`));
      await page.addInitScript(() => { window.WebSocket = function () { this.close = () => {}; this.send = () => {}; }; });
      await page.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, route => {
        const m = mocks.find(x => x[0].test(route.request().url())); if (!m) return route.abort();
        route.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(m[1](route.request().url())) });
      });
      await page.emulateMedia({ colorScheme: scheme });
      for (const r of ROUTES) {
        await page.goto(`http://localhost:${port}/index.html#/${r}`); await page.waitForTimeout(r === "charts" ? 2200 : 900);
        const tag = `${w}px ${scheme} #/${r}`;
        const res = await page.evaluate((SC) => {
          const out = [], vw = innerWidth, doc = document.documentElement;
          if (doc.scrollWidth > vw + 1) out.push(`page scrolls sideways (${doc.scrollWidth} > ${vw})`);
          const view = document.querySelector(".view:not([hidden])");
          const wide = [].filter.call(view.querySelectorAll("*"), e => {
            const b = e.getBoundingClientRect();
            return b.width > 0 && b.right > vw + 2 && getComputedStyle(e).position !== "fixed" && !e.closest(SC);
          });
          if (wide.length) out.push(`${wide.length} elements run off the right edge, e.g. ${wide[0].tagName}.${String(wide[0].className).slice(0, 40)}`);
          const tb = document.querySelector(".tabbar");
          if (vw <= 820) {
            const btns = [...tb.querySelectorAll("button")], r0 = btns[0].getBoundingClientRect(), rl = btns[btns.length - 1].getBoundingClientRect();
            if (btns.length !== 4) out.push(`tab bar has ${btns.length} tabs, expected 4`);
            if (r0.left > 12 || rl.right < vw - 12) out.push(`tab bar doesn't span the screen (${Math.round(r0.left)}..${Math.round(rl.right)} of ${vw})`);
            btns.forEach(b => { const q = b.getBoundingClientRect(); if (q.height < 44 || q.width < 44) out.push(`tab ${b.textContent.trim()} is ${Math.round(q.width)}x${Math.round(q.height)}, under 44px`); });
            const cur = tb.querySelectorAll('[aria-current="page"]').length; if (cur !== 1) out.push(`${cur} tabs marked current`);
            if (getComputedStyle(document.querySelector(".sidebar")).display !== "none") out.push("sidebar visible on a phone");
          } else {
            if (getComputedStyle(tb).display !== "none") out.push("tab bar visible on a wide screen");
            const sb = document.querySelector('.sb-item[aria-current="page"]'); if (!sb) out.push("no sidebar item marked current");
          }
          const t = document.getElementById("viewTitle"); if (!t || !t.textContent.trim()) out.push("no page title");
          return out;
        }, SCROLLERS);
        res.forEach(m => problems.push(`${tag}: ${m}`));
        if (outDir && r === "overview") await page.screenshot({ path: path.join(outDir, `${w}-${scheme}-overview.png`) });
      }
      await page.close();
    }
  }
  await browser.close(); server.close();
  if (problems.length) { console.log(problems.join("\n")); console.log(`\n${problems.length} layout problem(s)`); process.exit(1); }
  console.log(`ok   layout: ${ROUTES.length} pages at ${SIZES.length} widths, no problems`);
})().catch(e => { console.error(e); process.exit(1); });
