// Bitline background alerts: a Cloudflare Worker that checks your alert rules every minute and sends a web push.
// The push carries no text (so no encryption is needed); the service worker then asks /pending what to show.
import { evaluate, neededState, cleanRules, cheapness, pushEndpointOk } from "./rules.mjs";
import { importPrivate, vapidHeader } from "./vapid.mjs";

const json = (o, status = 200, extra = {}) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", ...extra } });
const hex = (buf) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
// The id is an HMAC keyed with the Worker's private key, so knowing a push address is not enough to read or clear someone's alerts.
const subId = async (endpoint, env) => {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode("bitline-id:" + (env.VAPID_PRIVATE_JWK || "")), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(endpoint))).slice(0, 32);
};
const extraHosts = (env) => String(env.PUSH_HOSTS || "").split(",").map(x => x.trim().toLowerCase()).filter(Boolean);

function cors(env) { return { "access-control-allow-origin": env.ALLOWED_ORIGIN || "*", "access-control-allow-headers": "content-type", "access-control-allow-methods": "GET,POST,OPTIONS" }; }

export default {
  async fetch(req, env) {
    const h = cors(env), url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
    try {
      // Browsers always send Origin on these calls. Other clients can forge it, so this only turns away casual abuse; the limits below do the rest.
      if (req.method === "POST" && env.ALLOWED_ORIGIN && env.ALLOWED_ORIGIN !== "*" && req.headers.get("origin") !== env.ALLOWED_ORIGIN) return json({ error: "origin not allowed" }, 403, h);
      if (req.method === "POST" && env.RL && !(await env.RL.limit({ key: req.headers.get("cf-connecting-ip") || "unknown" })).success) return json({ error: "slow down" }, 429, h);
      if (url.pathname === "/subscribe" && req.method === "POST") {
        const raw = await req.text();
        if (raw.length > 20000) return json({ error: "too large" }, 413, h);
        const b = JSON.parse(raw), sub = b.subscription;
        if (!sub || typeof sub.endpoint !== "string" || !pushEndpointOk(sub.endpoint, extraHosts(env))) return json({ error: "bad subscription" }, 400, h);
        const id = await subId(sub.endpoint, env), old = await env.SUBS.get("sub:" + id, "json");
        if (!old) { // a cap on how many devices one Worker will hold
          const max = Math.max(1, Number(env.MAX_SUBS) || 1000), have = await env.SUBS.list({ prefix: "sub:", limit: max + 1 });
          if (have.keys.length >= max) return json({ error: "full" }, 503, h);
        }
        const rules = cleanRules(b.rules);
        // keep the block counter and address counts the Worker already knows
        const merged = rules.map(r => {
          if (!old) return r;
          if (r.t === "block") return old.rules.find(x => x.t === "block") || r;
          if (r.t === "addr") { const o = old.rules.find(x => x.t === "addr" && x.v === r.v); return o ? { ...r, n: Math.max(r.n, o.n) } : r; }
          return r;
        });
        await env.SUBS.put("sub:" + id, JSON.stringify({ subscription: { endpoint: sub.endpoint }, rules: merged, pending: old ? old.pending : [] }), { expirationTtl: 60 * 86400 });
        return json({ id }, 200, h);
      }
      if (url.pathname === "/unsubscribe" && req.method === "POST") {
        const { id } = await req.json();
        if (/^[0-9a-f]{32}$/.test(id)) await env.SUBS.delete("sub:" + id);
        return json({ ok: true }, 200, h);
      }
      if (url.pathname === "/pending" && req.method === "GET") {
        const id = url.searchParams.get("id") || "";
        if (!/^[0-9a-f]{32}$/.test(id)) return json({ items: [] }, 200, h);
        const rec = await env.SUBS.get("sub:" + id, "json");
        if (!rec) return json({ items: [] }, 200, h);
        const items = rec.pending || []; rec.pending = [];
        await env.SUBS.put("sub:" + id, JSON.stringify(rec), { expirationTtl: 60 * 86400 });
        return json({ items }, 200, h);
      }
      return json({ ok: true, name: "bitline-alerts" }, 200, h);
    } catch (e) { return json({ error: "bad request" }, 400, h); }
  },

  async scheduled(event, env, ctx) { ctx.waitUntil(run(env)); }
};

async function get(url) { const r = await fetch(url, { signal: AbortSignal.timeout(8000) }); if (!r.ok) throw new Error(url + " " + r.status); return r.json(); } // a slow server must not stall every alert

const need0 = (rules) => rules.some(r => r.t === "feeCheap");

export async function run(env) {
  const [price, fee, height] = await Promise.all([
    get("https://api.kraken.com/0/public/Ticker?pair=XBTUSD").then(j => +Object.values(j.result)[0].c[0]).catch(() => null),
    get("https://mempool.space/api/v1/fees/recommended").then(j => j.fastestFee).catch(() => null),
    get("https://mempool.space/api/blocks/tip/height").catch(() => null)
  ]);
  let cheapP = null; // fetched once per run, and only if some subscriber wants it
  const cheap = () => cheapP || (cheapP = get("https://mempool.space/api/v1/statistics/24h").then(cheapness).catch(() => null));
  // One lookup per transaction or address per run, however many devices follow it.
  const memo = new Map(), budget = Math.max(10, Number(env.MAX_LOOKUPS) || 300); // a run never makes more lookups than this, so one crowd can't drown everyone else's alerts
  const once = (url, f) => { if (!memo.has(url)) memo.set(url, memo.size >= budget ? Promise.resolve(undefined) : get(url).then(f).catch(() => undefined)); return memo.get(url); };
  const key = await importPrivate(JSON.parse(env.VAPID_PRIVATE_JWK));
  let cursor;
  do {
    const page = await env.SUBS.list({ prefix: "sub:", cursor, limit: 200 });
    cursor = page.list_complete ? undefined : page.cursor;
    for (const k of page.keys) {
      const rec = await env.SUBS.get(k.name, "json"); if (!rec || !rec.rules.length) continue;
      if (!pushEndpointOk(rec.subscription.endpoint, extraHosts(env))) { await env.SUBS.delete(k.name); continue; } // never send to anything but a push service
      const need = neededState(rec.rules), state = { price, fee, height, tx: {}, addr: {}, cheap: need0(rec.rules) ? await cheap() : null };
      await Promise.all([
        ...need.tx.map(id => once("https://mempool.space/api/tx/" + id + "/status", s => !!s.confirmed).then(v => { if (v !== undefined) state.tx[id] = v; })),
        ...need.addr.map(a => once("https://mempool.space/api/address/" + a, s => s.chain_stats.tx_count + s.mempool_stats.tx_count).then(v => { if (v !== undefined) state.addr[a] = v; }))
      ]);
      const { fired, keep } = evaluate(rec.rules, state);
      const changed = fired.length || JSON.stringify(keep) !== JSON.stringify(rec.rules);
      if (!changed) continue;
      rec.rules = keep; rec.pending = [...(rec.pending || []), ...fired].slice(-10);
      await env.SUBS.put(k.name, JSON.stringify(rec), { expirationTtl: 60 * 86400 });
      if (fired.length) {
        const res = await fetch(rec.subscription.endpoint, { method: "POST", headers: { TTL: "3600", Urgency: "high", Authorization: await vapidHeader(rec.subscription.endpoint, env.VAPID_SUBJECT || "mailto:admin@example.com", key, env.VAPID_PUBLIC_KEY) } }).catch(() => null);
        if (res && (res.status === 404 || res.status === 410)) await env.SUBS.delete(k.name);
      }
    }
  } while (cursor);
}
