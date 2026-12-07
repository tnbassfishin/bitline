# Bitline background alerts

Bitline's alerts normally work only while the page is open. This small Cloudflare Worker checks your alerts every minute and sends a web push, so they reach you with the tab closed. It is free to run on Cloudflare's free plan and it is optional: the app works the same without it.

What it stores: for each device that turns it on, the browser's push address and your alert list (price, fee, block height, watched transactions and addresses). Nothing else leaves your browser. Your portfolio never goes near it.

## Set up (about 10 minutes)

You need a free Cloudflare account and Node 20 or newer.

1. Make the two keys:

   ```bash
   node worker/gen-keys.mjs
   ```

2. Create the storage and note the id it prints:

   ```bash
   cd worker
   npx wrangler kv namespace create SUBS
   ```

3. Edit `worker/wrangler.toml`: paste that id, the public key, your email in `VAPID_SUBJECT`, and set `ALLOWED_ORIGIN` to where Bitline is hosted.
4. Store the private key as a secret, then deploy:

   ```bash
   npx wrangler secret put VAPID_PRIVATE_JWK
   npx wrangler deploy
   ```

5. In the app, edit `js/push-config.js` with the Worker's address and the public key, and add the Worker's address to `connect-src` in the Content-Security-Policy meta tag in `index.html`.
6. Open Bitline over https, open Alerts and switch on "Also alert me when Bitline is closed".

## How it works

- The browser subscribes to push and sends the subscription and your alert list to `POST /subscribe`. A new device gets one push straight away ("Background alerts are on"). If the push service refuses it, the subscription is not kept.
- A cron runs every minute, reads the price (Kraken), the fastest fee and the block height (mempool.space), and checks each rule. When one fires it stores the message under its own key and sends an empty, signed (VAPID) push.
- The service worker wakes up, asks `GET /pending` what to show, and shows the notification. `/pending` only reads and deletes those message keys; it never rewrites the device's rules, so it can't undo what the cron just did. Sending the push empty means no payload encryption is needed.
- Fired one-time alerts are removed. The "every new block" rule keeps going. Records expire after 60 days without an update.

`node tests/worker.js` tests the rule logic, the input cleaning and the signing, and runs the whole flow against a fake store.

## Abuse limits

- Only real web-push services (Google, Mozilla, Apple, Microsoft) are accepted as a push address, so nobody can point your Worker at someone else's website. Stored records are checked again before anything is sent.
- `POST` calls must carry your `ALLOWED_ORIGIN`. Other programs can forge that header, so also enable the rate limiter block in `wrangler.toml` (the commented `[[unsafe.bindings]]` section) and keep `MAX_SUBS` low (1000 at most; that is all one KV list call can count).
- A new subscription only counts once the push service has accepted a push to it, so made-up push addresses can't fill the device cap. Each device can follow at most 10 transactions and 30 addresses, lookups are shared between devices, and `MAX_LOOKUPS` caps how many a single minute may make.
- A device's id is keyed with your private key, so knowing someone's push address does not let you read or clear their alerts.

## Honest limits

- It has not been run against Cloudflare or a real push service from the build environment, only against the fake store and network in the tests. Deploy it and send yourself a test alert first.
- Alerts are checked once a minute, so a fast spike can be missed.
- iPhone and iPad only deliver web push to Bitline once you have added it to the home screen.
