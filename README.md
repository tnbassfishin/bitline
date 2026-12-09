<p align="center">
  <img src="logo.svg?v=4" alt="Bitline" width="128" height="128">
</p>

<h1 align="center">Bitline</h1>

<p align="center">
  A live Bitcoin chronometer ledger in warm obsidian, archival paper, and Bitcoin orange.<br>
  The price, the network, every block since Genesis and the mempool, all on one page.
</p>

<p align="center">
  <a href="https://tnbassfishin.github.io/bitline/"><b>Open Bitline →</b></a>
</p>

---

## Video

<p align="center">
  <a href="https://raw.githubusercontent.com/tnbassfishin/bitline/media/launch-video/bitline-intro.mp4">
    <img src="docs/video-poster.png" alt="Watch the Bitline 1080p narrated launch video (1:18)" width="860">
  </a>
</p>
<p align="center">
  <a href="https://raw.githubusercontent.com/tnbassfishin/bitline/media/launch-video/bitline-intro.mp4"><b>Watch / Download 1080p MP4 (1:18, with voice) →</b></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/tnbassfishin/bitline/blob/media/launch-video/bitline-intro.mp4">View on GitHub</a>
</p>

## Screenshots

<p align="center">
  <img src="docs/screenshots/dashboard.png" alt="Dashboard (Dark): Broadsheet Chronometer Ledger with price chart, live orange block tip, monochrome halving ring, mempool, recent blocks and portfolio" width="860">
</p>
<p align="center">
  <img src="docs/screenshots/dashboard-light.png" alt="Dashboard (Light): Archival Paper Ledger light theme" width="860">
</p>
<p align="center">
  <img src="docs/screenshots/phone.png" alt="Dashboard on a phone, with four tabs along the bottom" width="300">
</p>
<p align="center">
  <img src="docs/screenshots/market.png" alt="Market: multi-exchange venue switcher (Kraken, Coinbase, OKX), live candlesticks, order book, recent trades, cross-exchange spot/perp tape and derivatives microstructure bar" width="860">
</p>
<p align="center">
  <img src="docs/screenshots/institutional.png" alt="Institutional & Protocol Ledger: reachable full nodes (Core, Knots, Tor), public Bitcoin treasuries with avg cost and unrealized P&L, and US Spot ETFs with 30-day net BTC flow histogram" width="860">
</p>
<p align="center">
  <img src="docs/screenshots/calculators.png" alt="Power Calculators: UTXO consolidation and economic dust planner plus Bitcoin stack and retirement projector" width="860">
</p>
<p align="center">
  <img src="docs/screenshots/timechain.png" alt="Timechain: monochrome concentric chronometer rings for supply, halving era and difficulty period with live Bitcoin-orange 24-hour hand and orbit sweep" width="860">
</p>
<p align="center">
  <img src="docs/screenshots/blocks.png" alt="Blocks: 24-hour fee-colored block skyline and recent blocks ledger" width="860">
</p>
<p align="center">
  <img src="docs/screenshots/mempool.png" alt="Mempool: live mining chronometer ring, projected block telemetry, sight-glass block chambers and 24-hour fee history" width="860">
</p>
<p align="center">
  <img src="docs/screenshots/block-clock.png" alt="Block Clock: the latest block number in giant IBM Plex Mono type" width="860">
</p>

## Look

Bitline uses a **Broadsheet Chronometer Ledger** design system—one hairline-ruled surface in warm obsidian (dark) or archival paper (light), structured by calibrated `1px` / `2px` broadsheet rules, diagonal hatched grid voids, and monochrome instrumentation ink so Bitcoin orange is rationed strictly for live chain state, active navigation, and primary actions:

| Role | Dark | Light |
| --- | --- | --- |
| Page | `#0a0a09` | `#efece4` |
| Ruled panels | `#141413` | `#fcfbf8` |
| Hairlines & broadsheet rules | `#242320`, `#34322e`, `2px #e6e3db` | `#dbd6cb`, `#c4bfb2`, `2px #0f0f0e` |
| Static instrumentation & gauges | `#c9c5bc` | `#2c2a26` |
| Live chain signal & primary accent | Bitcoin orange `#f7931a` | `#f7931a` (stroke `#d45a00`, AA text `#a64400`) |
| Up and down | `#3fa847` green, `#e56363` red | `#1f7327` green, `#b82d2d` red |
| Secondary & tertiary ink (WCAG AA) | `#a39e95`, `#8f8a81` | `#57534a`, `#69645a` |

UI labels and prose are set in self-hosted **IBM Plex Sans**, with **IBM Plex Mono** (lining tabular figures and slashed zeros) for prices, block heights, countdowns, rates, and hashes. Static meters, range bars, gauges, halving/timechain rings, and pool bars stay monochrome; `#f7931a` highlights live block heights, active mining progress, the block rail sweep, active navigation, and primary actions. The block rail under every page title shows recent blocks as ticks placed by real time, an orange bar for the time since the last block, and a hatched zone for the near future. Hide it from the command palette. To change the colors, edit the single-source tokens at the top of `css/bitline.css`.

## Sections

Bitline has four places to go: **Dashboard**, **Markets** (Market, Charts), **Network** (Blocks, Mempool, Timechain) and **Portfolio** (Holdings, Calculators). On a phone they are the four tabs along the bottom, and the pages inside each one are tabs at the top. Every page still has its own link, such as `#/blocks`. On the Dashboard you can pin favorite tiles to the top, and on a phone each section folds up.

| Section | What you get |
| --- | --- |
| **Overview** | The home dashboard. A price chart back to 2010 with a 7-period range bar (`1D`–`All`) plus a `More` selector (`1H` to `10Y`), the latest block with full block anatomy (live space fullness bar, reward, size, transactions, pool and median fee), a monochrome halving countdown ring, and live Mempool, Recent Blocks and Portfolio panels. Below the jump bar, numbered broadsheet sections (`01 On the market`, `02 On the chain`) with lead-metric emphasis cover market cap, all-time high and drawdown, 24-hour range, sats per dollar, price in gold, trading volume, dominance, fear and greed, hashrate, difficulty, block time, transactions, fees, mempool, block subsidy, miner revenue, hashprice, supply, inflation, the halving era, valuation models, Lightning, a BTC ↔ sats ↔ fiat converter and a heatmap of every month's return. |
| **Timechain** | A precision chronometer dial with monochrome concentric rings and engraved halving notches for bitcoin issued, the current halving era and the difficulty period, paired with a live Bitcoin-orange 24-hour clock hand and sweeping orbit tick. Drag the slider or scroll on the dial to travel back through every block and see its date, the price that day and the supply at the time. Also: a **Post-Halving Cycle Comparison** log-scale overlay (Era 2, 3, 4 & 5 normalized to Halving Day = 1.0× with same-day KPI multiples), Bitcoin history and upcoming anniversaries, a block ↔ date finder, every halving past and future, and supply milestones. |
| **Market** | Multi-exchange terminal with instant **Kraken / Coinbase / OKX** venue switching for live candlesticks, volume, order book and trades across 21 timeframes (1m to 12M), eight chart types (candles, hollow, Heikin Ashi, Renko, bars, line, area, baseline), linear/log/percent scales, range presets (YTD to All), RSI, MACD, Stochastic, ATR, OBV, VWAP, moving averages, Bollinger Bands, Ichimoku, compare overlay, bar-by-bar replay, and drawing tools (horizontal line, trend line, Fibonacci). Below the chart: a live **Cross-Exchange Spot & Perpetual Tape** (Kraken, Coinbase, OKX, Deribit Perp, Coinbase premium, cross-venue spread in USD/bps, and 3-venue 24h volume) and a **Derivatives & Microstructure** bar (perpetual funding, futures OI, annualized basis, Deribit 30D DVOL, and options OI & put/call ratio). |
| **Blocks** | Every block of the last 24 hours on one timeline colored by fee level, and a list of recent blocks with miner, size and fees. Search by block height, block hash, transaction ID, Bitcoin address, or Lightning pubkey; inspect full transaction inputs & outputs, script types (`P2TR`, `P2WPKH`, `P2SH`, decoded `OP_RETURN`), RBF flags, CPFP effective fee rates with ancestor/descendant links, inline **Stuck-tx RBF/CPFP fee-bump estimates** on unconfirmed transactions, inline scannable **SVG QR codes** for Bitcoin addresses and Lightning node URIs, decoded block coinbase tags, paginated block transactions, and broadcast signed raw transaction hex with live offline pre-flight decode. |
| **Mempool** | Live mining chronometer ring and projected block stats, flat-tinted fee and mempool history, interactive theme-aware sight-glass block chambers (tap any projected waiting block to inspect its **proportional fee-weight block map**, fee quantile bands, projected reward, and block fill), a **Live Mempool Transaction Stream** with `≥ 1 BTC` whale and `≥ 20 sat/vB` priority filters, fees for four speeds in sat/vB and dollars, mempool size, the next difficulty adjustment, hashrate and the halving countdown. |
| **Charts** | 144 Bitcoin charts organized across 12 filterable categories (Price Projections, Indicators, On-Chain, Price Over Time, Halving, Stock to Flow, Performance, Mining, Moving Averages, Macro, HODL Waves, and Market/ETF/Network — including DVOL, Perpetual Funding, Futures Open Interest, and SegWit Witness Share) with instant search, lazy rendering, and a shared range from 1W to All. Expand any chart for a log scale, dual-axis comparison, **Pin to Dashboard**, **Embed**, or CSV/PNG export. Below them: timeframe-selectable mining pool share (`24H`–`All`), difficulty adjustment history, mempool by fee rate, searchable **Top Lightning nodes** (toggle **Channels vs. Capacity**, search by alias/pubkey, and inspect any node's largest open channels), **Reachable full nodes** (Bitcoin Core vs Knots & Tor distribution from Bitnodes), **Bitcoin treasuries** (KPI strip across public companies, sovereigns, ETFs & Strategy avg cost, searchable 30-company ledger with live Value, Avg Cost & Unrealized P&L %), and **US Spot Bitcoin ETFs** (30-day net BTC flow histogram vs. 30-day mined supply + per-ticker price, 1D change, daily volume, and fee). |
| **Portfolio** | Log buys and sells (or import JSON, exchange/generic CSV, or confirmed Watchlist transactions) and see holdings, value today, profit and loss, average buy price, a **Compare vs weekly DCA benchmark** equity overlay, **Print / PDF cold-storage audit** layout, and tax lots with selectable **FIFO, LIFO, HIFO, or Average Cost** accounting and realized/unrealized gains CSV export. Everything stays in your browser. |
| **Calculators** | A what-if DCA/lump-sum simulator, a **Bitcoin vs Traditional Assets** return comparator (Gold, Silver, S&P 500, MSTR, DXY), a **Priced in Bitcoin** purchasing power board, a fee helper with cheapest hours of the day, a **UTXO Consolidation & Dust Planner** (vByte math across Taproot/SegWit/Wrapped/Legacy, live fee auto-fill, consolidation savings & economic dust thresholds from 10–200 sat/vB), a **Stuck-tx RBF / CPFP Rescue Calculator**, a **Bitcoin Stack & Retirement Projector** (Power-Law fair/support or custom CAGR, 1-click Portfolio stack import, inflation-adjusted purchasing power & safe 4% real spend), a 100% client-side **Offline Raw Tx, BIP174 PSBT & xpub/Descriptor Inspector** (with offline QR codes for every derived address), a mining profit calculator, and a **3-template 1200×630 Broadsheet PNG Share Card** (*Bitcoin today*, *Halving*, *Priced in BTC*). |
| **Customize** | Pick a WCAG AA dual-theme accent color, toggle **Live price & fee in browser tab** and **Sats-first display**, switch **Workspace presets** (*Default*, *Trader*, *Node Runner*, *HODLer*), hide any Overview section or tile, pin tiles or catalog charts to the top of the Dashboard, configure a **custom Esplora / mempool node** (Umbrel, Start9, RaspiBlitz, or `blockstream.info`), inspect **System & data health** (live node latency ping, Worker status, and 6-hour dataset freshness), and copy a link or show a scannable **QR code** that carries your look. |
| **Command palette** | Press ⌘K to jump to any page or chart, search a block, transaction, address or Lightning node, open the offline tx/PSBT decoder, broadcast a raw transaction (with live offline pre-flight decode), inspect system health, configure your own chain node, open the embed widget builder, or change currency and sound. |
| **Block Clock** | The latest block number in giant type, full screen (with OLED black mode), with the time, price, fees, difficulty and a live countdown to the last block (about 2140). |
| **Alerts** | Notifications for a price crossing a level, the fastest fee rising or falling past a rate, fees turning cheap (lower than a chosen share of the last 24 hours), a block height being reached, or every new block. You can also watch a transaction until it confirms or an address for new activity. They work while Bitline is open in a tab. |
| **Background alerts & proxy** | Optional. A small Cloudflare Worker in `worker/` checks your alerts every minute and sends a web push, plus provides optional allowlisted, edge-cached `GET /proxy/<feed>` JSON endpoints. Setup is in `worker/README.md`. |
| **Watchlist** | Follow addresses in Portfolio and see their live balances, read only. Paste an xpub, ypub or zpub to follow a whole wallet: addresses are derived in your browser (BIP32, checked against the published BIP32/44/49/84 test vectors), scanned with a 20-address gap limit (up to 500 addresses per chain), and summed. Private keys of every kind (xprv, yprv, zprv, and the multisig Yprv and Zprv) are refused, checked by their decoded version bytes. Taproot and multisig descriptors (`wsh(sortedmulti(…))`, `sh(wsh(…))`, `sh(…)`) work too, and confirmed activity can be imported into Portfolio with one click. Point Bitline at your own Esplora/mempool node in Customize to keep lookups private. |
| **Tax export** | Portfolio can download realized gains (FIFO, LIFO, HIFO, or Avg Cost) and your transactions as CSV, for your own records. |
| **Wallet alerts** | A bell on each followed address or wallet turns on new-activity alerts. For a wallet that covers its used addresses and the next three receive addresses. |
| **Offline** | The service worker saves the whole app when it installs, so it opens with no connection. |
| **Backup** | Customize → save your watchlist, portfolio, alerts, layouts and look as plain JSON or a **WebCrypto PBKDF2 + AES-256-GCM passphrase-encrypted backup**, and restore it on another device. |
| **Embeddable widgets** | Standalone read-only widget routes (`#/embed/price`, `#/embed/mempool`, `#/embed/halving`, `#/embed/chart/<id>`) with a built-in iframe snippet generator (`⌘K → Embeddable widgets` or from any expanded chart). |
| **Fee and mempool history** | On Mempool: fee for the next block or three, mempool size, transaction count and incoming rate over 2 hours, 24 hours or a week. |
| **Theme** | Auto, Light or Dark from the sidebar footer or the command palette. |
| **Currency** | Show amounts in USD, EUR, GBP, JPY, CAD, AUD or CHF. The Market page stays in USD/USDT, matching live exchange quotes. |
| **Install** | Add it to your home screen or desktop as an app. It opens offline too, though live data needs a connection. |

Bitline follows your device's light or dark mode and works on phones, with a tab bar at the bottom.

## Keyboard shortcuts

| Shortcut | Does |
| --- | --- |
| ⌘1 | Overview |
| ⌘2 | Timechain |
| ⌘3 | Market |
| ⌘4 | Blocks |
| ⌘5 | Mempool |
| ⌘6 | Block Clock |
| ⌘7 | Charts |
| ⌘8 | Portfolio |
| ⌘9 | Calculators |
| ⌘K | Command palette |
| ⌘F | Search blocks, transactions and addresses |
| ? | Keyboard shortcuts |
| ← → | Previous or next block, in block details |
| Esc | Close a sheet or the Block Clock |

On Windows and Linux, use Ctrl instead of ⌘.

## Run it

Open **https://tnbassfishin.github.io/bitline/**.

To run your own copy, download the repository and serve the folder with any web server, for example:

```sh
python3 -m http.server
```

Then visit http://localhost:8000. There's no build step, no account and no API key. Pushing to `main` publishes the site on GitHub Pages.

## Where the data comes from

| Data | Source |
| --- | --- |
| Live price, candles, order book, trades & cross-exchange tape | [Kraken](https://www.kraken.com), [Coinbase Exchange](https://www.coinbase.com), [OKX](https://www.okx.com) and [Deribit](https://www.deribit.com) public APIs |
| Blocks, fees, mempool, difficulty, hashrate and Lightning | [mempool.space](https://mempool.space), with [blockstream.info](https://blockstream.info) as a fallback for blocks |
| Price history back to 2010 and 24-hour transaction totals | [blockchain.info](https://www.blockchain.com/explorer/charts), with Kraken as a fallback for prices |
| Gold price, volume and dominance | [CoinGecko](https://www.coingecko.com). Market cap is price times supply, and the all-time high comes from the price history, checked against CoinGecko. |
| Fear and greed index | [alternative.me](https://alternative.me/crypto/fear-and-greed-index/) |
| On-chain valuation & Tether supply | [CoinMetrics Community API](https://docs.coinmetrics.io/api/v4) |
| 6-hour cached Macro, On-Chain, HODL Waves, Derivatives, Protocol/Nodes, Treasuries & Spot ETF snapshots | Refreshed every 6 hours into `data/*.json` via `.github/workflows/update-datasets.yml` (`scripts/fetch-datasets.mjs`) from free public endpoints: Yahoo Finance / FRED (Gold, Silver, S&P 500, DXY, MSTR, US Spot BTC ETFs), [BGeometrics](https://bitcoin-data.com/) (UTXO-age on-chain, HODL Waves, aggregate ETF BTC), [Deribit](https://www.deribit.com) & [OKX](https://www.okx.com) (DVOL, perp funding, futures OI, basis, options OI), [Coinbase](https://www.coinbase.com) (spot premium), [Bitnodes](https://bitnodes.io) (reachable node versions & Tor share), and [CoinGecko](https://www.coingecko.com) (public corporate BTC treasuries) |

Charts are drawn with [Lightweight Charts](https://github.com/tradingview/lightweight-charts) by TradingView, bundled in `js/vendor/` under its Apache 2.0 license.

Valuation figures are worked out in your browser from the price history: the 200-day and 200-week averages, the Mayer multiple (price ÷ 200-day average) and a power-law trend fitted to all prices since 2010. They describe the past and don't predict the future.

## Privacy

Bitline has no accounts, no tracking and no server of its own. Your settings, price alerts and a cached copy of the price history are stored only in your browser.

Settings, your portfolio, followed addresses and wallet keys (xpub, ypub, zpub) are stored in this browser's localStorage, in plain text, and in any backup file you save. On `github.io` every project shares one origin, so another site hosted under the same account could read them. If you host other pages there, give Bitline its own domain. The app checks the shape of everything it loads from storage or a backup and drops what doesn't fit.

## How it's put together

| File | What it does |
| --- | --- |
| `index.html` | The page |
| `css/bitline.css` | The look: Broadsheet Chronometer Ledger, light and dark |
| `js/core.js` | Shared helpers, formatting and events |
| `js/app.js` | Navigation, sheets, keyboard shortcuts and the Block Clock |
| `js/overview.js` | The Overview dashboard |
| `js/timechain.js` | The Timechain dial, history, finder and halvings |
| `js/stats.js` | Price history, valuation models, market and Lightning data |
| `js/market.js` | Multi-exchange live chart (Kraken, Coinbase, OKX), order book, trades, cross-venue tape, derivatives strip and price alerts |
| `js/chain.js` | Live network data from mempool.space or a user-configured Esplora/mempool node |
| `js/blocks.js` | Block, transaction (I/O, RBF, CPFP), address & Lightning node inspector, plus raw tx broadcast |
| `js/mempool.js` | The mempool and fees view, and the Mining now card |
| `js/chart-data.js` | Batched live data engine, static dataset loaders, and quantitative indicator math |
| `js/chart-catalog.js` | Definitions for all 144 Bitcoin charts across 12 categories |
| `js/charts.js` | Categorized Charts directory, lazy rendering, custom canvas renderers, pinning and expanded sheet |
| `js/network.js` | Mining pools, difficulty history, fee levels, clickable Lightning nodes, Bitnodes full nodes, searchable Treasuries with P&L, and Spot ETFs with 30D net flows |
| `js/alerts.js` | Fee, block height, transaction and address alerts |
| `js/history.js` | Fee and mempool history on the Mempool page |
| `js/rail.js` | The block rail under every page title |
| `js/palette.js` | The ⌘K command palette |
| `js/customize.js` | Accent color, workspace presets, custom chain node, hidden/pinned tiles, share links and plain/AES-GCM encrypted backups |
| `js/embed.js` | Standalone read-only embeddable widgets (`#/embed/...`) and iframe code builder |
| `js/tools.js` | Portfolio (FIFO/LIFO/HIFO/Avg, CSV import, xpub sync) and calculators (DCA, BTC vs assets, Priced in BTC, fees, UTXO consolidation & dust, stack & retirement projector, offline decoder UI, mining) |
| `js/xpub.js` | Offline BIP32/44/49/84/86 & multisig descriptor address derivation |
| `js/txdecode.js` | 100% offline client-side raw Bitcoin transaction & BIP174 PSBT decoder (Bech32/Bech32m/Base58Check) |
| `js/qr.js` | Zero-dependency ISO/IEC 18004 SVG QR code generator for Bitcoin addresses, Lightning URIs, derived xpub addresses and share links |
| `js/push.js`, `js/push-config.js` | Background alerts through your own Worker |
| `scripts/fetch-datasets.mjs`, `data/` | 6-hour dataset updater and compact JSON snapshots for Macro, On-Chain, HODL Waves, Derivatives, Protocol/Nodes, Treasuries and Spot ETFs |
| `fonts/` | IBM Plex Sans and IBM Plex Mono, self-hosted |
| `sw.js`, `manifest.webmanifest` | Make Bitline installable and usable offline |
| `tests/` | `npm test` runs the Worker tests, xpub tests, 144-chart integrity test (`tests/charts.js`), layout test (every page at phone, tablet and desktop widths) and browser smoke test with mocked data. `npm run shots` also saves screenshots to `./shots`. `npm run check:api` checks that the live data sources still answer as expected. |
| `worker/` | The optional background-alert & edge-cached public data proxy Worker for Cloudflare, with its own README. |

Pages can be linked to directly, for example `#/charts`, `#/block/900000`, `#/tx/<id>`, `#/address/<address>`, `#/chart/hash/1year` and `#/embed/price`.

## Inspired by

[mempool.space](https://mempool.space) (the block strip and fee colors), [Bitbo](https://bitbo.io), [Timechain Stats](https://timechainstats.com) and [Timechain Calendar](https://timechaincalendar.com). Bitline isn't affiliated with any of them.

## Security

Please report security problems privately. See [SECURITY.md](SECURITY.md).

## License

Bitline is released under the [MIT License](LICENSE). The bundled charting library keeps its own Apache 2.0 license in `js/vendor/`.

The vendored library is TradingView Lightweight Charts v4.1.7 (`js/vendor/lightweight-charts.standalone.production.js`, Apache 2.0). Its SHA-256 is `510956dbd442ec210aed3c2b1cee18eb042cb3728b80c30005654631ac72e7ac`, so a change to the file is easy to spot with `sha256sum`. The fonts are IBM Plex Sans and IBM Plex Mono (SIL Open Font License 1.1, `fonts/IBM-PLEX-LICENSE.txt`), subsetted and self-hosted as WOFF2. Everything else is this repository's own code. The only dev dependency is Playwright (for the tests), pinned by `package-lock.json`, and Dependabot proposes updates to it and to the GitHub Actions weekly.

## Disclaimer

Bitline is for information only. It is not financial advice.
