import type { RawInfo } from './shared.ts';

// Carries the camera's EXIF (date, lens, exposure…) over to the graded JPEG.
// The browser already applied the EXIF orientation when it decoded the photo,
// so the copy gets Orientation = 1 (and no thumbnail, which would be stale).

/** Returns the APP1 Exif payload ("Exif\0\0" + TIFF) of a JPEG, or null. */
export function readExif(buf: ArrayBuffer): Uint8Array | null {
  const d = new DataView(buf);
  if (d.byteLength < 4 || d.getUint16(0) !== 0xffd8) return null;
  let p = 2;
  while (p + 4 <= d.byteLength) {
    const m = d.getUint16(p);
    if ((m & 0xff00) !== 0xff00 || m === 0xffda) break;
    const len = d.getUint16(p + 2);
    if (m === 0xffe1 && len > 8 && d.getUint32(p + 4) === 0x45786966) {
      const exif = new Uint8Array(buf.slice(p + 4, p + 2 + len));
      try { fixExif(exif); } catch { return null; }
      return exif;
    }
    p += 2 + len;
  }
  return null;
}

/**
 * The APP1 Exif payload for raw EXIF bytes from another container (the Exif
 * item of a HEIC): a TIFF header, possibly behind "Exif\0\0". Orientation is
 * reset to 1 like readExif does. null if it isn't EXIF or doesn't fit APP1.
 */
export function exifFromTiff(tiff: Uint8Array): Uint8Array | null {
  const mark = [0x45, 0x78, 0x69, 0x66, 0, 0];
  if (mark.every((v, i) => tiff[i] === v)) tiff = tiff.subarray(6);
  const t = tiff[0] << 8 | tiff[1];
  if (tiff.length < 8 || (t !== 0x4949 && t !== 0x4d4d) || tiff.length + 8 > 0xffff) return null;
  const exif = new Uint8Array(6 + tiff.length);
  exif.set(mark);
  exif.set(tiff, 6);
  try { fixExif(exif); } catch { return null; }
  return exif;
}

function fixExif(exif: Uint8Array): void {
  const t = new DataView(exif.buffer, exif.byteOffset + 6, exif.byteLength - 6);
  const le = t.getUint16(0) === 0x4949;
  const u16 = (o: number): number => t.getUint16(o, le), u32 = (o: number): number => t.getUint32(o, le);
  const ifd0 = u32(4);
  const n = u16(ifd0);
  for (let i = 0; i < n; i++) {
    const e = ifd0 + 2 + i * 12;
    if (u16(e) === 0x0112) t.setUint16(e + 8, 1, le);      // Orientation -> top-left
  }
  // Drop IFD1 (embedded thumbnail): the link is cleared, its bytes stay unused.
  const next = ifd0 + 2 + n * 12;
  if (next + 4 <= t.byteLength) t.setUint32(next, 0, le);
}

/** Inserts an APP1 Exif segment right after SOI (and after JFIF APP0 if present). */
export function withExif(jpeg: Uint8Array, exif: Uint8Array | null): Uint8Array {
  if (!exif || exif.length + 2 > 0xffff) return jpeg;
  const src = new Uint8Array(jpeg);
  let at = 2;
  if (src[2] === 0xff && src[3] === 0xe0) at = 4 + ((src[4] << 8) | src[5]);
  const out = new Uint8Array(src.length + exif.length + 4);
  out.set(src.subarray(0, at), 0);
  out[at] = 0xff; out[at + 1] = 0xe1;
  out[at + 2] = (exif.length + 2) >> 8; out[at + 3] = (exif.length + 2) & 0xff;
  out.set(exif, at + 4);
  out.set(src.subarray(at), at + 4 + exif.length);
  return out;
}

type Rational = [num: number, den: number];
type Entry =
  | [tag: number, type: 2, value: Uint8Array]      // ASCII
  | [tag: number, type: 3 | 4, value: number]      // SHORT / LONG
  | [tag: number, type: 5, value: Rational];       // RATIONAL

/**
 * A minimal EXIF block (Make, Model, date, exposure, lens) for photos decoded
 * from RAW, from the metadata LibRaw reports. Big-endian TIFF.
 */
export function buildExif(info: RawInfo | null | undefined): Uint8Array | null {
  if (!info) return null;
  const ascii = (s: string | undefined): Uint8Array => new TextEncoder().encode(String(s || '').replace(/[^\x20-\x7e]/g, '').trim() + '\0');
  const rat = (v: number | undefined, den = 1): Rational | null => {
    if (v === undefined || !(v > 0)) return null;
    if (v < 1 && den === 1) return [1, Math.round(1 / v)];           // shutter 1/250
    return [Math.round(v * den), den];
  };
  const pad = (n: number): string => String(n).padStart(2, '0');
  let date = null;
  if (info.timestamp && info.timestamp > 0) {
    // LibRaw builds the timestamp with mktime() from the camera's wall clock;
    // the wasm libc runs in UTC, so reading it back in UTC gives that clock.
    const d = new Date(info.timestamp * 1000);
    date = `${d.getUTCFullYear()}:${pad(d.getUTCMonth() + 1)}:${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
  }
  // [tag, type, value]: type 2 ascii, 3 short, 5 rational, 4 long
  const ifd0: Entry[] = [[0x010f, 2, ascii(info.make)], [0x0110, 2, ascii(info.model)], [0x0112, 3, 1],
    [0x0131, 2, ascii('Plenka PWA')]];
  if (date) ifd0.push([0x0132, 2, ascii(date)]);
  const exif: Entry[] = [];
  const t = rat(info.shutter); if (t) exif.push([0x829a, 5, t]);
  const f = rat(info.aperture, 10); if (f) exif.push([0x829d, 5, f]);
  if (info.iso && info.iso > 0) exif.push([0x8827, 3, Math.min(65535, Math.round(info.iso))]);
  if (date) { exif.push([0x9003, 2, ascii(date)]); exif.push([0x9004, 2, ascii(date)]); }
  const fl = rat(info.focal, 10); if (fl) exif.push([0x920a, 5, fl]);
  if (info.lens) exif.push([0xa434, 2, ascii(info.lens)]);
  ifd0.sort((a, b) => a[0] - b[0]);
  exif.sort((a, b) => a[0] - b[0]);
  ifd0.push([0x8769, 4, 0]);                       // ExifIFD pointer, patched below
  ifd0.sort((a, b) => a[0] - b[0]);

  const bytes: number[] = [];
  const u16 = (v: number): number => bytes.push(v >> 8 & 255, v & 255);
  const u32 = (v: number): number => bytes.push(v >>> 24 & 255, v >> 16 & 255, v >> 8 & 255, v & 255);
  const ifdSize = (n: number): number => 2 + n * 12 + 4;
  const extra = (e: Entry): number => (e[1] === 2 ? (e[2].length > 4 ? e[2].length : 0) : e[1] === 5 ? 8 : 0);
  const size0 = ifdSize(ifd0.length) + ifd0.reduce((a, e) => a + extra(e), 0);
  const exifAt = 8 + size0;
  function write(entries: Entry[], at: number): void {
    let data = at + ifdSize(entries.length);
    const tail: number[] = [];
    u16(entries.length);
    for (const [tag, type, v] of entries) {
      u16(tag); u16(type);
      if (type === 2) {
        u32(v.length);
        if (v.length > 4) { u32(data); tail.push(...v); data += v.length; } else { const b = [...v, 0, 0, 0, 0].slice(0, 4); bytes.push(...b); }
      } else if (type === 3) { u32(1); u16(v); u16(0); }
      else if (type === 4) { u32(1); u32(tag === 0x8769 ? exifAt : v); }
      else if (type === 5) { u32(1); u32(data); data += 8; const r = []; const save = bytes.length; u32(v[0]); u32(v[1]); r.push(...bytes.splice(save, 8)); tail.push(...r); }
    }
    u32(0);
    bytes.push(...tail);
  }
  bytes.push(0x4d, 0x4d); u16(42); u32(8);
  write(ifd0, 8);
  write(exif, exifAt);
  const head = [0x45, 0x78, 0x69, 0x66, 0, 0];
  return new Uint8Array([...head, ...bytes]);
}
