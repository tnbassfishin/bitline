/* Bitline zero-dependency ISO/IEC 18004 QR Code SVG generator (Versions 1–10, Level L, Byte mode). */
(function () {
  "use strict";
  var B = window.Bitline, $ = B.$, esc = B.esc;

  // GF(256) tables with primitive polynomial 0x11d
  var EXP = new Uint8Array(512), LOG = new Uint8Array(256);
  (function () {
    var x = 1;
    for (var i = 0; i < 255; i++) {
      EXP[i] = x; LOG[x] = i;
      x <<= 1; if (x & 0x100) x ^= 0x11d;
    }
    for (var j = 255; j < 512; j++) EXP[j] = EXP[j - 255];
  })();
  function gfMul(a, b) { return a && b ? EXP[LOG[a] + LOG[b]] : 0; }
  function rsPoly(deg) {
    var p = [1];
    for (var i = 0; i < deg; i++) {
      var next = new Array(p.length + 1).fill(0);
      for (var j = 0; j < p.length; j++) {
        next[j] ^= p[j];
        next[j + 1] ^= gfMul(p[j], EXP[i]);
      }
      p = next;
    }
    return p;
  }
  function rsEncode(data, ecLen) {
    var gen = rsPoly(ecLen), res = new Uint8Array(ecLen);
    for (var i = 0; i < data.length; i++) {
      var factor = data[i] ^ res[0];
      for (var j = 0; j < ecLen - 1; j++) res[j] = res[j + 1];
      res[ecLen - 1] = 0;
      if (factor) for (var k = 0; k < ecLen; k++) res[k] ^= gfMul(gen[k + 1], factor);
    }
    return res;
  }

  // Versions 1..10 Error Correction Level L: [totalDataCw, ecPerBlock, g1Blocks, g1DataCw, g2Blocks, g2DataCw, alignCoords]
  var VER = [
    null,
    [19, 7, 1, 19, 0, 0, []],
    [34, 10, 1, 34, 0, 0, [6, 18]],
    [55, 15, 1, 55, 0, 0, [6, 22]],
    [80, 20, 1, 80, 0, 0, [6, 26]],
    [108, 26, 1, 108, 0, 0, [6, 30]],
    [136, 18, 2, 68, 0, 0, [6, 34]],
    [156, 20, 2, 78, 0, 0, [6, 22, 38]],
    [194, 24, 2, 97, 0, 0, [6, 24, 42]],
    [232, 30, 2, 116, 0, 0, [6, 26, 46]],
    [274, 18, 2, 68, 2, 69, [6, 28, 50]]
  ];

  function utf8Bytes(str) {
    if (typeof TextEncoder === "function") return new TextEncoder().encode(String(str));
    var s = unescape(encodeURIComponent(String(str))), out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  function makeCodewords(bytes, v) {
    var spec = VER[v], totalData = spec[0];
    var bits = [];
    function push(val, len) { for (var i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); }
    push(0x4, 4); // Byte mode
    push(bytes.length, v < 10 ? 8 : 16);
    for (var i = 0; i < bytes.length; i++) push(bytes[i], 8);
    var capBits = totalData * 8;
    var term = Math.min(4, capBits - bits.length);
    for (var t = 0; t < term; t++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);
    var data = [];
    for (var b = 0; b < bits.length; b += 8) {
      var byte = 0;
      for (var k = 0; k < 8; k++) byte = (byte << 1) | bits[b + k];
      data.push(byte);
    }
    var pad = [0xec, 0x11], pi = 0;
    while (data.length < totalData) { data.push(pad[pi]); pi ^= 1; }

    var ecLen = spec[1], g1 = spec[2], d1 = spec[3], g2 = spec[4], d2 = spec[5];
    var dBlocks = [], eBlocks = [], off = 0;
    for (var b1 = 0; b1 < g1; b1++) { var sl1 = data.slice(off, off + d1); off += d1; dBlocks.push(sl1); eBlocks.push(rsEncode(sl1, ecLen)); }
    for (var b2 = 0; b2 < g2; b2++) { var sl2 = data.slice(off, off + d2); off += d2; dBlocks.push(sl2); eBlocks.push(rsEncode(sl2, ecLen)); }
    var out = [], maxD = Math.max(d1, d2);
    for (var c = 0; c < maxD; c++) for (var r = 0; r < dBlocks.length; r++) if (c < dBlocks[r].length) out.push(dBlocks[r][c]);
    for (var e = 0; e < ecLen; e++) for (var r2 = 0; r2 < eBlocks.length; r2++) out.push(eBlocks[r2][e]);
    return out;
  }

  function bchFormat(ecBits, mask) {
    var d = ((ecBits << 3) | mask) << 10, g = 0x537, rem = d;
    for (var i = 14; i >= 10; i--) if ((rem >>> i) & 1) rem ^= g << (i - 10);
    return (((ecBits << 3) | mask) << 10 | rem) ^ 0x5412;
  }
  function bchVersion(v) {
    var d = v << 12, g = 0x1f25, rem = d;
    for (var i = 17; i >= 12; i--) if ((rem >>> i) & 1) rem ^= g << (i - 12);
    return (v << 12) | rem;
  }

  function buildMatrix(text) {
    var bytes = utf8Bytes(text);
    var v = 0;
    for (var cand = 1; cand < VER.length; cand++) {
      var overhead = cand < 10 ? 2 : 3;
      if (bytes.length + overhead <= VER[cand][0]) { v = cand; break; }
    }
    if (!v) throw new Error("QR payload too long (" + bytes.length + " bytes, max 271).");
    var size = v * 4 + 17;
    var cw = makeCodewords(bytes, v);
    var mod = Array.from({ length: size }, function () { return new Int8Array(size); }); // 0=unset, 1=light, 2=dark
    var fixed = Array.from({ length: size }, function () { return new Uint8Array(size); });

    function setF(r, c, dark) {
      if (r < 0 || c < 0 || r >= size || c >= size) return;
      mod[r][c] = dark ? 2 : 1;
      fixed[r][c] = 1;
    }
    function finder(r0, c0) {
      for (var dr = -1; dr <= 7; dr++) for (var dc = -1; dc <= 7; dc++) {
        var r = r0 + dr, c = c0 + dc;
        if (r < 0 || c < 0 || r >= size || c >= size) continue;
        var dark = (dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6) &&
          (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setF(r, c, dark);
      }
    }
    finder(0, 0); finder(0, size - 7); finder(size - 7, 0);

    // Alignment patterns
    var ac = VER[v][6];
    for (var ai = 0; ai < ac.length; ai++) for (var aj = 0; aj < ac.length; aj++) {
      var ar = ac[ai], aco = ac[aj];
      if (fixed[ar][aco]) continue;
      for (var dr = -2; dr <= 2; dr++) for (var dc = -2; dc <= 2; dc++) {
        setF(ar + dr, aco + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
      }
    }
    // Timing patterns
    for (var i = 8; i < size - 8; i++) {
      if (!fixed[6][i]) setF(6, i, i % 2 === 0);
      if (!fixed[i][6]) setF(i, 6, i % 2 === 0);
    }
    // Dark module & reserve format info
    setF(size - 8, 8, true);
    for (var f = 0; f < 9; f++) {
      if (f !== 6) { fixed[8][f] = 1; fixed[f][8] = 1; }
    }
    for (var f2 = 0; f2 < 8; f2++) { fixed[8][size - 1 - f2] = 1; fixed[size - 1 - f2][8] = 1; }
    // Version info for v >= 7
    if (v >= 7) {
      var vi = bchVersion(v);
      for (var bit = 0; bit < 18; bit++) {
        var dark = ((vi >>> bit) & 1) === 1;
        var vr = Math.floor(bit / 3), vc = size - 11 + (bit % 3);
        setF(vr, vc, dark); setF(vc, vr, dark);
      }
    }

    // Place data bits in upward/downward 2-column strips
    var bitIdx = 0, totalBits = cw.length * 8, up = true;
    for (var col = size - 1; col >= 1; col -= 2) {
      if (col === 6) col--;
      for (var step = 0; step < size; step++) {
        var row = up ? size - 1 - step : step;
        for (var dx = 0; dx < 2; dx++) {
          var cc = col - dx;
          if (fixed[row][cc]) continue;
          var bval = bitIdx < totalBits ? ((cw[bitIdx >> 3] >>> (7 - (bitIdx & 7))) & 1) : 0;
          bitIdx++;
          mod[row][cc] = bval ? 2 : 1;
        }
      }
      up = !up;
    }

    // Evaluate masks 0..7 and pick lowest penalty
    var maskFns = [
      function (r, c) { return (r + c) % 2 === 0; },
      function (r) { return r % 2 === 0; },
      function (r, c) { return c % 3 === 0; },
      function (r, c) { return (r + c) % 3 === 0; },
      function (r, c) { return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0; },
      function (r, c) { return ((r * c) % 2) + ((r * c) % 3) === 0; },
      function (r, c) { return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0; },
      function (r, c) { return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0; }
    ];
    function applyFormat(grid, m) {
      var fmt = bchFormat(0x01, m); // Level L = 01
      for (var k = 0; k < 15; k++) {
        var d = ((fmt >>> k) & 1) === 1 ? 2 : 1;
        if (k < 6) grid[k][8] = d;
        else if (k < 8) grid[k + 1][8] = d;
        else grid[size - 15 + k][8] = d;
        if (k < 8) grid[8][size - 1 - k] = d;
        else if (k < 9) grid[8][15 - k] = d;
        else grid[8][14 - k] = d;
      }
    }
    function score(grid) {
      var pen = 0;
      for (var r = 0; r < size; r++) {
        var run = 1;
        for (var c = 1; c < size; c++) {
          if (grid[r][c] === grid[r][c - 1]) { run++; if (run === 5) pen += 3; else if (run > 5) pen += 1; }
          else run = 1;
        }
      }
      for (var c2 = 0; c2 < size; c2++) {
        var run2 = 1;
        for (var r2 = 1; r2 < size; r2++) {
          if (grid[r2][c2] === grid[r2 - 1][c2]) { run2++; if (run2 === 5) pen += 3; else if (run2 > 5) pen += 1; }
          else run2 = 1;
        }
      }
      for (var r3 = 0; r3 < size - 1; r3++) for (var c3 = 0; c3 < size - 1; c3++) {
        var v0 = grid[r3][c3];
        if (v0 === grid[r3][c3 + 1] && v0 === grid[r3 + 1][c3] && v0 === grid[r3 + 1][c3 + 1]) pen += 3;
      }
      var darks = 0;
      for (var r4 = 0; r4 < size; r4++) for (var c4 = 0; c4 < size; c4++) if (grid[r4][c4] === 2) darks++;
      pen += Math.floor(Math.abs(darks * 100 / (size * size) - 50) / 5) * 10;
      return pen;
    }

    var bestGrid = null, bestScore = 1e9;
    for (var m = 0; m < 8; m++) {
      var g = mod.map(function (row, r) {
        var nr = new Int8Array(size);
        for (var c = 0; c < size; c++) nr[c] = (!fixed[r][c] && maskFns[m](r, c)) ? (row[c] === 2 ? 1 : 2) : row[c];
        return nr;
      });
      applyFormat(g, m);
      var sc = score(g);
      if (sc < bestScore) { bestScore = sc; bestGrid = g; }
    }
    return { size: size, grid: bestGrid, version: v };
  }

  function qrSvg(text, label) {
    var q = buildMatrix(text), qz = 4, dim = q.size + qz * 2, d = [];
    for (var r = 0; r < q.size; r++) {
      for (var c = 0; c < q.size; c++) {
        if (q.grid[r][c] === 2) d.push("M" + (c + qz) + " " + (r + qz) + "h1v1h-1z");
      }
    }
    return '<svg class="qr-svg" viewBox="0 0 ' + dim + ' ' + dim + '" shape-rendering="crispEdges" role="img" aria-label="' + esc(label || "QR code") + '">' +
      '<rect width="' + dim + '" height="' + dim + '" fill="#ffffff"/>' +
      '<path fill="#0c0c0b" d="' + d.join("") + '"/></svg>';
  }

  if (B) {
    B.qrSvg = qrSvg;
    B.openQr = function (title, text, sub) {
      var svg;
      try { svg = qrSvg(text, title || "QR code"); }
      catch (e) { B.toast(e.message || "Value too long for QR code."); return; }
      $("detailTitle").textContent = title || "QR code";
      $("dPrev").hidden = $("dNext").hidden = true;
      $("detailBody").innerHTML = '<div class="qr-card">' + svg +
        (sub ? '<div class="muted">' + esc(sub) + '</div>' : '') +
        '<div class="hash"><code class="selectable">' + esc(text) + '</code><button class="btn icon" type="button" data-copy="' + esc(text) + '" aria-label="Copy"><svg><use href="#i-copy"/></svg></button></div></div>';
      B.openSheet("detail");
    };
  }
  window.BitlineQR = { buildMatrix: buildMatrix, svg: qrSvg };
})();
