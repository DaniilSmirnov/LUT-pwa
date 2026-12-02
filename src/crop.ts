// Crop, aspect, quarter turns and straightening, as one affine map from the
// output image to the source image. The renderer samples the source through
// it, so the preview and the full-size export crop the same way and nothing
// is resampled twice.

export interface Crop {
  /** Width / height of the frame; null keeps the photo's own aspect. */
  aspect: number | null;
  /** Quarter turns clockwise, 0..3. */
  turns: number;
  /** Straightening in degrees, -45..45 (positive turns the picture clockwise). */
  angle: number;
  /** 1 = the largest frame that fits, 2 = half of that, … */
  zoom: number;
  /** Centre of the frame relative to the centre of the photo, in fractions of its (turned) width and height. */
  x: number;
  y: number;
}

export const noCrop = (): Crop => ({ aspect: null, turns: 0, angle: 0, zoom: 1, x: 0, y: 0 });

export const isNoCrop = (c: Crop | undefined): boolean =>
  !c || (c.aspect === null && c.turns % 4 === 0 && c.angle === 0 && c.zoom === 1 && c.x === 0 && c.y === 0);

/**
 * Output uv -> source uv (both 0..1, origin top left):
 *   su = m[0] * u + m[2] * v + m[4]
 *   sv = m[1] * u + m[3] * v + m[5]
 */
export type Affine = [number, number, number, number, number, number];

export const IDENTITY: Affine = [1, 0, 0, 1, 0, 0];

export interface Geometry {
  m: Affine;
  /** Output size in pixels of the W x H source. */
  w: number;
  h: number;
  /** The crop with its centre pulled back inside the photo. */
  crop: Crop;
}

type P = [number, number];

/** A point of the turned photo (W' x H') -> the same point of the source (W x H), in pixels. */
function unturn(turns: number, W: number, H: number, [x, y]: P): P {
  switch (((turns % 4) + 4) % 4) {
    case 1: return [y, H - x];          // turned clockwise: x' = H - y, y' = x
    case 2: return [W - x, H - y];
    case 3: return [W - y, x];          // turned counter-clockwise: x' = y, y' = W - x
    default: return [x, y];
  }
}

export function geometry(crop: Crop, W: number, H: number): Geometry {
  const odd = ((crop.turns % 4) + 4) % 2 === 1;
  const tw = odd ? H : W, th = odd ? W : H;             // the turned photo
  const a = crop.aspect ?? tw / th;
  const t = (-crop.angle * Math.PI) / 180;   // the frame turns the other way
  const cs = Math.cos(t), sn = Math.sin(t);
  const acs = Math.abs(cs), asn = Math.abs(sn);
  // Largest a:1 frame that fits the photo turned by the angle, then zoomed in.
  const w0 = Math.min(tw / (acs + asn / a), th / (asn + acs / a));
  const zoom = Math.max(1, crop.zoom);
  const cw = w0 / zoom, ch = cw / a;

  // Frame-local point -> turned-photo point, for a given centre.
  const toTurned = (cx: number, cy: number, [px, py]: P): P => [cx + px * cs - py * sn, cy + px * sn + py * cs];
  const fits = (cx: number, cy: number): boolean => {
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const [x, y] = toTurned(cx, cy, [(sx * cw) / 2, (sy * ch) / 2]);
      if (x < -1e-6 * tw || x > tw * (1 + 1e-6) || y < -1e-6 * th || y > th * (1 + 1e-6)) return false;
    }
    return true;
  };
  // Pull the centre towards the middle until the frame is inside the photo.
  const want: P = [crop.x * tw, crop.y * th];
  let k = 1;
  if (!fits(tw / 2 + want[0], th / 2 + want[1])) {
    let lo = 0, hi = 1;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (fits(tw / 2 + want[0] * mid, th / 2 + want[1] * mid)) lo = mid; else hi = mid;
    }
    k = lo;
  }
  const cx = tw / 2 + want[0] * k, cy = th / 2 + want[1] * k;

  const at = (u: number, v: number): P => {
    const [x, y] = unturn(crop.turns, W, H, toTurned(cx, cy, [(u - 0.5) * cw, (v - 0.5) * ch]));
    return [x / W, y / H];
  };
  const o = at(0, 0), ux = at(1, 0), vy = at(0, 1);
  return {
    m: [ux[0] - o[0], ux[1] - o[1], vy[0] - o[0], vy[1] - o[1], o[0], o[1]],
    w: Math.max(1, Math.round(cw)),
    h: Math.max(1, Math.round(ch)),
    crop: { ...crop, zoom, x: want[0] * k / tw, y: want[1] * k / th },
  };
}

/** Output size of an affine map applied to a W x H source. */
export function outSize(m: Affine, W: number, H: number): [number, number] {
  return [Math.max(1, Math.round(Math.hypot(m[0] * W, m[1] * H))), Math.max(1, Math.round(Math.hypot(m[2] * W, m[3] * H)))];
}

/**
 * Drag the picture by (du, dv) fractions of the frame: the picture follows the
 * finger, so the frame's centre moves the other way. Clamped to the photo.
 */
export function pan(crop: Crop, W: number, H: number, du: number, dv: number): Crop {
  const g = geometry(crop, W, H);
  const odd = ((crop.turns % 4) + 4) % 2 === 1;
  const tw = odd ? H : W, th = odd ? W : H;
  const t = (-crop.angle * Math.PI) / 180;   // the frame turns the other way
  const px = -du * g.w, py = -dv * g.h;
  const dx = px * Math.cos(t) - py * Math.sin(t), dy = px * Math.sin(t) + py * Math.cos(t);
  return geometry({ ...g.crop, x: g.crop.x + dx / tw, y: g.crop.y + dy / th }, W, H).crop;
}

/** Aspect ratios offered for the frame; each follows the photo's orientation unless flipped. */
export const ASPECTS: readonly { id: string; label: string; ratio: number | null }[] = [
  { id: 'orig', label: 'Исходный', ratio: null },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:5', label: '4:5', ratio: 4 / 5 },
  { id: '3:2', label: '3:2', ratio: 3 / 2 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
];
