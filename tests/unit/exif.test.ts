import { describe, expect, it } from 'vitest';
import { buildExif, readExif, withExif } from '../../src/exif.ts';

// ---- a tiny TIFF/EXIF reader, independent of the code under test ----

type Tags = Map<number, number | string | [number, number]>;
interface Parsed { ifd0: Tags; exif: Tags; next: number; le: boolean }

function parseExif(app1: Uint8Array): Parsed {
  expect([...app1.subarray(0, 6)]).toEqual([0x45, 0x78, 0x69, 0x66, 0, 0]);
  const t = new DataView(app1.buffer, app1.byteOffset + 6, app1.byteLength - 6);
  const le = t.getUint16(0) === 0x4949;
  expect(t.getUint16(2, le)).toBe(42);
  const ifd = (off: number): [Tags, number] => {
    const tags: Tags = new Map();
    const n = t.getUint16(off, le);
    for (let i = 0; i < n; i++) {
      const e = off + 2 + i * 12;
      const tag = t.getUint16(e, le), type = t.getUint16(e + 2, le), count = t.getUint32(e + 4, le);
      if (type === 2) {
        const at = count > 4 ? t.getUint32(e + 8, le) : e + 8;
        let s = '';
        for (let k = 0; k < count - 1; k++) s += String.fromCharCode(t.getUint8(at + k));
        tags.set(tag, s);
      } else if (type === 3) tags.set(tag, t.getUint16(e + 8, le));
      else if (type === 4) tags.set(tag, t.getUint32(e + 8, le));
      else if (type === 5) { const at = t.getUint32(e + 8, le); tags.set(tag, [t.getUint32(at, le), t.getUint32(at + 4, le)]); }
    }
    return [tags, t.getUint32(off + 2 + n * 12, le)];
  };
  const [ifd0, next] = ifd(t.getUint32(4, le));
  const exifAt = ifd0.get(0x8769);
  const exif = typeof exifAt === 'number' ? ifd(exifAt)[0] : new Map();
  return { ifd0, exif, next, le };
}

// ---- fixtures ----

const seg = (marker: number, body: number[]): number[] => [0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255, ...body];

/** Little-endian EXIF: IFD0 with Make + Orientation, and a link to an IFD1 (thumbnail). */
function exifLE(orientation: number): number[] {
  const b: number[] = [];
  const u16 = (v: number) => b.push(v & 255, v >> 8);
  const u32 = (v: number) => b.push(v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24);
  b.push(0x49, 0x49); u16(42); u32(8);
  u16(2);
  u16(0x010f); u16(2); u32(4); b.push(0x53, 0x6f, 0x6e, 0);          // Make "Son"
  u16(0x0112); u16(3); u32(1); u16(orientation); u16(0);
  u32(38);                                                             // IFD1 offset
  u16(0); u32(0);                                                      // IFD1: empty
  return [0x45, 0x78, 0x69, 0x66, 0, 0, ...b];
}

function jpeg(...segments: number[][]): ArrayBuffer {
  const bytes = [0xff, 0xd8, ...segments.flat(), ...seg(0xdb, [0, 1, 2]), 0xff, 0xda, 0, 2, 0xff, 0xd9];
  return new Uint8Array(bytes).buffer;
}
const jfif = seg(0xe0, [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);

describe('readExif', () => {
  it('returns the APP1 payload with Orientation reset to 1 and the thumbnail unlinked', () => {
    const app1 = readExif(jpeg(jfif, seg(0xe1, exifLE(6))));
    expect(app1).not.toBeNull();
    const p = parseExif(app1!);
    expect(p.le).toBe(true);
    expect(p.ifd0.get(0x0112)).toBe(1);
    expect(p.ifd0.get(0x010f)).toBe('Son');
    expect(p.next).toBe(0);
  });

  it('returns null for files without EXIF or that are not JPEG', () => {
    expect(readExif(jpeg(jfif))).toBeNull();
    expect(readExif(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]).buffer)).toBeNull();
    expect(readExif(new ArrayBuffer(0))).toBeNull();
  });

  it('skips an XMP APP1 and finds the EXIF one after it', () => {
    const xmp = seg(0xe1, [...new TextEncoder().encode('http://ns.adobe.com/xap/1.0/\0<x/>')]);
    expect(readExif(jpeg(xmp, seg(0xe1, exifLE(3))))).not.toBeNull();
  });

  it('gives up on a broken TIFF instead of throwing', () => {
    const broken = [0x45, 0x78, 0x69, 0x66, 0, 0, 0x49, 0x49, 42, 0, 0xff, 0xff, 0, 0];
    expect(readExif(jpeg(seg(0xe1, broken)))).toBeNull();
  });
});

describe('withExif', () => {
  const exif = new Uint8Array(exifLE(1));

  it('inserts APP1 after JFIF APP0', () => {
    const src = new Uint8Array(jpeg(jfif));
    const out = withExif(src, exif);
    expect(out.length).toBe(src.length + exif.length + 4);
    expect([...out.subarray(0, 2 + jfif.length)]).toEqual([0xff, 0xd8, ...jfif]);
    const at = 2 + jfif.length;
    expect([out[at], out[at + 1]]).toEqual([0xff, 0xe1]);
    expect((out[at + 2] << 8) | out[at + 3]).toBe(exif.length + 2);
    // and it reads back
    expect(parseExif(readExif(out.slice().buffer)!).ifd0.get(0x010f)).toBe('Son');
  });

  it('inserts right after SOI when there is no JFIF', () => {
    const out = withExif(new Uint8Array(jpeg()), exif);
    expect([out[2], out[3]]).toEqual([0xff, 0xe1]);
  });

  it('leaves the JPEG alone without EXIF or when EXIF does not fit a segment', () => {
    const src = new Uint8Array(jpeg(jfif));
    expect(withExif(src, null)).toBe(src);
    expect(withExif(src, new Uint8Array(0x10000))).toBe(src);
  });
});

describe('buildExif', () => {
  it('writes camera, lens, exposure and date from LibRaw metadata', () => {
    const app1 = buildExif({
      make: 'Sony', model: 'ILCE-6400', lens: 'E 16-55mm F2.8 G',
      timestamp: Date.UTC(2026, 10, 3, 14, 5, 9) / 1000,
      shutter: 1 / 250, aperture: 2.8, iso: 400, focal: 35,
    });
    const { ifd0, exif, le } = parseExif(app1!);
    expect(le).toBe(false);
    expect(ifd0.get(0x010f)).toBe('Sony');
    expect(ifd0.get(0x0110)).toBe('ILCE-6400');
    expect(ifd0.get(0x0112)).toBe(1);
    expect(ifd0.get(0x0131)).toBe('Plenka PWA');
    expect(ifd0.get(0x0132)).toBe('2026:11:03 14:05:09');
    expect(exif.get(0x829a)).toEqual([1, 250]);
    expect(exif.get(0x829d)).toEqual([28, 10]);
    expect(exif.get(0x8827)).toBe(400);
    expect(exif.get(0x9003)).toBe('2026:11:03 14:05:09');
    expect(exif.get(0x920a)).toEqual([350, 10]);
    expect(exif.get(0xa434)).toBe('E 16-55mm F2.8 G');
  });

  it('tags are sorted, as TIFF requires', () => {
    const { ifd0, exif } = parseExif(buildExif({ make: 'X', model: 'Y', timestamp: 1, shutter: 2, iso: 100 })!);
    for (const m of [ifd0, exif]) expect([...m.keys()]).toEqual([...m.keys()].sort((a, b) => a - b));
  });

  it('skips what LibRaw did not report and drops non-ASCII', () => {
    const { ifd0, exif } = parseExif(buildExif({ make: 'Fujifilm ✓', model: '', shutter: 0, iso: 0 })!);
    expect(ifd0.get(0x010f)).toBe('Fujifilm');
    expect(ifd0.has(0x0132)).toBe(false);
    expect(exif.size).toBe(0);
    expect(buildExif(null)).toBeNull();
  });

  it('fits into a JPEG', () => {
    const app1 = buildExif({ make: 'Nikon', model: 'D850', shutter: 0.5 })!;
    const out = withExif(new Uint8Array(jpeg(jfif)), app1);
    expect(readExif(out.slice().buffer)).not.toBeNull();
    expect(parseExif(app1).exif.get(0x829a)).toEqual([1, 2]);
  });
});
