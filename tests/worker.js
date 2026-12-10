/* Tests the background-alert Worker's logic: rule checks, input cleaning and VAPID signing. No network needed. */
const path = require("path");
const X = require("../js/xpub.js");
(async () => {
  const { evaluate, cleanRules, neededState, cheapness, feeFor, pushEndpointOk, normalizeAddress } = await import(path.join(__dirname, "../worker/src/rules.mjs"));
  const { vapidHeader, importPrivate, b64u, fromB64u } = await import(path.join(__dirname, "../worker/src/vapid.mjs"));
  const checks = [];
  const ok = (n, c) => checks.push([n, !!c]);

  let r = evaluate([{ t: "price", dir: "above", v: 70000 }, { t: "price", dir: "below", v: 50000 }], { price: 71000 });
  ok("price above fires once, the other stays", r.fired.length === 1 && r.keep.length === 1 && r.keep[0].dir === "below");
  r = evaluate([{ t: "feeBelow", v: 5 }, { t: "feeAbove", v: 100 }], { fee: 3 });
  ok("fee below fires", r.fired.length === 1 && /fell below 5/.test(r.fired[0].body) && r.keep.length === 1);
  r = evaluate([{ t: "height", v: 900000 }], { height: 899999 }); ok("height not yet", r.fired.length === 0 && r.keep.length === 1);
  r = evaluate([{ t: "height", v: 900000 }], { height: 900001 }); ok("height reached", r.fired.length === 1 && r.keep.length === 0);
  r = evaluate([{ t: "block" }], { height: 100 }); ok("block rule only records the first height", r.fired.length === 0 && r.keep[0].last === 100);
  r = evaluate([{ t: "block", last: 100 }], { height: 101 }); ok("block rule fires on a new block and repeats", r.fired.length === 1 && r.keep[0].last === 101);
  const id = "a".repeat(64);
  r = evaluate([{ t: "tx", v: id }], { tx: { [id]: true } }); ok("tx confirmation fires and is dropped", r.fired.length === 1 && r.keep.length === 0);
  r = evaluate([{ t: "addr", v: "bc1qxyz", n: 3 }], { addr: { bc1qxyz: 4 } }); ok("address activity fires and keeps watching", r.fired.length === 1 && r.keep[0].n === 4);
  r = evaluate([{ t: "price", dir: "above", v: 1 }], {}); ok("missing data fires nothing", r.fired.length === 0 && r.keep.length === 1);

  const cleaned = cleanRules([{ t: "price", dir: "above", v: "65000" }, { t: "evil", v: 1 }, { t: "tx", v: "nothex" }, { t: "height", v: 1.5 }, { t: "block" }, null, { t: "feeAbove", v: -3 }]);
  ok("cleaning keeps only valid rules", cleaned.length === 2 && cleaned[0].v === 65000 && cleaned[1].t === "block");
  ok("rules are capped at 50 distinct rules and duplicate non-lookup rules are deduplicated",
    cleanRules(Array.from({ length: 200 }, (_, i) => ({ t: "price", dir: "above", v: 1000 + i }))).length === 50 &&
    cleanRules(Array.from({ length: 10 }, () => ({ t: "block" }))).length === 1 &&
    cleanRules([{ t: "price", dir: "above", v: 70000 }, { t: "price", dir: "above", v: 70000 }, { t: "height", v: 900000 }, { t: "height", v: 900000 }]).length === 2);
  const need = neededState([{ t: "tx", v: id }, { t: "tx", v: id }, { t: "addr", v: "x" }]); ok("needed state dedupes", need.tx.length === 1 && need.addr.length === 1);

  // Strict Bitcoin address validation and deduplication
  ok("valid addresses pass (p2wpkh, p2tr, p2pkh, p2sh, uppercase bech32)",
    normalizeAddress("bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq") === "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq" &&
    normalizeAddress("BC1QAR0SRRR7XFKVY5L643LYDNW9RE59GTZZWF5MDQ") === "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq" &&
    normalizeAddress("bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr") === "bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr" &&
    normalizeAddress("1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA") === "1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA" &&
    normalizeAddress("37VucYSaXLCAsxYyAPfbSi9eh4iEcbShgf") === "37VucYSaXLCAsxYyAPfbSi9eh4iEcbShgf"
  );
  ok("invalid addresses rejected (bad checksum, mixed-case bech32, invalid base58 chars)",
    !normalizeAddress("bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdr") &&
    !normalizeAddress("Bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq") &&
    !normalizeAddress("1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabB") &&
    !normalizeAddress("1OlI00000000000000000000000000000")
  );
  const deduped = cleanRules([
    { t: "addr", v: "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq", n: 0 },
    { t: "addr", v: "BC1QAR0SRRR7XFKVY5L643LYDNW9RE59GTZZWF5MDQ", n: 0 },
    { t: "addr", v: "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdr", n: 0 }
  ]);
  ok("cleanRules normalizes, validates checksums, and deduplicates addresses", deduped.length === 1 && deduped[0].v === "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq");

  // "Fees are cheap": a row puts all its vsize in one fee bucket, so the fee we read back is that bucket's level
  const row = (t, bucket) => ({ added: t, vsizes: Array.from({ length: 39 }, (_, i) => i === bucket ? 5e6 : 0) });
  ok("feeFor walks down to the covering bucket", feeFor(row(1, 12).vsizes, 1) === 30 && feeFor(row(1, 0).vsizes, 1) === 1);
  const rows = []; for (let i = 0; i < 20; i++) rows.push(row(100 + i, i < 15 ? 12 : 3)); // pricey for 15 samples, then cheap
  const ch = cheapness(rows);
  ok("cheapness: latest is cheaper than 75% of the window", ch.fee === 3 && ch.pct === 75 && ch.n === 20);
  ok("cheapness needs enough samples", cheapness(rows.slice(0, 5)) === null);
  r = evaluate([{ t: "feeCheap", v: 70 }, { t: "feeCheap", v: 90 }], { cheap: ch });
  ok("feeCheap fires only past its threshold and is one-shot", r.fired.length === 1 && r.keep.length === 1 && r.keep[0].v === 90);
  ok("neededState flags feeCheap", neededState([{ t: "feeCheap", v: 70 }]).cheap === true && neededState([{ t: "block" }]).cheap === false);
  const zNode = await X.parse("zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs");
  const distinctAddrs = (await X.addresses(zNode, 0, 0, 36)).map(a => a.address);
  const many = cleanRules([{ t: "block" }, ...Array.from({ length: 12 }, (_, i) => ({ t: "tx", v: i.toString(16).padStart(64, "0") })), ...distinctAddrs.map(a => ({ t: "addr", v: a, n: 0 }))]);
  ok("a device gets at most 10 transaction and 30 address lookups", many.filter(r => r.t === "tx").length === 10 && many.filter(r => r.t === "addr").length === 30 && many.some(r => r.t === "block"));
  ok("feeCheap cleaned to 50-95", cleanRules([{ t: "feeCheap", v: 70 }, { t: "feeCheap", v: 10 }, { t: "feeCheap", v: 99 }]).length === 1);

  // VAPID: sign, then verify the JWT with the public key
  const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", kp.privateKey), pub = b64u(await crypto.subtle.exportKey("raw", kp.publicKey));
  const header = await vapidHeader("https://fcm.googleapis.com/fcm/send/abc", "mailto:a@b.co", await importPrivate(jwk), pub, 1700000000000);
  const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header);
  ok("vapid header shape", m && m[4] === pub);
  const claims = JSON.parse(Buffer.from(fromB64u(m[2])).toString());
  ok("vapid claims", claims.aud === "https://fcm.googleapis.com" && claims.sub === "mailto:a@b.co" && claims.exp === 1700000000 + 12 * 3600);
  const valid = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, kp.publicKey, fromB64u(m[3]), new TextEncoder().encode(m[1] + "." + m[2]));
  ok("vapid signature verifies", valid);
  ok("vapid public key is a 65-byte uncompressed point", fromB64u(pub).length === 65 && fromB64u(pub)[0] === 4);

  // End to end with a fake KV store and a fake network
  const worker = (await import(path.join(__dirname, "../worker/src/index.mjs")));
  const store = new Map();
  const env = {
    SUBS: { get: async (k, t) => store.has(k) ? (t === "json" ? JSON.parse(store.get(k)) : store.get(k)) : null, put: async (k, v) => { store.set(k, v); }, delete: async (k) => { store.delete(k); },
      list: async ({ prefix }) => ({ keys: [...store.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true }) },
    VAPID_PRIVATE_JWK: JSON.stringify(jwk), VAPID_PUBLIC_KEY: pub, VAPID_SUBJECT: "mailto:a@b.co", ALLOWED_ORIGIN: "https://example.test", PUSH_HOSTS: "push.example.test", MAX_SUBS: "1"
  };
  const pushes = [], realFetch = globalThis.fetch;
  globalThis.fetch = async (u, o) => {
    const parsed = new URL(String(u));
    const host = parsed.hostname, p = parsed.pathname;
    if (host === "api.kraken.com") return new Response(JSON.stringify({ result: { XXBTZUSD: { c: ["71000", "1"] } } }));
    if (host === "mempool.space" && p.endsWith("/fees/recommended")) return new Response(JSON.stringify({ fastestFee: 12 }));
    if (host === "mempool.space" && p.endsWith("/blocks/tip/height")) return new Response("900001");
    if (host === "push.example.test") {
      pushes.push({ u: parsed.href, o });
      if (p.startsWith("/redir")) return new Response(null, { status: 302, headers: { location: "https://evil.test/" } });
      return new Response(null, { status: p.startsWith("/fake") ? 404 : 201 });
    }
    return new Response("{}", { status: 404 });
  };
  const postWith = (e, path, body, token, origin = "https://example.test") => {
    const headers = { "content-type": "application/json" };
    if (origin) headers.origin = origin;
    if (token) headers.authorization = "Bearer " + token;
    return worker.default.fetch(new Request("https://w.test" + path, { method: "POST", headers, body: JSON.stringify(body) }), e);
  };
  const post = (path, body, origin = "https://example.test", token = null) => postWith(env, path, body, token, origin);

  const sub = await post("/subscribe", { subscription: { endpoint: "https://push.example.test/abc" }, rules: [{ t: "price", dir: "above", v: 70000 }, { t: "block" }] });
  const subBody = await sub.json(), sid = subBody.id, tok = subBody.token;
  ok("subscribe stores a record and issues a bearer token", /^[0-9a-f]{32}$/.test(sid) && /^[0-9a-f]{64}$/.test(tok) && store.has("sub:" + sid));
  ok("cors header uses the allowed origin", sub.headers.get("access-control-allow-origin") === "https://example.test");
  ok("a new device is confirmed with one push using redirect:manual and timeout", pushes.length === 1 && pushes[0].u === "https://push.example.test/abc" && pushes[0].o.redirect === "manual" && !!pushes[0].o.signal);
  const hello = await (await post("/pending", { id: sid }, "https://example.test", tok)).json();
  ok("the confirmation push shows a welcome message", hello.items.length === 1 && /Background alerts are on/.test(hello.items[0].body));
  await worker.run(env);
  ok("a due rule sends one empty push with a VAPID header", pushes.length === 2 && /^vapid t=/.test(pushes[1].o.headers.Authorization) && pushes[1].o.body === undefined);
  const pend = await (await post("/pending", { id: sid }, "https://example.test", tok)).json();
  ok("pending returns the message once", pend.items.length === 1 && /rose above \$70,000/.test(pend.items[0].body));
  const again = await (await post("/pending", { id: sid }, "https://example.test", tok)).json();
  ok("pending is cleared after reading", again.items.length === 0);
  await worker.run(env);
  ok("a fired one-shot rule does not fire twice", pushes.length === 2);

  // Security audit regressions: auth on /subscribe updates, /pending, /unsubscribe
  const takeover = await post("/subscribe", { subscription: { endpoint: "https://push.example.test/abc" }, rules: [] });
  const takeoverBody = await takeover.json();
  ok("unauthenticated /subscribe on existing endpoint returns 401 and leaks neither id nor token",
    takeover.status === 401 && !takeoverBody.id && !takeoverBody.token && JSON.parse(store.get("sub:" + sid)).rules.length === 1);
  const authedUpd = await post("/subscribe", { subscription: { endpoint: "https://push.example.test/abc" }, rules: [{ t: "block" }, { t: "height", v: 999999 }] }, "https://example.test", tok);
  ok("authenticated /subscribe updates existing rules", authedUpd.status === 200 && JSON.parse(store.get("sub:" + sid)).rules.length === 2);
  const opt = await worker.default.fetch(new Request("https://w.test/pending", { method: "OPTIONS", headers: { origin: "https://example.test" } }), env);
  ok("OPTIONS preflight allows authorization header and POST", opt.status === 204 && opt.headers.get("access-control-allow-origin") === "https://example.test" && /authorization/i.test(opt.headers.get("access-control-allow-headers") || ""));
  ok("GET /pending is refused with 405", (await worker.default.fetch(new Request("https://w.test/pending?id=" + sid), env)).status === 405);
  ok("POST /pending without valid token returns 401",
    (await post("/pending", { id: sid })).status === 401 &&
    (await post("/pending", { id: sid }, "https://example.test", "0".repeat(64))).status === 401);
  ok("POST /unsubscribe without valid token returns 401 uniformly for existing and unknown ids (no existence oracle)",
    (await post("/unsubscribe", { id: sid })).status === 401 &&
    (await post("/unsubscribe", { id: "f".repeat(32) })).status === 401 &&
    (await post("/unsubscribe", { id: "f".repeat(32) }, "https://example.test", "0".repeat(64))).status === 401 &&
    store.has("sub:" + sid));
  const oversized = await worker.default.fetch(new Request("https://w.test/unsubscribe", {
    method: "POST",
    headers: { origin: "https://example.test", "content-type": "application/json" },
    body: JSON.stringify({ id: sid, pad: "x".repeat(4000) })
  }), env);
  ok("oversized POST /unsubscribe body is rejected with 413", oversized.status === 413);

  const bad2 = await post("/subscribe", { subscription: { endpoint: "http://insecure.test" }, rules: [] });
  ok("non-https endpoints are refused", bad2.status === 400);
  await post("/unsubscribe", { id: sid }, "https://example.test", tok);
  ok("authenticated unsubscribe deletes the record", !store.has("sub:" + sid));

  // abuse limits
  ok("push endpoint allowlist", pushEndpointOk("https://fcm.googleapis.com/fcm/send/x") && pushEndpointOk("https://updates.push.services.mozilla.com/wpush/v2/x") && pushEndpointOk("https://web.push.apple.com/x") && pushEndpointOk("https://db5p.notify.windows.com/?token=x"));
  ok("push endpoint allowlist refuses strangers", !pushEndpointOk("https://victim.example/x") && !pushEndpointOk("https://fcm.googleapis.com.evil.test/x") && !pushEndpointOk("https://user:pw@fcm.googleapis.com/x") && !pushEndpointOk("https://fcm.googleapis.com:8443/x") && !pushEndpointOk("http://fcm.googleapis.com/x") && !pushEndpointOk("not a url"));
  ok("subscribe refuses a stranger's address", (await post("/subscribe", { subscription: { endpoint: "https://victim.example/hit" }, rules: [{ t: "block" }] })).status === 400);
  ok("subscribe refuses a wrong or missing Origin", (await post("/subscribe", { subscription: { endpoint: "https://push.example.test/o" }, rules: [] }, "https://evil.test")).status === 403 && (await post("/subscribe", { subscription: { endpoint: "https://push.example.test/o" }, rules: [] }, null)).status === 403);
  const plain = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("https://push.example.test/abc")))].map(b => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
  ok("ids can't be worked out from the push address", sid !== plain);
  const r2 = await post("/subscribe", { subscription: { endpoint: "https://push.example.test/two" }, rules: [{ t: "block" }] });
  const r3 = await post("/subscribe", { subscription: { endpoint: "https://push.example.test/three" }, rules: [{ t: "block" }] });
  ok("the number of devices is capped", r2.status === 200 && r3.status === 503);
  const sid2 = (await r2.json()).id;
  const rec2 = JSON.parse(store.get("sub:" + sid2)); rec2.subscription.endpoint = "https://victim.example/hit"; store.set("sub:" + sid2, JSON.stringify(rec2));
  const before = pushes.length; await worker.run(env);
  ok("a stored record pointing at a non-push host is dropped, not contacted", !store.has("sub:" + sid2) && pushes.length === before);

  // Regression tests from the security review
  const kvStore = (strictLimit) => { const st = new Map(); let hook = null; return { st, setHook: (f) => { hook = f; },
    get: async (k, t) => { const v = st.has(k) ? (t === "json" ? JSON.parse(st.get(k)) : st.get(k)) : null; if (hook) { const f = hook; hook = null; await f(); } return v; },
    put: async (k, v) => { st.set(k, v); }, delete: async (k) => { st.delete(k); },
    list: async ({ prefix, limit = 1000 }) => { if (strictLimit && limit > 1000) throw new Error("Invalid key_count_limit of " + limit); const keys = [...st.keys()].filter(k => k.startsWith(prefix)).sort().slice(0, limit).map(name => ({ name })); if (hook) { const f = hook; hook = null; await f(); } return { keys, list_complete: true }; } }; };
  const envWith = (SUBS, extra = {}) => ({ ...env, SUBS, ...extra });
  const subscribeTo = (e, endpoint, rules, token = null) => postWith(e, "/subscribe", { subscription: { endpoint }, rules }, token);

  // 1. KV list() refuses a limit over 1000
  const kv1 = kvStore(true);
  for (const max of ["1000", undefined, "5000"]) ok("subscribe works with MAX_SUBS=" + max + " under KV's 1000-key list limit", (await subscribeTo(envWith(kv1, { MAX_SUBS: max }), "https://push.example.test/limit-" + max, [{ t: "block" }])).status === 200);

  // 2. A made-up or redirecting push address is refused and takes no place
  const kv2 = kvStore(true), e2 = envWith(kv2, { MAX_SUBS: "2" });
  const fake = await subscribeTo(e2, "https://push.example.test/fake-1", [{ t: "price", dir: "above", v: 999999998 }]);
  const redir = await subscribeTo(e2, "https://push.example.test/redir-1", [{ t: "price", dir: "above", v: 999999998 }]);
  ok("a push address the push service refuses or redirects is not stored", fake.status === 400 && redir.status === 400 && ![...kv2.st.keys()].some(k => k.startsWith("sub:") || k.startsWith("pend:")));
  for (let i = 0; i < 5; i++) await subscribeTo(e2, "https://push.example.test/fake-" + (i + 2), [{ t: "price", dir: "above", v: 999999998 }]);
  ok("made-up addresses can't fill the device cap", (await subscribeTo(e2, "https://push.example.test/real-user", [{ t: "block" }])).status === 200);

  // 3. A /pending read that overlaps a cron run must not bring back a one-shot rule that just fired
  const kv3 = kvStore(true), e3 = envWith(kv3, { MAX_SUBS: "10" });
  const s3 = await (await subscribeTo(e3, "https://push.example.test/race", [{ t: "price", dir: "above", v: 70000 }])).json();
  const id3 = s3.id, tok3 = s3.token;
  await postWith(e3, "/pending", { id: id3 }, tok3); // welcome message
  const p0 = pushes.length;
  kv3.setHook(() => worker.run(e3)); // cron runs after /pending's auth read and before list/delete
  const raced = await (await postWith(e3, "/pending", { id: id3 }, tok3)).json();
  const late = raced.items.length ? raced : await (await postWith(e3, "/pending", { id: id3 }, tok3)).json();
  ok("the fired alert is still delivered after the overlap", late.items.some(x => /rose above/.test(x.body)));
  await worker.run(e3);
  ok("a one-shot alert fires once even when /pending overlaps the cron", pushes.length - p0 === 1 && !JSON.parse(kv3.st.get("sub:" + id3)).rules.length);

  // 4. Mid-run /subscribe update is preserved (not clobbered by cron) and mid-run /unsubscribe is not resurrected
  await subscribeTo(e3, "https://push.example.test/race", [{ t: "price", dir: "above", v: 70000 }], tok3);
  kv3.setHook(() => subscribeTo(e3, "https://push.example.test/race", [{ t: "price", dir: "above", v: 70000 }, { t: "height", v: 999999 }], tok3));
  await worker.run(e3);
  const afterMerge = JSON.parse(kv3.st.get("sub:" + id3)).rules;
  ok("mid-run /subscribe keeps newly added rules while dropping fired one-shot", afterMerge.length === 1 && afterMerge[0].t === "height" && afterMerge[0].v === 999999);

  await subscribeTo(e3, "https://push.example.test/race", [{ t: "price", dir: "above", v: 70000 }], tok3);
  kv3.setHook(() => postWith(e3, "/unsubscribe", { id: id3 }, tok3));
  await worker.run(e3);
  ok("mid-run /unsubscribe is not resurrected by cron", !kv3.st.has("sub:" + id3));

  // 5. Missing secrets fail closed (500) without writing to KV; dedicated ID_HMAC_SECRET decouples id from VAPID key; no wildcard CORS when ALLOWED_ORIGIN unset
  const kv4 = kvStore(true);
  const noSecret = await subscribeTo(envWith(kv4, { VAPID_PRIVATE_JWK: "", ALLOWED_ORIGIN: "" }), "https://push.example.test/nosec", [{ t: "block" }]);
  ok("missing VAPID_PRIVATE_JWK fails closed (500), writes nothing to KV, and omits wildcard CORS",
    noSecret.status === 500 && kv4.st.size === 0 && !noSecret.headers.get("access-control-allow-origin"));
  const withDedicated = await (await subscribeTo(envWith(kv4, { ID_HMAC_SECRET: "a".repeat(64) }), "https://push.example.test/abc", [{ t: "block" }])).json();
  ok("dedicated ID_HMAC_SECRET produces distinct id from VAPID-derived id", /^[0-9a-f]{32}$/.test(withDedicated.id) && withDedicated.id !== sid);

  // 6. Unsubscribe removes the record and all its waiting messages
  const s5 = await (await subscribeTo(e3, "https://push.example.test/clean", [{ t: "price", dir: "above", v: 70000 }])).json();
  await worker.run(e3);
  await postWith(e3, "/unsubscribe", { id: s5.id }, s5.token);
  ok("unsubscribe removes the record and its waiting messages", ![...kv3.st.keys()].some(k => k.includes(s5.id)));

  // 7. Audit round-2 regressions: fail-closed wildcard/empty ALLOWED_ORIGIN, pre-KV push verification, non-dropping takePending, round-robin lookup fairness
  const wildOrigin = await subscribeTo(envWith(kv4, { ALLOWED_ORIGIN: "*" }), "https://push.example.test/wild", [{ t: "block" }]);
  ok("wildcard ALLOWED_ORIGIN fails closed with 500 and omits wildcard CORS header",
    wildOrigin.status === 500 && !wildOrigin.headers.get("access-control-allow-origin"));
  let putCount = 0;
  const kvSpy = kvStore(true);
  const origPut = kvSpy.put;
  kvSpy.put = async (k, v) => { putCount++; return origPut(k, v); };
  const refusedNew = await subscribeTo(envWith(kvSpy, { MAX_SUBS: "10" }), "https://push.example.test/fake-prekv", [{ t: "block" }]);
  ok("refused push on new /subscribe never writes to KV before verification", refusedNew.status === 400 && putCount === 0);

  // Non-dropping takePending: 15 queued messages return 10 then 5 without silently discarding any
  const kvPend = kvStore(true), ePend = envWith(kvPend, { MAX_SUBS: "10" });
  const sP = await (await subscribeTo(ePend, "https://push.example.test/pend15", [{ t: "block" }])).json();
  await postWith(ePend, "/pending", { id: sP.id }, sP.token); // clear welcome
  for (let i = 0; i < 15; i++) kvPend.st.set("pend:" + sP.id + ":" + String(i).padStart(3, "0"), JSON.stringify({ title: "T", body: "m" + i }));
  const batch1 = await (await postWith(ePend, "/pending", { id: sP.id }, sP.token)).json();
  const batch2 = await (await postWith(ePend, "/pending", { id: sP.id }, sP.token)).json();
  ok("takePending returns 10 then 5 without silently discarding overflow alerts", batch1.items.length === 10 && batch2.items.length === 5);

  // Round-robin MAX_LOOKUPS fairness: 1 heavy subscriber (10 txs) + 5 light subscribers (1 tx each) under MAX_LOOKUPS=10 -> all 5 light subscribers get checked
  const kvFair = kvStore(true), eFair = envWith(kvFair, { MAX_SUBS: "10", MAX_LOOKUPS: "10" });
  const heavyTxs = Array.from({ length: 10 }, (_, i) => ({ t: "tx", v: ("b" + i.toString(16)).padEnd(64, "0") }));
  await subscribeTo(eFair, "https://push.example.test/heavy", heavyTxs);
  const lightTxs = [];
  for (let i = 0; i < 5; i++) {
    const txid = ("c" + i.toString(16)).padEnd(64, "0");
    lightTxs.push(txid);
    await subscribeTo(eFair, "https://push.example.test/light-" + i, [{ t: "tx", v: txid }]);
  }
  const lookedUp = new Set();
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async (u, o) => {
    const mTx = /\/api\/tx\/([0-9a-f]{64})\/status/.exec(String(u));
    if (mTx) { lookedUp.add(mTx[1]); return new Response(JSON.stringify({ confirmed: false })); }
    return prevFetch(u, o);
  };
  await worker.run(eFair);
  globalThis.fetch = realFetch;
  ok("round-robin MAX_LOOKUPS ensures all 5 light subscribers get checked despite heavy subscriber",
    lookedUp.size === 10 && lightTxs.every(tx => lookedUp.has(tx)));

  // 8. Optional edge-cached public data proxy routes
  const eProxy = envWith(kvStore(true));
  globalThis.fetch = async (u) => {
    const parsed = new URL(String(u));
    if (parsed.hostname === "api.alternative.me" && parsed.pathname.startsWith("/fng")) return new Response(JSON.stringify({ data: [{ value: "62" }] }), { status: 200 });
    return new Response("unexpected", { status: 500 });
  };
  const pOk = await worker.default.fetch(new Request("https://w.example/proxy/fng", { method: "GET" }), eProxy);
  const pJson = await pOk.json();
  ok("GET /proxy/fng returns allowlisted upstream JSON with cache-control and CORS",
    pOk.status === 200 && pJson.data[0].value === "62" && /max-age=300/.test(pOk.headers.get("cache-control") || "") && pOk.headers.get("access-control-allow-origin") === "https://example.test");
  const p404 = await worker.default.fetch(new Request("https://w.example/proxy/arbitrary-url", { method: "GET" }), eProxy);
  ok("GET /proxy/<unknown> returns 404 (no SSRF)", p404.status === 404);
  const pWild = await worker.default.fetch(new Request("https://w.example/proxy/fng", { method: "GET" }), envWith(kvStore(true), { ALLOWED_ORIGIN: "*" }));
  ok("GET /proxy/fng fails closed with 500 on wildcard ALLOWED_ORIGIN", pWild.status === 500);
  const rlDenied = { limit: async () => ({ success: false }) };
  const pLimited = await worker.default.fetch(new Request("https://w.example/proxy/fng", { method: "GET" }), envWith(kvStore(true), { RL: rlDenied }));
  ok("GET /proxy/fng enforces RL rate limiter with 429", pLimited.status === 429);
  const noPubKey = await subscribeTo(envWith(kvStore(true), { VAPID_PUBLIC_KEY: "" }), "https://push.example.test/nopub", [{ t: "block" }]);
  ok("missing VAPID_PUBLIC_KEY fails closed with 500", noPubKey.status === 500);
  const shortHmac = await subscribeTo(envWith(kvStore(true), { ID_HMAC_SECRET: "too-short-secret" }), "https://push.example.test/short", [{ t: "block" }]);
  ok("short ID_HMAC_SECRET (<32 chars) fails closed with 500", shortHmac.status === 500);
  // Bounded outbound fetch concurrency in run(env)
  const kvConc = kvStore(true), eConc = envWith(kvConc, { MAX_SUBS: "10", MAX_LOOKUPS: "20" });
  let inFlight = 0, peakInFlight = 0;
  globalThis.fetch = async (u, o) => {
    const s = String(u);
    if (/\/api\/tx\/[0-9a-f]{64}\/status/.test(s)) {
      inFlight++; if (inFlight > peakInFlight) peakInFlight = inFlight;
      await new Promise(res => setTimeout(res, 15));
      inFlight--;
      return new Response(JSON.stringify({ confirmed: false }));
    }
    return prevFetch(u, o);
  };
  await subscribeTo(eConc, "https://push.example.test/conc1", Array.from({ length: 10 }, (_, i) => ({ t: "tx", v: ("d" + i.toString(16)).padEnd(64, "0") })));
  await subscribeTo(eConc, "https://push.example.test/conc2", Array.from({ length: 10 }, (_, i) => ({ t: "tx", v: ("e" + i.toString(16)).padEnd(64, "0") })));
  await worker.run(eConc);
  ok("cron run() bounds concurrent outbound fetches to <= 6 (peak " + peakInFlight + ")", peakInFlight > 0 && peakInFlight <= 6);
  globalThis.fetch = realFetch;

  // 9. Audit round-4 regressions: proxy hardening, RL_SUB/REQUIRE_RL, fixed expiresAt, zombie eviction, subrequest/subscriber caps
  // 9a. /proxy/* disables redirects, rejects non-JSON 200, and rejects oversized responses (>2 MiB)
  let proxyRedirectOpt = null;
  globalThis.fetch = async (u, o) => {
    proxyRedirectOpt = o && o.redirect;
    const parsed = new URL(String(u));
    if (parsed.hostname === "api.alternative.me") return new Response(null, { status: 302, headers: { location: "https://evil.test/" } });
    if (parsed.hostname === "api.coingecko.com" && parsed.pathname.startsWith("/api/v3/global")) return new Response("<html>not json</html>", { status: 200 });
    if (parsed.hostname === "www.deribit.com") return new Response('{"big":"' + "a".repeat(2 * 1024 * 1024 + 64) + '"}', { status: 200 });
    return new Response("{}", { status: 404 });
  };
  const pRedir = await worker.default.fetch(new Request("https://w.example/proxy/fng", { method: "GET" }), eProxy);
  const pHtml = await worker.default.fetch(new Request("https://w.example/proxy/coingecko-global", { method: "GET" }), eProxy);
  const pBig = await worker.default.fetch(new Request("https://w.example/proxy/deribit-futures", { method: "GET" }), eProxy);
  ok("GET /proxy/* disables redirects and rejects 3xx, non-JSON 200, and >2MiB bodies with 502",
    proxyRedirectOpt === "manual" && pRedir.status === 502 && pHtml.status === 502 && pBig.status === 502);

  // 9b. RL_SUB rate-limits new /subscribe independently; REQUIRE_RL=1 fails closed with 500 when RL missing
  globalThis.fetch = prevFetch;
  const rlAllow = { limit: async () => ({ success: true }) };
  const subLimited = await subscribeTo(envWith(kvStore(true), { RL: rlAllow, RL_SUB: rlDenied }), "https://push.example.test/rlsub", [{ t: "block" }]);
  const reqRlMissing = await subscribeTo(envWith(kvStore(true), { REQUIRE_RL: "1" }), "https://push.example.test/reqrl", [{ t: "block" }]);
  ok("RL_SUB enforces stricter rate limit (429) on new /subscribe and REQUIRE_RL=1 fails closed (500) when missing",
    subLimited.status === 429 && reqRlMissing.status === 500);

  // 9c. Fixed expiresAt: cron block update preserves remaining TTL (never resets to 60d) and expired records are purged
  const putTtls = new Map();
  const kvTtl = kvStore(true);
  const origTtlPut = kvTtl.put;
  kvTtl.put = async (k, v, opts) => { if (opts && opts.expirationTtl != null) putTtls.set(k, opts.expirationTtl); return origTtlPut(k, v, opts); };
  const eTtl = envWith(kvTtl, { MAX_SUBS: "10" });
  const sTtl = await (await subscribeTo(eTtl, "https://push.example.test/ttl", [{ t: "block" }])).json();
  // Shorten expiresAt to +3600s (1 hour) and trigger cron block rule update
  const recTtl = JSON.parse(kvTtl.st.get("sub:" + sTtl.id));
  recTtl.expiresAt = Math.floor(Date.now() / 1000) + 3600;
  kvTtl.st.set("sub:" + sTtl.id, JSON.stringify(recTtl));
  await worker.run(eTtl);
  const updatedTtl = putTtls.get("sub:" + sTtl.id);
  const recAfterCron = JSON.parse(kvTtl.st.get("sub:" + sTtl.id));
  const expiresAtPreserved = recAfterCron.expiresAt === recTtl.expiresAt;
  // Now expire the record and verify cron purges it
  recAfterCron.expiresAt = Math.floor(Date.now() / 1000) - 10;
  kvTtl.st.set("sub:" + sTtl.id, JSON.stringify(recAfterCron));
  await worker.run(eTtl);
  ok("cron rule updates preserve fixed expiresAt TTL and expired records are deleted",
    updatedTtl > 0 && updatedTtl <= 3600 && expiresAtPreserved && !kvTtl.st.has("sub:" + sTtl.id));

  // 9d. Zombie push eviction after 5 consecutive non-2xx push failures
  const kvZom = kvStore(true), eZom = envWith(kvZom, { MAX_SUBS: "10" });
  const sZom = await (await subscribeTo(eZom, "https://push.example.test/zombie", [{ t: "block" }])).json();
  let curHeight = 900010;
  globalThis.fetch = async (u, o) => {
    const parsed = new URL(String(u));
    if (parsed.hostname === "mempool.space" && parsed.pathname.endsWith("/blocks/tip/height")) return new Response(String(curHeight));
    if (parsed.hostname === "push.example.test" && parsed.pathname === "/zombie") return new Response(null, { status: 500 });
    return prevFetch(u, o);
  };
  await worker.run(eZom); // records baseline block height (no push yet)
  for (let i = 0; i < 4; i++) { curHeight++; await worker.run(eZom); }
  const stillAliveAt4 = kvZom.st.has("sub:" + sZom.id) && JSON.parse(kvZom.st.get("sub:" + sZom.id)).failCount === 4;
  curHeight++; await worker.run(eZom);
  const evictedAt5 = !kvZom.st.has("sub:" + sZom.id) && ![...kvZom.st.keys()].some(k => k.includes(sZom.id));
  ok("zombie subscription is evicted after 5 consecutive failed pushes (4 fails kept, 5th deleted)", stillAliveAt4 && evictedAt5);

  // 9e. Per-run MAX_SUBREQUESTS and MAX_SUBS_PER_RUN caps prevent exceeding Cloudflare subrequest limits without losing deferred one-shots
  globalThis.fetch = prevFetch;
  const kvCap = kvStore(true), eCap = envWith(kvCap, { MAX_SUBS: "10", MAX_SUBREQUESTS: "5" });
  const capSubs = [];
  for (let i = 0; i < 4; i++) {
    const s = await (await subscribeTo(eCap, "https://push.example.test/cap-" + i, [{ t: "price", dir: "above", v: 70000 }])).json();
    capSubs.push(s);
  }
  let runFetches = 0;
  globalThis.fetch = async (u, o) => { runFetches++; return prevFetch(u, o); };
  await worker.run(eCap);
  const firstRunFetches = runFetches;
  const remainingRulesAfter1 = capSubs.filter(s => JSON.parse(kvCap.st.get("sub:" + s.id)).rules.length > 0).length;
  await worker.run(eCap);
  const remainingRulesAfter2 = capSubs.filter(s => JSON.parse(kvCap.st.get("sub:" + s.id)).rules.length > 0).length;
  ok("MAX_SUBREQUESTS caps per-cron fetches (<=5) and preserves deferred one-shot rules for next tick",
    firstRunFetches <= 5 && remainingRulesAfter1 === 2 && remainingRulesAfter2 === 0);

  globalThis.fetch = prevFetch;
  const kvSubCap = kvStore(true), eSubCap = envWith(kvSubCap, { MAX_SUBS: "10", MAX_SUBS_PER_RUN: "2" });
  for (let i = 0; i < 5; i++) await subscribeTo(eSubCap, "https://push.example.test/subcap-" + i, [{ t: "price", dir: "above", v: 70000 }]);
  let pushCallsSubCap = 0;
  globalThis.fetch = async (u, o) => { const p = new URL(String(u)); if (p.hostname === "push.example.test" && p.pathname.startsWith("/subcap-")) pushCallsSubCap++; return prevFetch(u, o); };
  await worker.run(eSubCap);
  ok("MAX_SUBS_PER_RUN caps subscribers evaluated per cron tick (<=2)", pushCallsSubCap === 2);

  // 10. Audit round-5 regressions: push endpoint canonicalization & fragment rejection, batched/capped pending KV writes, addr cooldown, headers, MAX_SUBS=0, cron get() redirect/size guard
  globalThis.fetch = prevFetch;
  const fragRes = await subscribeTo(envWith(kvStore(true), { MAX_SUBS: "5" }), "https://push.example.test/dev#frag1", [{ t: "block" }]);
  ok("POST /subscribe rejects push endpoints containing URL fragments (#...)", fragRes.status === 400 && !pushEndpointOk("https://fcm.googleapis.com/fcm/send/x#1"));

  const kvCanon = kvStore(true), eCanon = envWith(kvCanon, { MAX_SUBS: "5" });
  const c1 = await subscribeTo(eCanon, "https://push.example.test/canon", [{ t: "block" }]);
  const c1Body = await c1.json();
  // Uppercase host and explicit :443 must hash to the exact same subId (401 without token, 200 with token, still 1 KV sub)
  const c2Unauth = await subscribeTo(eCanon, "https://PUSH.EXAMPLE.TEST:443/canon", [{ t: "block" }]);
  const c2Auth = await subscribeTo(eCanon, "https://PUSH.EXAMPLE.TEST:443/canon", [{ t: "block" }, { t: "height", v: 999999 }], c1Body.token);
  const subKeysCanon = [...kvCanon.st.keys()].filter(k => k.startsWith("sub:"));
  ok("uppercase host and :443 canonicalize to the same subId (cannot bypass auth or MAX_SUBS)",
    c1.status === 200 && c2Unauth.status === 401 && c2Auth.status === 200 && subKeysCanon.length === 1 &&
    JSON.parse(kvCanon.st.get(subKeysCanon[0])).subscription.endpoint === "https://push.example.test/canon");

  // Response security headers (cache-control: no-store + x-content-type-options: nosniff) and MAX_SUBS=0 pause
  ok("Worker JSON responses set cache-control: no-store and x-content-type-options: nosniff",
    c1.headers.get("cache-control") === "no-store" && c1.headers.get("x-content-type-options") === "nosniff");
  const zeroCapRes = await subscribeTo(envWith(kvStore(true), { MAX_SUBS: "0" }), "https://push.example.test/zero", [{ t: "block" }]);
  ok("MAX_SUBS=0 cleanly pauses new registrations with 503", zeroCapRes.status === 503);

  // cleanRules coerces non-finite addr.n (Infinity) to 0
  const infAddr = cleanRules([{ t: "addr", v: "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq", n: Infinity }]);
  ok("cleanRules coerces non-finite addr.n (Infinity) to 0", infAddr.length === 1 && infAddr[0].n === 0);

  // Batched addPending writes 1 KV key per tick, takePending splits a 10+5 batch across two reads, and MAX_PEND_KEYS caps unread keys at 20
  const kvBatch = kvStore(true), eBatch = envWith(kvBatch, { MAX_SUBS: "10" });
  const batchRules = Array.from({ length: 10 }, (_, i) => ({ t: "price", dir: "above", v: 60000 + i }));
  const sB = await (await subscribeTo(eBatch, "https://push.example.test/batch", batchRules)).json();
  await postWith(eBatch, "/pending", { id: sB.id }, sB.token); // drain welcome
  await worker.run(eBatch); // fires all 10 rules -> must write only 1 pend: key!
  const pendKeysAfter10 = [...kvBatch.st.keys()].filter(k => k.startsWith("pend:" + sB.id + ":"));
  const drained10 = await (await postWith(eBatch, "/pending", { id: sB.id }, sB.token)).json();
  // Seed two batched keys (8 + 7 = 15 items) and verify takePending returns 10 then 5
  kvBatch.st.set("pend:" + sB.id + ":001", JSON.stringify(Array.from({ length: 8 }, (_, i) => ({ title: "A", body: "a" + i }))));
  kvBatch.st.set("pend:" + sB.id + ":002", JSON.stringify(Array.from({ length: 7 }, (_, i) => ({ title: "B", body: "b" + i }))));
  const split1 = await (await postWith(eBatch, "/pending", { id: sB.id }, sB.token)).json();
  const split2 = await (await postWith(eBatch, "/pending", { id: sB.id }, sB.token)).json();
  // Seed 20 unread keys and verify a new tick does not exceed MAX_PEND_KEYS (20)
  for (let i = 0; i < 20; i++) kvBatch.st.set("pend:" + sB.id + ":cap" + String(i).padStart(2, "0"), JSON.stringify([{ title: "C", body: "c" + i }]));
  await subscribeTo(eBatch, "https://push.example.test/batch", [{ t: "price", dir: "above", v: 60000 }], sB.token);
  await worker.run(eBatch);
  const pendKeysCapped = [...kvBatch.st.keys()].filter(k => k.startsWith("pend:" + sB.id + ":")).length;
  ok("batched addPending writes 1 KV key per tick, takePending splits batches 10 then 5, and caps unread keys at 20",
    pendKeysAfter10.length === 1 && drained10.items.length === 10 && split1.items.length === 10 && split2.items.length === 5 && pendKeysCapped === 20);

  // Per-address cooldown suppresses rapid repeat pushes while still advancing tx count n, then fires again after cooldown
  const cRule = [{ t: "addr", v: "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq", n: 1 }];
  const ev1 = evaluate(cRule, { addr: { bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq: 2 } }, 10000);
  const ev2 = evaluate(ev1.keep, { addr: { bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq: 3 } }, 10060);
  const ev3 = evaluate(ev2.keep, { addr: { bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq: 4 } }, 10601);
  ok("addr rule cooldown suppresses rapid repeat pushes while updating count, then fires after 600s",
    ev1.fired.length === 1 && ev2.fired.length === 0 && ev2.keep[0].n === 3 && ev3.fired.length === 1 && ev3.keep[0].n === 4);

  // Cron get() enforces redirect:manual so redirecting upstream APIs are ignored rather than followed
  let cronRedirectOpt = null;
  globalThis.fetch = async (u, o) => {
    const parsed = new URL(String(u));
    if (parsed.hostname === "api.kraken.com") { cronRedirectOpt = o && o.redirect; return new Response(null, { status: 302, headers: { location: "https://evil.test/" } }); }
    return prevFetch(u, o);
  };
  const kvRed = kvStore(true), eRed = envWith(kvRed, { MAX_SUBS: "5" });
  await subscribeTo(eRed, "https://push.example.test/cronredir", [{ t: "price", dir: "above", v: 1 }]);
  await worker.run(eRed);
  const redirRuleStillPending = JSON.parse(kvRed.st.get([...kvRed.st.keys()].find(k => k.startsWith("sub:")))).rules.length === 1;
  ok("cron get() enforces redirect:manual and ignores 3xx upstream responses", cronRedirectOpt === "manual" && redirRuleStillPending);
  globalThis.fetch = realFetch;

  let bad = 0; checks.forEach(([n, c]) => { console.log((c ? "ok   " : "FAIL ") + n); if (!c) bad++; });
  process.exit(bad ? 1 : 0);
})();
