# Security

If you find a security problem, please report it privately through the
"Report a vulnerability" button on the Security tab of this repository.
Please don't open a public issue for it.

Bitline reads public market data. It has no accounts and no logins, and it
has no server of its own that collects anything about visitors. Settings,
price alerts, the portfolio and any wallet keys (xpubs) are stored only in
the visitor's own browser.

What does leave the browser:

- Market and chain data is requested from the third-party services listed in
  the README (mempool.space, Kraken and others), which can see the visitor's
  IP address.
- Addresses added to the watchlist, and the addresses derived from a wallet
  key, are looked up on mempool.space, which can therefore link them to the
  visitor. Private keys (xprv, yprv, zprv, WIF) are refused and cleared.
- Push alerts, if the visitor turns them on, register the browser's push
  endpoint and the alert rules with the Cloudflare Worker the site owner
  deploys. If you turn on background alerts for a followed wallet, up to 13
  of its derived addresses are included in those alert rules. Nothing else is
  sent to it.

Deployment note: if you self-host Bitline and store xpubs, portfolio data, or
enable background push alerts, serve it from its own dedicated domain or
subdomain rather than a shared `<user>.github.io` origin. Browsers share
`localStorage`, `caches` (including the push bearer token cache), and
same-origin framing/navigation across every path on the same origin. When
serving via Cloudflare Pages/Workers or another host that supports `_headers`,
`index.html` stays non-frameable (`X-Frame-Options: DENY`,
`frame-ancestors 'none'`) while read-only widgets are served from `embed.html`.
