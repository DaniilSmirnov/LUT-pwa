// Carries the camera's EXIF (date, lens, exposure…) over to the graded JPEG.
// The browser already applied the EXIF orientation when it decoded the photo,
// so the copy gets Orientation = 1 (and no thumbnail, which would be stale).

/** Returns the APP1 Exif payload ("Exif\0\0" + TIFF) of a JPEG, or null. */
export function readExif(buf) {
  const d = new DataView(buf);
  if (d.byteLength < 4 || d.getUint16(0) !== 0xffd8) return null;
  let p = 2;
  while (p + 4 <= d.byteLength) {
    const m = d.getUint16(p);
    if ((m & 0xff00) !== 0xff00 || m === 0xffda) break;
    const len = d.getUint16(p + 2);
    if (m === 0xffe1 && len > 8 && d.getUint32(p + 4) === 0x45786966) {
      const exif = new Uint8Array(buf.slice(p + 4, p + 2 + len));
      try { fixExif(exif); } catch { return null; }
      return exif;
    }
    p += 2 + len;
  }
  return null;
}

function fixExif(exif) {
  const t = new DataView(exif.buffer, exif.byteOffset + 6, exif.byteLength - 6);
  const le = t.getUint16(0) === 0x4949;
  const u16 = (o) => t.getUint16(o, le), u32 = (o) => t.getUint32(o, le);
  const ifd0 = u32(4);
  const n = u16(ifd0);
  for (let i = 0; i < n; i++) {
    const e = ifd0 + 2 + i * 12;
    if (u16(e) === 0x0112) t.setUint16(e + 8, 1, le);      // Orientation -> top-left
  }
  // Drop IFD1 (embedded thumbnail): the link is cleared, its bytes stay unused.
  const next = ifd0 + 2 + n * 12;
  if (next + 4 <= t.byteLength) t.setUint32(next, 0, le);
}

/** Inserts an APP1 Exif segment right after SOI (and after JFIF APP0 if present). */
export function withExif(jpeg, exif) {
  if (!exif || exif.length + 2 > 0xffff) return jpeg;
  const src = new Uint8Array(jpeg);
  let at = 2;
  if (src[2] === 0xff && src[3] === 0xe0) at = 4 + ((src[4] << 8) | src[5]);
  const out = new Uint8Array(src.length + exif.length + 4);
  out.set(src.subarray(0, at), 0);
  out[at] = 0xff; out[at + 1] = 0xe1;
  out[at + 2] = (exif.length + 2) >> 8; out[at + 3] = (exif.length + 2) & 0xff;
  out.set(exif, at + 4);
  out.set(src.subarray(at), at + 4 + exif.length);
  return out;
}
