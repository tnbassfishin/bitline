#!/usr/bin/env node
/* Verifies that vendored Lightweight Charts matches both the SRI digest in index.html and the SHA-256 in README.md. */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const vendorPath = path.join(root, "js/vendor/lightweight-charts.standalone.production.js");
const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
const bytes = fs.readFileSync(vendorPath);

const actualSha384 = "sha384-" + crypto.createHash("sha384").update(bytes).digest("base64");
const actualSha256 = crypto.createHash("sha256").update(bytes).digest("hex");

for (const page of ["index.html", "embed.html"]) {
  const pageHtml = fs.readFileSync(path.join(root, page), "utf8");
  const sriMatch = pageHtml.match(/src="js\/vendor\/lightweight-charts\.standalone\.production\.js"[^>]*integrity="(sha384-[^"]+)"/);
  if (!sriMatch || sriMatch[1] !== actualSha384) {
    console.error(`FAIL ${page} SRI mismatch: expected ${actualSha384}, got ${sriMatch ? sriMatch[1] : "missing"}`);
    process.exit(1);
  }
}
if (!readme.includes(actualSha256)) {
  console.error(`FAIL README.md SHA-256 mismatch: expected ${actualSha256}`);
  process.exit(1);
}
console.log("ok   vendored lightweight-charts SRI (SHA-384) in index.html & embed.html and README SHA-256 match");
