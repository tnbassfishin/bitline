// Bitline background alerts: a Cloudflare Worker that checks your alert rules every minute and sends a web push.
// The push carries no text (so no encryption is needed); the service worker then asks POST /pending what to show.
// Storage: "sub:<id>" holds a device's canonical push address, hashed bearer token, version, and rules. Fired alerts from a tick are batched
// under "pend:<id>:<time>-<random>", so reading messages never rewrites the rules the cron is updating and KV writes stay bounded.
import { evaluate, neededState, cleanRules, cheapness, normalizePushEndpoint, ruleKey } from "./rules.mjs";
import { importPrivate, vapidHeader } from "./vapid.mjs";

const enc = new TextEncoder();
const json = (o, status = 200, extra = {}) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store", "x-content-type-options": "nosniff", ...extra } });
const hex = (buf) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
const randomHex = (bytes) => hex(crypto.getRandomValues(new Uint8Array(bytes)));
const sha256Hex = async (str) => hex(await crypto.subtle.digest("SHA-256", enc.encode(str)));

// Constant-time comparison for equal-length hex digests.
function safeEqualHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function bearerToken(req) {
  const m = /^Bearer\s+([0-9a-f]{64})$/i.exec(req.headers.get("authorization") || "");
  return m ? m[1].toLowerCase() : null;
}

// Dedicated HMAC key: prefers env.ID_HMAC_SECRET (at least 32 chars); otherwise derives a domain-separated HMAC key from the ECDSA private scalar `d` via HKDF.
// Fails closed if no secret is configured.
async function deriveHmacKey(env) {
  if (typeof env.ID_HMAC_SECRET === "string" && env.ID_HMAC_SECRET.trim().length > 0) {
    if (env.ID_HMAC_SECRET.trim().length < 32) throw new Error("Worker secrets are not configured");
    return crypto.subtle.importKey("raw", enc.encode("bitline-sub-id-v2:" + env.ID_HMAC_SECRET.trim()), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  }
  let jwk;
  try { jwk = JSON.parse(env.VAPID_PRIVATE_JWK || ""); } catch { throw new Error("Worker secrets are not configured"); }
  if (!jwk || typeof jwk.d !== "string" || jwk.d.length < 32) throw new Error("Worker secrets are not configured");
  const base = await crypto.subtle.importKey("raw", enc.encode(jwk.d), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: enc.encode("bitline-sub-id-salt-v1"), info: enc.encode("bitline-sub-id-hmac-v1") },
    base,
    { name: "HMAC", hash: "SHA-256", length: 256 },
    false,
    ["sign"]
  );
}

async function importVapidKey(env) {
  let jwk;
  try { jwk = JSON.parse(env.VAPID_PRIVATE_JWK || ""); } catch { throw new Error("Worker VAPID key is not configured"); }
  if (!jwk || typeof jwk.d !== "string") throw new Error("Worker VAPID key is not configured");
  if (typeof env.VAPID_PUBLIC_KEY !== "string" || env.VAPID_PUBLIC_KEY.trim().length < 64) {
    throw new Error("Worker VAPID public key is not configured");
  }
  return importPrivate(jwk);
}

// The id is an HMAC keyed with the Worker's dedicated secret, so knowing a push address is not enough to derive an id.
const subId = async (endpoint, env) => {
  const k = await deriveHmacKey(env);
  return hex(await crypto.subtle.sign("HMAC", k, enc.encode(endpoint))).slice(0, 32);
};
const extraHosts = (env) => String(env.PUSH_HOSTS || "").split(",").map(x => x.trim().toLowerCase()).filter(Boolean);

// KV list() returns at most 1000 keys per call, and asking for more is an error.
const KV_LIST_MAX = 1000;
const PEND_TTL = 86400; // a message nobody fetched within a day is stale
const MAX_PEND_KEYS = 20; // cap unread pending batch keys per subscriber to bound KV writes and cleanup
const SUB_TTL = 60 * 86400;
const MIN_KV_TTL = 60; // Cloudflare KV minimum expirationTtl
const MAX_CONCURRENT_FETCHES = 6; // stay within Cloudflare Workers' 6-socket outbound concurrency cap
const MAX_PUSH_FAILS = 5; // evict zombie subscriptions after 5 consecutive non-2xx push failures
const MAX_PROXY_BYTES = 2 * 1024 * 1024; // cap proxied upstream feed responses at 2 MiB
const DEFAULT_MAX_SUBREQUESTS = 900; // below Cloudflare Paid's 1000-subrequest cap (set 45 on Free tier)
const nowSec = () => Math.floor(Date.now() / 1000);

function remainingTtl(rec) {
  if (!rec || typeof rec.expiresAt !== "number" || !Number.isFinite(rec.expiresAt)) return SUB_TTL;
  return Math.floor(rec.expiresAt - nowSec());
}

async function enforceRateLimit(req, env, prefix, binding, h) {
  if (!binding) {
    if (env.REQUIRE_RL === "1") return json({ error: "service misconfigured" }, 500, h);
    return null;
  }
  const ip = req.headers.get("cf-connecting-ip") || ("anon:" + (req.headers.get("user-agent") || "").slice(0, 32));
  const ok = (await binding.limit({ key: prefix + ":" + ip })).success;
  return ok ? null : json({ error: "slow down" }, 429, h);
}

async function readTextBounded(msg, maxBytes) {
  const cl = Number(msg.headers.get("content-length"));
  if (Number.isFinite(cl) && cl > maxBytes) { const e = new Error("too large"); e.status = 413; throw e; }
  if (!msg.body) {
    const t = await msg.text();
    if (enc.encode(t).byteLength > maxBytes) { const e = new Error("too large"); e.status = 413; throw e; }
    return t;
  }
  const reader = msg.body.getReader(), chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        const e = new Error("too large"); e.status = 413; throw e;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const buf = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { buf.set(c, off); off += c.byteLength; }
  return new TextDecoder().decode(buf);
}

async function readJson(req, maxBytes) {
  return JSON.parse(await readTextBounded(req, maxBytes));
}

// Sends one empty, VAPID-signed push. Never follows redirects and enforces a timeout so one slow endpoint can't stall cron.
async function sendPush(endpoint, env, key) {
  const res = await fetch(endpoint, {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(8000),
    headers: { TTL: "3600", Urgency: "high", Authorization: await vapidHeader(endpoint, env.VAPID_SUBJECT || "mailto:admin@example.com", key, env.VAPID_PUBLIC_KEY.trim()) }
  }).catch(() => null);
  return res ? res.status : 0;
}
async function addPending(env, id, items) {
  const batch = (items || []).slice(-10);
  if (!batch.length) return;
  const existing = await env.SUBS.list({ prefix: "pend:" + id + ":", limit: MAX_PEND_KEYS });
  if (existing.keys.length >= MAX_PEND_KEYS) return;
  await env.SUBS.put("pend:" + id + ":" + Date.now().toString(36) + "-" + randomHex(4), JSON.stringify(batch), { expirationTtl: PEND_TTL });
}
async function takePending(env, id) {
  const page = await env.SUBS.list({ prefix: "pend:" + id + ":", limit: MAX_PEND_KEYS });
  // Only read and delete up to 10 items per call so unread alerts are never silently discarded.
  // Supports both batched arrays and legacy single-object entries.
  const keys = page.keys.map(k => k.name).sort(), items = [];
  for (const k of keys) {
    if (items.length >= 10) break;
    const v = await env.SUBS.get(k, "json");
    if (!v) { await env.SUBS.delete(k); continue; }
    const arr = Array.isArray(v) ? v : [v];
    const space = 10 - items.length;
    if (arr.length <= space) {
      items.push(...arr);
      await env.SUBS.delete(k);
    } else {
      items.push(...arr.slice(0, space));
      await env.SUBS.put(k, JSON.stringify(arr.slice(space)), { expirationTtl: PEND_TTL });
      break;
    }
  }
  return items;
}
async function clearPending(env, id) {
  let cursor;
  do {
    const page = await env.SUBS.list({ prefix: "pend:" + id + ":", cursor, limit: 200 });
    cursor = page.list_complete ? undefined : page.cursor;
    for (const k of page.keys) await env.SUBS.delete(k.name);
  } while (cursor);
}

function cors(env) {
  const h = { "access-control-allow-headers": "content-type, authorization", "access-control-allow-methods": "GET,POST,OPTIONS" };
  if (env.ALLOWED_ORIGIN && env.ALLOWED_ORIGIN !== "*") h["access-control-allow-origin"] = env.ALLOWED_ORIGIN;
  return h;
}

// Strict allowlist for optional edge-cached public JSON feeds (eliminates browser rate limits with zero SSRF risk).
const PROXY_FEEDS = {
  "coingecko-btc": {
    url: "https://api.coingecko.com/api/v3/coins/bitcoin?localization=false&tickers=false&community_data=false&developer_data=false&sparkline=false",
    ttl: 120
  },
  "coingecko-global": {
    url: "https://api.coingecko.com/api/v3/global",
    ttl: 120
  },
  "fng": {
    url: "https://api.alternative.me/fng/?limit=0",
    ttl: 300
  },
  "kraken-ticker": {
    url: "https://api.kraken.com/0/public/Ticker?pair=XBTUSD,XBTEUR,XBTGBP,XBTJPY,XBTCAD,XBTAUD,XBTCHF",
    ttl: 30
  },
  "deribit-futures": {
    url: "https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=BTC&kind=future",
    ttl: 60
  }
};

function randomBelow(bound) {
  const limit = 0x100000000 - (0x100000000 % bound);
  const buf = new Uint32Array(1);
  let x;
  do { x = crypto.getRandomValues(buf)[0]; } while (x >= limit);
  return x % bound;
}

function shuffleInPlace(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const r = randomBelow(i + 1);
    const tmp = arr[i]; arr[i] = arr[r]; arr[r] = tmp;
  }
  return arr;
}

// Reconcile cron evaluation results against a record that was updated via /subscribe mid-run.
function reconcileRules(latestRules, evaluatedOldRules, keepRules) {
  const keptMap = new Map(keepRules.map(r => [ruleKey(r), r]));
  const firedOneShot = new Set();
  for (const r of evaluatedOldRules) {
    const k = ruleKey(r);
    if (!keptMap.has(k)) firedOneShot.add(k);
  }
  const out = [];
  for (const r of latestRules) {
    const k = ruleKey(r);
    if (firedOneShot.has(k)) continue;
    const kr = keptMap.get(k);
    if (r.t === "block" && kr && kr.last != null) out.push({ ...r, last: Math.max(r.last || 0, kr.last) });
    else if (r.t === "addr" && kr && kr.n != null) {
      const next = { ...r, n: Math.max(r.n || 0, kr.n) };
      const lf = Math.max(Number(r.lastFired) || 0, Number(kr.lastFired) || 0);
      if (lf > 0) next.lastFired = lf;
      out.push(next);
    } else out.push(r);
  }
  return out;
}

export default {
  async fetch(req, env) {
    const h = cors(env), url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
    try {
      // Optional edge-cached public data proxy: strictly allowlisted feeds, read-only GET, fail-closed CORS, rate-limited.
      if (url.pathname.startsWith("/proxy/") && req.method === "GET") {
        if (!env.ALLOWED_ORIGIN || env.ALLOWED_ORIGIN === "*") return json({ error: "service misconfigured" }, 500, h);
        const rlErr = await enforceRateLimit(req, env, "proxy", env.RL, h);
        if (rlErr) return rlErr;
        const feedKey = url.pathname.slice("/proxy/".length);
        const feed = Object.prototype.hasOwnProperty.call(PROXY_FEEDS, feedKey) ? PROXY_FEEDS[feedKey] : null;
        if (!feed) return json({ error: "unknown feed" }, 404, h);
        const cache = typeof caches !== "undefined" && caches.default ? caches.default : null;
        const cacheKey = new Request(url.origin + "/proxy/" + feedKey, { method: "GET" });
        if (cache) {
          const hit = await cache.match(cacheKey).catch(() => null);
          if (hit) {
            const body = await hit.text();
            return new Response(body, { status: 200, headers: { "content-type": "application/json", "x-content-type-options": "nosniff", "cache-control": "public, max-age=" + feed.ttl, "x-bitline-cache": "hit", ...h } });
          }
        }
        const upstream = await fetch(feed.url, { redirect: "manual", signal: AbortSignal.timeout(8000), headers: { "user-agent": "Bitline-Worker/1.0", accept: "application/json" } });
        if (!upstream.ok) return json({ error: "upstream error", status: upstream.status }, 502, h);
        let text;
        try { text = await readTextBounded(upstream, MAX_PROXY_BYTES); } catch { return json({ error: "upstream response too large" }, 502, h); }
        try { JSON.parse(text); } catch { return json({ error: "invalid upstream json" }, 502, h); }
        const resp = new Response(text, { status: 200, headers: { "content-type": "application/json", "x-content-type-options": "nosniff", "cache-control": "public, max-age=" + feed.ttl, "x-bitline-cache": "miss", ...h } });
        if (cache) await cache.put(cacheKey, resp.clone()).catch(() => {});
        return resp;
      }

      // Fail closed if ALLOWED_ORIGIN is missing or wildcard on POST requests.
      if (req.method === "POST") {
        if (!env.ALLOWED_ORIGIN || env.ALLOWED_ORIGIN === "*") return json({ error: "service misconfigured" }, 500, h);
        if (req.headers.get("origin") !== env.ALLOWED_ORIGIN) return json({ error: "origin not allowed" }, 403, h);
        const rlErr = await enforceRateLimit(req, env, "post", env.RL, h);
        if (rlErr) return rlErr;
      }

      if (url.pathname === "/subscribe" && req.method === "POST") {
        const b = await readJson(req, 20000), sub = b && b.subscription;
        const endpoint = sub && typeof sub.endpoint === "string" ? normalizePushEndpoint(sub.endpoint, extraHosts(env)) : null;
        if (!endpoint) return json({ error: "bad subscription" }, 400, h);
        // Validate secrets up front so misconfiguration fails closed before touching KV.
        const privKey = await importVapidKey(env);
        const id = await subId(endpoint, env), old = await env.SUBS.get("sub:" + id, "json");
        const rules = cleanRules(b.rules);

        if (old) {
          // Existing subscription: require proof of the bearer token issued on creation; never disclose id or overwrite unauthenticated.
          const token = bearerToken(req);
          const candidateHash = await sha256Hex(token || "0".repeat(64));
          if (!token || !old.tokenHash || !safeEqualHex(candidateHash, old.tokenHash)) {
            return json({ error: "unauthorized" }, 401, h);
          }
          const prevRules = Array.isArray(old.rules) ? old.rules : [];
          const merged = rules.map(r => {
            if (r.t === "block") return prevRules.find(x => x.t === "block") || r;
            if (r.t === "addr") {
              const o = prevRules.find(x => x.t === "addr" && x.v === r.v);
              if (!o) return r;
              const next = { ...r, n: Math.max(r.n, o.n) };
              if (typeof o.lastFired === "number" && Number.isFinite(o.lastFired)) next.lastFired = o.lastFired;
              return next;
            }
            return r;
          });
          await env.SUBS.put("sub:" + id, JSON.stringify({ subscription: { endpoint }, tokenHash: old.tokenHash, ver: randomHex(8), expiresAt: nowSec() + SUB_TTL, failCount: 0, rules: merged }), { expirationTtl: SUB_TTL });
          return json({ id }, 200, h);
        }

        // New device: apply stricter subscribe rate limiter (RL_SUB) before outbound push verification or KV writes.
        const subRlErr = await enforceRateLimit(req, env, "sub-new", env.RL_SUB || (env.REQUIRE_RL === "1" ? null : env.RL), h);
        if (subRlErr) return subRlErr;
        const parsedMax = env.MAX_SUBS != null && String(env.MAX_SUBS).trim() !== "" ? Math.floor(Number(env.MAX_SUBS)) : KV_LIST_MAX;
        const max = Number.isFinite(parsedMax) ? Math.min(KV_LIST_MAX, Math.max(0, parsedMax)) : KV_LIST_MAX;
        if (max === 0) return json({ error: "full" }, 503, h);
        const have = await env.SUBS.list({ prefix: "sub:", limit: max });
        if (have.keys.length >= max) return json({ error: "full" }, 503, h);
        const status = await sendPush(endpoint, env, privKey);
        if (status < 200 || status >= 300) {
          return json({ error: "push service refused this subscription" }, 400, h);
        }
        const token = randomHex(32), tokenHash = await sha256Hex(token);
        await env.SUBS.put("sub:" + id, JSON.stringify({ subscription: { endpoint }, tokenHash, ver: randomHex(8), expiresAt: nowSec() + SUB_TTL, failCount: 0, rules }), { expirationTtl: SUB_TTL });
        await addPending(env, id, [{ title: "Bitline", body: "Background alerts are on." }]);
        return json({ id, token }, 200, h);
      }

      if (url.pathname === "/unsubscribe" && req.method === "POST") {
        const b = await readJson(req, 2048), id = b && b.id, token = bearerToken(req);
        if (typeof id !== "string" || !/^[0-9a-f]{32}$/.test(id) || !token) return json({ error: "unauthorized" }, 401, h);
        const old = await env.SUBS.get("sub:" + id, "json");
        const candidateHash = await sha256Hex(token);
        if (!old || !old.tokenHash || !safeEqualHex(candidateHash, old.tokenHash)) {
          return json({ error: "unauthorized" }, 401, h);
        }
        await env.SUBS.delete("sub:" + id);
        await clearPending(env, id);
        return json({ ok: true }, 200, h);
      }

      if (url.pathname === "/pending" && req.method === "POST") {
        const b = await readJson(req, 2048), id = b && b.id;
        if (typeof id !== "string" || !/^[0-9a-f]{32}$/.test(id)) return json({ error: "unauthorized" }, 401, h);
        const old = await env.SUBS.get("sub:" + id, "json"), token = bearerToken(req);
        const candidateHash = await sha256Hex(token || "0".repeat(64));
        if (!old || !token || !old.tokenHash || !safeEqualHex(candidateHash, old.tokenHash)) {
          return json({ error: "unauthorized" }, 401, h);
        }
        // Only the message keys are read and deleted; the device's rules are never written here.
        return json({ items: await takePending(env, id) }, 200, h);
      }

      if (url.pathname === "/pending" && req.method === "GET") {
        return json({ error: "method not allowed" }, 405, h);
      }

      return json({ ok: true, name: "bitline-alerts" }, 200, h);
    } catch (e) {
      if (e && e.status === 413) return json({ error: "too large" }, 413, h);
      if (e && /not configured/i.test(e.message || "")) return json({ error: "service misconfigured" }, 500, h);
      return json({ error: "bad request" }, 400, h);
    }
  },

  async scheduled(event, env, ctx) { ctx.waitUntil(run(env)); }
};

async function get(url) {
  const r = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(url + " " + r.status);
  return JSON.parse(await readTextBounded(r, MAX_PROXY_BYTES));
} // a slow, redirecting, or oversized server must not stall every alert

const need0 = (rules) => rules.some(r => r.t === "feeCheap");

export async function run(env) {
  const maxSubrequests = Math.max(4, Math.floor(Number(env.MAX_SUBREQUESTS)) || DEFAULT_MAX_SUBREQUESTS);
  const maxSubsPerRun = Math.max(1, Math.floor(Number(env.MAX_SUBS_PER_RUN)) || KV_LIST_MAX);
  let usedSubrequests = 3; // price, fee, height
  const [price, fee, height] = await Promise.all([
    get("https://api.kraken.com/0/public/Ticker?pair=XBTUSD").then(j => {
      const v = +Object.values(j.result)[0].c[0];
      return Number.isFinite(v) && v > 0 ? v : null;
    }).catch(() => null),
    get("https://mempool.space/api/v1/fees/recommended").then(j => {
      const v = Number(j && j.fastestFee);
      return Number.isFinite(v) && v >= 0 ? v : null;
    }).catch(() => null),
    get("https://mempool.space/api/blocks/tip/height").then(j => {
      const v = Number(j);
      return Number.isInteger(v) && v > 0 ? v : null;
    }).catch(() => null)
  ]);
  let cheapP = null; // fetched once per run, and only if some subscriber wants it
  const cheap = () => {
    if (cheapP) return cheapP;
    if (usedSubrequests >= maxSubrequests) return Promise.resolve(null);
    usedSubrequests++;
    return (cheapP = get("https://mempool.space/api/v1/statistics/24h").then(cheapness).catch(() => null));
  };
  // One lookup per transaction or address per run, allocated fairly round-robin across subscribers and fetched with bounded concurrency.
  const budget = Math.min(Math.max(10, Number(env.MAX_LOOKUPS) || 300), Math.max(0, maxSubrequests - usedSubrequests));
  const key = await importVapidKey(env);

  // Collect all subscriber keys and shuffle their order each run so no cohort gets priority.
  const allKeys = [];
  let cursor;
  do {
    const page = await env.SUBS.list({ prefix: "sub:", cursor, limit: 200 });
    cursor = page.list_complete ? undefined : page.cursor;
    for (const k of page.keys) allKeys.push(k.name);
  } while (cursor);
  shuffleInPlace(allKeys);
  const runKeys = allKeys.slice(0, maxSubsPerRun);

  // Load valid subscriber records and plan round-robin lookup allocation so a handful of heavy subscribers cannot starve small ones.
  const entries = [];
  for (const name of runKeys) {
    const rec = await env.SUBS.get(name, "json");
    if (!rec || !Array.isArray(rec.rules) || !rec.rules.length) continue;
    if (typeof rec.expiresAt === "number" && rec.expiresAt <= nowSec()) { await env.SUBS.delete(name); await clearPending(env, name.slice(4)); continue; }
    const endpoint = rec.subscription && normalizePushEndpoint(rec.subscription.endpoint, extraHosts(env));
    if (!endpoint) { await env.SUBS.delete(name); await clearPending(env, name.slice(4)); continue; } // never send to anything but a canonical push service
    const need = neededState(rec.rules);
    const queue = [
      ...need.tx.map(id => ({ kind: "tx", key: id, url: "https://mempool.space/api/tx/" + id + "/status", parse: s => !!(s && s.confirmed) })),
      ...need.addr.map(a => ({ kind: "addr", key: a, url: "https://mempool.space/api/address/" + a, parse: s => s && s.chain_stats && s.mempool_stats ? s.chain_stats.tx_count + s.mempool_stats.tx_count : undefined }))
    ];
    entries.push({ name, rec, endpoint, need, queue });
  }

  // Round-robin pass: collect unique lookup tasks fairly across subscribers up to MAX_LOOKUPS (and subrequest budget).
  const tasksByUrl = new Map();
  let round = 0, progressed = true;
  while (progressed && tasksByUrl.size < budget) {
    progressed = false;
    for (const e of entries) {
      if (tasksByUrl.size >= budget) break;
      if (round < e.queue.length) {
        progressed = true;
        const item = e.queue[round];
        if (!tasksByUrl.has(item.url)) tasksByUrl.set(item.url, item);
      }
    }
    round++;
  }

  // Execute planned lookups with bounded concurrency to respect Worker outbound connection limits.
  const results = new Map();
  const pendingTasks = Array.from(tasksByUrl.values());
  let taskIdx = 0;
  const workerCount = Math.min(MAX_CONCURRENT_FETCHES, pendingTasks.length);
  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (taskIdx < pendingTasks.length) {
      if (usedSubrequests >= maxSubrequests) break;
      const item = pendingTasks[taskIdx++];
      usedSubrequests++;
      const v = await get(item.url).then(item.parse).catch(() => undefined);
      results.set(item.url, v);
    }
  }));

  const tickNow = nowSec();
  for (const { name, rec, endpoint, queue } of entries) {
    const id = name.slice(4);
    const state = { price, fee, height, tx: {}, addr: {}, cheap: need0(rec.rules) ? await cheap() : null };
    for (const item of queue) {
      const v = results.get(item.url);
      if (v !== undefined) state[item.kind][item.key] = v;
    }
    const { fired, keep } = evaluate(rec.rules, state, tickNow);
    // If this subscriber needs a push but the run hit its subrequest cap, defer to next minute without dropping fired one-shots.
    if (fired.length && usedSubrequests >= maxSubrequests) continue;

    let active = true;
    if (JSON.stringify(keep) !== JSON.stringify(rec.rules)) {
      // Re-read before writing to avoid overwriting concurrent /subscribe updates or resurrecting an unsubscribed record.
      const latest = await env.SUBS.get(name, "json");
      if (!latest) { active = false; }
      else {
        const rem = remainingTtl(latest);
        if (rem < MIN_KV_TTL) {
          await env.SUBS.delete(name);
          await clearPending(env, id);
          active = false;
        } else {
          const latestRules = Array.isArray(latest.rules) ? latest.rules : [];
          const nextRules = latest.ver === rec.ver ? keep : reconcileRules(latestRules, rec.rules, keep);
          const nextRec = { ...latest, rules: nextRules };
          delete nextRec.pending;
          await env.SUBS.put(name, JSON.stringify(nextRec), { expirationTtl: rem });
        }
      }
    }
    if (active && fired.length) {
      usedSubrequests++;
      await addPending(env, id, fired.slice(-10));
      const status = await sendPush(endpoint, env, key);
      if (status === 404 || status === 410) {
        await env.SUBS.delete(name);
        await clearPending(env, id);
      } else if (status >= 200 && status < 300) {
        if (Number(rec.failCount) > 0) {
          const latest = await env.SUBS.get(name, "json");
          if (latest) {
            const rem = remainingTtl(latest);
            if (rem < MIN_KV_TTL) { await env.SUBS.delete(name); await clearPending(env, id); }
            else await env.SUBS.put(name, JSON.stringify({ ...latest, failCount: 0 }), { expirationTtl: rem });
          }
        }
      } else {
        const latest = await env.SUBS.get(name, "json");
        if (latest) {
          const nextFails = (Number(latest.failCount) || 0) + 1;
          const rem = remainingTtl(latest);
          if (nextFails >= MAX_PUSH_FAILS || rem < MIN_KV_TTL) {
            await env.SUBS.delete(name);
            await clearPending(env, id);
          } else {
            await env.SUBS.put(name, JSON.stringify({ ...latest, failCount: nextFails }), { expirationTtl: rem });
          }
        }
      }
    }
  }
}
