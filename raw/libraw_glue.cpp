// Thin C API over LibRaw for the browser (built with Emscripten, see build.sh).
// The worker calls raw_decode() and reads a 16-bit linear RGB image back.
#include <libraw/libraw.h>
#include <emscripten/emscripten.h>
#include <cstring>
#include <cstdio>

static LibRaw *rp = nullptr;
static libraw_processed_image_t *img = nullptr;
static char info[1024];

extern "C" {

// mode 0: half-size preview (no demosaic, fast), 1: full size (AHD demosaic).
// Returns 0 on success, a LibRaw error code otherwise.
EMSCRIPTEN_KEEPALIVE int raw_decode(const unsigned char *buf, int len, int mode) {
  if (img) { LibRaw::dcraw_clear_mem(img); img = nullptr; }
  if (rp) { delete rp; rp = nullptr; }
  rp = new LibRaw(0);
  libraw_output_params_t &o = rp->imgdata.params;
  o.output_bps = 16;
  o.gamm[0] = 1.0; o.gamm[1] = 1.0;       // linear output; the app encodes
  o.no_auto_bright = 1;
  o.use_camera_wb = 1;
  o.use_camera_matrix = 1;
  o.output_color = 1;                       // sRGB primaries
  o.highlight = 0;                          // clip
  o.half_size = mode == 0;
  o.user_qual = mode == 0 ? 0 : 3;          // AHD for the export
  int r = rp->open_buffer((void *)buf, (size_t)len);
  if (r == LIBRAW_SUCCESS) {
    // Use the camera's own crop (e.g. 6192x4128 on Sony APS-C instead of the
    // full 6272x4168 sensor readout with its dark edge columns).
    const libraw_image_sizes_t &sz = rp->imgdata.sizes;
    const libraw_raw_inset_crop_t &c = sz.raw_inset_crops[0];
    int l = (int)c.cleft - sz.left_margin, t = (int)c.ctop - sz.top_margin;
    if (c.cwidth > 0 && c.cheight > 0 && l >= 0 && t >= 0 &&
        l + c.cwidth <= sz.width && t + c.cheight <= sz.height) {
      o.cropbox[0] = l; o.cropbox[1] = t; o.cropbox[2] = c.cwidth; o.cropbox[3] = c.cheight;
    }
    r = rp->unpack();
  }
  if (r == LIBRAW_SUCCESS) r = rp->dcraw_process();
  if (r == LIBRAW_SUCCESS) {
    int err = 0;
    img = rp->dcraw_make_mem_image(&err);
    if (!img) r = err ? err : LIBRAW_UNSPECIFIED_ERROR;
  }
  if (r == LIBRAW_SUCCESS) {
    const libraw_iparams_t &id = rp->imgdata.idata;
    const libraw_imgother_t &ot = rp->imgdata.other;
    const libraw_lensinfo_t &ln = rp->imgdata.lens;
    snprintf(info, sizeof info,
      "{\"make\":\"%s\",\"model\":\"%s\",\"iso\":%g,\"shutter\":%g,\"aperture\":%g,\"focal\":%g,"
      "\"timestamp\":%lld,\"lens\":\"%s\",\"flip\":%d}",
      id.make, id.model, ot.iso_speed, ot.shutter, ot.aperture, ot.focal_len,
      (long long)ot.timestamp, ln.Lens, rp->imgdata.sizes.flip);
    // Keep the JSON valid if a string holds a quote or backslash.
    for (char *p = info; *p; p++) if ((unsigned char)*p < 0x20) *p = ' ';
  }
  // The raw data is no longer needed once the image exists: free it early.
  if (rp) rp->recycle();
  return r;
}

EMSCRIPTEN_KEEPALIVE int raw_width() { return img ? img->width : 0; }
EMSCRIPTEN_KEEPALIVE int raw_height() { return img ? img->height : 0; }
EMSCRIPTEN_KEEPALIVE int raw_colors() { return img ? img->colors : 0; }
EMSCRIPTEN_KEEPALIVE int raw_bits() { return img ? img->bits : 0; }
EMSCRIPTEN_KEEPALIVE unsigned char *raw_data() { return img ? img->data : nullptr; }
EMSCRIPTEN_KEEPALIVE const char *raw_info() { return info; }
EMSCRIPTEN_KEEPALIVE const char *raw_error(int code) { return libraw_strerror(code); }
EMSCRIPTEN_KEEPALIVE void raw_free() {
  if (img) { LibRaw::dcraw_clear_mem(img); img = nullptr; }
  if (rp) { delete rp; rp = nullptr; }
}

}
