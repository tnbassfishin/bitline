/* Checks that the live data sources still answer in the shape Bitline expects. Run weekly by CI, or by hand: npm run check:api */
const checks = [
  ["mempool.space blocks", "https://mempool.space/api/v1/blocks", j => Array.isArray(j) && j[0].height && j[0].extras && "medianFee" in j[0].extras],
  ["mempool.space recommended fees", "https://mempool.space/api/v1/fees/recommended", j => j.fastestFee >= 0 && "economyFee" in j],
  ["mempool.space mempool-blocks", "https://mempool.space/api/v1/fees/mempool-blocks", j => Array.isArray(j) && "blockVSize" in j[0] && "feeRange" in j[0]],
  ["mempool.space mempool", "https://mempool.space/api/mempool", j => j.count >= 0 && Array.isArray(j.fee_histogram)],
  ["mempool.space difficulty adjustment", "https://mempool.space/api/v1/difficulty-adjustment", j => "progressPercent" in j && "estimatedRetargetDate" in j],
  ["mempool.space hashrate", "https://mempool.space/api/v1/mining/hashrate/1m", j => j.hashrates[0].avgHashrate > 0 && j.difficulty[0].difficulty > 0],
  ["mempool.space pools", "https://mempool.space/api/v1/mining/pools/1w", j => j.pools[0].blockCount > 0 && j.pools[0].name],
  ["mempool.space difficulty history", "https://mempool.space/api/v1/mining/difficulty-adjustments", j => Array.isArray(j[0]) && j[0].length >= 4],
  ["mempool.space rewards", "https://mempool.space/api/v1/mining/blocks/rewards/1m", j => j[0].avgRewards > 0 && j[0].USD > 0 && j[0].avgHeight > 0],
  ["mempool.space block fees", "https://mempool.space/api/v1/mining/blocks/fees/1m", j => j[0].avgFees >= 0 && j[0].USD > 0],
  ["mempool.space sizes", "https://mempool.space/api/v1/mining/blocks/sizes-weights/1m", j => j.sizes[0].avgSize > 0],
  ["mempool.space lightning history", "https://mempool.space/api/v1/lightning/statistics/1y", j => j[0].total_capacity > 0 && j[0].channel_count > 0 && "tor_nodes" in j[0]],
  ["mempool.space lightning latest", "https://mempool.space/api/v1/lightning/statistics/latest", j => j.latest.node_count > 0],
  ["mempool.space mempool recent", "https://mempool.space/api/mempool/recent", j => Array.isArray(j) && j.length > 0 && j[0].txid && j[0].vsize > 0],
  ["mempool.space lightning nodes", "https://mempool.space/api/v1/lightning/nodes/rankings/connectivity", j => j[0].alias !== undefined && j[0].channels > 0],
  ["mempool.space lightning liquidity", "https://mempool.space/api/v1/lightning/nodes/rankings/liquidity", j => j[0].alias !== undefined && j[0].capacity > 0],
  ["mempool.space lightning search", "https://mempool.space/api/v1/lightning/search?searchText=ACINQ", j => j && Array.isArray(j.nodes) && j.nodes.length > 0],
  ["mempool.space address", "https://mempool.space/api/address/bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq", j => j.chain_stats && j.mempool_stats],
  ["Kraken OHLC", "https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=60", j => Array.isArray(j.result.XXBTZUSD) && j.result.XXBTZUSD[0].length >= 7],
  ["Kraken ticker (currencies)", "https://api.kraken.com/0/public/Ticker?pair=XBTUSD,XBTEUR,XBTGBP,XBTJPY,XBTCAD,XBTAUD,XBTCHF", j => Object.keys(j.result).length === 7 && Object.values(j.result).every(r => +r.c[0] > 0)],
  ["Coinbase Exchange ticker", "https://api.exchange.coinbase.com/products/BTC-USD/ticker", j => +j.price > 0 && +j.volume >= 0],
  ["OKX spot ticker", "https://www.okx.com/api/v5/market/ticker?instId=BTC-USDT", j => j.code === "0" && Array.isArray(j.data) && +j.data[0].last > 0],
  ["Deribit BTC perpetual ticker", "https://www.deribit.com/api/v2/public/ticker?instrument_name=BTC-PERPETUAL", j => j.result && +j.result.last_price > 0],
  ["CoinGecko bitcoin", "https://api.coingecko.com/api/v3/coins/bitcoin?localization=false&tickers=false&community_data=false&developer_data=false&sparkline=false", j => j.market_data.current_price.usd > 0 && j.market_data.ath_date.usd],
  ["CoinGecko global", "https://api.coingecko.com/api/v3/global", j => j.data.market_cap_percentage.btc > 0],
  ["CoinMetrics community", "https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=PriceUSD,CapMVRVCur,SplyCur,IssTotUSD&frequency=1d&page_size=3&start_time=2024-01-01", j => Array.isArray(j.data) && j.data[0] && +j.data[0].CapMVRVCur > 0 && +j.data[0].PriceUSD > 0 && +j.data[0].SplyCur > 0 && +j.data[0].IssTotUSD > 0],
  ["Fear and greed", "https://api.alternative.me/fng/", j => +j.data[0].value >= 0],
  ["blockchain.info stats", "https://api.blockchain.info/stats?cors=true", j => j.market_price_usd > 0],
  ["Deribit BTC futures", "https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=BTC&kind=future", j => Array.isArray(j.result) && j.result.some(x => x.instrument_name === "BTC-PERPETUAL")],
  ["OKX funding history", "https://www.okx.com/api/v5/public/funding-rate-history?instId=BTC-USDT-SWAP&limit=3", j => j.code === "0" && Array.isArray(j.data) && j.data.length > 0],
  ["OKX futures OI", "https://www.okx.com/api/v5/rubik/stat/contracts/open-interest-volume?ccy=BTC&period=1D", j => j.code === "0" && Array.isArray(j.data) && j.data.length > 0],
  ["CoinGecko public treasuries", "https://api.coingecko.com/api/v3/companies/public_treasury/bitcoin", j => j.total_holdings > 0 && Array.isArray(j.companies) && j.companies.length > 0],
  ["Bitnodes snapshot", "https://bitnodes.io/api/v1/snapshots/latest/", j => j.total_nodes > 1000 && j.nodes && typeof j.nodes === "object"],
  ...["market-price", "market-cap", "trade-volume", "hash-rate", "difficulty", "miners-revenue", "transaction-fees-usd", "cost-per-transaction", "n-transactions", "estimated-transaction-volume-usd", "avg-block-size", "mempool-size", "n-unique-addresses", "utxo-count", "total-bitcoins"]
    .map(n => ["blockchain.info chart " + n, `https://api.blockchain.info/charts/${n}?timespan=30days&format=json&cors=true`, j => Array.isArray(j.values) && j.values.length > 5 && j.values[0].x > 0 && typeof j.values[0].y === "number"])
];

(async () => {
  let bad = 0;
  for (const [name, url, ok] of checks) {
    try {
      const r = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(25000) });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const good = ok(await r.json());
      if (!good) throw new Error("unexpected shape");
      console.log("ok   " + name);
    } catch (e) { bad++; console.log("FAIL " + name + " (" + e.message + ")"); }
    await new Promise(r => setTimeout(r, 400));
  }
  console.log(bad ? `\n${bad} of ${checks.length} sources failed` : "\nAll sources answered as expected");
  process.exit(bad ? 1 : 0);
})();
