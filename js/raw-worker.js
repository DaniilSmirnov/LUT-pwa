// Decodes camera RAW files (ARW, DNG, CR2/CR3, NEF, RAF…) with LibRaw built to
// WebAssembly (vendor/libraw.*, see raw/build.sh). LibRaw outputs 16-bit
// linear RGB with the camera's white balance and colour matrix (sRGB primaries);
// this worker turns it into what the renderer takes:
//   mode 'preview': half-size, 8-bit sRGB RGBA (for the screen and the thumbnails)
//   mode 'full'   : full-size AHD demosaic, sRGB-encoded half floats (RGB16F texture)
/* global LibRawModule */
importScripts('../vendor/libraw.js');

let mod;
const ready = LibRawModule({ locateFile: (f) => `../vendor/${f}` }).then((m) => { mod = m; });

// Display transform for linear camera RGB: a gentle filmic tone curve (lifts the
// midtones the way a camera JPEG does, rolls off the highlights), then sRGB.
const BASE_GAIN = 2.2;            // ≈ +1.1 EV: LibRaw maps the sensor's white level to 1, a camera JPEG keeps less headroom
const KNEE = 0.6;
function tone(x) {
  x *= BASE_GAIN;
  return x <= KNEE ? x : KNEE + (1 - KNEE) * (1 - Math.exp(-(x - KNEE) / (1 - KNEE)));
}
// A gentle S-curve on the encoded value, like the contrast of a camera JPEG.
// Keeps 0, 0.5 and 1 in place.
const S = 0.22;
const contrast = (v) => v + S * v * (1 - v) * (2 * v - 1);
function toSRGB(l) {
  l = Math.min(Math.max(l, 0), 1);
  return l <= 0.0031308 ? 12.92 * l : 1.055 * Math.pow(l, 1 / 2.4) - 0.055;
}
let lut8, lut16;
function luts() {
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

self.onmessage = async ({ data }) => {
  const { id, buf, mode } = data;
  try {
    await ready;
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
    const info = JSON.parse(mod.UTF8ToString(mod._raw_info()));
    const src = new Uint16Array(mod.HEAPU8.buffer, mod._raw_data(), w * h * 3);
    let out;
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
    self.postMessage({ id, ok: true, w, h, info, data: out.buffer, ms: performance.now() - t0 }, [out.buffer]);
  } catch (e) {
    try { mod?._raw_free(); } catch { /* ignore */ }
    self.postMessage({ id, ok: false, error: String(e && e.message || e) });
  }
};
