// Look model and the 33^3 cube bake. A straight port of the iOS A6400 Sync
// LookModel.swift / LookEngine.swift (itself ported from the Android
// SpektraFilmEngine), so the same settings give the same colours everywhere.

export const N = 33;

/** 'look' sliders sit under the row of looks rather than in a tab. */
export type Tab = 'look' | 'film' | 'light' | 'color' | 'detail' | 'crop';

export type SliderKey =
  | 'strength' | 'dirCouplers' | 'halation' | 'grain' | 'grainSize' | 'fade'
  | 'exposure' | 'contrast' | 'highlights' | 'shadows' | 'whites' | 'blacks'
  | 'warmth' | 'tint' | 'vibrance' | 'saturation'
  | 'clarity' | 'sharpen' | 'vignette';

/** key, label, min, max, tab */
export type SliderDef = readonly [key: SliderKey, label: string, min: number, max: number, tab: Tab];

/** 'lut': a .cube the user imported (USER_LUTS). */
export type BaseKind = 'none' | 'stock' | 'sim' | 'lut';
export interface LookBase { kind: BaseKind; id: string }

/** Everything a preset stores: the film base, the paper and every slider. */
export type Settings = { base: LookBase; paperId: string } & Record<SliderKey, number>;

/** RGB float table, N^3 entries, red fastest. */
export type Cube = Float32Array;

export type Vec3 = [number, number, number];
type Mat3 = [number, number, number, number, number, number, number, number, number];

export interface Stock {
  id: string;
  name: string;
  note: string;
  /** Spectral crosstalk of the emulsion, row-major 3x3. */
  matrix: Mat3;
  gamma: Vec3;
  toe: number;
  shoulder: number;
  /** DIR coupler inter-layer inhibition, row-major 3x3. */
  dir: Mat3;
  chromaGain: number;
  grainSize: number;
  mono: boolean;
}

export interface Paper {
  id: string;
  name: string;
  note: string;
  contrast: number;
  dMin: Vec3;
  gain: Vec3;
}

/** One entry of looks/looks.json. */
export interface FilmSim {
  id: string;
  name: string;
  group?: string;
  size: number;
  mono: boolean;
}

/** Slider definitions: key, label, min, max, tab. Ranges follow the iOS app. */
export const SLIDERS: readonly SliderDef[] = [
  ['strength', 'Сила', 0, 100, 'look'],
  ['dirCouplers', 'DIR-каплеры', 0, 100, 'film'],
  ['halation', 'Ореол', 0, 100, 'film'],
  ['fade', 'Выцветание', 0, 100, 'film'],
  ['exposure', 'Экспозиция', -100, 100, 'light'],
  ['contrast', 'Контраст', -100, 100, 'light'],
  ['highlights', 'Света', -100, 100, 'light'],
  ['shadows', 'Тени', -100, 100, 'light'],
  ['whites', 'Белые', -100, 100, 'light'],
  ['blacks', 'Чёрные', -100, 100, 'light'],
  ['warmth', 'Температура', -100, 100, 'color'],
  ['tint', 'Оттенок', -100, 100, 'color'],
  ['vibrance', 'Сочность', -100, 100, 'color'],
  ['saturation', 'Насыщенность', -100, 100, 'color'],
  ['clarity', 'Чёткость', -100, 100, 'detail'],
  ['sharpen', 'Резкость', 0, 100, 'detail'],
  ['grain', 'Зерно', 0, 100, 'detail'],
  ['grainSize', 'Размер зерна', 0, 100, 'detail'],
  ['vignette', 'Виньетка', 0, 100, 'detail'],
];

/**
 * Effects that belong to the photo, not to a look: picking a preset keeps them
 * as they are (a preset still stores them, for the record).
 */
export const EFFECTS = ['grain', 'grainSize', 'vignette'] as const satisfies readonly SliderKey[];

/** Grain cell size multiplier of the «Размер зерна» slider: ×0.5 .. ×1 (at 50) .. ×2. */
export const grainScale = (v: number): number => 2 ** ((v - 50) / 50);

export function neutralSettings(): Settings {
  const s = { base: { kind: 'none', id: '' }, paperId: 'endura' } as Settings;
  for (const [k] of SLIDERS) s[k] = 0;
  s.strength = 100;
  s.grainSize = 50;
  return s;
}

/** Settings from storage or a file: every key present (older presets lack the newer sliders). */
export function normalizeSettings(x: Partial<Settings>): Settings {
  const n = neutralSettings();
  const s = { ...n, ...x, base: { ...n.base, ...x.base } } as Settings;
  for (const [k, , min, max] of SLIDERS) s[k] = Number.isFinite(s[k]) ? Math.min(max, Math.max(min, Math.round(s[k]))) : n[k];
  return s;
}

export function isNeutral(s: Settings): boolean {
  const n = neutralSettings();
  if (s.base.kind !== 'none' || s.paperId !== n.paperId) return false;
  return SLIDERS.every(([k]) => s[k] === n[k]);
}

/** Defaults the apps use when a SpektraFilm stock is picked. */
export function stockDefaults(id: string): Settings {
  const s = neutralSettings();
  s.base = { kind: 'stock', id };
  s.dirCouplers = 35;
  s.halation = id === 'cinestill_800t' ? 45 : 8;
  return s;
}

export function filmSimSettings(id: string): Settings {
  const s = neutralSettings();
  s.base = { kind: 'sim', id };
  return s;
}

const st = (id: string, name: string, note: string, matrix: Mat3, gamma: Vec3, toe: number, shoulder: number,
  dir: Mat3, chromaGain: number, grainSize: number, mono = false): Stock =>
  ({ id, name, note, matrix, gamma, toe, shoulder, dir, chromaGain, grainSize, mono });

export const STOCKS: readonly Stock[] = [
  st('neutral', 'Neutral Digital', 'Без эмульсии, только бумага и ползунки',
    [1, 0, 0, 0, 1, 0, 0, 0, 1], [1, 1, 1], 0, 0, [0, 0, 0, 0, 0, 0, 0, 0, 0], 1, 0),
  st('portra_400', 'Kodak Portra 400', 'Естественная кожа, мягкие света',
    [0.96, 0.06, -0.02, -0.02, 0.99, 0.03, 0.01, 0.05, 0.94], [0.94, 0.96, 0.99],
    0.14, 0.36, [0, 0.24, 0.10, 0.22, 0, 0.18, 0.08, 0.20, 0], 0.96, 0.85),
  st('portra_160', 'Kodak Portra 160', 'Мелкое зерно, пастельный портрет',
    [0.95, 0.06, -0.01, -0.01, 0.98, 0.03, 0.01, 0.04, 0.95], [0.90, 0.92, 0.95],
    0.16, 0.40, [0, 0.20, 0.08, 0.18, 0, 0.15, 0.06, 0.16, 0], 0.91, 0.58),
  st('gold_200', 'Kodak Gold 200', 'Золотистое тепло, сочные средние тона',
    [1.03, 0.02, -0.05, -0.03, 0.97, 0.06, 0.02, 0.03, 0.95], [1.05, 1.02, 0.98],
    0.12, 0.28, [0, 0.28, 0.14, 0.24, 0, 0.20, 0.10, 0.22, 0], 1.12, 1.02),
  st('ektar_100', 'Kodak Ektar 100', 'Очень яркие пейзажи, глубокие красные',
    [1.06, -0.03, -0.03, -0.04, 1.04, 0, 0, -0.04, 1.04], [1.14, 1.12, 1.15],
    0.08, 0.20, [0, 0.34, 0.18, 0.30, 0, 0.26, 0.16, 0.28, 0], 1.24, 0.50),
  st('vision3_250d', 'Kodak Vision3 250D', 'Кино ECN-2, широкий диапазон',
    [0.97, 0.04, -0.01, -0.01, 0.97, 0.04, 0.02, 0.04, 0.94], [0.88, 0.90, 0.92],
    0.20, 0.44, [0, 0.22, 0.10, 0.20, 0, 0.18, 0.10, 0.18, 0], 0.98, 0.92),
  st('cinestill_800t', 'CineStill 800T', 'Вольфрам, красный ореол вокруг огней',
    [0.95, 0.02, 0.03, 0.01, 0.96, 0.03, 0.03, 0.06, 0.91], [1.02, 1.00, 1.08],
    0.15, 0.30, [0, 0.22, 0.14, 0.18, 0, 0.20, 0.12, 0.22, 0], 1.04, 1.25),
  st('pro_400h', 'Fuji Pro 400H', 'Мятно-голубые тени, воздушные средние',
    [0.92, 0.07, 0.01, -0.02, 1.01, 0.01, -0.01, 0.05, 0.96], [0.91, 0.95, 0.94],
    0.18, 0.38, [0, 0.22, 0.10, 0.18, 0, 0.16, 0.10, 0.18, 0], 0.93, 0.80),
  st('velvia_50', 'Fujichrome Velvia 50', 'Контрастный слайд',
    [1.08, -0.05, -0.03, -0.04, 1.05, -0.01, -0.02, -0.03, 1.05], [1.24, 1.20, 1.25],
    0.06, 0.16, [0, 0.32, 0.18, 0.28, 0, 0.24, 0.18, 0.26, 0], 1.28, 0.45),
  st('hp5_400', 'Ilford HP5 Plus 400', 'Классический ч/б негатив',
    [0.27, 0.61, 0.12, 0.27, 0.61, 0.12, 0.27, 0.61, 0.12], [1.08, 1.08, 1.08],
    0.14, 0.30, [0, 0, 0, 0, 0, 0, 0, 0, 0], 0, 1.35, true),
];
export const STOCK_BY_ID: Readonly<Record<string, Stock | undefined>> = Object.fromEntries(STOCKS.map((x) => [x.id, x]));

export const PAPERS: readonly Paper[] = [
  { id: 'endura', name: 'Kodak Endura', note: 'Тёплая RA-4, мягкие тени', contrast: 1.06, dMin: [0.012, 0.010, 0.006], gain: [1.02, 1.00, 0.97] },
  { id: 'crystal_archive', name: 'Fuji Crystal Archive', note: 'Чистые белые, холодный контраст', contrast: 1.10, dMin: [0.006, 0.010, 0.013], gain: [0.98, 1.01, 1.03] },
  { id: 'neutral_scan', name: 'Neutral Scan', note: 'Ровный скан без оттенка', contrast: 1.00, dMin: [0, 0, 0], gain: [1, 1, 1] },
  { id: 'warm_silver', name: 'Warm Silver Gelatin', note: 'Глубокие чёрные, слоновая кость', contrast: 1.12, dMin: [0.014, 0.011, 0.004], gain: [1.03, 1.00, 0.93] },
];
export const PAPER_BY_ID: Readonly<Record<string, Paper | undefined>> = Object.fromEntries(PAPERS.map((x) => [x.id, x]));

// ---- Film Sims tables (looks/*.lut, uint16 RGB, red fastest) ----

export const FILM_SIMS: FilmSim[] = [];    // filled by loadFilmSims()
/** Imported .cube tables by id (filled by the app from its storage), resampled to N^3. */
export const USER_LUTS = new Map<string, { name: string; table: Cube }>();
const simTables = new Map<string, Cube>();            // id -> Float32Array (N^3 * 3)

export async function loadFilmSims(base = './looks/'): Promise<FilmSim[]> {
  const list: FilmSim[] = await (await fetch(base + 'looks.json')).json();
  FILM_SIMS.splice(0, FILM_SIMS.length, ...list);
  return list;
}

export async function simTable(id: string, base = './looks/'): Promise<Cube> {
  const hit = simTables.get(id);
  if (hit) return hit;
  const buf = await (await fetch(`${base}${id}.lut`)).arrayBuffer();
  const u = new Uint16Array(buf);
  const t = new Float32Array(u.length);
  for (let i = 0; i < u.length; i++) t[i] = u[i] / 65535;
  simTables.set(id, t);
  return t;
}

/** Everything the grain shader needs to know about the base. */
export interface GrainInfo { size: number; mono: boolean }

export function grainInfo(s: Settings): GrainInfo {
  if (s.base.kind === 'stock') {
    const x = STOCK_BY_ID[s.base.id];
    return { size: Math.max(0.35, x ? x.grainSize : 0.85), mono: !!(x && x.mono) };
  }
  if (s.base.kind === 'sim') {
    const x = FILM_SIMS.find((l) => l.id === s.base.id);
    return { size: 0.85, mono: !!(x && x.mono) };
  }
  return { size: 0.85, mono: false };
}

export function baseName(s: Settings): string {
  if (s.base.kind === 'stock') return STOCK_BY_ID[s.base.id]?.name ?? s.base.id;
  if (s.base.kind === 'sim') return FILM_SIMS.find((l) => l.id === s.base.id)?.name ?? s.base.id;
  if (s.base.kind === 'lut') return USER_LUTS.get(s.base.id)?.name ?? 'LUT';
  return 'Без плёнки';
}

// ---- the bake ----

const clamp = (v: number, a: number, b: number): number => Math.min(Math.max(v, a), b);
const toLin = (v: number): number => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const toSRGB = (v: number): number => {
  const l = clamp(v, 0, 1);
  return l <= 0.0031308 ? 12.92 * l : 1.055 * Math.pow(l, 1 / 2.4) - 0.055;
};

function hdCurve(x: number, gamma: number, toe: number, shoulder: number): number {
  if (x <= 0.0001) return 0;
  const boosted = x * (1 + shoulder * 0.6);
  const compressed = boosted / (boosted + 0.42 + shoulder * 0.55);
  const mid = clamp(compressed * (1.42 + shoulder * 0.55), 0, 1.35);
  const curved = Math.abs(gamma - 1) > 0.005 ? Math.pow(mid, gamma) : mid;
  return clamp(curved + toe * 0.025 * (1 - Math.min(1, curved)), 0, 1.35);
}

function paperCurve(v: number, contrast: number, gain: number, dMin: number): number {
  const c = clamp(contrast, 0.55, 1.75);
  const pivot = 0.22;
  const x = v > 0.0001 ? pivot * Math.pow(v / pivot, c) : 0;
  const soft = (x / (x + 0.85)) * 1.85;
  return clamp(soft * gain + dMin, 0, 1.25);
}

function sampleSim(t: Cube, r: number, g: number, b: number, out: Vec3): Vec3 {
  const n = N - 1;
  const ax = (v: number): Vec3 => {
    const x = clamp(v, 0, 1) * n;
    const i = Math.min(Math.floor(x), n - 1);
    return [i, i + 1, x - i];
  };
  const [r0, r1, fr] = ax(r), [g0, g1, fg] = ax(g), [b0, b1, fb] = ax(b);
  const at = (ri: number, gi: number, bi: number, c: number): number => t[((bi * N + gi) * N + ri) * 3 + c];
  for (let c = 0; c < 3; c++) {
    const c00 = at(r0, g0, b0, c) * (1 - fr) + at(r1, g0, b0, c) * fr;
    const c10 = at(r0, g1, b0, c) * (1 - fr) + at(r1, g1, b0, c) * fr;
    const c01 = at(r0, g0, b1, c) * (1 - fr) + at(r1, g0, b1, c) * fr;
    const c11 = at(r0, g1, b1, c) * (1 - fr) + at(r1, g1, b1, c) * fr;
    out[c] = (c00 * (1 - fg) + c10 * fg) * (1 - fb) + (c01 * (1 - fg) + c11 * fg) * fb;
  }
  return out;
}

function stockChain(stk: Stock, paper: Paper, dirK: number, paperContrast: number,
  r: number, g: number, b: number, out: Vec3): Vec3 {
  const m = stk.matrix;
  const er = Math.max(0, m[0] * r + m[1] * g + m[2] * b);
  const eg = Math.max(0, m[3] * r + m[4] * g + m[5] * b);
  const eb = Math.max(0, m[6] * r + m[7] * g + m[8] * b);
  let dr = hdCurve(er, stk.gamma[0], stk.toe, stk.shoulder);
  let dg = hdCurve(eg, stk.gamma[1], stk.toe, stk.shoulder);
  let db = hdCurve(eb, stk.gamma[2], stk.toe, stk.shoulder);
  if (dirK > 0.001 && !stk.mono) {
    const d = stk.dir;
    const ir = d[0] * dr + d[1] * dg + d[2] * db;
    const ig = d[3] * dr + d[4] * dg + d[5] * db;
    const ib = d[6] * dr + d[7] * dg + d[8] * db;
    const nr = clamp(dr - dirK * (ir - dr * 0.25), 0, 1.35);
    const ng = clamp(dg - dirK * (ig - dg * 0.25), 0, 1.35);
    const nb = clamp(db - dirK * (ib - db * 0.25), 0, 1.35);
    dr = nr; dg = ng; db = nb;
  }
  out[0] = paperCurve(dr, paperContrast, paper.gain[0], paper.dMin[0]);
  out[1] = paperCurve(dg, paperContrast, paper.gain[1], paper.dMin[1]);
  out[2] = paperCurve(db, paperContrast, paper.gain[2], paper.dMin[2]);
  return out;
}

/** Input gain that puts 18 % grey back at 18 % after the stock + paper chain. */
function greyGain(stk: Stock, paper: Paper, dirK: number, paperContrast: number): number {
  const o: Vec3 = [0, 0, 0];
  const lum = (k: number): number => {
    stockChain(stk, paper, dirK, paperContrast, 0.18 * k, 0.18 * k, 0.18 * k, o);
    return 0.2126 * o[0] + 0.7152 * o[1] + 0.0722 * o[2];
  };
  let lo = 0.05, hi = 4.0;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (lum(mid) > 0.18) hi = mid; else lo = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Bakes the pointwise part of the look (white balance, film base, paper, tone,
 * colour, fade) into an N^3 RGB float table in sRGB, red fastest.
 * `sim` is the Film Sim table when s.base.kind === 'sim', the imported LUT when 'lut'.
 */
export function bakeCube(s: Settings, sim: Cube | null = null): Cube {
  const paper = PAPER_BY_ID[s.paperId] ?? PAPERS[0];
  const warm = s.warmth / 100, tint = s.tint / 100;
  const wbR = clamp(1 + warm * 0.28 + tint * 0.08, 0.45, 2.2);
  const wbG = clamp(1 - Math.abs(warm) * 0.03 - tint * 0.16, 0.45, 2.2);
  const wbB = clamp(1 - warm * 0.28 + tint * 0.08, 0.45, 2.2);
  const hi = s.highlights / 100, sh = s.shadows / 100, wh = s.whites / 100, bl = s.blacks / 100;
  const vib = s.vibrance / 100;
  const fadeLift = (s.fade / 100) * 0.085;
  const strength = s.strength / 100;
  const contrastK = 1 + (s.contrast * 0.45) / 100;

  let stock: Stock | null = null;
  let mono = false;
  let satMul = 1 + (s.saturation * 0.7) / 100;
  if (s.base.kind === 'stock') {
    stock = STOCK_BY_ID[s.base.id] ?? STOCKS[1];
    if (stock.id === 'neutral') stock = null;
    if (stock) {
      mono = stock.mono;
      satMul = mono ? 0 : clamp(stock.chromaGain * (1 + (s.saturation * 0.7) / 100), 0, 2.2);
    }
  } else if (s.base.kind === 'sim') {
    mono = !!FILM_SIMS.find((l) => l.id === s.base.id)?.mono;
  } else if (s.base.kind !== 'lut') {
    sim = null;
  }
  const dirK = (s.dirCouplers / 100) * 0.65;
  const paperContrast = paper.contrast * contrastK;
  const greyK = stock ? greyGain(stock, paper, dirK, paperContrast) : 1;
  const toneOn = Math.abs(hi) > 0.005 || Math.abs(sh) > 0.005 || Math.abs(wh) > 0.005 || Math.abs(bl) > 0.005;

  const out = new Float32Array(N * N * N * 3);
  const tmp: Vec3 = [0, 0, 0];
  const lin = new Float64Array(N);
  for (let i = 0; i < N; i++) lin[i] = toLin(i / (N - 1));
  for (let bi = 0; bi < N; bi++) {
    for (let gi = 0; gi < N; gi++) {
      for (let ri = 0; ri < N; ri++) {
        let r = lin[ri] * wbR, g = lin[gi] * wbG, b = lin[bi] * wbB;

        if (stock) {
          stockChain(stock, paper, dirK, paperContrast, r * greyK, g * greyK, b * greyK, tmp);
          r += (tmp[0] - r) * strength;
          g += (tmp[1] - g) * strength;
          b += (tmp[2] - b) * strength;
        } else {
          if (sim) {
            sampleSim(sim, toSRGB(r), toSRGB(g), toSRGB(b), tmp);
            r += (toLin(tmp[0]) - r) * strength;
            g += (toLin(tmp[1]) - g) * strength;
            b += (toLin(tmp[2]) - b) * strength;
          }
          if (Math.abs(contrastK - 1) > 0.001) {
            const p = 0.18;
            r = r > 0 ? p * Math.pow(r / p, contrastK) : 0;
            g = g > 0 ? p * Math.pow(g / p, contrastK) : 0;
            b = b > 0 ? p * Math.pow(b / p, contrastK) : 0;
          }
        }

        // Highlights / shadows / whites / blacks
        const lum = clamp(0.2126 * r + 0.7152 * g + 0.0722 * b, 0, 1.5);
        if (lum > 0.0005 && toneOn) {
          const t = Math.min(lum, 1), omt = 1 - t;
          const shM = omt * omt, hiM = t * t, blM = shM * shM, whM = hiM * t;
          const target = Math.max(0, lum + sh * 0.24 * shM + hi * 0.22 * hiM + bl * 0.16 * blM + wh * 0.20 * whM);
          const k = clamp(target / lum, 0.28, 2.8);
          r *= k; g *= k; b *= k;
        }

        // Saturation + skin-protected vibrance
        const post = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        let eff = mono ? 0 : satMul;
        if (!mono && Math.abs(vib) > 0.005) {
          const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
          const sat = mx > 0.001 ? clamp((mx - mn) / mx, 0, 1) : 0;
          const skin = r > g && g > b ? 0.55 : 1;
          eff = clamp(eff * (1 + vib * 0.65 * (1 - sat) * skin), 0, 2.4);
        }
        if (eff !== 1) {
          r = post + (r - post) * eff;
          g = post + (g - post) * eff;
          b = post + (b - post) * eff;
        }

        if (fadeLift > 0) {
          const comp = 1 - fadeLift;
          r = r * comp + fadeLift * (1 + paper.dMin[0] * 4);
          g = g * comp + fadeLift * (1 + paper.dMin[1] * 4);
          b = b * comp + fadeLift * (1 + paper.dMin[2] * 4);
        }

        const i = ((bi * N + gi) * N + ri) * 3;
        out[i] = toSRGB(r); out[i + 1] = toSRGB(g); out[i + 2] = toSRGB(b);
      }
    }
  }
  return out;
}

/** Key of the settings that change the cube (spatial-only sliders excluded). */
export function cubeKey(s: Settings): string {
  const k: Settings = { ...s, base: { ...s.base } };
  for (const x of ['halation', 'grain', 'grainSize', 'clarity', 'sharpen', 'vignette', 'exposure'] as const) k[x] = 0;
  return JSON.stringify(k);
}
