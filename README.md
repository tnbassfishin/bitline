<p align="center">
  <img src="logo.svg" alt="Bitline" width="128" height="128">
</p>

<h1 align="center">Bitline</h1>

<p align="center">
  Bitcoin, live. The price, every block and the mempool,<br>
  in one clean, Apple-style page.
</p>

<p align="center">
  <a href="https://tnbassfishin.github.io/bitline/"><b>Open Bitline</b></a>
</p>

---

## What's inside

**Overview.** Your Bitcoin dashboard: the price with a chart back to 2010, the latest block, a halving countdown, and widgets for market cap, all-time high, sats per dollar, price in gold, dominance, fear and greed, hashrate, difficulty, fees, mempool, miner revenue, hashprice, supply, inflation, valuation models (200-day and 200-week averages, Mayer multiple, power-law trend) and Lightning. Plus a BTC, sats and dollar converter, and a heatmap of every month's return.

**Timechain.** A clock dial with rings for supply issued, the halving era and the difficulty period, and today's blocks around a 24-hour clock. Drag the slider (or scroll on the dial) to travel back through every block since Genesis and see its date, the price that day and the supply at the time. There's also Bitcoin history and what's coming up, a block and date finder, every halving past and future, and supply milestones.

**Market.** Live candlesticks, volume, order book and trades from Kraken. RSI, MACD, moving averages and Bollinger Bands are one click away, across six timeframes from 1 minute to 1 day.

**Blocks.** Every block of the last 24 hours on one timeline, colored by fee level, plus a list of recent blocks with miner, size and fees. Search any block by height or hash, or any transaction by ID, and step through the timechain block by block.

**Mempool.** The blocks waiting to be mined next to the newest mined ones, what a transaction costs right now in sat/vB and in dollars, the mempool's size, the next difficulty adjustment, network hashrate, Bitcoin issued so far and the countdown to the next halving.

**Block Clock.** The latest block number in giant type, full screen, with the time, price and network stats.

**Price alerts.** Pick a price and get a notification when Bitcoin crosses it, while the page is open.

It follows your device's light or dark mode, works on phones with a bottom tab bar, and has keyboard shortcuts: ⌘1 Overview, ⌘2 Timechain, ⌘3 Market, ⌘4 Blocks, ⌘5 Mempool, ⌘6 Block Clock, ⌘F Search (Ctrl on Windows).

## Run it

Visit **https://tnbassfishin.github.io/bitline/**

Or download the repository and open `index.html` through any local web server, for example:

```sh
python3 -m http.server
```

There's no build step, no account and no API key.

## How it's put together

- `index.html`: the page.
- `css/bitline.css`: the look, with light and dark themes.
- `js/core.js`: shared helpers. `overview.js`: the dashboard. `timechain.js`: the dial, history and finder. `stats.js`: price history, models and market data. `market.js`: chart, order book, trades and alerts. `chain.js`: live network data. `blocks.js`: the block explorer. `mempool.js`: mempool and fees. `app.js`: navigation, sheets, shortcuts and the Block Clock.
- `js/vendor/`: [Lightweight Charts](https://github.com/tradingview/lightweight-charts), bundled so the page doesn't depend on a CDN.

## Data

Prices and trades come from the public Kraken API. Blocks, fees, mempool, difficulty and hashrate come from [mempool.space](https://mempool.space), with blockstream.info as a fallback. Long price history and 24-hour network totals come from blockchain.info, market cap, all-time high, gold price and dominance from CoinGecko, and fear and greed from alternative.me. Bitline has no accounts and stores nothing about you; your settings and alerts stay in your browser.

## Disclaimer

Bitline is for information only. It is not financial advice.
