// Decodes HEIC/HEIF photos (iPhone) in browsers that can't: everything except
// Safari. libheif 1.23 with libde265 built to WebAssembly (vendor/libheif.*,
// the libheif-js package, see tools/vendor_libheif.sh). libheif applies the
// file's rotation and mirroring; it doesn't do colour management, so a Display
// P3 photo is converted to sRGB here (the matrix comes from heif.ts).
// A classic worker: vendor/libheif.js is a plain script that defines libheif().
import type { HeifRequest, HeifResponse } from '../shared.ts';

/** The part of libheif-js (libheif-wasm/libheif.js) this worker uses. */
interface HeifImage {
  get_width(): number;
  get_height(): number;
  is_primary(): boolean;
  display(target: { data: Uint8ClampedArray; width: number; height: number }, done: (r: unknown) => void): void;
  free(): void;
}
interface LibHeif {
  HeifDecoder: new () => { decoder: unknown; decode(data: Uint8Array): HeifImage[] };
  heif_context_free(ctx: unknown): void;
}
/** Emscripten factory. It returns the module at once; it is usable after onRuntimeInitialized. */
declare function libheif(opts: {
  locateFile: (f: string) => string;
  onRuntimeInitialized: () => void;
  onAbort: (why: unknown) => void;
}): LibHeif;

let ready: Promise<LibHeif> | undefined;
function load(vendor: string): Promise<LibHeif> {
  if (!ready) {
    importScripts(new URL('libheif.js', vendor).href);
    ready = new Promise<LibHeif>((resolve, reject) => {
      // Emscripten builds the module on the options object (and may finish synchronously).
      const opts = {
        locateFile: (f: string) => new URL(f, vendor).href,
        // Resolved after libheif() returns: the factory adds HeifDecoder after the runtime is up.
        onRuntimeInitialized: () => setTimeout(() => resolve(opts as unknown as LibHeif)),
        onAbort: (why: unknown) => reject(new Error(`libheif не загрузился: ${String(why)}`)),
      };
      libheif(opts);
    });
    ready.catch(() => { ready = undefined; });
  }
  return ready;
}

// sRGB transfer: 8-bit -> linear, and linear (4096 steps) -> 8-bit.
let toLin: Float32Array, fromLin: Uint8Array;
const LIN_STEPS = 4095;
function luts(): void {
  if (toLin) return;
  toLin = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const v = i / 255; toLin[i] = v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }
  fromLin = new Uint8Array(LIN_STEPS + 1);
  for (let i = 0; i <= LIN_STEPS; i++) {
    const l = i / LIN_STEPS;
    fromLin[i] = Math.round(255 * (l <= 0.0031308 ? 12.92 * l : 1.055 * l ** (1 / 2.4) - 0.055));
  }
}

/** In place: RGB of another gamut -> sRGB (out-of-gamut colours are clipped). */
function convert(px: Uint8ClampedArray, m: number[]): void {
  luts();
  const q = (l: number): number => fromLin[Math.round(Math.min(Math.max(l, 0), 1) * LIN_STEPS)];
  for (let i = 0; i < px.length; i += 4) {
    const r = toLin[px[i]], g = toLin[px[i + 1]], b = toLin[px[i + 2]];
    px[i] = q(m[0] * r + m[1] * g + m[2] * b);
    px[i + 1] = q(m[3] * r + m[4] * g + m[5] * b);
    px[i + 2] = q(m[6] * r + m[7] * g + m[8] * b);
  }
}

const post = (msg: HeifResponse, transfer: Transferable[] = []): void => self.postMessage(msg, transfer);

self.onmessage = async ({ data }: MessageEvent<HeifRequest>) => {
  const { id, buf, toSrgb, vendor } = data;
  try {
    const mod = await load(vendor);
    const decoder = new mod.HeifDecoder();
    const images = decoder.decode(new Uint8Array(buf));
    try {
      const img = images.find((i) => i.is_primary()) ?? images[0];
      if (!img) throw new Error('В файле нет изображения HEIF');
      const w = img.get_width(), h = img.get_height();
      const out = new Uint8ClampedArray(w * h * 4);
      const ok = await new Promise((resolve) => img.display({ data: out, width: w, height: h }, resolve));
      if (!ok) throw new Error('libheif не смог декодировать снимок');
      for (let i = 3; i < out.length; i += 4) out[i] = 255;     // the renderer works with opaque photos
      if (toSrgb) convert(out, toSrgb);
      post({ id, ok: true, w, h, data: out.buffer }, [out.buffer]);
    } finally {
      for (const i of images) i.free();
      if (decoder.decoder) mod.heif_context_free(decoder.decoder);
      decoder.decoder = null;
    }
  } catch (e) {
    post({ id, ok: false, error: e instanceof Error ? e.message : String(e) });
  }
};
