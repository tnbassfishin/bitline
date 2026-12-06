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

**Market.** Live candlesticks, volume, order book and trades from Kraken. RSI, MACD, moving averages and Bollinger Bands are one click away, across six timeframes from 1 minute to 1 day.

**Blocks.** Every block of the last 24 hours on one timeline, colored by fee level, plus a list of recent blocks with miner, size and fees. Search any block by height or hash, or any transaction by ID, and step through the timechain block by block.

**Mempool.** The blocks waiting to be mined next to the newest mined ones, what a transaction costs right now in sat/vB and in dollars, the mempool's size, the next difficulty adjustment, network hashrate, Bitcoin issued so far and the countdown to the next halving.

**Block Clock.** The latest block number in giant type, full screen, with the time, price and network stats.

**Price alerts.** Pick a price and get a notification when Bitcoin crosses it, while the page is open.

It follows your device's light or dark mode, works on phones with a bottom tab bar, and has keyboard shortcuts: ⌘1 Market, ⌘2 Blocks, ⌘3 Mempool, ⌘4 Block Clock, ⌘F Search (Ctrl on Windows).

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
- `js/core.js`: shared helpers. `market.js`: chart, order book, trades and alerts. `chain.js`: live network data. `blocks.js`: the block explorer. `mempool.js`: mempool and fees. `app.js`: navigation, sheets, shortcuts and the Block Clock.
- `js/vendor/`: [Lightweight Charts](https://github.com/tradingview/lightweight-charts), bundled so the page doesn't depend on a CDN.

## Data

Prices and trades come from the public Kraken API. Blocks, fees, mempool, difficulty and hashrate come from [mempool.space](https://mempool.space), with blockstream.info as a fallback. Fear and greed comes from alternative.me. Bitline has no accounts and stores nothing about you; your settings and alerts stay in your browser.

## Disclaimer

Bitline is for information only. It is not financial advice.
