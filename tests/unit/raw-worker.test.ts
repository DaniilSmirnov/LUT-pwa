// Runs src/workers/raw-worker.ts as is, with LibRaw replaced by a fake module
// that "decodes" to a known 16-bit image. The real LibRaw is covered by the
// browser test (tests/e2e).
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { RawRequest, RawResponse, RawResult } from '../../src/shared.ts';

const W = 64, H = 2;                  // 128 pixels: a ramp over the whole 16-bit range
const ramp = new Uint16Array(W * H * 3);
for (let i = 0; i < W * H; i++) {
  const v = Math.round((i / (W * H - 1)) * 65535);
  ramp.set([v, v >> 1, 65535 - v], i * 3);
}
const INFO = { make: 'Sony', model: 'ILCE-6400', iso: 100, shutter: 0.004, aperture: 2.8, focal: 35, timestamp: 0, lens: '', flip: 0 };

function fakeLibRaw() {
  const heap = new Uint8Array(1 << 20);
  const strings = new Map<number, string>([[100, JSON.stringify(INFO)], [200, 'Unsupported file format']]);
  const data = 4096;
  return {
    HEAPU8: heap,
    freed: 0,
    decodedMode: -1,
    _malloc: () => 65536,
    _free: () => {},
    UTF8ToString: (p: number) => strings.get(p) ?? '',
    _raw_decode(_p: number, _n: number, full: number) {
      this.decodedMode = full;
      new Uint16Array(heap.buffer, data, ramp.length).set(ramp);
      return 0;
    },
    _raw_error: () => 200,
    _raw_width: () => W,
    _raw_height: () => H,
    _raw_colors: () => 3,
    _raw_bits: () => 16,
    _raw_info: () => 100,
    _raw_data: () => data,
    _raw_free() { this.freed++; },
  };
}

const lib = fakeLibRaw();
const posted: RawResponse[] = [];
const scope = {
  onmessage: null as null | ((e: { data: RawRequest }) => Promise<void>),
  postMessage: (m: RawResponse) => posted.push(m),
};
const importScripts = vi.fn();
const LibRawModule = vi.fn(async (opts: { locateFile: (f: string) => string }) => {
  expect(opts.locateFile('libraw.wasm')).toBe('https://example.test/app/vendor/libraw.wasm');
  return lib;
});

beforeAll(async () => {
  vi.stubGlobal('self', scope);
  vi.stubGlobal('importScripts', importScripts);
  vi.stubGlobal('LibRawModule', LibRawModule);
  // Through a variable, so the DOM-typed test build doesn't type-check the worker (tsconfig.worker.json does).
  const worker = '../../src/workers/raw-worker.ts';
  await import(/* @vite-ignore */ worker);
});

async function decode(mode: 'preview' | 'full', id = 1): Promise<RawResponse> {
  posted.length = 0;
  await scope.onmessage!({ data: { id, buf: new ArrayBuffer(16), mode, vendor: 'https://example.test/app/vendor/' } });
  expect(posted).toHaveLength(1);
  return posted[0];
}

/** IEEE half -> float, for the full-size path. */
function half(h: number): number {
  const e = (h >> 10) & 0x1f, m = h & 0x3ff;
  return e === 0 ? m / 1024 * 2 ** -14 : (1 + m / 1024) * 2 ** (e - 15);
}

describe('raw worker', () => {
  it('loads LibRaw from the vendor URL it is given, once', async () => {
    await decode('preview');
    await decode('preview');
    expect(importScripts).toHaveBeenCalledTimes(1);
    expect(importScripts).toHaveBeenCalledWith('https://example.test/app/vendor/libraw.js');
    expect(LibRawModule).toHaveBeenCalledTimes(1);
  });

  it('preview: RGBA8, opaque, black stays black, white rolls off just below white, monotonic', async () => {
    const r = (await decode('preview', 7)) as RawResult;
    expect(r).toMatchObject({ id: 7, ok: true, w: W, h: H, info: INFO });
    expect(lib.decodedMode).toBe(0);
    const px = new Uint8ClampedArray(r.data);
    expect(px.length).toBe(W * H * 4);
    for (let i = 3; i < px.length; i += 4) expect(px[i]).toBe(255);
    expect(px[0]).toBe(0);                          // red channel ramps 0 -> 65535
    expect(px[(W * H - 1) * 4]).toBeGreaterThanOrEqual(250);   // the shoulder never quite clips
    expect(px[2]).toBe(px[(W * H - 1) * 4]);        // blue ramps down
    for (let i = 1; i < W * H; i++) expect(px[i * 4]).toBeGreaterThanOrEqual(px[(i - 1) * 4]);
    expect(lib.freed).toBeGreaterThan(0);
  });

  it('full: RGB half floats that agree with the 8-bit preview', async () => {
    const p = new Uint8ClampedArray(((await decode('preview')) as RawResult).data);
    const r = (await decode('full')) as RawResult;
    expect(lib.decodedMode).toBe(1);
    const f = new Uint16Array(r.data);
    expect(f.length).toBe(W * H * 3);
    for (let i = 0; i < W * H; i++) {
      for (let c = 0; c < 3; c++) {
        const v = half(f[i * 3 + c]);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
        expect(Math.abs(v * 255 - p[i * 4 + c])).toBeLessThanOrEqual(1);
      }
    }
  });

  it('the tone curve lifts the midtones', async () => {
    const px = new Uint8ClampedArray(((await decode('preview')) as RawResult).data);
    // pixel whose red input is ~18 % of the white level
    const i = Math.round(0.18 * (W * H - 1));
    expect(px[i * 4] / 255).toBeGreaterThan(0.55);
  });

  it('reports LibRaw errors and frees its state', async () => {
    // The worker keeps the module it loaded first, so break that one.
    lib._raw_decode = () => -2;
    const before = lib.freed;
    const r = await decode('preview', 9);
    expect(r).toEqual({ id: 9, ok: false, error: 'Unsupported file format' });
    expect(lib.freed).toBe(before + 1);
  });
});
