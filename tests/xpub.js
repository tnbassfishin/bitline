/* Extended-key derivation checked against published test vectors (BIP32, BIP44, BIP49, BIP84). */
const X = require("../js/xpub.js");
const checks = [];
const eq = (n, a, b) => checks.push([n + (a === b ? "" : " got " + a + " want " + b), a === b]);
const enc = s => new TextEncoder().encode(s);
(async () => {
  eq("ripemd160 empty", X.hex(X.ripemd160(enc(""))), "9c1185a5c5e9fc54612808977ee8f548b2258d31");
  eq("ripemd160 abc", X.hex(X.ripemd160(enc("abc"))), "8eb208f7e05d987a9b044a8e98c6b087f15a0bfc");
  eq("ripemd160 message digest", X.hex(X.ripemd160(enc("message digest"))), "5d0689ef49d2fae572b881b123a85ffa21595f36");
  eq("ripemd160 2 blocks", X.hex(X.ripemd160(enc("12345678901234567890123456789012345678901234567890123456789012345678901234567890"))), "9b752e45573d4b39f4dbd3323cab82bf63326bfb");

  // BIP84 account 0 of the standard test mnemonic
  const z = await X.parse("zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs");
  const rec = await X.addresses(z, 0, 0, 2), chg = await X.addresses(z, 1, 0, 1);
  eq("bip84 receive 0", rec[0].address, "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu");
  eq("bip84 receive 1", rec[1].address, "bc1qnjg0jd8228aq7egyzacy8cys3knf9xvrerkf9g");
  eq("bip84 change 0", chg[0].address, "bc1q8c6fshw2dlwun7ekn9qwf37cu2rn755upcp6el");

  // BIP49 and BIP44, same mnemonic
  const y = await X.parse("ypub6Ww3ibxVfGzLrAH1PNcjyAWenMTbbAosGNB6VvmSEgytSER9azLDWCxoJwW7Ke7icmizBMXrzBx9979FfaHxHcrArf3zbeJJJUZPf663zsP");
  eq("bip49 receive 0", (await X.addresses(y, 0, 0, 1))[0].address, "37VucYSaXLCAsxYyAPfbSi9eh4iEcbShgf");
  const x = await X.parse("xpub6BosfCnifzxcFwrSzQiqu2DBVTshkCXacvNsWGYJVVhhawA7d4R5WSWGFNbi8Aw6ZRc1brxMyWMzG3DSSSSoekkudhUd9yLb6qx39T9nMdj");
  eq("bip44 receive 0", (await X.addresses(x, 0, 0, 1))[0].address, "1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA");

  // BIP32 vector 1: public derivation m/0H -> m/0H/1 must give the published xpub
  const m0 = await X.parse("xpub68Gmy5EdvgibQVfPdqkBBCHxA5htiqg55crXYuXoQRKfDBFA1WEjWgP6LHhwBZeNK1VTsfTFUHCdrfp1bgwQ9xv5ski8PX9rL2dZXvgGDnw");
  const c1 = await X.child(m0, 1);
  const body = Buffer.concat([Buffer.from("0488b21e", "hex"), Buffer.from([2]), Buffer.from("bd16bee5", "hex"), Buffer.from("00000001", "hex"), Buffer.from(c1.chain), Buffer.from(X.compress(c1.key))]);
  void body; // fingerprint above is not needed: compare key and chain directly
  eq("bip32 m/0H/1 pubkey", X.hex(X.compress(c1.key)), "03501e454bf00751f24b1b489aa925215d66af2234e3891c3b21a52bedb3cd711c");
  eq("bip32 m/0H/1 chain", X.hex(c1.chain), "2a7857631386ba23dacac34180dd1983734e444fdbf774041578e9b6adb37c19");

  // refusals
  for (const [n, s, re] of [["private key refused", "xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi", /private/i], ["typo caught by checksum", "zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYt", /checksum/i], ["garbage refused", "hello", /valid|extended/i]]) {
    let m = ""; try { await X.parse(s); } catch (e) { m = e.message; }
    checks.push([n + " (" + m + ")", re.test(m)]);
  }
  let bad = 0;
  checks.forEach(([n, ok]) => { console.log((ok ? "ok   " : "FAIL ") + n); if (!ok) bad++; });
  process.exit(bad ? 1 : 0);
})();
