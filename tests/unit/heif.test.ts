import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { heifInfo, iccToSrgb, isHeif, P3_TO_SRGB } from '../../src/heif.ts';

// tests/fixtures/iphone.heic (tools/heic_fixture.py): HEVC, Display P3 ICC,
// EXIF Apple / iPhone 15 Pro / Orientation 6.
const fixture = readFileSync(new URL('../fixtures/iphone.heic', import.meta.url));
const heic = fixture.buffer.slice(fixture.byteOffset, fixture.byteOffset + fixture.byteLength) as ArrayBuffer;

const ftyp = (major: string, ...compat: string[]): ArrayBuffer => {
  const b = Buffer.alloc(16 + 4 * compat.length);
  b.writeUInt32BE(b.length, 0);
  b.write('ftyp', 4, 'latin1');
  b.write(major, 8, 'latin1');
  compat.forEach((c, i) => b.write(c, 16 + 4 * i, 'latin1'));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer;
};

function tiffTag(app1: Uint8Array, tag: number): string | number | undefined {
  const t = new DataView(app1.buffer, app1.byteOffset + 6, app1.byteLength - 6);
  const le = t.getUint16(0) === 0x4949;
  const ifd = t.getUint32(4, le), n = t.getUint16(ifd, le);
  for (let i = 0; i < n; i++) {
    const e = ifd + 2 + i * 12;
    if (t.getUint16(e, le) !== tag) continue;
    const type = t.getUint16(e + 2, le), count = t.getUint32(e + 4, le);
    if (type === 3) return t.getUint16(e + 8, le);
    const at = count > 4 ? t.getUint32(e + 8, le) : e + 8;
    return String.fromCharCode(...new Uint8Array(t.buffer, t.byteOffset + at, count - 1));
  }
  return undefined;
}

describe('isHeif', () => {
  it('recognises HEIC by its ftyp brands', () => {
    expect(isHeif(heic)).toBe(true);
    expect(isHeif(ftyp('heic', 'mif1', 'heic'))).toBe(true);
    expect(isHeif(ftyp('mif1', 'MiHE', 'miaf', 'MiHB', 'heic'))).toBe(true);    // iPhone
    expect(isHeif(ftyp('heix'))).toBe(true);
  });
  it('rejects JPEG, AVIF and video', () => {
    expect(isHeif(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]).buffer)).toBe(false);
    expect(isHeif(ftyp('avif', 'mif1', 'miaf'))).toBe(false);
    expect(isHeif(ftyp('qt  '))).toBe(false);
    expect(isHeif(new ArrayBuffer(4))).toBe(false);
  });
});

describe('heifInfo', () => {
  const info = heifInfo(heic);

  it('extracts the EXIF item as an APP1 payload, orientation reset', () => {
    expect(info.exif).not.toBeNull();
    expect([...info.exif!.subarray(0, 6)]).toEqual([0x45, 0x78, 0x69, 0x66, 0, 0]);
    expect(tiffTag(info.exif!, 0x010f)).toBe('Apple');
    expect(tiffTag(info.exif!, 0x0110)).toBe('iPhone 15 Pro');
    expect(tiffTag(info.exif!, 0x0112)).toBe(1);       // libheif / Safari already rotate by irot
  });

  it('turns the Display P3 ICC profile into a P3 -> sRGB matrix', () => {
    expect(info.toSrgb).not.toBeNull();
    info.toSrgb!.forEach((v, k) => expect(v).toBeCloseTo(P3_TO_SRGB[k], 2));
  });

  it('copes with a file that has no meta box', () => {
    expect(heifInfo(ftyp('heic'))).toEqual({ exif: null, toSrgb: null });
  });

  it('a truncated file still opens, without the extras', () => {
    expect(() => heifInfo(heic.slice(0, 300))).not.toThrow();
  });
});

describe('iccToSrgb', () => {
  it('is null for an sRGB profile', () => {
    // The colorants of the standard sRGB ICC profile.
    const icc = Buffer.alloc(132 + 3 * 12 + 3 * 20);
    icc.write('RGB ', 16, 'latin1');
    icc.writeUInt32BE(3, 128);
    const xyz = { rXYZ: [0.43607, 0.22249, 0.01392], gXYZ: [0.38515, 0.71687, 0.09708], bXYZ: [0.14307, 0.06061, 0.7141] };
    Object.entries(xyz).forEach(([sig, v], i) => {
      const off = 132 + 36 + i * 20;
      icc.write(sig, 132 + i * 12, 'latin1');
      icc.writeUInt32BE(off, 132 + i * 12 + 4);
      icc.writeUInt32BE(20, 132 + i * 12 + 8);
      icc.write('XYZ ', off, 'latin1');
      v.forEach((x, k) => icc.writeInt32BE(Math.round(x * 65536), off + 8 + k * 4));
    });
    expect(iccToSrgb(icc)).toBeNull();
  });
  it('is null for a non-RGB profile', () => {
    expect(iccToSrgb(new Uint8Array(200))).toBeNull();
  });
});
