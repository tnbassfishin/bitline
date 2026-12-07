// Run once: node worker/gen-keys.mjs  . Prints the two values the Worker and the app need.
const { privateKey, publicKey } = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const jwk = await crypto.subtle.exportKey("jwk", privateKey);
const raw = new Uint8Array(await crypto.subtle.exportKey("raw", publicKey));
const b64u = btoa(String.fromCharCode(...raw)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
console.log("VAPID_PUBLIC_KEY (goes in js/push-config.js and the Worker):\n" + b64u + "\n");
console.log("VAPID_PRIVATE_JWK (secret, only for the Worker: wrangler secret put VAPID_PRIVATE_JWK):\n" + JSON.stringify(jwk));
