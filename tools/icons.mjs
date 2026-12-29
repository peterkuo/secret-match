// Sealed wax-stamped envelope icon for Secret Match.
import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

function number(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
}

function chunk(type, data) {
  const input = Buffer.concat([Buffer.from(type), data]);
  return Buffer.concat([number(data.length), input, number(crc32(input))]);
}

function inRoundedRect(px, py, x0, y0, x1, y1, r) {
  const cx = Math.max(x0 + r, Math.min(x1 - r, px));
  const cy = Math.max(y0 + r, Math.min(y1 - r, py));
  return Math.hypot(px - cx, py - cy) <= r;
}

const BG = 0x324f44;
const PAPER = 0xfaf6ec;
const FLAP = 0xebe3d2;
const FOLD = 0xcac0ab;
const SEAL = 0xa33e31;
const SEAL_IN = 0xc45849;

mkdirSync('icons', { recursive: true });
for (const n of [180, 192, 512]) {
  const data = Buffer.alloc((n * 3 + 1) * n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const px = (x + 0.5) / n;
      const py = (y + 0.5) / n;
      let col = BG;

      if (inRoundedRect(px, py, 0.16, 0.27, 0.84, 0.75, 0.05)) {
        col = PAPER;
        // Top triangular flap: apex at (0.5, 0.55)
        const flapBottom = 0.27 + (0.28 * (1 - Math.abs(px - 0.5) / 0.34));
        if (py <= flapBottom) {
          col = FLAP;
          if (Math.abs(py - flapBottom) <= 0.015) col = FOLD;
        }
        // Wax seal in center
        const dSeal = Math.hypot(px - 0.5, py - 0.54);
        if (dSeal <= 0.105) {
          col = dSeal <= 0.068 ? SEAL_IN : SEAL;
        }
      }

      data.writeUIntBE(col, y * (n * 3 + 1) + 1 + x * 3, 3);
    }
  }

  const png = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([number(n), number(n), Buffer.from([8, 2, 0, 0, 0])])),
    chunk('IDAT', deflateSync(data)),
    chunk('IEND', Buffer.alloc(0))
  ]);
  writeFileSync('icons/app-' + n + '.png', png);
}
