// Test photos made on the fly. The one exception is tests/fixtures/iphone.heic:
// nothing here can encode HEVC (tools/heic_fixture.py makes it).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

type Encode = (img: { data: Uint8Array; width: number; height: number }, q: number) => { data: Uint8Array };
let encoder: Encode | undefined;

/** The app's own vendor JPEG encoder (jpeg-js), loaded into a sandbox. */
function jpegEncode(rgba: Uint8Array, width: number, height: number): Uint8Array {
  if (!encoder) {
    const src = readFileSync(fileURLToPath(new URL('../../public/vendor/jpeg-encoder.js', import.meta.url)), 'utf8');
    const ctx: Record<string, unknown> = { Uint8Array, Math, Array, Number, Uint8ClampedArray };
    runInNewContext(`${src}\nthis.encode = encode;`, ctx);
    encoder = ctx.encode as Encode;
  }
  return encoder({ data: rgba, width, height }, 92).data;
}

/** A colourful test scene: hue across, brightness down, a bright disc. */
function scene(w: number, h: number, linear = false): Float32Array {
  const out = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const hue = (x / w) * 6, v = 1 - (y / h) * 0.9;
      const k = (n: number) => { const t = (n + hue) % 6; return v * (1 - Math.max(0, Math.min(t, 4 - t, 1)) * 0.75); };
      let rgb = [k(5), k(3), k(1)];
      const dx = x - w * 0.5, dy = y - h * 0.4;
      if (dx * dx + dy * dy < (w * 0.12) ** 2) rgb = [1, 0.97, 0.9];
      if (linear) rgb = rgb.map((c) => c ** 2.2);
      out.set(rgb, (y * w + x) * 3);
    }
  }
  return out;
}

/** EXIF (little-endian) with Make, Model and Orientation. */
function exif(make: string, model: string, orientation: number): number[] {
  const b: number[] = [];
  const u16 = (v: number) => b.push(v & 255, v >> 8);
  const u32 = (v: number) => b.push(v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24);
  const mk = [...Buffer.from(make + '\0')], md = [...Buffer.from(model + '\0')];
  const dataAt = 8 + 2 + 3 * 12 + 4;
  b.push(0x49, 0x49); u16(42); u32(8);
  u16(3);
  u16(0x010f); u16(2); u32(mk.length); u32(dataAt);
  u16(0x0110); u16(2); u32(md.length); u32(dataAt + mk.length);
  u16(0x0112); u16(3); u32(1); u16(orientation); u16(0);
  u32(0);
  b.push(...mk, ...md);
  return [0x45, 0x78, 0x69, 0x66, 0, 0, ...b];
}

/** A JPEG straight from the "camera": w x h, with EXIF. */
export function cameraJpeg(w = 1200, h = 800): Buffer {
  const s = scene(w, h);
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    rgba.set([s[i * 3] * 255, s[i * 3 + 1] * 255, s[i * 3 + 2] * 255, 255], i * 4);
  }
  const jpeg = jpegEncode(rgba, w, h);
  const app1 = exif('Sony', 'ILCE-6400', 1);
  const seg = [0xff, 0xe1, (app1.length + 2) >> 8, (app1.length + 2) & 255, ...app1];
  return Buffer.concat([jpeg.subarray(0, 2), Buffer.from(seg), jpeg.subarray(2)]);
}

/**
 * A minimal uncompressed Bayer (RGGB) DNG that LibRaw opens: 16-bit linear
 * data whose camera space is linear sRGB (ColorMatrix1 = XYZ -> sRGB, D65).
 */
export function bayerDng(w = 320, h = 240): Buffer {
  const s = scene(w, h, true);
  const pix = new Uint16Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = (y & 1) === 0 ? ((x & 1) === 0 ? 0 : 1) : ((x & 1) === 0 ? 1 : 2);
      pix[y * w + x] = Math.round(Math.min(1, s[(y * w + x) * 3 + c] * 0.8) * 65535);
    }
  }
  const xyzToSrgb = [3.2406, -1.5372, -0.4986, -0.9689, 1.8758, 0.0415, 0.0557, -0.204, 1.057];
  type E = [tag: number, type: number, values: number[] | string];
  const entries: E[] = [
    [254, 4, [0]], [256, 4, [w]], [257, 4, [h]], [258, 3, [16]], [259, 3, [1]], [262, 3, [32803]],
    [271, 2, 'Plenka'], [272, 2, 'Test DNG'], [273, 4, [0]], [274, 3, [1]], [277, 3, [1]], [278, 4, [h]],
    [279, 4, [w * h * 2]], [284, 3, [1]], [33421, 3, [2, 2]], [33422, 1, [0, 1, 1, 2]],
    [50706, 1, [1, 4, 0, 0]], [50708, 2, 'Plenka Test DNG'], [50717, 4, [65535]],
    [50721, 10, xyzToSrgb], [50728, 5, [1, 1, 1]], [50778, 3, [21]],
  ];
  const size = (t: number) => ({ 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 10: 8 })[t]!;
  const ifdAt = 8, ifdLen = 2 + entries.length * 12 + 4;
  let extra = ifdAt + ifdLen;
  const head = Buffer.alloc(65536);
  head.write('II', 0, 'latin1'); head.writeUInt16LE(42, 2); head.writeUInt32LE(ifdAt, 4);
  head.writeUInt16LE(entries.length, ifdAt);
  const blobs: [number, Buffer][] = [];
  let stripEntry = 0;
  entries.forEach(([tag, type, values], i) => {
    const e = ifdAt + 2 + i * 12;
    const buf = typeof values === 'string' ? Buffer.from(values + '\0', 'latin1') : Buffer.alloc(values.length * size(type));
    if (typeof values !== 'string') {
      values.forEach((v, k) => {
        if (type === 1) buf.writeUInt8(v, k);
        else if (type === 3) buf.writeUInt16LE(v, k * 2);
        else if (type === 4) buf.writeUInt32LE(v, k * 4);
        else if (type === 5) { buf.writeUInt32LE(Math.round(v * 10000), k * 8); buf.writeUInt32LE(10000, k * 8 + 4); }
        else if (type === 10) { buf.writeInt32LE(Math.round(v * 10000), k * 8); buf.writeInt32LE(10000, k * 8 + 4); }
      });
    }
    head.writeUInt16LE(tag, e); head.writeUInt16LE(type, e + 2);
    head.writeUInt32LE(typeof values === 'string' ? buf.length : values.length, e + 4);
    if (tag === 273) stripEntry = e + 8;
    if (buf.length <= 4) buf.copy(head, e + 8);
    else { head.writeUInt32LE(extra, e + 8); blobs.push([extra, buf]); extra += buf.length + (buf.length & 1); }
  });
  head.writeUInt32LE(0, ifdAt + 2 + entries.length * 12);
  for (const [at, buf] of blobs) buf.copy(head, at);
  head.writeUInt32LE(extra, stripEntry);
  return Buffer.concat([head.subarray(0, extra), Buffer.from(pix.buffer)]);
}

/** Width and height from a JPEG's SOF segment. */
export function jpegSize(j: Buffer): [number, number] {
  let p = 2;
  while (p < j.length) {
    const m = j[p + 1], len = j.readUInt16BE(p + 2);
    if (m >= 0xc0 && m <= 0xc2) return [j.readUInt16BE(p + 7), j.readUInt16BE(p + 5)];
    p += 2 + len;
  }
  throw new Error('no SOF');
}

/** ASCII tag from the JPEG's EXIF (either byte order), or undefined. */
export function exifTag(j: Buffer, tag: number): string | number | undefined {
  const at = j.indexOf(Buffer.from('Exif\0\0', 'latin1'));
  if (at < 0) return undefined;
  const t = j.subarray(at + 6);
  const le = t.toString('latin1', 0, 2) === 'II';
  const u16 = (o: number) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o));
  const u32 = (o: number) => (le ? t.readUInt32LE(o) : t.readUInt32BE(o));
  const ifd = u32(4);
  for (let i = 0; i < u16(ifd); i++) {
    const e = ifd + 2 + i * 12;
    if (u16(e) !== tag) continue;
    const type = u16(e + 2), n = u32(e + 4);
    if (type === 3) return u16(e + 8);
    if (type === 2) { const o = n > 4 ? u32(e + 8) : e + 8; return t.toString('latin1', o, o + n - 1); }
  }
  return undefined;
}
