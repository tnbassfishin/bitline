/* Pure-JS ISO/IEC 18004 QR Code Generator (Alphanumeric & Byte Modes, Versions 1-16, EC Level M) */
(function (global) {
  "use strict";

  const ALNUM_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";

  // Version capacity & RS block specs for Error Correction Level M
  // [version]: [totalCodewords, ecCodewordsPerBlock, group1Blocks, group1DataCW, group2Blocks, group2DataCW]
  const VERSION_SPECS_M = {
    1:  [26,  10, 1, 16, 0, 0],
    2:  [44,  16, 1, 28, 0, 0],
    3:  [70,  26, 1, 44, 0, 0],
    4:  [100, 18, 2, 32, 0, 0],
    5:  [134, 24, 2, 43, 0, 0],
    6:  [172, 16, 4, 27, 0, 0],
    7:  [196, 18, 4, 31, 0, 0],
    8:  [242, 22, 2, 38, 2, 39],
    9:  [292, 22, 3, 36, 2, 37],
    10: [346, 26, 4, 43, 1, 44],
    11: [404, 30, 1, 50, 4, 51],
    12: [466, 22, 6, 36, 2, 37],
    13: [532, 22, 8, 37, 1, 38],
    14: [581, 24, 4, 40, 5, 41],
    15: [655, 24, 5, 41, 5, 42],
    16: [733, 28, 7, 45, 3, 46],
  };

  const MAX_VERSION = 16;

  const ALIGNMENT_CENTERS = {
    1: [],
    2: [6, 18],
    3: [6, 22],
    4: [6, 26],
    5: [6, 30],
    6: [6, 34],
    7: [6, 22, 38],
    8: [6, 24, 42],
    9: [6, 26, 46],
    10: [6, 28, 50],
    11: [6, 30, 54],
    12: [6, 32, 58],
    13: [6, 34, 62],
    14: [6, 26, 46, 66],
    15: [6, 26, 48, 70],
    16: [6, 26, 50, 74],
  };

  // Precomputed 15-bit format strings for EC Level M (00) + mask 0..7
  const FORMAT_BITS_M = [
    0x5412, 0x5125, 0x5e7c, 0x5b4b,
    0x45f9, 0x40ce, 0x4f97, 0x4aa0,
  ];

  // Compute 18-bit Golay BCH(18, 6) version info for versions >= 7
  function versionInfoBits(version) {
    let d = version << 12;
    for (let i = 17; i >= 12; i--) {
      if ((d >> i) & 1) d ^= 0x1f25 << (i - 12);
    }
    return (version << 12) | d;
  }

  // GF(256) with primitive polynomial 0x11d
  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  (function initGF() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function rsGeneratorPoly(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = GF_EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsEncode(data, ecLen) {
    const gen = rsGeneratorPoly(ecLen);
    const buf = new Uint8Array(data.length + ecLen);
    buf.set(data, 0);
    for (let i = 0; i < data.length; i++) {
      const coef = buf[i];
      if (coef !== 0) {
        for (let j = 1; j < gen.length; j++) {
          buf[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    return buf.slice(data.length);
  }

  function utf8Bytes(str) {
    if (typeof TextEncoder !== "undefined") {
      return Array.from(new TextEncoder().encode(str));
    }
    const out = [];
    for (let i = 0; i < str.length; i++) out.push(str.charCodeAt(i) & 0xff);
    return out;
  }

  function isAlphanumeric(str) {
    if (!str.length) return false;
    for (let i = 0; i < str.length; i++) {
      if (ALNUM_CHARS.indexOf(str[i]) < 0) return false;
    }
    return true;
  }

  function chooseVersion(payloadLen, alnum) {
    for (let v = 1; v <= MAX_VERSION; v++) {
      const spec = VERSION_SPECS_M[v];
      const dataCW = spec[2] * spec[3] + spec[4] * spec[5];
      const capBits = dataCW * 8;
      if (alnum) {
        const countBits = v <= 9 ? 9 : 11;
        const needed = 4 + countBits + Math.floor(payloadLen / 2) * 11 + (payloadLen % 2) * 6;
        if (needed <= capBits) return v;
      } else {
        const countBits = v <= 9 ? 8 : 16;
        const needed = 4 + countBits + payloadLen * 8;
        if (needed <= capBits) return v;
      }
    }
    throw new Error(`QR payload too long for versions 1-${MAX_VERSION}`);
  }

  function buildCodewords(text, bytes, version, alnum) {
    const spec = VERSION_SPECS_M[version];
    const ecLen = spec[1];
    const g1Blocks = spec[2], g1Data = spec[3];
    const g2Blocks = spec[4], g2Data = spec[5];
    const totalDataCW = g1Blocks * g1Data + g2Blocks * g2Data;

    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };

    if (alnum) {
      // Alphanumeric mode indicator (0010)
      pushBits(0b0010, 4);
      pushBits(text.length, version <= 9 ? 9 : 11);
      for (let i = 0; i < text.length; i += 2) {
        const a = ALNUM_CHARS.indexOf(text[i]);
        if (i + 1 < text.length) {
          const b = ALNUM_CHARS.indexOf(text[i + 1]);
          pushBits(a * 45 + b, 11);
        } else {
          pushBits(a, 6);
        }
      }
    } else {
      // Byte mode indicator (0100)
      pushBits(0b0100, 4);
      pushBits(bytes.length, version <= 9 ? 8 : 16);
      for (const b of bytes) pushBits(b, 8);
    }

    // Terminator (up to 4 zero bits)
    const maxBits = totalDataCW * 8;
    const termLen = Math.min(4, maxBits - bits.length);
    for (let i = 0; i < termLen; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);

    const dataCW = [];
    for (let i = 0; i < bits.length; i += 8) {
      let byte = 0;
      for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
      dataCW.push(byte);
    }

    // Pad bytes 0xEC, 0x11
    let padToggle = 0;
    while (dataCW.length < totalDataCW) {
      dataCW.push(padToggle === 0 ? 0xec : 0x11);
      padToggle ^= 1;
    }

    // Split into RS blocks
    const blocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (let i = 0; i < g1Blocks; i++) {
      const slice = dataCW.slice(offset, offset + g1Data);
      offset += g1Data;
      blocks.push(slice);
      ecBlocks.push(rsEncode(slice, ecLen));
    }
    for (let i = 0; i < g2Blocks; i++) {
      const slice = dataCW.slice(offset, offset + g2Data);
      offset += g2Data;
      blocks.push(slice);
      ecBlocks.push(rsEncode(slice, ecLen));
    }

    // Interleave data codewords, then EC codewords
    const result = [];
    const maxDataLen = Math.max(g1Data, g2Data);
    for (let i = 0; i < maxDataLen; i++) {
      for (const blk of blocks) {
        if (i < blk.length) result.push(blk[i]);
      }
    }
    for (let i = 0; i < ecLen; i++) {
      for (const ec of ecBlocks) {
        result.push(ec[i]);
      }
    }
    return result;
  }

  function createBaseMatrix(version) {
    const size = version * 4 + 17;
    const modules = Array.from({ length: size }, () => new Int8Array(size));
    const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

    const setFunc = (r, c, val) => {
      if (r >= 0 && r < size && c >= 0 && c < size) {
        modules[r][c] = val ? 1 : 0;
        isFunc[r][c] = 1;
      }
    };

    // Finder patterns + separators
    const drawFinder = (top, left) => {
      for (let r = -1; r <= 7; r++) {
        for (let c = -1; c <= 7; c++) {
          const rr = top + r, cc = left + c;
          if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
          const inBox = r >= 0 && r <= 6 && c >= 0 && c <= 6;
          const onBorder = r === 0 || r === 6 || c === 0 || c === 6;
          const inCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
          setFunc(rr, cc, inBox && (onBorder || inCenter) ? 1 : 0);
        }
      }
    };
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      setFunc(6, i, i % 2 === 0 ? 1 : 0);
      setFunc(i, 6, i % 2 === 0 ? 1 : 0);
    }

    // Alignment patterns
    const centers = ALIGNMENT_CENTERS[version];
    for (let i = 0; i < centers.length; i++) {
      for (let j = 0; j < centers.length; j++) {
        const cr = centers[i], cc = centers[j];
        if ((cr === 6 && cc === 6) ||
            (cr === 6 && cc === size - 7) ||
            (cr === size - 7 && cc === 6)) continue;
        for (let r = -2; r <= 2; r++) {
          for (let c = -2; c <= 2; c++) {
            const dist = Math.max(Math.abs(r), Math.abs(c));
            setFunc(cr + r, cc + c, dist !== 1 ? 1 : 0);
          }
        }
      }
    }

    // Reserve format info areas + dark module
    for (let i = 0; i <= 8; i++) {
      if (i !== 6) {
        setFunc(8, i, 0);
        setFunc(i, 8, 0);
      }
    }
    for (let i = size - 8; i < size; i++) {
      setFunc(8, i, 0);
      setFunc(i, 8, 0);
    }
    setFunc(size - 8, 8, 1); // dark module

    // Version info for >= 7
    if (version >= 7) {
      const vbits = versionInfoBits(version);
      for (let i = 0; i < 18; i++) {
        const bit = (vbits >> i) & 1;
        const r = Math.floor(i / 3);
        const c = size - 11 + (i % 3);
        setFunc(r, c, bit);
        setFunc(c, r, bit);
      }
    }

    return { size, modules, isFunc };
  }

  function placeData(base, codewords) {
    const { size, modules, isFunc } = base;
    let bitIndex = 0;
    const totalBits = codewords.length * 8;
    let upward = true;

    for (let col = size - 1; col >= 1; col -= 2) {
      if (col === 6) col = 5;
      for (let step = 0; step < size; step++) {
        const row = upward ? size - 1 - step : step;
        for (let dx = 0; dx < 2; dx++) {
          const c = col - dx;
          if (!isFunc[row][c]) {
            let bit = 0;
            if (bitIndex < totalBits) {
              const byte = codewords[bitIndex >> 3];
              bit = (byte >> (7 - (bitIndex & 7))) & 1;
              bitIndex++;
            }
            modules[row][c] = bit;
          }
        }
      }
      upward = !upward;
    }
  }

  function applyFormat(modules, size, mask) {
    const bits = FORMAT_BITS_M[mask];
    const getBit = (i) => (bits >> i) & 1;
    // Around top-left finder
    for (let i = 0; i <= 5; i++) modules[8][i] = getBit(14 - i);
    modules[8][7] = getBit(8);
    modules[8][8] = getBit(7);
    modules[7][8] = getBit(6);
    for (let i = 0; i <= 5; i++) modules[5 - i][8] = getBit(5 - i);

    // Bottom-left & top-right
    for (let i = 0; i <= 6; i++) modules[size - 1 - i][8] = getBit(14 - i);
    for (let i = 0; i <= 7; i++) modules[8][size - 8 + i] = getBit(7 - i);
  }

  function maskFn(mask, r, c) {
    switch (mask) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
      default: return false;
    }
  }

  function evaluatePenalty(modules, size) {
    let penalty = 0;
    // Rule 1: runs of >= 5 same-color modules
    for (let r = 0; r < size; r++) {
      let runColor = modules[r][0], runLen = 1;
      for (let c = 1; c < size; c++) {
        if (modules[r][c] === runColor) {
          runLen++;
          if (runLen === 5) penalty += 3;
          else if (runLen > 5) penalty += 1;
        } else {
          runColor = modules[r][c];
          runLen = 1;
        }
      }
    }
    for (let c = 0; c < size; c++) {
      let runColor = modules[0][c], runLen = 1;
      for (let r = 1; r < size; r++) {
        if (modules[r][c] === runColor) {
          runLen++;
          if (runLen === 5) penalty += 3;
          else if (runLen > 5) penalty += 1;
        } else {
          runColor = modules[r][c];
          runLen = 1;
        }
      }
    }
    // Rule 2: 2x2 blocks
    for (let r = 0; r < size - 1; r++) {
      for (let c = 0; c < size - 1; c++) {
        const v = modules[r][c];
        if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
          penalty += 3;
        }
      }
    }
    // Rule 4: dark ratio balance
    let dark = 0;
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) dark += modules[r][c];
    }
    const pct = (dark * 100) / (size * size);
    penalty += Math.floor(Math.abs(pct - 50) / 5) * 10;
    return penalty;
  }

  function generateQR(text) {
    const str = String(text);
    const alnum = isAlphanumeric(str);
    const bytes = alnum ? null : utf8Bytes(str);
    const version = chooseVersion(alnum ? str.length : bytes.length, alnum);
    const codewords = buildCodewords(str, bytes, version, alnum);
    const base = createBaseMatrix(version);
    placeData(base, codewords);

    let bestMask = 0;
    let bestScore = Infinity;
    let bestMatrix = null;

    for (let mask = 0; mask < 8; mask++) {
      const candidate = base.modules.map((row) => new Int8Array(row));
      for (let r = 0; r < base.size; r++) {
        for (let c = 0; c < base.size; c++) {
          if (!base.isFunc[r][c] && maskFn(mask, r, c)) {
            candidate[r][c] ^= 1;
          }
        }
      }
      applyFormat(candidate, base.size, mask);
      const score = evaluatePenalty(candidate, base.size);
      if (score < bestScore) {
        bestScore = score;
        bestMask = mask;
        bestMatrix = candidate;
      }
    }

    return { size: base.size, version, mask: bestMask, modules: bestMatrix };
  }

  function renderQRToCanvas(canvas, text, opts) {
    const options = Object.assign(
      { fg: "#0b0f17", bg: "#ffffff", quietZone: 2, rounded: true },
      opts || {}
    );
    const qr = generateQR(text);
    const total = qr.size + options.quietZone * 2;
    const sizePx = canvas.width;
    const cell = sizePx / total;
    const ctx = canvas.getContext("2d");

    ctx.fillStyle = options.bg;
    ctx.fillRect(0, 0, sizePx, sizePx);
    ctx.fillStyle = options.fg;

    for (let r = 0; r < qr.size; r++) {
      for (let c = 0; c < qr.size; c++) {
        if (!qr.modules[r][c]) continue;
        const x = (c + options.quietZone) * cell;
        const y = (r + options.quietZone) * cell;
        ctx.fillRect(Math.floor(x), Math.floor(y), Math.ceil(cell), Math.ceil(cell));
      }
    }
    return qr;
  }

  global.BitcoinQR = { generateQR, renderQRToCanvas };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { generateQR, renderQRToCanvas };
  }
})(typeof window !== "undefined" ? window : globalThis);

