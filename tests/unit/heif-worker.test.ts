// Runs src/workers/heif-worker.ts as is, with the real libheif (the libheif-js
// package that public/vendor/libheif.* is copied from) on tests/fixtures/iphone.heic.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { P3_TO_SRGB } from '../../src/heif.ts';
import type { HeifRequest, HeifResponse, HeifResult } from '../../src/shared.ts';

const require = createRequire(import.meta.url);
const VENDOR = 'https://example.test/app/vendor/';
const fixture = readFileSync(new URL('../fixtures/iphone.heic', import.meta.url));

const posted: HeifResponse[] = [];
const scope = {
  onmessage: null as null | ((e: { data: HeifRequest }) => Promise<void>),
  postMessage: (m: HeifResponse) => posted.push(m),
};
let loads = 0;
const importScripts = (url: string): void => {
  loads++;
  expect(url).toBe(`${VENDOR}libheif.js`);
  const real = require('libheif-js/libheif-wasm/libheif.js') as (o: object) => Promise<unknown>;
  const wasmBinary = readFileSync(require.resolve('libheif-js/libheif-wasm/libheif.wasm'));
  vi.stubGlobal('libheif', (opts: { locateFile: (f: string) => string }) => {
    expect(opts.locateFile('libheif.wasm')).toBe(`${VENDOR}libheif.wasm`);
    return real(Object.assign(opts, { wasmBinary }));
  });
};

beforeAll(async () => {
  vi.stubGlobal('self', scope);
  vi.stubGlobal('importScripts', importScripts);
  const worker = '../../src/workers/heif-worker.ts';
  await import(/* @vite-ignore */ worker);
});

async function run(buf: ArrayBuffer, toSrgb: number[] | null): Promise<HeifResponse> {
  posted.length = 0;
  await scope.onmessage!({ data: { id: 7, buf, toSrgb, vendor: VENDOR } });
  expect(posted).toHaveLength(1);
  return posted[0];
}
const heic = (): ArrayBuffer => fixture.buffer.slice(fixture.byteOffset, fixture.byteOffset + fixture.byteLength) as ArrayBuffer;

/** Mean RGB of a 12x12 patch centred in a quadrant. */
function patch(r: HeifResult, qx: number, qy: number): number[] {
  const px = new Uint8ClampedArray(r.data), sum = [0, 0, 0];
  const cx = Math.round(r.w * (qx ? 0.75 : 0.25)), cy = Math.round(r.h * (qy ? 0.75 : 0.25));
  for (let y = cy - 6; y < cy + 6; y++) for (let x = cx - 6; x < cx + 6; x++) for (let c = 0; c < 3; c++) sum[c] += px[(y * r.w + x) * 4 + c];
  return sum.map((s) => s / 144);
}
const near = (got: number[], want: number[], tol = 6): void => got.forEach((v, c) => expect(Math.abs(v - want[c])).toBeLessThanOrEqual(tol));

// sRGB of a P3 8-bit colour, computed here independently of the worker.
function p3ToSrgb8(rgb: number[]): number[] {
  const lin = rgb.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return [0, 1, 2].map((r) => {
    const l = Math.min(1, Math.max(0, P3_TO_SRGB[r * 3] * lin[0] + P3_TO_SRGB[r * 3 + 1] * lin[1] + P3_TO_SRGB[r * 3 + 2] * lin[2]));
    return 255 * (l <= 0.0031308 ? 12.92 * l : 1.055 * l ** (1 / 2.4) - 0.055);
  });
}

// Stored quadrants (P3): TL red, TR green, BL blue, BR grey; rotated 90° CW for display.
const RED = [204, 51, 51], GREEN = [51, 204, 51], BLUE = [51, 51, 204], GREY = [128, 128, 128];

describe('heif-worker', () => {
  it('decodes the primary image with the rotation applied, as opaque RGBA', async () => {
    const r = await run(heic(), null);
    if (!r.ok) throw new Error(r.error);
    expect(r).toMatchObject({ id: 7, w: 64, h: 96 });
    expect(r.data.byteLength).toBe(64 * 96 * 4);
    near(patch(r, 0, 0), BLUE);
    near(patch(r, 1, 0), RED);
    near(patch(r, 0, 1), GREY);
    near(patch(r, 1, 1), GREEN);
    const px = new Uint8ClampedArray(r.data);
    for (let i = 3; i < px.length; i += 4) if (px[i] !== 255) throw new Error(`alpha ${px[i]} at ${i}`);
  });

  it('converts Display P3 to sRGB: saturated colours get more saturated, grey stays grey', async () => {
    const r = await run(heic(), P3_TO_SRGB);
    if (!r.ok) throw new Error(r.error);
    near(patch(r, 1, 0), p3ToSrgb8(RED));
    near(patch(r, 1, 1), p3ToSrgb8(GREEN));
    near(patch(r, 0, 0), p3ToSrgb8(BLUE));
    near(patch(r, 0, 1), GREY);
    expect(patch(r, 1, 0)[0]).toBeGreaterThan(patch(await run(heic(), null) as HeifResult, 1, 0)[0] + 5);
  });

  it('reports a file libheif can not read', async () => {
    const r = await run(new Uint8Array([0, 0, 0, 16, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0, 0, 0, 0]).buffer, null);
    expect(r).toMatchObject({ id: 7, ok: false });
  });

  it('loads libheif once', () => {
    expect(loads).toBe(1);
  });
});
