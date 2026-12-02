// HEIF/HEIC container parsing (ISO/IEC 23008-12), just what the app needs:
// is this a HEIF file, its EXIF, and its colour space. The pixels themselves
// come from the browser (Safari decodes HEIC natively) or from libheif in a
// worker (workers/heif-worker.ts) everywhere else.
import { exifFromTiff } from './exif.ts';

/** 3x3 matrix, row-major, linear RGB of the file -> linear sRGB. */
export type Mat3 = [number, number, number, number, number, number, number, number, number];

export interface HeifInfo {
  /** APP1 Exif payload ("Exif\0\0" + TIFF), orientation reset to 1, or null. */
  exif: Uint8Array | null;
  /**
   * libheif returns the stored RGB values, without colour management. When the
   * photo is not sRGB (iPhones shoot Display P3), this converts it to sRGB.
   * null when it already is sRGB.
   */
  toSrgb: Mat3 | null;
}

// Brands of HEVC-coded HEIF (HEIC) and of generic HEIF image files.
const BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1']);

interface Box { type: string; start: number; body: number; end: number }

const fourcc = (d: DataView, p: number): string =>
  String.fromCharCode(d.getUint8(p), d.getUint8(p + 1), d.getUint8(p + 2), d.getUint8(p + 3));

function* boxes(d: DataView, start: number, end: number): Generator<Box> {
  let p = start;
  while (p + 8 <= end) {
    let size = d.getUint32(p), body = p + 8;
    const type = fourcc(d, p + 4);
    if (size === 1) {
      if (p + 16 > end) return;
      size = Number(d.getBigUint64(p + 8));
      body = p + 16;
    } else if (size === 0) {
      size = end - p;
    }
    if (size < body - p || p + size > end) return;
    yield { type, start: p, body, end: p + size };
    p += size;
  }
}
const child = (d: DataView, parent: { body: number; end: number }, type: string, skip = 0): Box | undefined => {
  for (const b of boxes(d, parent.body + skip, parent.end)) if (b.type === type) return b;
  return undefined;
};

/** True when the bytes start with an ftyp box of a HEIF/HEIC brand (AVIF excluded). */
export function isHeif(buf: ArrayBuffer): boolean {
  const d = new DataView(buf);
  if (d.byteLength < 16 || fourcc(d, 4) !== 'ftyp') return false;
  const end = Math.min(d.getUint32(0), d.byteLength);
  const brands = [fourcc(d, 8)];
  for (let p = 16; p + 4 <= end; p += 4) brands.push(fourcc(d, p));
  if (brands.includes('avif') || brands.includes('avis')) return false;
  return brands.some((b) => BRANDS.has(b));
}

/** Reads n bytes (0, 4 or 8) as an unsigned integer. */
function uint(d: DataView, p: number, n: number): number {
  return n === 0 ? 0 : n === 4 ? d.getUint32(p) : n === 8 ? Number(d.getBigUint64(p)) : n === 2 ? d.getUint16(p) : d.getUint8(p);
}

interface Item { type: string; extents: { offset: number; length: number }[]; idat: boolean }

/** Items of the meta box: id -> type and where its data is. */
function items(d: DataView, meta: Box): Map<number, Item> {
  const out = new Map<number, Item>();
  const iinf = child(d, meta, 'iinf', 4);
  if (iinf) {
    const v = d.getUint8(iinf.body);
    for (const infe of boxes(d, iinf.body + 4 + (v === 0 ? 2 : 4), iinf.end)) {
      if (infe.type !== 'infe') continue;
      const iv = d.getUint8(infe.body);
      if (iv < 2) continue;
      const id = iv === 2 ? d.getUint16(infe.body + 4) : d.getUint32(infe.body + 4);
      const at = infe.body + 4 + (iv === 2 ? 2 : 4) + 2;
      out.set(id, { type: fourcc(d, at), extents: [], idat: false });
    }
  }
  const iloc = child(d, meta, 'iloc', 4);
  if (iloc) {
    let p = iloc.body;
    const v = d.getUint8(p); p += 4;
    const a = d.getUint8(p), b = d.getUint8(p + 1); p += 2;
    const offSize = a >> 4, lenSize = a & 15, baseSize = b >> 4, idxSize = v >= 1 ? b & 15 : 0;
    const count = v < 2 ? d.getUint16(p) : d.getUint32(p); p += v < 2 ? 2 : 4;
    for (let i = 0; i < count && p < iloc.end; i++) {
      const id = v < 2 ? d.getUint16(p) : d.getUint32(p); p += v < 2 ? 2 : 4;
      let method = 0;
      if (v >= 1) { method = d.getUint16(p) & 15; p += 2; }
      p += 2;                                           // data_reference_index
      const base = uint(d, p, baseSize); p += baseSize;
      const n = d.getUint16(p); p += 2;
      const extents: Item['extents'] = [];
      for (let k = 0; k < n; k++) {
        p += idxSize;
        const offset = uint(d, p, offSize); p += offSize;
        const length = uint(d, p, lenSize); p += lenSize;
        extents.push({ offset: base + offset, length });
      }
      const it = out.get(id);
      if (it) { it.extents = extents; it.idat = method === 1; }
    }
  }
  return out;
}

function itemData(d: DataView, meta: Box, it: Item): Uint8Array | null {
  let origin = 0;
  if (it.idat) {
    const idat = child(d, meta, 'idat', 4);
    if (!idat) return null;
    origin = idat.body;
  }
  const parts: Uint8Array[] = [];
  for (const { offset, length } of it.extents) {
    const from = origin + offset;
    const len = length || d.byteLength - from;
    if (from + len > d.byteLength) return null;
    parts.push(new Uint8Array(d.buffer, d.byteOffset + from, len));
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** The colr property of the primary item (or the first colr in the file). */
function colr(d: DataView, meta: Box, primary: number): Box | undefined {
  const iprp = child(d, meta, 'iprp', 4);
  const ipco = iprp && child(d, iprp, 'ipco');
  if (!iprp || !ipco) return undefined;
  const props = [...boxes(d, ipco.body, ipco.end)];
  const ipma = child(d, iprp, 'ipma');
  if (ipma) {
    let p = ipma.body;
    const v = d.getUint8(p), flags = d.getUint8(p + 3); p += 4;
    const n = d.getUint32(p); p += 4;
    for (let i = 0; i < n && p < ipma.end; i++) {
      const id = v < 1 ? d.getUint16(p) : d.getUint32(p); p += v < 1 ? 2 : 4;
      const m = d.getUint8(p++);
      for (let k = 0; k < m; k++) {
        const idx = flags & 1 ? d.getUint16(p) & 0x7fff : d.getUint8(p) & 0x7f;
        p += flags & 1 ? 2 : 1;
        if (id === primary && props[idx - 1]?.type === 'colr') return props[idx - 1];
      }
    }
  }
  return props.find((b) => b.type === 'colr');
}

// Linear RGB -> XYZ (D50-adapted, as ICC profiles store it) of sRGB.
const SRGB_D50: Mat3 = [0.43607, 0.38515, 0.14307, 0.22249, 0.71687, 0.06061, 0.01392, 0.09708, 0.7141];
/** Display P3 -> sRGB (both D65, linear). */
export const P3_TO_SRGB: Mat3 = [1.2249, -0.2247, 0, -0.042, 1.0419, 0, -0.0197, -0.0786, 1.0979];

function mul(a: Mat3, b: Mat3): Mat3 {
  const o = new Array<number>(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
  return o as Mat3;
}
function inv(m: Mat3): Mat3 {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [A, -(b * i - c * h), b * f - c * e, B, a * i - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d]
    .map((v) => v / det) as Mat3;
}
const identity = (m: Mat3): boolean => m.every((v, k) => Math.abs(v - (k % 4 === 0 ? 1 : 0)) < 0.01);

/**
 * RGB -> sRGB for an ICC profile, from its colorant tags (a matrix/TRC display
 * profile, like the iPhone's Display P3). The tone curve is taken to be sRGB's,
 * which is what Display P3 uses. null: sRGB, or a profile it doesn't understand.
 */
export function iccToSrgb(icc: Uint8Array): Mat3 | null {
  const d = new DataView(icc.buffer, icc.byteOffset, icc.byteLength);
  if (d.byteLength < 132 || fourcc(d, 16) !== 'RGB ') return null;
  const xyz: Record<string, [number, number, number]> = {};
  const n = d.getUint32(128);
  for (let i = 0; i < n && 132 + i * 12 + 12 <= d.byteLength; i++) {
    const e = 132 + i * 12, sig = fourcc(d, e), off = d.getUint32(e + 4);
    if (!/^[rgb]XYZ$/.test(sig) || off + 20 > d.byteLength || fourcc(d, off) !== 'XYZ ') continue;
    xyz[sig] = [d.getInt32(off + 8) / 65536, d.getInt32(off + 12) / 65536, d.getInt32(off + 16) / 65536];
  }
  const { rXYZ: r, gXYZ: g, bXYZ: b } = xyz;
  if (!r || !g || !b) return null;
  const m = mul(inv(SRGB_D50), [r[0], g[0], b[0], r[1], g[1], b[1], r[2], g[2], b[2]]);
  return identity(m) ? null : m;
}

/** EXIF and colour space of a HEIF file. */
export function heifInfo(buf: ArrayBuffer): HeifInfo {
  const info: HeifInfo = { exif: null, toSrgb: null };
  const d = new DataView(buf);
  const meta = [...boxes(d, 0, d.byteLength)].find((b) => b.type === 'meta');
  if (!meta) return info;
  try {
    const pitm = child(d, meta, 'pitm', 4);
    const primary = pitm ? (d.getUint8(pitm.body) === 0 ? d.getUint16(pitm.body + 4) : d.getUint32(pitm.body + 4)) : -1;
    for (const it of items(d, meta).values()) {
      if (it.type !== 'Exif') continue;
      const data = itemData(d, meta, it);
      if (!data || data.length < 8) break;
      // exif_tiff_header_offset, then (usually "Exif\0\0" and) the TIFF header.
      const skip = new DataView(data.buffer, data.byteOffset).getUint32(0);
      info.exif = exifFromTiff(data.subarray(4 + skip));
      break;
    }
    const c = colr(d, meta, primary);
    if (c) {
      const kind = fourcc(d, c.body);
      if (kind === 'nclx') {
        if (d.getUint16(c.body + 4) === 12) info.toSrgb = P3_TO_SRGB;     // colour_primaries 12: Display P3
      } else if (kind === 'prof' || kind === 'rICC') {
        info.toSrgb = iccToSrgb(new Uint8Array(buf, c.body + 4, c.end - c.body - 4));
      }
    }
  } catch {
    // A truncated or odd file: the photo still opens, just without these.
  }
  return info;
}
