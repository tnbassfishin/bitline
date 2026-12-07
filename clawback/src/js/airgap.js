/* Clawback — Airgap Camera Scanner, Coldcard BBQr (B$2/B$Z/B$H) Animator, & File I/O */
(function (global) {
  "use strict";

  const C = typeof ClawCrypto !== "undefined" ? ClawCrypto : (typeof require !== "undefined" ? require("./crypto.js") : null);
  const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB guard

  // ---------------------------------------------------------------------------
  // Strict RFC 4648 Base32 (no padding) for Coldcard BBQr (B$2 / B$Z)
  // ---------------------------------------------------------------------------
  const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

  function base32Encode(bytes) {
    let out = "";
    let bits = 0;
    let val = 0;
    for (let i = 0; i < bytes.length; i++) {
      val = (val << 8) | bytes[i];
      bits += 8;
      while (bits >= 5) {
        bits -= 5;
        out += B32[(val >>> bits) & 31];
      }
    }
    if (bits > 0) out += B32[(val << (5 - bits)) & 31];
    return out;
  }

  function base32Decode(str) {
    const clean = String(str || "").toUpperCase().replace(/\s+/g, "").replace(/=+$/, "");
    if (!clean.length) return new Uint8Array(0);
    if (!/^[A-Z2-7]+$/.test(clean)) throw new Error("Invalid Base32 character");
    const rem = clean.length % 8;
    if (rem === 1 || rem === 3 || rem === 6) throw new Error("Invalid Base32 length");

    const out = [];
    let bits = 0;
    let val = 0;
    for (let i = 0; i < clean.length; i++) {
      const idx = B32.indexOf(clean[i]);
      val = (val << 5) | idx;
      bits += 5;
      if (bits >= 8) {
        bits -= 8;
        out.push((val >>> bits) & 0xff);
      }
    }
    if (bits > 0 && (val & ((1 << bits) - 1)) !== 0) {
      throw new Error("Non-zero Base32 trailing bits");
    }
    return new Uint8Array(out);
  }

  function toBase36Pair(n) {
    return n.toString(36).toUpperCase().padStart(2, "0");
  }

  function fromBase36Pair(s) {
    if (typeof s !== "string" || !/^[0-9A-Z]{2}$/.test(s)) return NaN;
    return parseInt(s, 36);
  }

  // Encode binary payload into spec-compliant Coldcard BBQr frames (B$2: non-final chunks are multiples of 8 chars!)
  function encodeBBQrFrames(bytes, fileType = "P", maxCharsPerFrame = 240) {
    const encoded = base32Encode(bytes);
    const payloadCap = Math.max(40, Math.floor((maxCharsPerFrame - 8) / 8) * 8);
    let total = Math.max(1, Math.ceil(encoded.length / payloadCap));
    if (total > 1295) throw new Error("Payload too large for BBQr");
    let chunkLen = Math.ceil(Math.ceil(encoded.length / total) / 8) * 8;
    chunkLen = Math.min(payloadCap, Math.max(8, chunkLen));
    total = Math.max(1, Math.ceil(encoded.length / chunkLen));
    if (total > 1295) throw new Error("Payload too large for BBQr");
    const frames = [];
    for (let i = 0; i < total; i++) {
      const slice = encoded.slice(i * chunkLen, (i + 1) * chunkLen);
      frames.push(`B$2${fileType}${toBase36Pair(total)}${toBase36Pair(i)}${slice}`);
    }
    return frames;
  }

  function parseBBQrFrame(text) {
    if (typeof text !== "string" || text.length < 8 || !text.startsWith("B$")) return null;
    const encoding = text[2]; // '2' = Base32, 'H' = Hex, 'Z' = Raw DEFLATE + Base32
    const fileType = text[3];
    if (encoding !== "2" && encoding !== "H" && encoding !== "Z") return null;
    if (!/^[A-Z]$/.test(fileType)) return null;
    const total = fromBase36Pair(text.slice(4, 6));
    const index = fromBase36Pair(text.slice(6, 8));
    if (!Number.isInteger(total) || !Number.isInteger(index) || total < 1 || index < 0 || index >= total) {
      return null;
    }
    return { encoding, fileType, total, index, data: text.slice(8) };
  }

  async function inflateRawBytes(bytes) {
    if (typeof DecompressionStream === "undefined") {
      throw new Error("Browser lacks DecompressionStream for compressed B$Z BBQr — use microSD .psbt or uncompressed BBQr");
    }
    const ds = new DecompressionStream("deflate-raw");
    const writer = ds.writable.getWriter();
    writer.write(bytes);
    writer.close();
    const out = await new Response(ds.readable).arrayBuffer();
    return new Uint8Array(out);
  }

  // ---------------------------------------------------------------------------
  // Animated QR Modal / Canvas Player (with Pause/Resume — never truncates data!)
  // ---------------------------------------------------------------------------
  let animTimer = null;
  let animState = null;

  function stopQRAnimation() {
    if (animTimer) {
      clearInterval(animTimer);
      animTimer = null;
    }
    animState = null;
  }

  function setQRPaused(paused) {
    if (!animState || animState.frames.length <= 1) return false;
    animState.paused = Boolean(paused);
    if (animState.paused) {
      if (animTimer) {
        clearInterval(animTimer);
        animTimer = null;
      }
    } else if (!animTimer) {
      animTimer = setInterval(animState.tick, Math.round(1000 / Math.max(1, animState.fps)));
    }
    return animState.paused;
  }

  function renderQRPayload(canvas, payload, options = {}) {
    stopQRAnimation();
    const {
      fileType = "U",
      fps = 4,
      onFrame = null,
      forceBBQr = false,
      bg = "#d9e0ec",
      fg = "#151920",
    } = options;

    let frames;
    if (forceBBQr || payload instanceof Uint8Array) {
      const bytes = payload instanceof Uint8Array ? payload : C.utf8ToBytes(String(payload));
      frames = encodeBBQrFrames(bytes, fileType, 224);
    } else {
      const str = String(payload);
      const utf8Bytes = C.utf8ToBytes(str);
      // Use UTF-8 byte length (Version 16-M byte cap safely fits <= 240 bytes)
      if (utf8Bytes.length > 240) {
        frames = encodeBBQrFrames(utf8Bytes, fileType, 224);
      } else {
        frames = [str];
      }
    }

    let idx = 0;
    const draw = () => {
      BitcoinQR.renderQRToCanvas(canvas, frames[idx], { bg, fg, quietZone: 3 });
      if (onFrame) onFrame(idx + 1, frames.length);
    };

    const tick = () => {
      idx = (idx + 1) % frames.length;
      draw();
    };

    animState = { frames, fps, paused: false, tick };
    draw();
    if (frames.length > 1) {
      animTimer = setInterval(tick, Math.round(1000 / Math.max(1, fps)));
    }
    return { frameCount: frames.length, frames };
  }

  // ---------------------------------------------------------------------------
  // Camera QR Scanner (Session-Guarded · Single QR + Multi-Frame B$2 / B$Z / B$H)
  // ---------------------------------------------------------------------------
  let activeStream = null;
  let activeVideoEl = null;
  let scanRaf = null;
  let scanSessionId = 0;

  function stopCameraScan() {
    scanSessionId++;
    if (scanRaf) {
      cancelAnimationFrame(scanRaf);
      scanRaf = null;
    }
    if (activeStream) {
      activeStream.getTracks().forEach((t) => {
        try { t.stop(); } catch {}
      });
      activeStream = null;
    }
    if (activeVideoEl) {
      try { activeVideoEl.srcObject = null; } catch {}
      activeVideoEl = null;
    }
  }

  async function startCameraScan(videoEl, canvasEl, callbacks = {}) {
    stopCameraScan();
    const sid = ++scanSessionId;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error("Camera access is unavailable in this browser context");
    }

    let stream = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 960 }, height: { ideal: 720 } },
        audio: false,
      });
      if (sid !== scanSessionId) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      activeStream = stream;
      activeVideoEl = videoEl;
      videoEl.srcObject = stream;
      videoEl.setAttribute("playsinline", "true");
      await videoEl.play();
      if (sid !== scanSessionId) {
        stopCameraScan();
        return;
      }
    } catch (err) {
      if (stream) stream.getTracks().forEach((t) => { try { t.stop(); } catch {} });
      stopCameraScan();
      throw err;
    }

    const ctx = canvasEl.getContext("2d", { willReadFrequently: true });
    const bbqrParts = new Map();
    let bbqrMeta = null;
    let decoding = false;

    const tick = async () => {
      if (sid !== scanSessionId || !activeStream) return;
      if (!decoding && videoEl.readyState === videoEl.HAVE_ENOUGH_DATA && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
        try {
          canvasEl.width = videoEl.videoWidth;
          canvasEl.height = videoEl.videoHeight;
          ctx.drawImage(videoEl, 0, 0, canvasEl.width, canvasEl.height);
          const img = ctx.getImageData(0, 0, canvasEl.width, canvasEl.height);
          const code = jsQR(img.data, img.width, img.height, { inversionAttempts: "attemptBoth" });
          if (code && code.data) {
            const text = code.data.trim();
            const bbqr = parseBBQrFrame(text);
            if (bbqr) {
              if (
                !bbqrMeta ||
                bbqrMeta.total !== bbqr.total ||
                bbqrMeta.fileType !== bbqr.fileType ||
                bbqrMeta.encoding !== bbqr.encoding
              ) {
                bbqrParts.clear();
                bbqrMeta = { total: bbqr.total, fileType: bbqr.fileType, encoding: bbqr.encoding };
              }
              if (!bbqrParts.has(bbqr.index)) {
                bbqrParts.set(bbqr.index, bbqr.data);
                if (callbacks.onProgress) {
                  callbacks.onProgress(bbqrParts.size, bbqr.total, `BBQr (${bbqr.encoding}/${bbqr.fileType})`);
                }
              }
              if (bbqrParts.size === bbqr.total) {
                decoding = true;
                let joined = "";
                for (let i = 0; i < bbqr.total; i++) joined += bbqrParts.get(i);
                let resultBytes;
                if (bbqr.encoding === "2") {
                  resultBytes = base32Decode(joined);
                } else if (bbqr.encoding === "Z") {
                  resultBytes = await inflateRawBytes(base32Decode(joined));
                } else {
                  resultBytes = C.hexToBytes(joined);
                }
                if (sid !== scanSessionId) return;
                let resultText;
                if (bbqr.fileType === "P") resultText = C.bytesToBase64(resultBytes);
                else if (bbqr.fileType === "T") resultText = C.bytesToHex(resultBytes);
                else resultText = new TextDecoder().decode(resultBytes);

                stopCameraScan();
                if (callbacks.onResult) callbacks.onResult(resultText, { bbqr: bbqrMeta, bytes: resultBytes });
                return;
              }
            } else {
              stopCameraScan();
              if (callbacks.onResult) callbacks.onResult(text, { single: true });
              return;
            }
          }
        } catch (err) {
          decoding = false;
          bbqrParts.clear();
          bbqrMeta = null;
          if (callbacks.onError) callbacks.onError(err);
        }
      }
      if (sid === scanSessionId && activeStream) {
        scanRaf = requestAnimationFrame(tick);
      }
    };

    scanRaf = requestAnimationFrame(tick);
  }

  // ---------------------------------------------------------------------------
  // File Helpers (microSD PSBT / JSON / Printable Sheet)
  // ---------------------------------------------------------------------------
  function downloadBlob(filename, content, mime = "application/octet-stream") {
    const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function downloadPsbtFile(filename, base64Psbt) {
    const bytes = C.base64ToBytes(base64Psbt);
    downloadBlob(filename, bytes, "application/octet-stream");
  }

  function readUploadedFile(file) {
    return new Promise((resolve, reject) => {
      if (!file) return reject(new Error("No file selected"));
      if (file.size > MAX_UPLOAD_BYTES) {
        return reject(new Error("File exceeds 10 MB safety limit"));
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Could not read file"));
      reader.onload = () => {
        const bytes = new Uint8Array(reader.result);
        if (
          bytes.length >= 5 &&
          bytes[0] === 0x70 &&
          bytes[1] === 0x73 &&
          bytes[2] === 0x62 &&
          bytes[3] === 0x74 &&
          bytes[4] === 0xff
        ) {
          resolve({ kind: "psbt", base64: C.bytesToBase64(bytes), bytes });
        } else {
          const text = new TextDecoder().decode(bytes).trim();
          resolve({ kind: "text", text, bytes });
        }
      };
      reader.readAsArrayBuffer(file);
    });
  }

  const ClawAirgap = {
    base32Encode,
    base32Decode,
    encodeBBQrFrames,
    parseBBQrFrame,
    inflateRawBytes,
    renderQRPayload,
    stopQRAnimation,
    setQRPaused,
    startCameraScan,
    stopCameraScan,
    downloadBlob,
    downloadPsbtFile,
    readUploadedFile,
  };

  global.ClawAirgap = ClawAirgap;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = ClawAirgap;
  }
})(typeof window !== "undefined" ? window : globalThis);

