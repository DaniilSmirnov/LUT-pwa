// WebGL2 renderer. Pointwise grading is one 33^3 3D LUT (baked in engine.js);
// the spatial effects of the iOS engine run as shader passes:
//   prep   : source (mip-mapped) -> low-res (halation highlights, luma)
//   blurH/V: separable Gaussian on the low-res texture
//   main   : exposure, halation, LUT, clarity, sharpen, grain, vignette
// Export renders the full-size image in horizontal tiles and reads them back,
// so it never needs a full-size canvas (iOS caps canvases at 16.7 MP).

import { N, type Cube } from './engine.ts';
import { IDENTITY, outSize, type Affine } from './crop.ts';

/** Per-render parameters of the spatial effects (slider values, 0..100 or -100..100). */
export interface Fx {
  exposure: number;
  halation: number;
  clarity: number;
  sharpen: number;
  grain: number;
  grainSize: number;
  grainMono: boolean;
  vignette: number;
  bypass: boolean;
  /** Before/after split: x (0..1 of the width) left of which the original shows; -1 = off. */
  split?: number;
}

/** What the browser can upload as an 8-bit texture. */
export type ImageSource = TexImageSource;

/** A full-size RAW frame: sRGB-encoded half floats, RGB interleaved. */
export interface HalfImage { half: Uint16Array }

interface Program {
  p: WebGLProgram;
  u: Record<string, WebGLUniformLocation | null>;
}

const VS = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() { v_uv = a_pos * 0.5 + 0.5; gl_Position = vec4(a_pos, 0.0, 1.0); }`;

const COMMON = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 v_uv;
out vec4 o;
vec3 toLin(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 toSRGB(vec3 l) { l = clamp(l, 0.0, 1.0); return mix(12.92 * l, 1.055 * pow(l, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, l)); }
`;

const PREP_FS = COMMON + `
uniform sampler2D u_src;
uniform float u_lod, u_gain, u_store;
void main() {
  vec3 c = textureLod(u_src, v_uv, u_lod).rgb;
  vec3 lin = toLin(c) * u_gain;
  float hl = clamp(dot(lin, vec3(0.35, 0.55, 0.10)) - 0.62, 0.0, 4.0);
  float lum = dot(toSRGB(lin), vec3(0.2126, 0.7152, 0.0722));
  o = vec4(hl * u_store, lum, 0.0, 1.0);
}`;

const BLUR_FS = COMMON + `
uniform sampler2D u_tex;
uniform vec2 u_dir;      // one texel along the blur axis
uniform float u_sigma;
void main() {
  vec4 acc = texture(u_tex, v_uv);
  float wsum = 1.0;
  float s2 = 2.0 * u_sigma * u_sigma;
  for (int i = 1; i <= 24; i++) {
    float x = float(i);
    if (x > u_sigma * 3.0) break;
    float w = exp(-x * x / s2);
    acc += w * (texture(u_tex, v_uv + u_dir * x) + texture(u_tex, v_uv - u_dir * x));
    wsum += 2.0 * w;
  }
  o = acc / wsum;
}`;

const MAIN_FS = COMMON + `
uniform sampler2D u_src, u_blur;
uniform sampler3D u_lut;
uniform vec4 u_region;    // tile -> output uv: x0, y0, w, h
uniform vec3 u_xu, u_xv;  // output uv -> source uv (crop, turns, straightening)
uniform vec2 u_size;      // size of the output image in pixels
uniform vec2 u_srcTexel;
uniform float u_flip, u_bypass, u_split, u_gain, u_halation, u_store, u_clarity, u_sharpen;
uniform float u_grain, u_grainCell, u_grainMono, u_vignette, u_seed;

uint hash(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v.x ^ v.y ^ v.z;
}
float rnd(ivec2 p, uint ch) { return float(hash(uvec3(uvec2(p + 65536), ch + uint(u_seed)))) / 4294967295.0; }
float vnoise(vec2 p, uint ch) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  ivec2 q = ivec2(i);
  float a = rnd(q, ch), b = rnd(q + ivec2(1, 0), ch), c = rnd(q + ivec2(0, 1), ch), d = rnd(q + ivec2(1, 1), ch);
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
vec3 softLight(vec3 b, vec3 s) {
  vec3 d = mix(((16.0 * b - 12.0) * b + 4.0) * b, sqrt(b), step(0.25, b));
  return mix(b - (1.0 - 2.0 * s) * b * (1.0 - b), b + (2.0 * s - 1.0) * (d - b), step(0.5, s));
}

void main() {
  vec2 t = vec2(v_uv.x, u_flip > 0.5 ? 1.0 - v_uv.y : v_uv.y);
  vec2 ouv = u_region.xy + t * u_region.zw;
  vec2 uv = vec2(dot(u_xu, vec3(ouv, 1.0)), dot(u_xv, vec3(ouv, 1.0)));
  vec3 src = texture(u_src, uv).rgb;
  if (u_bypass > 0.5 || ouv.x < u_split) { o = vec4(src, 1.0); return; }

  vec3 lin = toLin(src) * u_gain;
  vec4 bl = texture(u_blur, uv);
  if (u_halation > 0.0) lin += vec3(1.45, 0.28, 0.04) * u_halation * bl.r / u_store;
  vec3 enc = toSRGB(lin);
  float scale = float(${N - 1}) / float(${N});
  vec3 c = texture(u_lut, enc * scale + 0.5 / float(${N})).rgb;

  float y0 = dot(enc, vec3(0.2126, 0.7152, 0.0722));
  if (u_clarity > 0.0) c += u_clarity * (y0 - bl.g);
  else if (u_clarity < 0.0) c = mix(c, c + (bl.g - y0), min(0.8, -u_clarity * 0.6));
  if (u_sharpen > 0.0) {
    vec3 n = texture(u_src, uv + vec2(u_srcTexel.x, 0.0)).rgb + texture(u_src, uv - vec2(u_srcTexel.x, 0.0)).rgb
           + texture(u_src, uv + vec2(0.0, u_srcTexel.y)).rgb + texture(u_src, uv - vec2(0.0, u_srcTexel.y)).rgb;
    float hp = dot(src - n * 0.25, vec3(0.2126, 0.7152, 0.0722));
    c += u_sharpen * hp;
  }
  c = clamp(c, 0.0, 1.0);

  vec2 px = ouv * u_size;
  if (u_grain > 0.0) {
    vec2 p = px / u_grainCell;
    float n1 = vnoise(p, 0u);
    vec3 n = vec3(n1);
    if (u_grainMono < 0.5) { float n2 = vnoise(p, 1u); n += vec3(0.25, 0.0, -0.25) * n2; }
    // Cells smaller than a pixel average out: fade the amplitude like a downscale would.
    float k = u_grain * min(1.0, u_grainCell);
    c = softLight(c, clamp(n * k + 0.5 - k * 0.5, 0.0, 1.0));
  }
  if (u_vignette > 0.0) {
    float r = length(u_size) * 0.42;
    float d = length(px - u_size * 0.5);
    c *= 1.0 - u_vignette * smoothstep(r * 0.4, r * 1.25, d);
  }
  o = vec4(c, 1.0);
}`;

function compile(gl: WebGL2RenderingContext, vs: string, fs: string): Program {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader compile failed');
    gl.attachShader(p, s);
  }
  gl.bindAttribLocation(p, 0, 'a_pos');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'program link failed');
  const u: Program['u'] = {};
  const n: number = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const name = gl.getActiveUniform(p, i)!.name;
    u[name] = gl.getUniformLocation(p, name);
  }
  return { p, u };
}

export class Renderer {
  readonly gl: WebGL2RenderingContext;
  readonly canvas: HTMLCanvasElement;
  /** EXT_color_buffer_float: the blur targets can be half float. */
  readonly floatRT: boolean;
  readonly maxTex: number;
  private readonly prep: Program;
  private readonly blur: Program;
  private readonly main: Program;
  private readonly lut: WebGLTexture;
  private readonly fbo: WebGLFramebuffer;
  /** The texture the main pass reads: the preview or the export source. */
  private src: WebGLTexture | null = null;
  private prepSrc: WebGLTexture | null = null;
  private exportSrc: WebGLTexture | null = null;
  private blurTex: [WebGLTexture | null, WebGLTexture | null] = [null, null];
  private blurKey: string | null = null;
  private bw = 0;
  private bh = 0;
  private store = 1;
  /** Preview size. */
  private pw = 0;
  private ph = 0;
  /** Size of the image being rendered (preview or export source). */
  w = 0;
  h = 0;
  /** Output uv -> source uv; setPreview() resets it. */
  private xf: Affine = IDENTITY;

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL2 недоступен в этом браузере');
    this.gl = gl;
    this.canvas = canvas;
    this.floatRT = !!gl.getExtension('EXT_color_buffer_float');
    this.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.prep = compile(gl, VS, PREP_FS);
    this.blur = compile(gl, VS, BLUR_FS);
    this.main = compile(gl, VS, MAIN_FS);
    const vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

    this.lut = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_3D, this.lut);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]]) {
      gl.texParameteri(gl.TEXTURE_3D, k, v);
    }
    this.fbo = gl.createFramebuffer();
  }

  /** Upload the baked cube (Float32Array, N^3 RGB). */
  setCube(data: Cube): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_3D, this.lut);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB16F, N, N, N, 0, gl.RGB, gl.FLOAT, data);
  }

  private _srcTex(mips: boolean): WebGLTexture {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    return t;
  }

  /**
   * The on-screen image (ImageBitmap / canvas / img, at most a few MP). It is
   * mip-mapped and also feeds the low-res blur used by halation and clarity,
   * for the preview and for the full-size export alike.
   */
  setPreview(img: ImageSource, w: number, h: number): void {
    const gl = this.gl;
    this.dropExportSource();
    if (this.prepSrc) gl.deleteTexture(this.prepSrc);
    this.prepSrc = this._srcTex(true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.src = this.prepSrc;
    this.xf = IDENTITY;
    this.pw = w; this.ph = h;
    this.w = w; this.h = h;
    this.blurKey = null;
  }

  /**
   * The full-size image for an export: an image element / bitmap (8-bit), or
   * { half: Uint16Array } with sRGB-encoded half-float RGB (RAW, 16-bit path).
   */
  setExportSource(img: ImageSource | HalfImage, w: number, h: number): void {
    const gl = this.gl;
    this.dropExportSource();
    this.exportSrc = this._srcTex(false);
    if ('half' in img) {
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB16F, w, h, 0, gl.RGB, gl.HALF_FLOAT, img.half);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
    }
    this.src = this.exportSrc;
    this.w = w; this.h = h;
  }

  /** Crop/turn/straighten what is drawn and exported (null: the whole image). */
  setCrop(m: Affine | null): void {
    this.xf = m ?? IDENTITY;
  }

  /** Size of what draw() and readFull() produce for the current source and crop. */
  get outSize(): [number, number] {
    return outSize(this.xf, this.w, this.h);
  }

  dropExportSource(): void {
    if (!this.exportSrc) return;
    this.gl.deleteTexture(this.exportSrc);
    this.exportSrc = null;
    this.src = this.prepSrc;
    this.w = this.pw; this.h = this.ph;
  }

  private _target(tex: WebGLTexture | null, w: number, h: number): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.viewport(0, 0, w, h);
  }

  private _tex(w: number, h: number, float: boolean): WebGLTexture {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    if (float) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  /** Low-res blurred highlights (r) and luma (g); depends only on exposure and image. */
  private _prepare(gain: number): void {
    const gl = this.gl;
    const key = `${this.w}x${this.h}@${gain}@${this.pw}`;
    if (this.blurKey === key) return;
    const minSide = Math.min(this.w, this.h);
    const sigma = Math.max(4, minSide / 29);
    const ds = Math.max(1, sigma / 4);
    const bw = Math.max(1, Math.ceil(this.w / ds)), bh = Math.max(1, Math.ceil(this.h / ds));
    if (!this.blurTex[0] || this.bw !== bw || this.bh !== bh) {
      for (const t of this.blurTex) if (t) gl.deleteTexture(t);
      this.blurTex = [this._tex(bw, bh, this.floatRT), this._tex(bw, bh, this.floatRT)];
      this.bw = bw; this.bh = bh;
    }
    this.store = this.floatRT ? 1 : 0.25;
    this._target(this.blurTex[0], bw, bh);
    gl.useProgram(this.prep.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.prepSrc);
    gl.uniform1i(this.prep.u.u_src, 0);
    // The blur source is the preview: ds is in output pixels, scale it to preview pixels.
    gl.uniform1f(this.prep.u.u_lod, Math.max(0, Math.log2(ds * this.pw / this.w) - 0.5));
    gl.uniform1f(this.prep.u.u_gain, gain);
    gl.uniform1f(this.prep.u.u_store, this.store);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.useProgram(this.blur.p);
    gl.uniform1i(this.blur.u.u_tex, 0);
    gl.uniform1f(this.blur.u.u_sigma, sigma / ds);
    this._target(this.blurTex[1], bw, bh);
    gl.bindTexture(gl.TEXTURE_2D, this.blurTex[0]);
    gl.uniform2f(this.blur.u.u_dir, 1 / bw, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this._target(this.blurTex[0], bw, bh);
    gl.bindTexture(gl.TEXTURE_2D, this.blurTex[1]);
    gl.uniform2f(this.blur.u.u_dir, 0, 1 / bh);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.blurKey = key;
  }

  /**
   * fx: { exposure, halation, clarity, sharpen, grain, grainSize, grainMono, vignette, bypass }
   * fullMinSide: the min side of the original photo, so grain size matches the export.
   */
  private _main(fx: Fx, fullMinSide: number, region: [number, number, number, number], flip: boolean, bindTarget: () => void): void {
    const gl = this.gl;
    const gain = Math.pow(2, Math.abs(fx.exposure) > 0.5 ? (fx.exposure * 2) / 100 : 0);
    this._prepare(gain);
    bindTarget();
    gl.useProgram(this.main.p);
    const u = this.main.u;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.src);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.blurTex[0]);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_3D, this.lut);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(u.u_src, 0); gl.uniform1i(u.u_blur, 1); gl.uniform1i(u.u_lut, 2);
    gl.uniform4f(u.u_region, ...region);
    const [ow, oh] = this.outSize;
    const m = this.xf;
    gl.uniform3f(u.u_xu, m[0], m[2], m[4]);
    gl.uniform3f(u.u_xv, m[1], m[3], m[5]);
    gl.uniform2f(u.u_size, ow, oh);
    gl.uniform2f(u.u_srcTexel, 1 / this.w, 1 / this.h);
    gl.uniform1f(u.u_flip, flip ? 1 : 0);
    gl.uniform1f(u.u_bypass, fx.bypass ? 1 : 0);
    gl.uniform1f(u.u_split, fx.split ?? -1);
    gl.uniform1f(u.u_gain, gain);
    gl.uniform1f(u.u_store, this.store);
    gl.uniform1f(u.u_halation, fx.halation > 0.5 ? (fx.halation / 100) * 1.15 : 0);
    gl.uniform1f(u.u_clarity, Math.abs(fx.clarity) > 0.5 ? (fx.clarity / 100) * 0.9 : 0);
    gl.uniform1f(u.u_sharpen, fx.sharpen > 0.5 ? (fx.sharpen / 100) * 1.6 : 0);
    const size = fx.grainSize;
    const cellFull = Math.max(1, fullMinSide / 1800) * (0.7 + size * 0.6);
    const cell = cellFull * Math.min(this.w, this.h) / fullMinSide;
    gl.uniform1f(u.u_grain, fx.grain > 0.5 ? (fx.grain / 100) * size * 0.55 : 0);
    gl.uniform1f(u.u_grainCell, cell);
    gl.uniform1f(u.u_grainMono, fx.grainMono ? 1 : 0);
    gl.uniform1f(u.u_seed, 7);
    gl.uniform1f(u.u_vignette, fx.vignette > 0.5 ? (fx.vignette / 100) * 0.85 : 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** Draw the whole image into the canvas (canvas size = output size). */
  draw(fx: Fx, fullMinSide: number): void {
    const gl = this.gl;
    const [w, h] = this.outSize;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w; this.canvas.height = h;
    }
    this._main(fx, fullMinSide, [0, 0, 1, 1], true, () => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
    });
  }

  /** Render the source at full size (cropped: outSize) in tiles; returns RGBA rows, top first. */
  readFull(fx: Fx, onProgress?: (done: number) => void): Uint8Array {
    const gl = this.gl;
    const fullMinSide = Math.min(this.w, this.h);
    const [w, h] = this.outSize;
    const out = new Uint8Array(w * h * 4);
    const tileH = Math.max(1, Math.min(h, Math.floor((8 << 20) / w)));
    const tile = this._tex(w, tileH, false);
    for (let y = 0; y < h; y += tileH) {
      const th = Math.min(tileH, h - y);
      // A tile of th rows maps to image rows y .. y+th (uv measured from the top).
      this._main(fx, fullMinSide, [0, y / h, 1, th / h], false, () => this._target(tile, w, th));
      gl.readPixels(0, 0, w, th, gl.RGBA, gl.UNSIGNED_BYTE, out.subarray(y * w * 4, (y + th) * w * 4));
      onProgress?.((y + th) / h);
    }
    gl.deleteTexture(tile);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return out;
  }
}
