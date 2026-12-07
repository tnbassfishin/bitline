# Clawback

Discreet time-delayed vaults with pre-signed emergency clawback, as a single offline HTML file.

The standalone `clawback.html` is generated from `src/`. Edit the sources, then rebuild.

```
src/index.html      page markup, with {{style}} and {{script:NAME}} placeholders
src/styles.css      design system and layout
src/js/jsqr.js      vendored QR scanner (third-party)
src/js/qr.js        QR code generator
src/js/crypto.js    SHA-256, RIPEMD-160, secp256k1, RFC 6979 ECDSA, Base58Check
src/js/vault.js     CSV clawback vault and BIP-174 PSBT engine
src/js/airgap.js    camera scanner, BBQr animator, file I/O
src/js/watchtower.js watch-only Esplora monitor and broadcaster
src/js/app.js       UI controller
build.js            bundles src/ into clawback.html
```

```bash
node build.js          # regenerate clawback.html
node build.js --check  # fail if clawback.html is out of date
```

The first build was verified byte-for-byte identical to the original single-file release.
No dependencies, no network needed to build or run.
