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

  // BIP86 taproot (plain xpub, address type chosen by the caller)
  const t = await X.parse("xpub6BgBgsespWvERF3LHQu6CnqdvfEvtMcQjYrcRzx53QJjSxarj2afYWcLteoGVky7D3UKDP9QyrLprQ3VCECoY49yfdDEHGCtMMj92pReUsQ", "p2tr");
  eq("bip86 receive 0", (await X.addresses(t, 0, 0, 1))[0].address, "bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr");

  // BIP67 sorted multisig vector 1 (P2SH 2-of-2); key order must not matter
  const pk = h => Uint8Array.from(Buffer.from(h, "hex"));
  const k1 = pk("02ff12471208c14bd580709cb2358d98975247d8765f92bc25eab3b2763ed605f8"), k2 = pk("02fe6f0a5a297eb38c391581c4413e084773ea23954d93f7753db7dc0adc188b2f");
  eq("bip67 sorted 2-of-2 p2sh", await X.multiAddress({ wrap: "sh", sorted: true, need: 2 }, [k1, k2]), "39bgKC7RFbpoCRbtD5KEdkYKtNyhpsNa3Z");
  eq("bip67 order independent", await X.multiAddress({ wrap: "sh", sorted: true, need: 2 }, [k2, k1]), "39bgKC7RFbpoCRbtD5KEdkYKtNyhpsNa3Z");
  eq("multisig script bytes", X.hex(X.multiScript({ sorted: true, need: 2 }, [k1, k2])), "5221" + X.hex(k2) + "21" + X.hex(k1) + "52ae");

  // descriptor parsing end to end: 1-of-2 wsh built from two real account keys, with and without path suffixes
  const dz = "zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs", dx = "xpub6BosfCnifzxcFwrSzQiqu2DBVTshkCXacvNsWGYJVVhhawA7d4R5WSWGFNbi8Aw6ZRc1brxMyWMzG3DSSSSoekkudhUd9yLb6qx39T9nMdj";
  const d1 = await X.parse(`wsh(sortedmulti(1,${dz},${dx}))`), d2 = await X.parse(`wsh(sortedmulti(1,${dx}/<0;1>/*,${dz}/<0;1>/*))`);
  const a1 = (await X.addresses(d1, 0, 0, 1))[0].address;
  eq("descriptor: key order and path suffix do not matter", (await X.addresses(d2, 0, 0, 1))[0].address, a1);
  checks.push(["descriptor gives a bech32 script address", /^bc1q[0-9a-z]{58}$/.test(a1)]);
  const d3 = await X.parse(`sh(wsh(sortedmulti(2,${dz},${dx})))`);
  checks.push(["sh(wsh()) gives a 3... address", /^3[1-9A-HJ-NP-Za-km-z]{25,34}$/.test((await X.addresses(d3, 1, 0, 1))[0].address)]);

  // BIP380 descriptor checksums: published vector, and a descriptor with a good and a bad checksum
  eq("descriptor checksum vector", X.descriptorChecksum("raw(deadbeef)"), "89f8spxm");
  const dsc = `wsh(sortedmulti(1,${dz},${dx}))`, good = dsc + "#" + X.descriptorChecksum(dsc);
  checks.push(["descriptor with a correct checksum parses", !!(await X.parse(good)).multi]);
  let cm = ""; try { await X.parse(dsc.replace("sortedmulti(1", "sortedmulti(2") + "#" + X.descriptorChecksum(dsc)); } catch (e) { cm = e.message; }
  checks.push(["descriptor edited after its checksum was made is refused (" + cm + ")", /checksum/i.test(cm)]);

  // refusals
  for (const [n, s, re] of [["private key refused", "xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi", /private/i], ["typo caught by checksum", "zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYt", /checksum/i], ["bad descriptor refused", "wsh(pk(abc))", /Unsupported descriptor/], ["garbage refused", "hello", /valid|extended/i]]) {
    let m = ""; try { await X.parse(s); } catch (e) { m = e.message; }
    checks.push([n + " (" + m + ")", re.test(m)]);
  }
  let lg = ""; const t0 = Date.now(); try { await X.parse("x".repeat(300000)); } catch (e) { lg = e.message; }
  checks.push(["an oversized key is refused at once, not decoded (" + lg + ")", /too long/i.test(lg) && Date.now() - t0 < 500]);
  // Security review regressions
  const crypto = require("crypto");
  const withVersion = (hex) => { const body = Buffer.alloc(78); Buffer.from(hex, "hex").copy(body); const c = crypto.createHash("sha256").update(crypto.createHash("sha256").update(body).digest()).digest(); return X.b58encode(Uint8Array.from([...body, ...c.subarray(0, 4)])); };
  for (const [name, ver] of [["Zprv", "02aa7a99"], ["Yprv", "0295b005"], ["Vprv", "02575048"], ["Uprv", "024285b5"], ["tprv", "04358394"]]) {
    const k = withVersion(ver); let m = "", priv = false;
    try { await X.parse(`wsh(sortedmulti(1,${k},${dx}))`); } catch (e) { m = e.message; priv = !!e.privateKey; }
    checks.push([name + " inside a descriptor gets the private-key warning (" + k.slice(0, 4) + ")", priv && /private key/i.test(m)]);
  }
  let threw = false, ret;
  try { ret = X.parse(`wsh(sortedmulti(1,${dz}/1/*,${dx}))`); } catch (e) { threw = true; }
  let why = ""; if (ret) await ret.catch(e => { why = e.message; });
  checks.push(["an unsupported key comes back as a rejected promise, not a thrown error", !threw && /Unsupported key/.test(why)]);
  for (const d of [`sh(wsh(sortedmulti(1,${dz},${dx}))`, `wsh(sortedmulti(1,${dz},${dx})))`, `sh(sortedmulti(1,${dz},${dx})))`]) {
    let m = ""; try { await X.parse(d); } catch (e) { m = e.message; }
    checks.push(["unbalanced brackets are refused (" + d.slice(0, 6) + "… " + (d.match(/\)/g) || []).length + " closing)", /Unsupported descriptor/.test(m)]);
  }
  const orig = `wsh(sortedmulti(1,[d34db33f/48h/0h/0h/2h]${dz}/<0;1>/*,[a0b1c2d3/48'/0'/0'/2']${dx}/<0;1>/*))`;
  const withOrigin = await X.parse(orig + "#" + X.descriptorChecksum(orig));
  checks.push(["key origins are read past and give the same addresses", (await X.addresses(withOrigin, 0, 0, 1))[0].address === (await X.addresses(d1, 0, 0, 1))[0].address]);

  // Additional audit regressions
  const zAsTr = await X.parse(dz, "p2tr");
  checks.push(["zpub ignores plain-xpub address-type override", zAsTr.type === "p2wpkh"]);
  const yAsTr = await X.parse("ypub6Ww3ibxVfGzLrAH1PNcjyAWenMTbbAosGNB6VvmSEgytSER9azLDWCxoJwW7Ke7icmizBMXrzBx9979FfaHxHcrArf3zbeJJJUZPf663zsP", "p2tr");
  checks.push(["ypub ignores plain-xpub address-type override", yAsTr.type === "p2sh-p2wpkh"]);
  const customPriv = withVersion("019d9cfe"); // unknown version bytes with b[45] === 0x00
  let cpErr = null; try { await X.parse(customPriv); } catch (e) { cpErr = e; }
  checks.push(["extended private key with unlisted version (0x00 prefix) triggers privateKey warning", !!(cpErr && cpErr.privateKey)]);
  let idxBad = true;
  for (const badIdx of [-1, 1.5, 0x80000000, 0xffffffff]) {
    let rejected = false;
    try { await X.child(z, badIdx); } catch (e) { rejected = /Invalid child index/.test(e.message); }
    if (!rejected) idxBad = false;
  }
  checks.push(["child() rejects negative, non-integer, and hardened indices", idxBad]);
  checks.push(["normalizeAddress validates checksums and rejects malformed addresses",
    X.normalizeAddress("bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq") === "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq" &&
    X.normalizeAddress("BC1QAR0SRRR7XFKVY5L643LYDNW9RE59GTZZWF5MDQ") === "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq" &&
    X.normalizeAddress("1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA") === "1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA" &&
    X.normalizeAddress("bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr") === "bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr" &&
    !X.normalizeAddress("bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdr") &&
    !X.normalizeAddress("Bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq") &&
    !X.normalizeAddress("1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabB") &&
    !X.normalizeAddress("1OlI00000000000000000000000000000")
  ]);

  // Security audit round-2 & round-3 regressions
  let dupErr = ""; try { await X.parse(`wsh(sortedmulti(1,${dz},${dz}))`); } catch (e) { dupErr = e.message; }
  checks.push(["duplicate keys in multisig descriptor are refused", /Duplicate key/i.test(dupErr)]);
  const dzAsXpub = (() => {
    const body = Buffer.from(X.b58decode(dz).subarray(0, 78));
    Buffer.from("0488b21e", "hex").copy(body, 0); // same key/chain re-encoded as xpub
    const c = crypto.createHash("sha256").update(crypto.createHash("sha256").update(body).digest()).digest();
    return X.b58encode(Uint8Array.from([...body, ...c.subarray(0, 4)]));
  })();
  let crossDupErr = ""; try { await X.parse(`wsh(sortedmulti(2,${dz},${dzAsXpub}))`); } catch (e) { crossDupErr = e.message; }
  checks.push(["cross-prefix duplicate keys (zpub + xpub of same key) in multisig descriptor are refused", /Duplicate key/i.test(crossDupErr)]);
  let mixedErr = ""; try { await X.parse(`wsh(sortedmulti(1,${dx}/0/*,${dz}/<0;1>/*))`); } catch (e) { mixedErr = e.message; }
  checks.push(["mixed /0/* and /<0;1>/* derivation suffixes in multisig descriptor are refused", /Inconsistent derivation/i.test(mixedErr)]);
  const recvOnlyDesc = await X.parse(`wsh(sortedmulti(1,${dz}/0/*,${dx}/0/*))`);
  let chgRefused = false; try { await X.addresses(recvOnlyDesc, 1, 0, 1); } catch (e) { chgRefused = /receive-only/i.test(e.message); }
  checks.push(["all /0/* descriptor is marked recvOnly and refuses change derivation while /<0;1>/* is not", recvOnlyDesc.recvOnly === true && chgRefused && d1.recvOnly === false && d2.recvOnly === false]);
  let badCkPriv = null;
  try { await X.parse(`wsh(sortedmulti(1,xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi,${dx}))#00000000`); } catch (e) { badCkPriv = e; }
  checks.push(["private key inside descriptor with bad checksum still triggers privateKey error", !!(badCkPriv && badCkPriv.privateKey)]);
  const badDepth0 = (() => {
    const body = Buffer.from(X.b58decode(dx).subarray(0, 78));
    body[4] = 0; body[5] = 1; // depth=0 with non-zero parent fingerprint violates BIP32
    const c = crypto.createHash("sha256").update(crypto.createHash("sha256").update(body).digest()).digest();
    return X.b58encode(Uint8Array.from([...body, ...c.subarray(0, 4)]));
  })();
  let d0Rejected = false; try { await X.parse(badDepth0); } catch (e) { d0Rejected = true; }
  checks.push(["BIP32 depth-0 key with non-zero parent fingerprint is rejected", d0Rejected]);

  let bad = 0;
  checks.forEach(([n, ok]) => { console.log((ok ? "ok   " : "FAIL ") + n); if (!ok) bad++; });
  process.exit(bad ? 1 : 0);
})();
