/* Background alerts & optional edge cache. Leave both empty to keep alerts in-tab only.
   Deployed Cloudflare Worker in /worker (free tier). */
(typeof window !== "undefined" ? window : self).BITLINE_PUSH = {
  url: "https://bitline-alerts.tnbassfishin.workers.dev",
  publicKey: "BOOzQiYHNdxN8pmbxLridGQxlpOCWSlBMY911MhHcv14e6Ki9sa889cUoPuBo6BT0BVozLmjhNBEna6Ebwop07Y"
};
