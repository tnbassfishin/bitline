# Bitline background alerts

Bitline's alerts normally work only while the page is open. This small Cloudflare Worker checks your alerts every minute and sends a web push, so they reach you with the tab closed. It is free to run on Cloudflare's free plan and it is optional: the app works the same without it.

What it stores: for each device that turns it on, the browser's push address and your alert list (price, fee, block height, watched transactions and addresses). Nothing else leaves your browser. Your portfolio never goes near it.

## Set up (about 10 minutes)

You need a free Cloudflare account and Node 20 or newer.

1. Make the keys (writes private secrets to `0600` files ignored by git):

   ```bash
   node worker/gen-keys.mjs
   ```

2. Install the pinned Wrangler CLI from the committed lockfile, create the storage, and note the id it prints:

   ```bash
   cd worker
   npm ci
   npx --no-install wrangler kv namespace create SUBS
   ```

3. Edit `worker/wrangler.toml`: paste that id, the public key, your email in `VAPID_SUBJECT`, and set `ALLOWED_ORIGIN` to where Bitline is hosted (prefer a dedicated domain/subdomain rather than a shared `<user>.github.io` origin). On Cloudflare's Free plan (50 subrequests per invocation), lower `MAX_SUBREQUESTS` to `"45"` and `MAX_LOOKUPS` to `"25"`.
4. Store the private secrets directly from the generated files, delete the local files, then deploy:

   ```bash
   npx --no-install wrangler secret put VAPID_PRIVATE_JWK < .vapid-private.jwk
   npx --no-install wrangler secret put ID_HMAC_SECRET < .id-hmac.secret
   rm .vapid-private.jwk .id-hmac.secret
   npx --no-install wrangler deploy
   ```

5. In the app, edit `js/push-config.js` with the Worker's address and the public key, and add the Worker's address to `connect-src` in the Content-Security-Policy meta tag in `index.html`.
6. Open Bitline over https, open Alerts and switch on "Also alert me when Bitline is closed".

## How it works

- The browser subscribes to push and sends the subscription and your alert list to `POST /subscribe`. A new device gets one push straight away ("Background alerts are on"). If the push service refuses it, the subscription is not kept. On success, the Worker returns `{ id, token }` once; the device sends `Authorization: Bearer <token>` on all subsequent rule updates, `POST /pending` reads, and `POST /unsubscribe` calls.
- A cron runs every minute, reads the price (Kraken), the fastest fee and the block height (mempool.space), and checks each rule in randomized subscriber order. When one fires it stores the message under its own key and sends an empty, signed (VAPID) push.
- The service worker wakes up, calls authenticated `POST /pending` with its bearer token to fetch what to show, and shows the notification. `/pending` only reads and deletes those message keys; it never rewrites the device's rules, so it can't undo what the cron just did. Sending the push empty means no payload encryption is needed.
- Fired one-time alerts are removed. The "every new block" rule keeps going. Records carry a fixed 60-day `expiresAt` timestamp refreshed only when the user updates rules via `/subscribe` (never extended by cron ticks), and zombie endpoints are evicted after 5 consecutive failed pushes.
- Optional edge-cached public JSON proxy: `GET /proxy/<feed>` serves strictly allowlisted public feeds (`coingecko-btc`, `coingecko-global`, `fng`, `kraken-ticker`, `deribit-futures`) cached in Cloudflare's edge cache (`caches.default`, 30–300s TTL) with `redirect: "manual"`, a 2 MiB body cap, JSON parse validation, fail-closed `ALLOWED_ORIGIN` CORS, and 404 for unknown paths (no SSRF). Note: Cloudflare's `caches.default` only persists on custom domains/routes (it is a no-op on `*.workers.dev`).

`node tests/worker.js` tests the rule logic, the input cleaning, the signing, the allowlisted proxy routes, and runs the whole flow against a fake store.

## Abuse limits

- Only real web-push services (Google, Mozilla, Apple, Microsoft) are accepted as a push address, HTTP redirects are disabled (`redirect: "manual"`), and outbound pushes enforce an 8-second timeout. Stored records are checked again before anything is sent.
- `POST` calls must carry your `ALLOWED_ORIGIN`, and per-IP rate limiting (`RL` for general calls, stricter `RL_SUB` for new `/subscribe` registrations) is enabled by default in `wrangler.toml` with `REQUIRE_RL = "1"` fail-closed mode. Keep `MAX_SUBS` low (1000 at most; that is all one KV list call can count).
- A new subscription only counts once the push service has accepted a push to it, so made-up push addresses can't fill the device cap. Each device can follow at most 10 unique transactions and 30 unique checksum-valid addresses, lookups are shared fairly round-robin between devices, subscribers are shuffled each minute, and each cron run enforces `MAX_SUBS_PER_RUN` and `MAX_SUBREQUESTS` caps.
- A device's `id` is keyed with `ID_HMAC_SECRET` (or HKDF-derived from the VAPID key scalar if unset), and every update, pending read, and unsubscribe requires the per-device bearer `token` verified in constant time against its stored SHA-256 hash. Knowing a push address is not enough to overwrite, read, or clear someone's alerts.

## Honest limits

- It has not been run against Cloudflare or a real push service from the build environment, only against the fake store and network in the tests. Deploy it and send yourself a test alert first.
- Alerts are checked once a minute, so a fast spike can be missed.
- iPhone and iPad only deliver web push to Bitline once you have added it to the home screen.
- Cloudflare's `caches.default` API requires attaching the Worker to a custom domain route; on `*.workers.dev` every `/proxy/*` call goes upstream.
- Cloudflare Workers Free plan caps outbound subrequests at 50 per invocation (Paid plan: 1000); tune `MAX_SUBREQUESTS` and `MAX_LOOKUPS` in `wrangler.toml` to match your plan.
- Cloudflare KV is eventually consistent (~60s propagation) and has no atomic compare-and-swap, so under a large distributed burst the `MAX_SUBS` cap is approximate. For a high-traffic public deployment requiring strict atomic caps, move subscriber storage to a Cloudflare Durable Object.
