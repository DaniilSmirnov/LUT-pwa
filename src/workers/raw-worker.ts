// Decodes camera RAW files (ARW, DNG, CR2/CR3, NEF, RAF…) with LibRaw built to
// WebAssembly (vendor/libraw.*, see raw/build.sh). LibRaw outputs 16-bit
// linear RGB with the camera's white balance and colour matrix (sRGB primaries);
// this worker turns it into what the renderer takes:
//   mode 'preview': half-size, 8-bit sRGB RGBA (for the screen and the thumbnails)
//   mode 'full'   : full-size AHD demosaic, sRGB-encoded half floats (RGB16F texture)
// A classic worker: vendor/libraw.js is a plain script that defines LibRawModule.
import type { RawRequest, RawResponse, RawInfo } from '../shared.ts';

/** The part of the Emscripten module (raw/libraw_glue.cpp) this worker uses. */
interface LibRaw {
  HEAPU8: Uint8Array;
  _malloc(n: number): number;
  _free(p: number): void;
  UTF8ToString(p: number): string;
  _raw_decode(p: number, n: number, full: number): number;
  _raw_error(code: number): number;
  _raw_width(): number;
  _raw_height(): number;
  _raw_colors(): number;
  _raw_bits(): number;
  _raw_info(): number;
  _raw_data(): number;
  _raw_free(): void;
}
declare function LibRawModule(opts: { locateFile: (f: string) => string }): Promise<LibRaw>;

let loaded: LibRaw | undefined;   // for cleanup after a failed decode
let ready: Promise<LibRaw> | undefined;
function load(vendor: string): Promise<LibRaw> {
  if (!ready) {
    importScripts(new URL('libraw.js', vendor).href);
    ready = LibRawModule({ locateFile: (f) => new URL(f, vendor).href }).then((m) => (loaded = m));
  }
  return ready;
}

// Display transform for linear camera RGB: a gentle filmic tone curve (lifts the
// midtones the way a camera JPEG does, rolls off the highlights), then sRGB.
const BASE_GAIN = 2.2;            // ≈ +1.1 EV: LibRaw maps the sensor's white level to 1, a camera JPEG keeps less headroom
const KNEE = 0.6;
function tone(x: number): number {
  x *= BASE_GAIN;
  return x <= KNEE ? x : KNEE + (1 - KNEE) * (1 - Math.exp(-(x - KNEE) / (1 - KNEE)));
}
// A gentle S-curve on the encoded value, like the contrast of a camera JPEG.
// Keeps 0, 0.5 and 1 in place.
const S = 0.22;
const contrast = (v: number): number => v + S * v * (1 - v) * (2 * v - 1);
function toSRGB(l: number): number {
  l = Math.min(Math.max(l, 0), 1);
  return l <= 0.0031308 ? 12.92 * l : 1.055 * Math.pow(l, 1 / 2.4) - 0.055;
}
let lut8: Uint8Array, lut16: Uint16Array;
function luts(): void {
  if (lut8) return;
  lut8 = new Uint8Array(65536);
  lut16 = new Uint16Array(65536);
  const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
  for (let i = 0; i < 65536; i++) {
    const v = contrast(toSRGB(tone(i / 65535)));
    lut8[i] = Math.round(v * 255);
    // float -> IEEE half (values are in 0..1, no overflow/NaN handling needed)
    f32[0] = v;
    const x = u32[0];
    const e = ((x >> 23) & 0xff) - 127 + 15;
    lut16[i] = e <= 0 ? 0 : (e << 10) | ((x >> 13) & 0x3ff);
  }
}

const post = (msg: RawResponse, transfer: Transferable[] = []): void => self.postMessage(msg, transfer);

self.onmessage = async ({ data }: MessageEvent<RawRequest>) => {
  const { id, buf, mode, vendor } = data;
  try {
    const mod = await load(vendor);
    luts();
    const bytes = new Uint8Array(buf);
    const p = mod._malloc(bytes.length);
    mod.HEAPU8.set(bytes, p);
    const t0 = performance.now();
    const r = mod._raw_decode(p, bytes.length, mode === 'full' ? 1 : 0);
    mod._free(p);
    if (r !== 0) throw new Error(mod.UTF8ToString(mod._raw_error(r)));
    const w = mod._raw_width(), h = mod._raw_height();
    if (mod._raw_colors() !== 3 || mod._raw_bits() !== 16) throw new Error('Неожиданный формат после LibRaw');
    const info: RawInfo = JSON.parse(mod.UTF8ToString(mod._raw_info()));
    const src = new Uint16Array(mod.HEAPU8.buffer, mod._raw_data(), w * h * 3);
    let out: Uint16Array | Uint8ClampedArray;
    if (mode === 'full') {
      out = new Uint16Array(w * h * 3);
      for (let i = 0; i < out.length; i++) out[i] = lut16[src[i]];
    } else {
      out = new Uint8ClampedArray(w * h * 4);
      for (let i = 0, j = 0; i < src.length; i += 3, j += 4) {
        out[j] = lut8[src[i]]; out[j + 1] = lut8[src[i + 1]]; out[j + 2] = lut8[src[i + 2]]; out[j + 3] = 255;
      }
    }
    mod._raw_free();
    post({ id, ok: true, w, h, info, data: out.buffer as ArrayBuffer, ms: performance.now() - t0 }, [out.buffer as ArrayBuffer]);
  } catch (e) {
    try { loaded?._raw_free(); } catch { /* ignore */ }
    post({ id, ok: false, error: e instanceof Error ? e.message : String(e) });
  }
};
