// Generates verification images: labelled 100px grid, numbered coloured corners
// (1 TL red, 2 TR green, 3 BR blue, 4 BL yellow), a centre crosshair, and a
// per-cell background colour so any crop's position can be identified.
// Pure Node (zlib only). Usage: node scripts/make-samples.mjs <outDir>
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import zlib from 'node:zlib';

const FONT = {
  0: [14, 17, 19, 21, 25, 17, 14], 1: [4, 12, 4, 4, 4, 4, 14], 2: [14, 17, 1, 2, 4, 8, 31],
  3: [31, 2, 4, 2, 1, 17, 14], 4: [2, 6, 10, 18, 31, 2, 2], 5: [31, 16, 30, 1, 1, 17, 14],
  6: [6, 8, 16, 30, 17, 17, 14], 7: [31, 1, 2, 4, 8, 8, 8], 8: [14, 17, 17, 14, 17, 17, 14],
  9: [14, 17, 17, 15, 1, 2, 12], A: [14, 17, 17, 31, 17, 17, 17], B: [30, 17, 17, 30, 17, 17, 30],
  C: [14, 17, 16, 16, 16, 17, 14], D: [28, 18, 17, 17, 17, 18, 28], E: [31, 16, 16, 30, 16, 16, 31],
  F: [31, 16, 16, 30, 16, 16, 16], G: [14, 17, 16, 23, 17, 17, 15], H: [17, 17, 17, 31, 17, 17, 17],
  I: [14, 4, 4, 4, 4, 4, 14], J: [7, 2, 2, 2, 2, 18, 12], K: [17, 18, 20, 24, 20, 18, 17],
  L: [16, 16, 16, 16, 16, 16, 31], M: [17, 27, 21, 21, 17, 17, 17], N: [17, 17, 25, 21, 19, 17, 17],
  O: [14, 17, 17, 17, 17, 17, 14], P: [30, 17, 17, 30, 16, 16, 16], Q: [14, 17, 17, 17, 21, 18, 13],
  R: [30, 17, 17, 30, 20, 18, 17], S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14], V: [17, 17, 17, 17, 17, 10, 4], W: [17, 17, 17, 21, 21, 21, 10],
  X: [17, 17, 10, 4, 10, 17, 17], Y: [17, 17, 17, 10, 4, 4, 4], Z: [31, 1, 2, 4, 8, 16, 31],
  '-': [0, 0, 0, 31, 0, 0, 0], x: [0, 0, 17, 10, 4, 10, 17], ' ': [0, 0, 0, 0, 0, 0, 0],
};

class Img {
  constructor(w, h, bg = [0, 0, 0, 0]) {
    this.w = w;
    this.h = h;
    this.px = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) this.px.set(bg, i * 4);
  }
  rect(x, y, w, h, c) {
    // Integer pixel coords only: a fractional y would shift the row index sideways.
    const x0 = Math.max(0, Math.round(x)), y0 = Math.max(0, Math.round(y));
    const x1 = Math.min(this.w, Math.round(x + w)), y1 = Math.min(this.h, Math.round(y + h));
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) this.px.set(c, (yy * this.w + xx) * 4);
  }
  text(str, x, y, s, c) {
    let cx = x;
    for (const ch of String(str)) {
      const g = FONT[ch] ?? FONT[' '];
      g.forEach((row, ry) => {
        for (let rx = 0; rx < 5; rx++) if (row & (1 << (4 - rx))) this.rect(cx + rx * s, y + ry * s, s, s, c);
      });
      cx += 6 * s;
    }
  }
  textW(str, s) {
    return String(str).length * 6 * s - s;
  }
  png() {
    const row = this.w * 4 + 1;
    const raw = Buffer.alloc(row * this.h);
    for (let y = 0; y < this.h; y++) {
      raw[y * row] = 0;
      Buffer.from(this.px.buffer, y * this.w * 4, this.w * 4).copy(raw, y * row + 1);
    }
    const chunk = (type, data) => {
      const len = Buffer.alloc(4);
      len.writeUInt32BE(data.length);
      const td = Buffer.concat([Buffer.from(type), data]);
      const crc = Buffer.alloc(4);
      crc.writeUInt32BE(zlib.crc32(td));
      return Buffer.concat([len, td, crc]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(this.w, 0);
    ihdr.writeUInt32BE(this.h, 4);
    ihdr[8] = 8;
    ihdr[9] = 6; // RGBA
    return Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', ihdr),
      chunk('IDAT', zlib.deflateSync(raw, { level: 6 })),
      chunk('IEND', Buffer.alloc(0)),
    ]);
  }
}

const col = (i) => (i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(64 + Math.floor(i / 26)) + String.fromCharCode(65 + (i % 26)));
const CORNERS = [
  [255, 59, 48, 255],
  [52, 199, 89, 255],
  [0, 122, 255, 255],
  [255, 204, 0, 255],
];

function gridSample(w, h, title, { transparent = false, big = null, swap = false } = {}) {
  const img = new Img(w, h, transparent ? [0, 0, 0, 0] : [255, 255, 255, 255]);
  const cols = Math.ceil(w / 100), rows = Math.ceil(h / 100);
  if (!transparent) {
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        // Hue-ish by column, lightness by row: unique per cell.
        const R = 150 + Math.round((c / Math.max(1, cols - 1)) * 100);
        const G = 235 - Math.round((r / Math.max(1, rows - 1)) * 110);
        const B = 245 - Math.round((c / Math.max(1, cols - 1)) * 120);
        img.rect(c * 100, r * 100, 100, 100, swap ? [B, R, G, 255] : [R, G, B, 255]);
      }
  } else {
    // Semi-transparent band through the middle to test partial alpha.
    img.rect(0, Math.round(h * 0.45), w, Math.round(h * 0.1), [255, 106, 43, 128]);
  }
  const line = [40, 40, 40, 255];
  for (let x = 0; x <= w; x += 100) img.rect(x - (x % 500 === 0 ? 2 : 0), 0, x % 500 === 0 ? 4 : 1, h, line);
  for (let y = 0; y <= h; y += 100) img.rect(0, y - (y % 500 === 0 ? 2 : 0), w, y % 500 === 0 ? 4 : 1, line);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) img.text(`${col(c)}${r + 1}`, c * 100 + 8, r * 100 + 8, 3, [30, 30, 30, 255]);
  // Border 6px.
  const border = [20, 20, 20, 255];
  img.rect(0, 0, w, 6, border);
  img.rect(0, h - 6, w, 6, border);
  img.rect(0, 0, 6, h, border);
  img.rect(w - 6, 0, 6, h, border);
  // Corners 1-4.
  const S = Math.min(180, Math.floor(Math.min(w, h) / 4));
  const pos = [[0, 0], [w - S, 0], [w - S, h - S], [0, h - S]];
  pos.forEach(([x, y], i) => {
    img.rect(x, y, S, S, CORNERS[i]);
    const s = Math.max(4, Math.floor(S / 11));
    img.text(String(i + 1), x + (S - img.textW('1', s)) / 2, y + (S - 7 * s) / 2, s, i === 3 ? [0, 0, 0, 255] : [255, 255, 255, 255]);
  });
  // Centre crosshair + title.
  const cx = Math.round(w / 2), cy = Math.round(h / 2);
  img.rect(cx - 60, cy - 2, 120, 4, [0, 0, 0, 255]);
  img.rect(cx - 2, cy - 60, 4, 120, [0, 0, 0, 255]);
  const ts = Math.max(4, Math.floor(w / 220));
  img.text(title, cx - img.textW(title, ts) / 2, cy + 80, ts, [0, 0, 0, 255]);
  if (big) img.text(big, cx - img.textW(big, 40) / 2, cy - 60 - 7 * 40 - 20, 40, [0, 0, 0, 255]);
  return img;
}

const out = process.argv[2] || 'samples';
mkdirSync(join(out, 'dup-a'), { recursive: true });
mkdirSync(join(out, 'dup-b'), { recursive: true });

const write = (name, img) => {
  writeFileSync(join(out, name), img.png());
  console.log(`${name}  ${img.w}x${img.h}`);
};
write('portrait-mobile.png', gridSample(1170, 2532, 'PORTRAIT 1170x2532'));
write('wide-dashboard.png', gridSample(3200, 1400, 'WIDE 3200x1400'));
write('transparent-ui.png', gridSample(1200, 900, 'ALPHA 1200x900', { transparent: true }));
write('dup-a/screen.png', gridSample(1600, 1000, 'DUP A', { big: 'A' }));
write('dup-b/screen.png', gridSample(1600, 1000, 'DUP B', { big: 'B', swap: true }));
// Stand-in for the user's Bookstore Reviews phone screenshot (375 px wide, 1x).
write('bookstore-reviews-standin.png', gridSample(375, 812, 'STAND-IN'));
write('small-card.png', gridSample(600, 400, 'SMALL'));
// Invalid inputs.
writeFileSync(join(out, 'broken.png'), Buffer.from('this is not a png, just text pretending to be one'));
writeFileSync(join(out, 'notes.txt'), 'not an image');
console.log('broken.png (invalid), notes.txt (invalid)');
