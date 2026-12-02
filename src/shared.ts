// Messages between the page and its workers. Type-only: nothing here runs, so
// both the DOM and the worker builds can import it.

/** Shooting metadata LibRaw reports for a RAW file (raw/libraw_glue.cpp, raw_info()). */
export interface RawInfo {
  make?: string;
  model?: string;
  lens?: string;
  /** Unix seconds from the camera's wall clock (see buildExif). */
  timestamp?: number;
  /** Seconds. */
  shutter?: number;
  aperture?: number;
  iso?: number;
  /** Millimetres. */
  focal?: number;
  /** LibRaw's flip (orientation already applied by LibRaw). */
  flip?: number;
}

/**
 * 'preview': half-size, 8-bit sRGB RGBA (for the screen and the thumbnails).
 * 'full'   : full-size AHD demosaic, sRGB-encoded half floats (RGB16F texture).
 */
export type RawMode = 'preview' | 'full';

export interface RawRequest {
  id: number;
  buf: ArrayBuffer;
  mode: RawMode;
  /** Absolute URL of the vendor/ folder (libraw.js and libraw.wasm). */
  vendor: string;
}

export interface RawResult {
  id: number;
  ok: true;
  w: number;
  h: number;
  info: RawInfo;
  /** RGBA8 for 'preview', RGB half floats for 'full'. */
  data: ArrayBuffer;
  ms: number;
}

export type RawResponse = RawResult | { id: number; ok: false; error: string };

export interface EncodeRequest {
  rgba: ArrayBuffer;
  width: number;
  height: number;
  /** 1..100 */
  quality: number;
  /** Absolute URL of the vendor/ folder (jpeg-encoder.js). */
  vendor: string;
}

export type EncodeResponse = { ok: true; jpeg: ArrayBuffer } | { ok: false; error: string };

export interface HeifRequest {
  id: number;
  buf: ArrayBuffer;
  /** Linear RGB -> linear sRGB, row-major (heif.ts HeifInfo.toSrgb), or null. */
  toSrgb: number[] | null;
  /** Absolute URL of the vendor/ folder (libheif.js and libheif.wasm). */
  vendor: string;
}

export interface HeifResult {
  id: number;
  ok: true;
  w: number;
  h: number;
  /** RGBA8, sRGB, rotation/mirroring of the file already applied. */
  data: ArrayBuffer;
}

export type HeifResponse = HeifResult | { id: number; ok: false; error: string };
