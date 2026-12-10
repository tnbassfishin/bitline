/* Fake answers for every outside data source, so tests and screenshots need no network. */
const now = Math.floor(Date.now() / 1000);
const daily = n => Array.from({ length: n }, (_, i) => ({ x: now - (n - i) * 86400, y: 30000 + i * 20 + Math.sin(i / 9) * 900 }));
const block = h => ({ id: h.toString(16).padStart(64, "0"), height: h, timestamp: now - (979100 - h) * 600, tx_count: 2500, size: 1.6e6, weight: 3.9e6, difficulty: 1.4e14, extras: { medianFee: 3, feeRange: [1, 2, 3, 5, 9, 20, 80], totalFees: 2e7, reward: 3.145e8, pool: { name: "Foundry USA" } } });
const mocks = [
  [/^https:\/\/mempool\.space\/api\/v1\/statistics\//, () => Array.from({ length: 200 }, (_, i) => ({ added: now - (200 - i) * 60, count: 70000 + i * 10, vbytes_per_second: 3000 + (i % 20) * 50, mempool_byte_weight: 1.2e8 + i * 1e5, total_fee: 4e6, min_fee: 0.1, vsizes: Array.from({ length: 39 }, (_, k) => (k < 3 ? 1.2e7 : k < 12 ? 6e5 : 2e4) + i * 100) }))],
  [/^https:\/\/community-api\.coinmetrics\.io\//, u => {
    if (/assets=usdt/.test(u)) {
      return { data: Array.from({ length: 500 }, (_, i) => ({ asset: "usdt", time: new Date((now - (500 - i) * 86400) * 1000).toISOString(), SplyCur: String(1e11 + i * 1e8), CapMrktCurUSD: String(1e11 + i * 1e8) })) };
    }
    return {
      data: Array.from({ length: 1800 }, (_, i) => {
        const price = 10000 + i * 45 + Math.sin(i / 25) * 4000;
        const supply = 18500000 + i * 600;
        return {
          asset: "btc",
          time: new Date((now - (1800 - i) * 86400) * 1000).toISOString(),
          CapMVRVCur: String(1.2 + (Math.sin(i / 80) + 1) * 0.9),
          CapMrktCurUSD: String(price * supply),
          PriceUSD: String(price),
          SplyCur: String(supply),
          IssTotNtv: "450",
          IssTotUSD: String(450 * price),
          FeeTotNtv: String(15 + (i % 20)),
          HashRate: String(4e8 + i * 3e5)
        };
      })
    };
  }],
  [/^https:\/\/api\.kraken\.com\/0\/public\/OHLC/, () => ({ error: [], result: { XXBTZUSD: Array.from({ length: 300 }, (_, i) => [now - (300 - i) * 3600, "60000", "60100", "59900", String(60000 + i * 3), "60000", "5", 10]), last: 1 } })],
  [/^https:\/\/api\.kraken\.com\/0\/public\/Ticker/, () => ({ error: [], result: { XXBTZUSD: { c: ["60000", "1"], v: ["850", "2450"] }, XXBTZEUR: { c: ["55000", "1"], v: ["320", "910"] } } })],
  [/^https:\/\/api\.exchange\.coinbase\.com\/products\/BTC-USD\/candles/, () => Array.from({ length: 120 }, (_, i) => [now - (120 - i) * 3600, 59950, 60150, 60020, 60050 + i * 2, 12.5]).reverse()],
  [/^https:\/\/api\.exchange\.coinbase\.com\/products\/BTC-USD\/ticker/, () => ({ price: "60045.00", volume: "9420.5", bid: "60044.00", ask: "60046.00" })],
  [/^https:\/\/api\.exchange\.coinbase\.com\/products\/BTC-USD\/book/, () => ({ bids: [["60044.00", "1.25", 2], ["60040.00", "2.50", 3]], asks: [["60046.00", "1.10", 1], ["60050.00", "3.00", 4]] })],
  [/^https:\/\/api\.exchange\.coinbase\.com\/products\/BTC-USD\/trades/, () => [{ time: new Date(now * 1000).toISOString(), trade_id: 1, price: "60045.00", size: "0.25", side: "buy" }]],
  [/^https:\/\/www\.okx\.com\/api\/v5\/market\/candles/, () => ({ code: "0", data: Array.from({ length: 120 }, (_, i) => [String((now - (120 - i) * 3600) * 1000), "60010", "60120", "59940", String(60030 + i * 2), "18.4"]).reverse() })],
  [/^https:\/\/www\.okx\.com\/api\/v5\/market\/ticker/, () => ({ code: "0", data: [{ instId: "BTC-USDT", last: "60018.5", open24h: "59200", high24h: "60800", low24h: "58900", vol24h: "14820" }] })],
  [/^https:\/\/www\.okx\.com\/api\/v5\/market\/books/, () => ({ code: "0", data: [{ bids: [["60018.0", "1.8", "0", "3"], ["60015.0", "2.2", "0", "2"]], asks: [["60019.0", "1.4", "0", "2"], ["60022.0", "2.9", "0", "4"]] }] })],
  [/^https:\/\/www\.okx\.com\/api\/v5\/market\/trades/, () => ({ code: "0", data: [{ px: "60018.5", sz: "0.42", side: "buy", ts: String(now * 1000) }] })],
  [/^https:\/\/www\.deribit\.com\/api\/v2\/public\/ticker/, () => ({ result: { last_price: 60032.5, funding_8h: 0.0001 } })],
  [/^https:\/\/api\.blockchain\.info\/charts\//, () => ({ values: daily(200) })],
  [/^https:\/\/mempool\.space\/api\/v1\/mining\/blocks\/rewards/, () => daily(120).map((p, i) => ({ avgHeight: 900000 + i * 144, timestamp: p.x, avgRewards: 3.2e8, USD: p.y }))],
  [/^https:\/\/mempool\.space\/api\/v1\/mining\/blocks\/fees/, () => daily(120).map((p, i) => ({ avgHeight: 900000 + i * 144, timestamp: p.x, avgFees: 2e6, USD: p.y }))],
  [/^https:\/\/mempool\.space\/api\/v1\/mining\/blocks\/sizes-weights/, () => ({ sizes: daily(120).map((p, i) => ({ avgHeight: 900000 + i * 144, timestamp: p.x, avgSize: 1.5e6 })), weights: [] })],
  [/^https:\/\/api\.blockchain\.info\/stats/, () => ({})],
  [/^https:\/\/mempool\.space\/api\/v1\/blocks/, () => Array.from({ length: 15 }, (_, i) => block(979100 - i))],
  [/^https:\/\/mempool\.space\/api\/v1\/lightning\/statistics/, () => Array.from({ length: 50 }, (_, i) => ({ added: now - (50 - i) * 86400, total_capacity: 4e11, channel_count: 5e4, tor_nodes: 7e3, clearnet_nodes: 4e3, unannounced_nodes: 2e3, clearnet_tor_nodes: 1e3 }))],
  [/^https:\/\/mempool\.space\/api\/v1\/mining\/pools/, () => ({ blockCount: 1000, pools: [{ name: "Foundry USA", blockCount: 300 }, { name: "AntPool", blockCount: 200 }] })],
  [/^https:\/\/mempool\.space\/api\/v1\/mining\/difficulty-adjustments/, () => Array.from({ length: 30 }, (_, i) => [now - i * 1e6, 979000 - i * 2016, 1.4e14, 1 + Math.sin(i) / 20])],
  [/^https:\/\/mempool\.space\/api\/v1\/mining\/hashrate/, () => ({ hashrates: [{ timestamp: now - 86400, avgHashrate: 9e20 }, { timestamp: now, avgHashrate: 9.5e20 }], difficulty: [{ time: now - 86400, difficulty: 1.4e14 }, { time: now, difficulty: 1.45e14 }], currentHashrate: 9.5e20, currentDifficulty: 1.4e14 })],
  [/^https:\/\/mempool\.space\/api\/v1\/lightning\/nodes\/rankings\/liquidity/, () => [{ alias: "Bitfinex", publicKey: "03" + "77".repeat(32), channels: 620, capacity: 4.2e10 }, { alias: "ACINQ", publicKey: "03" + "86".repeat(32), channels: 1700, capacity: 3e10 }]],
  [/^https:\/\/mempool\.space\/api\/v1\/lightning\/nodes\/rankings/, () => [{ alias: "ACINQ", publicKey: "03" + "86".repeat(32), channels: 1700, capacity: 3e10 }]],
  [/^https:\/\/mempool\.space\/api\/v1\/lightning\/search/, () => ({ nodes: [{ alias: "ACINQ", public_key: "03" + "86".repeat(32), channels: 1700, capacity: 3e10 }], channels: [] })],
  [/^https:\/\/mempool\.space\/api\/v1\/lightning\/channels/, () => [{ short_id: "820100x42x0", capacity: 1.5e9, node: { alias: "Kraken", public_key: "02" + "99".repeat(32) } }, { short_id: "810000x12x1", capacity: 8e8, node: { alias: "River", public_key: "03" + "aa".repeat(32) } }]],
  [/^https:\/\/mempool\.space\/api\/v1\/lightning\/nodes\/[0-9a-f]{66}/i, () => ({ alias: "ACINQ", public_key: "03" + "86".repeat(32), active_channel_count: 1700, capacity: 3e10, city: { en: "Paris" }, country: { en: "France" }, sockets: "1.2.3.4:9735,abc.onion:9735", first_seen: now - 86400 * 1000, updated_at: now - 300, as_organization: "OVH" })],
  [/^https:\/\/mempool\.space\/api\/v1\/cpfp\//, () => ({ effectiveFeePerVsize: 14.5, ancestors: [{ txid: "cd".repeat(32), weight: 560, fee: 800 }], descendants: [] })],
  [/^https:\/\/mempool\.space\/api\/block\/[0-9a-f]{64}\/txs/i, () => [
    { txid: "11".repeat(32), version: 2, weight: 800, size: 220, fee: 0, vin: [{ is_coinbase: true, scriptsig: "034c780e2f466f756e6472792055534120506f6f6c2f" }], vout: [{ value: 3.145e8, scriptpubkey_type: "v0_p2wpkh", scriptpubkey_address: "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu" }] },
    { txid: "22".repeat(32), version: 2, weight: 560, size: 220, fee: 1200, status: { confirmed: true, block_height: 979100, block_time: now - 600 }, vin: [{ sequence: 4294967293, witness: ["3044"], prevout: { value: 2e6, scriptpubkey_type: "v1_p2tr", scriptpubkey_address: "bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr" } }], vout: [{ value: 1.9988e6, scriptpubkey_type: "v0_p2wpkh", scriptpubkey_address: "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq" }] }
  ]],
  [/^https:\/\/mempool\.space\/api\/v1\/block\/[0-9a-f]{64}/i, () => block(979100)],
  [/^https:\/\/mempool\.space\/api\/tx\/3{64}$/i, () => ({ txid: "33".repeat(32), version: 2, locktime: 0, weight: 880, size: 220, fee: 440, status: { confirmed: false }, vin: [{ sequence: 4294967293, witness: ["3044"], prevout: { value: 2e6, scriptpubkey_type: "v0_p2wpkh", scriptpubkey_address: "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu" } }], vout: [{ value: 1.99956e6, scriptpubkey_type: "v0_p2wpkh", scriptpubkey_address: "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq" }] })],
  [/^https:\/\/mempool\.space\/api\/tx\/[0-9a-f]{64}$/i, u => ({ txid: u.slice(-64), version: 2, locktime: 979100, weight: 560, size: 220, fee: 1200, status: { confirmed: true, block_height: 979100, block_time: now - 600 }, vin: [{ sequence: 4294967293, witness: ["3044"], prevout: { value: 2e6, scriptpubkey_type: "v1_p2tr", scriptpubkey_address: "bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr" } }], vout: [{ value: 1.9988e6, scriptpubkey_type: "v0_p2wpkh", scriptpubkey_address: "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq" }, { value: 0, scriptpubkey_type: "op_return", scriptpubkey_asm: "OP_RETURN OP_PUSHBYTES_7 4269746c696e65" }] })],
  [/^https:\/\/mempool\.space\/api\/blocks\/tip\/height/, () => 979100],
  [/^https:\/\/mempool\.space\/api\/mempool\/recent/, () => [
    { txid: "aa".repeat(32), fee: 4500, vsize: 150, value: 2.5e8 },
    { txid: "bb".repeat(32), fee: 650, vsize: 140, value: 1.2e7 },
    { txid: "cc".repeat(32), fee: 12000, vsize: 220, value: 4.5e7 }
  ]],
  [/^https:\/\/mempool\.space\/api\/mempool/, () => ({ count: 50000, vsize: 3e7, total_fee: 5e6, fee_histogram: [[1, 5e5], [5, 3e5], [20, 1e5]] })],
  [/^https:\/\/mempool\.space\/api\/v1\/fees\/mempool-blocks/, () => [{ blockSize: 1.4e6, blockVSize: 1e6, nTx: 2800, totalFees: 3e7, medianFee: 4, feeRange: [1, 2, 4, 9, 30] }]],
  [/^https:\/\/mempool\.space\/api\/v1\/fees\/recommended/, () => ({ fastestFee: 5, halfHourFee: 4, hourFee: 3, economyFee: 1, minimumFee: 1 })],
  [/^https:\/\/mempool\.space\/api\/v1\/difficulty-adjustment/, () => ({ progressPercent: 40, difficultyChange: 1.5, estimatedRetargetDate: Date.now() + 8e8, remainingBlocks: 1200, timeAvg: 600000, previousRetarget: 2 })],
  [/^https:\/\/mempool\.space\/api\/address\/bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu\/txs/, () => [{ txid: "ab".repeat(32), status: { confirmed: true, block_time: now - 86400 }, vin: [], vout: [{ scriptpubkey_address: "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu", value: 1e6 }] }]],
  [/^https:\/\/mempool\.space\/api\/address\/[^/]+\/txs/, () => []],
  [/^https:\/\/mempool\.space\/api\/address\/(?!bc1qar0srrr7)bc1q[0-9a-z]*$/, u => {
    const addr = u.split("/").pop();
    const funded = addr === "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu" || addr === "bc1qnjg0jd8228aq7egyzacy8cys3knf9xvrerkf9g";
    return { chain_stats: { funded_txo_sum: funded ? 1e6 : 0, spent_txo_sum: 0, funded_txo_count: 1, spent_txo_count: 0, tx_count: funded ? 1 : 0 }, mempool_stats: { funded_txo_sum: 0, spent_txo_sum: 0, funded_txo_count: 0, spent_txo_count: 0, tx_count: 0 } };
  }, 1],
  [/^https:\/\/mempool\.space\/api\/address\//, () => ({ chain_stats: { funded_txo_sum: 5e5, spent_txo_sum: 1e5, funded_txo_count: 2, spent_txo_count: 1, tx_count: 3 }, mempool_stats: { funded_txo_sum: 0, spent_txo_sum: 0, funded_txo_count: 0, spent_txo_count: 0, tx_count: 0 } })],
  [/^https:\/\/api\.coingecko\.com\/api\/v3\/global/, () => ({ data: { market_cap_percentage: { btc: 55 } } })],
  [/^https:\/\/api\.coingecko\.com\/api\/v3\/coins/, () => ({ market_data: { current_price: { usd: 60000 }, market_cap: { usd: 1.2e12 }, total_volume: { usd: 3e10 }, ath: { usd: 73000 }, ath_date: { usd: "2024-03-14T00:00:00Z" }, high_24h: { usd: 61000 }, low_24h: { usd: 59000 } } })],
  [/^https:\/\/api\.alternative\.me\//, () => ({ data: Array.from({ length: 150 }, (_, i) => ({ value: String(35 + (i % 50)), value_classification: "Greed", timestamp: String(now - i * 86400) })) })]
];
module.exports = { mocks, now };
