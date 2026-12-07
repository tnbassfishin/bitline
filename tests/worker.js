/* Tests the background-alert Worker's logic: rule checks, input cleaning and VAPID signing. No network needed. */
const path = require("path");
(async () => {
  const { evaluate, cleanRules, neededState, cheapness, feeFor, pushEndpointOk } = await import(path.join(__dirname, "../worker/src/rules.mjs"));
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
  ok("rules are capped", cleanRules(Array.from({ length: 200 }, () => ({ t: "block" }))).length === 50);
  const need = neededState([{ t: "tx", v: id }, { t: "tx", v: id }, { t: "addr", v: "x" }]); ok("needed state dedupes", need.tx.length === 1 && need.addr.length === 1);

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
  const many = cleanRules([{ t: "block" }, ...Array.from({ length: 12 }, (_, i) => ({ t: "tx", v: i.toString(16).padStart(64, "0") })), ...Array.from({ length: 36 }, () => ({ t: "addr", v: "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq", n: 0 }))]);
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
    u = String(u);
    if (u.includes("kraken.com")) return new Response(JSON.stringify({ result: { XXBTZUSD: { c: ["71000", "1"] } } }));
    if (u.includes("fees/recommended")) return new Response(JSON.stringify({ fastestFee: 12 }));
    if (u.includes("blocks/tip/height")) return new Response("900001");
    if (u.includes("push.example.test")) { pushes.push({ u, o }); return new Response(null, { status: /\/fake/.test(u) ? 404 : 201 }); }
    return new Response("{}", { status: 404 });
  };
  const sub = await worker.default.fetch(new Request("https://w.test/subscribe", { method: "POST", headers: { origin: "https://example.test" }, body: JSON.stringify({ subscription: { endpoint: "https://push.example.test/abc" }, rules: [{ t: "price", dir: "above", v: 70000 }, { t: "block" }] }) }), env);
  const sid = (await sub.json()).id, id2 = sid;
  ok("subscribe stores a record", /^[0-9a-f]{32}$/.test(sid) && store.has("sub:" + sid));
  ok("cors header uses the allowed origin", sub.headers.get("access-control-allow-origin") === "https://example.test");
  ok("a new device is confirmed with one push to its address", pushes.length === 1 && pushes[0].u === "https://push.example.test/abc");
  const hello = await (await worker.default.fetch(new Request("https://w.test/pending?id=" + sid), env)).json();
  ok("the confirmation push shows a welcome message", hello.items.length === 1 && /Background alerts are on/.test(hello.items[0].body));
  await worker.run(env);
  ok("a due rule sends one empty push with a VAPID header", pushes.length === 2 && /^vapid t=/.test(pushes[1].o.headers.Authorization) && pushes[1].o.body === undefined);
  const pend = await (await worker.default.fetch(new Request("https://w.test/pending?id=" + sid), env)).json();
  ok("pending returns the message once", pend.items.length === 1 && /rose above \$70,000/.test(pend.items[0].body));
  const again = await (await worker.default.fetch(new Request("https://w.test/pending?id=" + sid), env)).json();
  ok("pending is cleared after reading", again.items.length === 0);
  await worker.run(env);
  ok("a fired one-shot rule does not fire twice", pushes.length === 2);
  const bad2 = await worker.default.fetch(new Request("https://w.test/subscribe", { method: "POST", headers: { origin: "https://example.test" }, body: JSON.stringify({ subscription: { endpoint: "http://insecure.test" }, rules: [] }) }), env);
  ok("non-https endpoints are refused", bad2.status === 400);
  await worker.default.fetch(new Request("https://w.test/unsubscribe", { method: "POST", headers: { origin: "https://example.test" }, body: JSON.stringify({ id: sid }) }), env);
  ok("unsubscribe deletes the record", !store.has("sub:" + sid));
  // abuse limits
  const post = (path, body, origin = "https://example.test") => worker.default.fetch(new Request("https://w.test" + path, { method: "POST", headers: origin ? { origin } : {}, body: JSON.stringify(body) }), env);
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
    list: async ({ prefix, limit = 1000 }) => { if (strictLimit && limit > 1000) throw new Error("Invalid key_count_limit of " + limit); const keys = [...st.keys()].filter(k => k.startsWith(prefix)).sort().slice(0, limit).map(name => ({ name })); if (hook) { const f = hook; hook = null; await f(); } return { keys, list_complete: true }; } }; }; // the hook runs after the first read, before the caller writes
  const envWith = (SUBS, extra = {}) => ({ ...env, SUBS, ...extra });
  const subscribeTo = (e, endpoint, rules) => worker.default.fetch(new Request("https://w.test/subscribe", { method: "POST", headers: { origin: "https://example.test" }, body: JSON.stringify({ subscription: { endpoint }, rules }) }), e);
  // 1. KV list() refuses a limit over 1000; the default MAX_SUBS of 1000 used to ask for 1001 and fail every subscribe
  const kv1 = kvStore(true);
  for (const max of ["1000", undefined, "5000"]) ok("subscribe works with MAX_SUBS=" + max + " under KV's 1000-key list limit", (await subscribeTo(envWith(kv1, { MAX_SUBS: max }), "https://push.example.test/limit-" + max, [{ t: "block" }])).status === 200);
  // 2. A made-up push address is refused by the push service and takes no place
  const kv2 = kvStore(true), e2 = envWith(kv2, { MAX_SUBS: "2" });
  const fake = await subscribeTo(e2, "https://push.example.test/fake-1", [{ t: "price", dir: "above", v: 999999998 }]);
  ok("a push address the push service refuses is not stored", fake.status === 400 && ![...kv2.st.keys()].some(k => k.startsWith("sub:") || k.startsWith("pend:")));
  for (let i = 0; i < 5; i++) await subscribeTo(e2, "https://push.example.test/fake-" + (i + 2), [{ t: "price", dir: "above", v: 999999998 }]);
  ok("made-up addresses can't fill the device cap", (await subscribeTo(e2, "https://push.example.test/real-user", [{ t: "block" }])).status === 200);
  // 3. A /pending read that overlaps a cron run must not bring back a one-shot rule that just fired
  const kv3 = kvStore(true), e3 = envWith(kv3, { MAX_SUBS: "10" });
  const id3 = (await (await subscribeTo(e3, "https://push.example.test/race", [{ t: "price", dir: "above", v: 70000 }])).json()).id;
  await worker.default.fetch(new Request("https://w.test/pending?id=" + id3), e3); // the welcome message
  const p0 = pushes.length;
  kv3.setHook(() => worker.run(e3)); // the cron runs after /pending's first read and before its writes
  const raced = await (await worker.default.fetch(new Request("https://w.test/pending?id=" + id3), e3)).json();
  const late = raced.items.length ? raced : await (await worker.default.fetch(new Request("https://w.test/pending?id=" + id3), e3)).json();
  ok("the fired alert is still delivered after the overlap", late.items.some(x => /rose above/.test(x.body)));
  await worker.run(e3);
  ok("a one-shot alert fires once even when /pending overlaps the cron", pushes.length - p0 === 1 && !JSON.parse(kv3.st.get("sub:" + id3)).rules.length);
  // 4. Unsubscribe also removes waiting messages
  await subscribeTo(e3, "https://push.example.test/race", [{ t: "price", dir: "above", v: 70000 }]);
  await worker.run(e3);
  await worker.default.fetch(new Request("https://w.test/unsubscribe", { method: "POST", headers: { origin: "https://example.test" }, body: JSON.stringify({ id: id3 }) }), e3);
  ok("unsubscribe removes the record and its waiting messages", ![...kv3.st.keys()].some(k => k.includes(id3)));
  globalThis.fetch = realFetch;

  let bad = 0; checks.forEach(([n, c]) => { console.log((c ? "ok   " : "FAIL ") + n); if (!c) bad++; });
  process.exit(bad ? 1 : 0);
})();
