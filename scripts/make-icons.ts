/**
 * Draws the app icon (a stylised circuit with a car) and writes PNGs to public/.
 * No image libraries: pixels are drawn with distance functions and encoded with zlib.
 *   npx tsx scripts/make-icons.ts
 */
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

type RGB = [number, number, number];
const BG: RGB = [11, 13, 17];
const TRACK: RGB = [235, 238, 243];
const RED: RGB = [225, 6, 0];
const YELLOW: RGB = [245, 197, 24];

function crc32(buf: Buffer) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}
function chunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size: number, px: (x: number, y: number) => RGB) {
  const raw = Buffer.alloc(size * (size * 3 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const c = px(x, y);
      raw.set(c.map((v) => Math.round(v)), y * (size * 3 + 1) + 1 + x * 3);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** signed distance to a rounded rectangle centred on 0,0 */
function sdRoundRect(x: number, y: number, hw: number, hh: number, r: number) {
  const qx = Math.abs(x) - hw + r;
  const qy = Math.abs(y) - hh + r;
  return Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - r;
}

/** the icon in unit coordinates (-1..1), drawn with 2×2 supersampling */
function shade(u: number, v: number): RGB {
  let c = BG;
  // circuit: a rounded-rectangle loop, tilted slightly
  const a = -0.32;
  const x = u * Math.cos(a) - v * Math.sin(a);
  const y = u * Math.sin(a) + v * Math.cos(a);
  const d = Math.abs(sdRoundRect(x, y, 0.62, 0.36, 0.3));
  const w = 0.075;
  const ang = Math.atan2(y, x);
  const onTrack = clamp01((w - d) / 0.02);
  // a red sector along the top-right
  const red = ang > -2.2 && ang < -0.9 ? 1 : 0;
  c = mix(c, red ? RED : TRACK, onTrack);
  // start line
  if (Math.abs(x - 0.0) < 0.018 && y > 0.36 - w - 0.02 && y < 0.36 + w + 0.02) c = mix(c, BG, 0.9);
  // the car: a yellow dot on the track
  const cx = 0.62 * Math.cos(-0.05);
  const cy = 0.05;
  const dc = Math.hypot(x - cx, y - cy);
  c = mix(c, BG, clamp01((0.16 - dc) / 0.02));
  c = mix(c, YELLOW, clamp01((0.125 - dc) / 0.02));
  return c;
}

for (const [name, size] of [
  ['icon-192.png', 192],
  ['icon-512.png', 512],
  ['apple-touch-icon.png', 180],
] as const) {
  const buf = png(size, (px, py) => {
    let acc: RGB = [0, 0, 0];
    for (const [ox, oy] of [
      [0.25, 0.25],
      [0.75, 0.25],
      [0.25, 0.75],
      [0.75, 0.75],
    ]) {
      const s = shade(((px + ox) / size) * 2 - 1, ((py + oy) / size) * 2 - 1);
      acc = [acc[0] + s[0] / 4, acc[1] + s[1] / 4, acc[2] + s[2] / 4];
    }
    return acc;
  });
  writeFileSync(`public/${name}`, buf);
  console.log(`public/${name} ${buf.length} bytes`);
}
