// Pure-JS JPEG encoding for photos larger than the browser lets a canvas be
// (iOS Safari: 16.7 MP). vendor/jpeg-encoder.js is jpeg-js 0.4.4 (BSD-3), a
// plain script that defines a global encode().
import type { EncodeRequest, EncodeResponse } from '../shared.ts';

declare function encode(img: { data: Uint8Array; width: number; height: number }, quality: number): { data: Uint8Array };

let loaded = false;
const post = (msg: EncodeResponse, transfer: Transferable[] = []): void => self.postMessage(msg, transfer);

self.onmessage = ({ data }: MessageEvent<EncodeRequest>) => {
  try {
    const { rgba, width, height, quality, vendor } = data;
    if (!loaded) { importScripts(new URL('jpeg-encoder.js', vendor).href); loaded = true; }
    const r = encode({ data: new Uint8Array(rgba), width, height }, quality);
    const jpeg = r.data.buffer as ArrayBuffer;
    post({ ok: true, jpeg }, [jpeg]);
  } catch (e) {
    post({ ok: false, error: e instanceof Error ? e.message : String(e) });
  }
};
