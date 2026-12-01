// Runs src/workers/encode-worker.ts with the real vendor/jpeg-encoder.js.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInThisContext } from 'node:vm';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { EncodeRequest, EncodeResponse } from '../../src/shared.ts';

const posted: EncodeResponse[] = [];
const scope = { onmessage: null as null | ((e: { data: EncodeRequest }) => void), postMessage: (m: EncodeResponse) => posted.push(m) };
let loads = 0;
const importScripts = (url: string): void => {
  loads++;
  expect(url).toBe('https://example.test/vendor/jpeg-encoder.js');
  const path = fileURLToPath(new URL('../../public/vendor/jpeg-encoder.js', import.meta.url));
  runInThisContext(readFileSync(path, 'utf8'), { filename: path });   // defines the global encode()
};

beforeAll(async () => {
  vi.stubGlobal('self', scope);
  vi.stubGlobal('importScripts', importScripts);
  // Through a variable, so the DOM-typed test build doesn't type-check the worker (tsconfig.worker.json does).
  const worker = '../../src/workers/encode-worker.ts';
  await import(/* @vite-ignore */ worker);
});

function encode(width: number, height: number, quality = 90): EncodeResponse {
  posted.length = 0;
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) rgba.set([i % 256, (i >> 3) % 256, 128, 255], i * 4);
  scope.onmessage!({ data: { rgba: rgba.buffer, width, height, quality, vendor: 'https://example.test/vendor/' } });
  expect(posted).toHaveLength(1);
  return posted[0];
}

/** Width and height from the SOF0 segment. */
function sof(jpeg: Uint8Array): [number, number] {
  let p = 2;
  while (p < jpeg.length) {
    const m = jpeg[p + 1], len = (jpeg[p + 2] << 8) | jpeg[p + 3];
    if (m === 0xc0) return [(jpeg[p + 7] << 8) | jpeg[p + 8], (jpeg[p + 5] << 8) | jpeg[p + 6]];
    p += 2 + len;
  }
  throw new Error('no SOF0');
}

describe('encode worker', () => {
  it('encodes RGBA into a baseline JPEG of the right size', () => {
    const r = encode(40, 24);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const j = new Uint8Array(r.jpeg);
    expect([j[0], j[1]]).toEqual([0xff, 0xd8]);
    expect([j[j.length - 2], j[j.length - 1]]).toEqual([0xff, 0xd9]);
    expect(sof(j)).toEqual([40, 24]);
  });

  it('loads the encoder once', () => {
    encode(8, 8);
    expect(loads).toBe(1);
  });

  it('quality changes the size', () => {
    const lo = encode(64, 64, 20), hi = encode(64, 64, 98);
    expect(lo.ok && hi.ok).toBe(true);
    if (lo.ok && hi.ok) expect(hi.jpeg.byteLength).toBeGreaterThan(lo.jpeg.byteLength);
  });

  it('reports errors instead of throwing', () => {
    posted.length = 0;
    scope.onmessage!({ data: null as unknown as EncodeRequest });       // a malformed message
    expect(posted[0]?.ok).toBe(false);
  });
});
