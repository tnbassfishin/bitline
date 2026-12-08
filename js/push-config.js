/* Background alerts. Leave both empty to keep alerts in-tab only.
   After deploying the Worker in /worker, put its address and public key here, and add the address to connect-src in index.html. */
(typeof window !== "undefined" ? window : self).BITLINE_PUSH = { url: "", publicKey: "" };
