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
  visitor. Private keys (xprv, yprv, zprv) are refused.
- Push alerts, if the visitor turns them on, register the browser's push
  endpoint and the alert rules with the Cloudflare Worker the site owner
  deploys. Nothing else is sent to it.
