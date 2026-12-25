import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, "../apps/web/public/icons");

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function drawIcon(size, maskable = false) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const cx = size / 2;
  const cy = size / 2;
  const scale = maskable ? 0.72 : 0.84;

  // Minimalist geometric dumbbell-lock glyph on OLED #0A0A0A with #10B981 accent
  const bgR = 10, bgG = 10, bgB = 10;
  const cardR = 20, cardG = 20, cardB = 22;
  const borderR = 36, borderG = 36, borderB = 40;
  const emR = 16, emG = 185, emB = 129;
  const emDarkR = 6, emDarkG = 95, emDarkB = 70;

  function sdRoundedRect(px, py, hw, hh, r) {
    const qx = Math.abs(px) - hw + r;
    const qy = Math.abs(py) - hh + r;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  }

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter none
    for (let x = 0; x < size; x++) {
      let r = bgR, g = bgG, b = bgB;
      const nx = (x + 0.5 - cx) / (size / 2); // -1..1
      const ny = (y + 0.5 - cy) / (size / 2);

      // Elevated inner badge (non-maskable rounded square, maskable full bleed)
      if (!maskable) {
        const dBadge = sdRoundedRect(nx, ny, 0.9, 0.9, 0.28);
        if (dBadge < 0) {
          r = cardR; g = cardG; b = cardB;
        }
        if (Math.abs(dBadge) < 0.025) {
          r = borderR; g = borderG; b = borderB;
        }
      }

      const sx = nx / scale;
      const sy = ny / scale;

      // Outer subtle emerald ring
      const dist = Math.hypot(sx, sy);
      if (dist > 0.72 && dist < 0.79) {
        r = emDarkR; g = emDarkG; b = emDarkB;
      }

      // Stylized "L" + Barbell lock mark (clean symmetrical geometric emblem)
      const bar = sdRoundedRect(sx, sy, 0.52, 0.065, 0.03);
      const plateL1 = sdRoundedRect(sx + 0.36, sy, 0.075, 0.26, 0.035);
      const plateL2 = sdRoundedRect(sx + 0.50, sy, 0.055, 0.17, 0.03);
      const plateR1 = sdRoundedRect(sx - 0.36, sy, 0.075, 0.26, 0.035);
      const plateR2 = sdRoundedRect(sx - 0.50, sy, 0.055, 0.17, 0.03);

      // Top lock shackle arc above the barbell center
      const arcDist = Math.abs(Math.hypot(sx, sy + 0.18) - 0.22);
      const inArc = sy < -0.18 && arcDist < 0.052;
      const leftLeg = sdRoundedRect(sx + 0.22, sy + 0.11, 0.052, 0.10, 0.02);
      const rightLeg = sdRoundedRect(sx - 0.22, sy + 0.11, 0.052, 0.10, 0.02);

      // Subtle emerald glow dot in center of barbell
      const dGlyph = Math.min(bar, plateL1, plateL2, plateR1, plateR2, leftLeg, rightLeg);
      if (inArc || dGlyph < 0) {
        r = emR; g = emG; b = emB;
      }

      const idx = rowStart + 1 + x * 4;
      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", compressed),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(path.join(OUT_DIR, "icon-192.png"), drawIcon(192, false));
fs.writeFileSync(path.join(OUT_DIR, "icon-512.png"), drawIcon(512, false));
fs.writeFileSync(path.join(OUT_DIR, "icon-maskable-512.png"), drawIcon(512, true));
fs.writeFileSync(path.join(OUT_DIR, "apple-touch-icon.png"), drawIcon(180, true));
console.log("Generated PWA icons in", OUT_DIR);
