/**
 * Self-contained Offline SVG QR Code Generator (ISO/IEC 18004)
 * Supports Byte-mode encoding (Versions 1-6, Error Correction Level L)
 * Zero external dependencies — works 100% offline on local Wi-Fi.
 */
(function (global) {
  'use strict';

  // Version capacities for Byte Mode at ECC Level L (total codewords, ec codewords per block, data codewords)
  const VERSIONS = [
    null,
    { size: 21, total: 26, ec: 7, data: 19, align: [] },
    { size: 25, total: 44, ec: 10, data: 34, align: [6, 18] },
    { size: 29, total: 70, ec: 15, data: 55, align: [6, 22] },
    { size: 33, total: 100, ec: 20, data: 80, align: [6, 26] },
    { size: 37, total: 134, ec: 26, data: 108, align: [6, 30] },
    { size: 41, total: 172, ec: 18, blocks: 2, data: 136, align: [6, 34] }
  ];

  // GF(256) tables for Reed-Solomon
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  (function initGF() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) {
      EXP[i] = EXP[i - 255];
    }
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return EXP[LOG[a] + LOG[b]];
  }

  function rsGeneratorPoly(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const root = EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], root);
      }
      poly = next;
    }
    return poly;
  }

  function rsEncode(dataBytes, ecLen) {
    const gen = rsGeneratorPoly(ecLen);
    const msg = new Uint8Array(dataBytes.length + ecLen);
    msg.set(dataBytes, 0);
    for (let i = 0; i < dataBytes.length; i++) {
      const coef = msg[i];
      if (coef !== 0) {
        for (let j = 0; j < gen.length; j++) {
          msg[i + j] ^= gfMul(gen[j], coef);
        }
      }
    }
    return msg.slice(dataBytes.length);
  }

  function encodeUTF8(str) {
    return new TextEncoder().encode(str);
  }

  function buildCodewords(bytes, verInfo) {
    const bits = [];
    function pushBits(val, len) {
      for (let i = len - 1; i >= 0; i--) {
        bits.push((val >>> i) & 1);
      }
    }

    // Byte mode indicator (0100) + 8-bit character count (for versions 1-9)
    pushBits(0b0100, 4);
    pushBits(bytes.length, 8);
    for (let i = 0; i < bytes.length; i++) {
      pushBits(bytes[i], 8);
    }

    const maxDataBits = verInfo.data * 8;
    const terminator = Math.min(4, maxDataBits - bits.length);
    pushBits(0, terminator);
    while (bits.length % 8 !== 0) bits.push(0);

    const dataCodewords = new Uint8Array(verInfo.data);
    const byteLen = bits.length / 8;
    for (let i = 0; i < byteLen; i++) {
      let b = 0;
      for (let j = 0; j < 8; j++) {
        b = (b << 1) | bits[i * 8 + j];
      }
      dataCodewords[i] = b;
    }

    const padBytes = [0xec, 0x11];
    for (let i = byteLen; i < verInfo.data; i++) {
      dataCodewords[i] = padBytes[(i - byteLen) % 2];
    }

    if (!verInfo.blocks || verInfo.blocks === 1) {
      const ec = rsEncode(dataCodewords, verInfo.ec);
      const out = new Uint8Array(verInfo.total);
      out.set(dataCodewords, 0);
      out.set(ec, dataCodewords.length);
      return out;
    } else {
      // Interleave 2 blocks (Version 6-L)
      const half = verInfo.data / 2;
      const b1 = dataCodewords.slice(0, half);
      const b2 = dataCodewords.slice(half);
      const ec1 = rsEncode(b1, verInfo.ec);
      const ec2 = rsEncode(b2, verInfo.ec);
      const out = [];
      for (let i = 0; i < half; i++) {
        out.push(b1[i], b2[i]);
      }
      for (let i = 0; i < verInfo.ec; i++) {
        out.push(ec1[i], ec2[i]);
      }
      return new Uint8Array(out);
    }
  }

  function createMatrix(text) {
    const bytes = encodeUTF8(text);
    let version = 1;
    while (version < VERSIONS.length && VERSIONS[version].data < bytes.length + 2) {
      version++;
    }
    if (version >= VERSIONS.length) version = VERSIONS.length - 1;
    const verInfo = VERSIONS[version];
    const size = verInfo.size;

    const modules = Array.from({ length: size }, () => new Array(size).fill(false));
    const isFunction = Array.from({ length: size }, () => new Array(size).fill(false));

    function setFunctionModule(r, c, dark) {
      if (r >= 0 && r < size && c >= 0 && c < size) {
        modules[r][c] = dark;
        isFunction[r][c] = true;
      }
    }

    function drawFinder(r, c) {
      for (let dy = -1; dy <= 7; dy++) {
        for (let dx = -1; dx <= 7; dx++) {
          const rr = r + dy;
          const cc = c + dx;
          const inOuter = dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6;
          const onBorder = dx === 0 || dx === 6 || dy === 0 || dy === 6;
          const inInner = dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4;
          setFunctionModule(rr, cc, inOuter && (onBorder || inInner));
        }
      }
    }

    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      setFunctionModule(6, i, i % 2 === 0);
      setFunctionModule(i, 6, i % 2 === 0);
    }

    // Alignment patterns
    if (verInfo.align.length > 0) {
      const coords = verInfo.align;
      for (const r of coords) {
        for (const c of coords) {
          if ((r === 6 && c === 6) || (r === 6 && c === size - 7) || (r === size - 7 && c === 6)) {
            continue;
          }
          for (let dy = -2; dy <= 2; dy++) {
            for (let dx = -2; dx <= 2; dx++) {
              const dist = Math.max(Math.abs(dx), Math.abs(dy));
              setFunctionModule(r + dy, c + dx, dist !== 1);
            }
          }
        }
      }
    }

    // Reserve format info areas + dark module
    for (let i = 0; i <= 8; i++) {
      if (i !== 6) {
        setFunctionModule(8, i, false);
        setFunctionModule(i, 8, false);
      }
    }
    for (let i = 0; i < 8; i++) {
      setFunctionModule(8, size - 1 - i, false);
      setFunctionModule(size - 1 - i, 8, false);
    }
    setFunctionModule(size - 8, 8, true);

    // Place data bits in zigzag
    const codewords = buildCodewords(bytes, verInfo);
    let bitIdx = 0;
    const totalBits = codewords.length * 8;

    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) {
        const upward = ((right + 1) & 2) === 0;
        const r = upward ? size - 1 - vert : vert;
        for (let j = 0; j < 2; j++) {
          const c = right - j;
          if (!isFunction[r][c]) {
            let dark = false;
            if (bitIdx < totalBits) {
              dark = ((codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) !== 0;
              bitIdx++;
            }
            // Apply Mask 0: (r + c) % 2 === 0
            if ((r + c) % 2 === 0) dark = !dark;
            modules[r][c] = dark;
          }
        }
      }
    }

    // Write Format Info for ECC Level L (01) and Mask 0 (000)
    // Precomputed BCH format bits for L + Mask 0 = 0x77c4 (111011111000100)
    const formatBits = 0x77c4;
    function getFormatBit(i) {
      return ((formatBits >>> i) & 1) !== 0;
    }

    for (let i = 0; i <= 5; i++) setFunctionModule(8, i, getFormatBit(14 - i));
    setFunctionModule(8, 7, getFormatBit(8));
    setFunctionModule(8, 8, getFormatBit(7));
    setFunctionModule(7, 8, getFormatBit(6));
    for (let i = 9; i < 15; i++) setFunctionModule(14 - i, 8, getFormatBit(14 - i));

    for (let i = 0; i < 8; i++) setFunctionModule(8, size - 1 - i, getFormatBit(i));
    for (let i = 8; i < 15; i++) setFunctionModule(size - 15 + i, 8, getFormatBit(i));
    setFunctionModule(size - 8, 8, true);

    return modules;
  }

  function renderSVG(text, options = {}) {
    const matrix = createMatrix(text);
    const n = matrix.length;
    const margin = options.margin ?? 4;
    const total = n + margin * 2;
    const darkColor = options.darkColor || '#0f172a';
    const lightColor = options.lightColor || '#ffffff';
    const sizeAttr = options.size ? ` width="${options.size}" height="${options.size}"` : '';

    let pathData = '';
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (matrix[r][c]) {
          pathData += `M${c + margin},${r + margin}h1v1h-1z`;
        }
      }
    }

    return `<svg xmlns="http://www.w3.org/2000/svg"${sizeAttr} viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges" class="qr-svg" role="img" aria-label="QR Code for ${text}">
      <rect width="${total}" height="${total}" fill="${lightColor}"/>
      <path d="${pathData}" fill="${darkColor}"/>
    </svg>`;
  }

  global.QRCodeSVG = { renderSVG, createMatrix };
})(window);
