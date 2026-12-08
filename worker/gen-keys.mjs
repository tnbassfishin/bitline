// Run once: node worker/gen-keys.mjs  . Writes private secrets to 0600 files (ignored by git) and prints the public key.
import { writeFileSync, chmodSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const { privateKey, publicKey } = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const jwk = await crypto.subtle.exportKey("jwk", privateKey);
const raw = new Uint8Array(await crypto.subtle.exportKey("raw", publicKey));
const b64u = btoa(String.fromCharCode(...raw)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const hmacSecret = [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, "0")).join("");

console.log("VAPID_PUBLIC_KEY (goes in js/push-config.js and worker/wrangler.toml):\n" + b64u + "\n");
if (process.argv.includes("--stdout")) {
  console.log("VAPID_PRIVATE_JWK:\n" + JSON.stringify(jwk) + "\n");
  console.log("ID_HMAC_SECRET:\n" + hmacSecret);
} else {
  const dir = dirname(fileURLToPath(import.meta.url));
  const vapidFile = join(dir, ".vapid-private.jwk");
  const hmacFile = join(dir, ".id-hmac.secret");
  writeFileSync(vapidFile, JSON.stringify(jwk) + "\n", { mode: 0o600 });
  chmodSync(vapidFile, 0o600);
  writeFileSync(hmacFile, hmacSecret + "\n", { mode: 0o600 });
  chmodSync(hmacFile, 0o600);
  console.log("Wrote private secrets with mode 0600 (do not commit):");
  console.log("  " + vapidFile);
  console.log("  " + hmacFile + "\n");
  console.log("Upload them to Cloudflare without pasting through your clipboard:");
  console.log("  cd worker");
  console.log("  npx wrangler secret put VAPID_PRIVATE_JWK < .vapid-private.jwk");
  console.log("  npx wrangler secret put ID_HMAC_SECRET < .id-hmac.secret");
  console.log("  rm .vapid-private.jwk .id-hmac.secret");
}
