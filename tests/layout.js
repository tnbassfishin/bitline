/* Layout & design-guard test: opens every page at phone, tablet and desktop widths and fails on real UI regressions:
   sideways scrolling, clipped rows, toolbar overlaps, sub-11px micro-type, WCAG AA contrast failures, wrapped controls, or undersized tap targets. */
const http = require("http"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const root = path.join(__dirname, "..");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2" };
const { mocks } = require("./mocks");

const SIZES = [[320, 640], [390, 844], [768, 1024], [1024, 768], [1440, 900]];
const ROUTES = ["overview", "market", "charts", "blocks", "mempool", "timechain", "portfolio", "calc"];
const SCROLLERS = ".seg, .jumps, .strip, .ov-jumps, .tbl-x, .tb-tools, #tf, .heat-wrap, .chips, .rail, #hsMetric, .marks, #ovRange, #chRange, .ch-cats, .ch-cats-wrap, .timeline, .mtools, svg, .table-wrap, .tabs, .pc-changes";

(async () => {
  const rootDir = fs.realpathSync(root);
  const server = http.createServer((q, r) => {
    let rel = decodeURIComponent(q.url.split("?")[0]); if (rel.endsWith("/")) rel += "index.html";
    let f;
    try { f = fs.realpathSync(path.resolve(rootDir, "." + rel)); } catch { r.writeHead(404); r.end(); return; }
    if (!f.startsWith(rootDir + path.sep)) { r.writeHead(403); r.end(); return; }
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
            const pal = document.getElementById("palBtn");
            if (pal && pal.offsetWidth > 80) {
              if (pal.getBoundingClientRect().height > 36) out.push(`sidebar #palBtn wrapped (${Math.round(pal.getBoundingClientRect().height)}px tall)`);
              const k = pal.querySelector("kbd");
              if (k && k.getBoundingClientRect().height > 22) out.push(`sidebar #palBtn kbd wrapped (${Math.round(k.getBoundingClientRect().height)}px tall)`);
            }
          }
          const t = document.getElementById("viewTitle"); if (!t || !t.textContent.trim()) out.push("no page title");

          // Toolbar overlap & overflow guard
          const hdr = document.querySelector(".toolbar");
          if (hdr && getComputedStyle(hdr).display !== "none") {
            const kids = [...hdr.children].filter(el => {
              const s = getComputedStyle(el);
              if (s.display === "none" || el.hidden || el.classList.contains("tb-space")) return false;
              const b = el.getBoundingClientRect();
              return b.width > 0 && b.height > 0;
            });
            for (let i = 0; i < kids.length - 1; i++) {
              const a = kids[i].getBoundingClientRect(), b = kids[i + 1].getBoundingClientRect();
              if (Math.abs(a.top - b.top) < 20 && a.right > b.left + 1) {
                out.push(`toolbar overlap: ${kids[i].id || kids[i].className} overlaps ${kids[i + 1].id || kids[i + 1].className}`);
              }
            }
            if (hdr.scrollWidth > hdr.clientWidth + 2) out.push(`toolbar overflows (${hdr.scrollWidth} > ${hdr.clientWidth})`);
          }

          // Order book / trades vertical row clipping guard
          ["asks", "bids", "trades"].forEach(id => {
            const el = document.getElementById(id);
            if (!el || !el.offsetParent) return;
            const box = el.getBoundingClientRect();
            el.querySelectorAll(".row").forEach((row, idx) => {
              const rb = row.getBoundingClientRect();
              if (rb.bottom > box.bottom + 1.5 || rb.top < box.top - 1.5) out.push(`${id} row #${idx} clipped vertically`);
            });
          });

          // Readability (>= 11px) & WCAG AA contrast guard
          const parseRgb = str => {
            const m = str && str.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
            return m ? [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]] : null;
          };
          const relLum = ([r, g, b]) => {
            const f = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
            return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
          };
          const contrast = (c1, c2) => { const l1 = relLum(c1), l2 = relLum(c2); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
          const effectiveBg = el => {
            const layers = [];
            for (let cur = el; cur && cur.nodeType === 1; cur = cur.parentElement) {
              const bg = parseRgb(getComputedStyle(cur).backgroundColor);
              if (bg && bg[3] > 0) { layers.push(bg); if (bg[3] >= 0.999) break; }
            }
            let acc = [10, 10, 9];
            for (let i = layers.length - 1; i >= 0; i--) {
              const [r, g, b, a] = layers[i];
              acc = [r * a + acc[0] * (1 - a), g * a + acc[1] * (1 - a), b * a + acc[2] * (1 - a)];
            }
            return acc;
          };
          const tiny = [], lowC = [];
          [hdr, document.querySelector(".rail"), view].filter(Boolean).forEach(rootEl => {
            rootEl.querySelectorAll("*").forEach(el => {
              if (el.closest("svg") && el.tagName.toLowerCase() !== "text") return;
              const st = getComputedStyle(el);
              if (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity) < 0.1) return;
              const rect = el.getBoundingClientRect();
              if (rect.width < 2 || rect.height < 2) return;
              const txt = [...el.childNodes].filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent.trim()).join(" ");
              if (!txt || el.classList.contains("sr") || el.classList.contains("sr-only")) return;
              const fs = parseFloat(st.fontSize);
              if (fs < 10.9 && !el.closest(".tb-badge")) tiny.push(`${el.tagName}.${el.className}(${fs.toFixed(1)}px)`);
              const fg = parseRgb(st.color);
              if (fg && fg[3] > 0.5) {
                const cr = contrast(fg, effectiveBg(el));
                const minCr = (fs >= 18 || (fs >= 14 && parseInt(st.fontWeight, 10) >= 700)) ? 3.0 : 4.5;
                if (cr < minCr - 0.05) lowC.push(`${el.tagName}.${el.className}(${cr.toFixed(2)}:1)`);
              }
            });
          });
          if (tiny.length) out.push(`sub-11px text (${tiny.length}): ${tiny.slice(0, 3).join(", ")}`);
          if (lowC.length) out.push(`WCAG AA contrast fail (${lowC.length}): ${lowC.slice(0, 3).join(", ")}`);

          return out;
        }, SCROLLERS);
        res.forEach(m => problems.push(`${tag}: ${m}`));
        if (w === 1440 && scheme === "dark" && r === "overview") {
          await page.keyboard.press("Control+6"); await page.waitForTimeout(300);
          const clkErr = await page.evaluate(() => {
            const r2 = document.querySelector("#clock .k-row2"), hint = document.querySelector("#clock .k-hint");
            if (!r2) return "missing #clock .k-row2";
            const tops = [...r2.querySelectorAll(".k-item")].map(e => Math.round(e.getBoundingClientRect().top));
            if (tops.length > 1 && Math.max(...tops) - Math.min(...tops) > 12) return "Block Clock .k-row2 wrapped onto multiple lines";
            if (hint && r2.getBoundingClientRect().bottom > hint.getBoundingClientRect().top - 8) return "Block Clock .k-row2 crowds .k-hint";
            return null;
          });
          if (clkErr) problems.push(`${tag}: ${clkErr}`);
          await page.keyboard.press("Escape"); await page.waitForTimeout(150);
        }
        if (outDir && r === "overview") await page.screenshot({ path: path.join(outDir, `${w}-${scheme}-overview.png`) });
      }
      await page.close();
    }
  }
  await browser.close(); server.close();
  if (problems.length) { console.log(problems.join("\n")); console.log(`\n${problems.length} layout problem(s)`); process.exit(1); }
  console.log(`ok   layout: ${ROUTES.length} pages at ${SIZES.length} widths, 0 layout/contrast/clipping problems`);
})().catch(e => { console.error(e); process.exit(1); });
