import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  N, SLIDERS, STOCKS, PAPERS, FILM_SIMS, neutralSettings, isNeutral, stockDefaults, filmSimSettings,
  loadFilmSims, simTable, bakeCube, cubeKey, grainInfo, baseName, normalizeSettings, grainScale, EFFECTS, type Settings,
} from '../../src/engine.ts';
import { readdir } from 'node:fs/promises';
import { at, fetchPublic, lum, publicDir } from './helpers.ts';

const toLin = (v: number): number => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const MID = (N - 1) / 2;                    // grid index 16 = sRGB 0.5
const with_ = (s: Settings, patch: Partial<Settings>): Settings => ({ ...s, ...patch });

beforeAll(async () => {
  vi.stubGlobal('fetch', fetchPublic);
  await loadFilmSims();
});

describe('settings', () => {
  it('neutral settings: every slider at its neutral value, strength 100', () => {
    const s = neutralSettings();
    expect(s.base).toEqual({ kind: 'none', id: '' });
    for (const [k] of SLIDERS) expect(s[k]).toBe(k === 'strength' ? 100 : k === 'grainSize' ? 50 : 0);
    expect(isNeutral(s)).toBe(true);
  });

  it('isNeutral notices any change', () => {
    expect(isNeutral(with_(neutralSettings(), { grain: 1 }))).toBe(false);
    expect(isNeutral(with_(neutralSettings(), { paperId: 'crystal_archive' }))).toBe(false);
    expect(isNeutral(stockDefaults('portra_400'))).toBe(false);
  });

  it('slider ranges are sane and keys unique', () => {
    expect(new Set(SLIDERS.map(([k]) => k)).size).toBe(SLIDERS.length);
    for (const [, , min, max, tab] of SLIDERS) {
      expect(min).toBeLessThan(max);
      expect(['look', 'film', 'light', 'color', 'detail']).toContain(tab);
    }
  });

  it('stock defaults follow the iOS app', () => {
    expect(stockDefaults('portra_400')).toMatchObject({ base: { kind: 'stock', id: 'portra_400' }, dirCouplers: 35, halation: 8 });
    expect(stockDefaults('cinestill_800t').halation).toBe(45);
    expect(filmSimSettings('acros').base).toEqual({ kind: 'sim', id: 'acros' });
  });

  it('cubeKey ignores the spatial sliders and nothing else', () => {
    const s = stockDefaults('gold_200');
    const k = cubeKey(s);
    for (const x of ['halation', 'grain', 'grainSize', 'clarity', 'sharpen', 'vignette', 'exposure'] as const) {
      expect(cubeKey(with_(s, { [x]: 40 }))).toBe(k);
    }
    for (const x of ['contrast', 'warmth', 'fade', 'strength', 'dirCouplers'] as const) {
      expect(cubeKey(with_(s, { [x]: 40 }))).not.toBe(k);
    }
    expect(cubeKey(with_(s, { paperId: 'neutral_scan' }))).not.toBe(k);
  });

  it('names and grain info', () => {
    expect(baseName(neutralSettings())).toBe('Без плёнки');
    expect(baseName(stockDefaults('hp5_400'))).toBe('Ilford HP5 Plus 400');
    expect(baseName(filmSimSettings('classic-chrome'))).toBe('Classic Chrome');
    expect(grainInfo(stockDefaults('hp5_400'))).toEqual({ size: 1.35, mono: true });
    expect(grainInfo(stockDefaults('ektar_100')).size).toBe(0.5);
    expect(grainInfo(filmSimSettings('acros')).mono).toBe(true);
    expect(grainInfo(neutralSettings())).toEqual({ size: 0.85, mono: false });
  });

  it('«Размер зерна» scales the cell ×0.5 .. ×2, neutral at 50', () => {
    expect(grainScale(50)).toBe(1);
    expect(grainScale(0)).toBe(0.5);
    expect(grainScale(100)).toBe(2);
    expect(EFFECTS).toEqual(['grain', 'grainSize', 'vignette']);
  });

  it('normalizeSettings fills sliders an older preset lacks and clamps the rest', () => {
    const old = { ...stockDefaults('gold_200'), grain: 30 } as Partial<Settings>;
    delete old.grainSize;
    const s = normalizeSettings({ ...old, vignette: 400, exposure: Number.NaN });
    expect(s.grainSize).toBe(50);
    expect(s.grain).toBe(30);
    expect(s.vignette).toBe(100);
    expect(s.exposure).toBe(0);
    expect(s.base).toEqual({ kind: 'stock', id: 'gold_200' });
    expect(normalizeSettings({})).toEqual(neutralSettings());
  });
});

describe('catalogue', () => {
  it('looks.json lists every .lut and they are 33^3 uint16 RGB', async () => {
    const files = (await readdir(publicDir + 'looks')).filter((f) => f.endsWith('.lut')).map((f) => f.slice(0, -4));
    expect(FILM_SIMS.map((l) => l.id).sort()).toEqual(files.sort());
    expect(new Set(FILM_SIMS.map((l) => l.id)).size).toBe(FILM_SIMS.length);
    for (const l of FILM_SIMS) {
      expect(l.size).toBe(N);
      const t = await simTable(l.id);
      expect(t.length).toBe(N * N * N * 3);
    }
  });

  it('stock and paper tables are well formed', () => {
    for (const s of STOCKS) {
      expect(s.matrix).toHaveLength(9);
      expect(s.dir).toHaveLength(9);
      expect(s.gamma).toHaveLength(3);
    }
    expect(new Set(STOCKS.map((s) => s.id)).size).toBe(STOCKS.length);
    for (const p of PAPERS) expect(p.dMin.concat(p.gain)).toHaveLength(6);
  });
});

describe('bakeCube', () => {
  it('neutral settings give the identity table', () => {
    const c = bakeCube(neutralSettings());
    expect(c.length).toBe(N * N * N * 3);
    let worst = 0;
    for (let bi = 0; bi < N; bi++) for (let gi = 0; gi < N; gi++) for (let ri = 0; ri < N; ri++) {
      const [r, g, b] = at(c, ri, gi, bi);
      worst = Math.max(worst, Math.abs(r - ri / (N - 1)), Math.abs(g - gi / (N - 1)), Math.abs(b - bi / (N - 1)));
    }
    expect(worst).toBeLessThan(1e-6);
  });

  it('every look stays inside 0..1 and is finite', async () => {
    const all: [Settings, Float32Array | null][] = STOCKS.map((s) => [stockDefaults(s.id), null]);
    for (const l of FILM_SIMS) all.push([filmSimSettings(l.id), await simTable(l.id)]);
    const busy = with_(stockDefaults('velvia_50'), { contrast: 100, saturation: 100, vibrance: 100, warmth: 100, highlights: 100, shadows: -100, fade: 100 });
    all.push([busy, null]);
    for (const [s, sim] of all) {
      let lo = Infinity, hi = -Infinity;
      for (const v of bakeCube(s, sim)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }   // NaN would make both NaN
      expect(lo, s.base.id).toBeGreaterThanOrEqual(0);
      expect(hi, s.base.id).toBeLessThanOrEqual(1);
    }
  }, 60_000);

  it('stocks keep 18 % grey near 18 % (the grey-gain calibration)', () => {
    // Grid node closest to 18 % linear grey; compare against its own input.
    const gi = Math.round(0.4614 * (N - 1));
    for (const st of STOCKS) {
      const c = bakeCube(with_(stockDefaults(st.id), { dirCouplers: 0 }));
      const out = toLin(lum(at(c, gi, gi, gi)));
      expect(Math.abs(out / toLin(gi / (N - 1)) - 1), st.id).toBeLessThan(0.2);
    }
  });

  it('black and white stocks and sims are grey', async () => {
    const check = (c: Float32Array): void => {
      for (let i = 0; i < c.length; i += 3) {
        expect(Math.abs(c[i] - c[i + 1])).toBeLessThan(1e-4);
        expect(Math.abs(c[i + 1] - c[i + 2])).toBeLessThan(1e-4);
      }
    };
    check(bakeCube(stockDefaults('hp5_400')));
    check(bakeCube(filmSimSettings('acros'), await simTable('acros')));
  });

  it('a film sim at full strength reproduces its table on grid nodes', async () => {
    const t = await simTable('classic-chrome');
    const c = bakeCube(filmSimSettings('classic-chrome'), t);
    for (const [ri, gi, bi] of [[0, 0, 0], [32, 32, 32], [5, 20, 30], [16, 8, 24]]) {
      const got = at(c, ri, gi, bi);
      const want = at(t, ri, gi, bi);
      for (let k = 0; k < 3; k++) expect(got[k]).toBeCloseTo(want[k], 4);
    }
  });

  it('strength 0 switches the film off', async () => {
    const s = with_(filmSimSettings('velvia'), { strength: 0 });
    const c = bakeCube(s, await simTable('velvia'));
    expect(at(c, 5, 20, 30)).toEqual(at(bakeCube(neutralSettings()), 5, 20, 30));
  });

  it('sliders move colours the right way', () => {
    const n = neutralSettings();
    const grey = (s: Settings) => at(bakeCube(s), MID, MID, MID);
    const [wr, , wb] = grey(with_(n, { warmth: 60 }));
    expect(wr).toBeGreaterThan(wb);
    const [cr, , cb] = grey(with_(n, { warmth: -60 }));
    expect(cb).toBeGreaterThan(cr);
    const [, tg] = grey(with_(n, { tint: 60 }));
    expect(tg).toBeLessThan(0.5);
    expect(at(bakeCube(with_(n, { fade: 100 })), 0, 0, 0)[0]).toBeGreaterThan(0.2);
    const spread = ([r, g]: number[]) => r - g;
    expect(spread(at(bakeCube(with_(n, { saturation: -100 })), 32, 4, 4))).toBeLessThan(0.5 * spread(at(bakeCube(n), 32, 4, 4)));
    expect(spread(at(bakeCube(with_(n, { saturation: 100 })), 24, 12, 12))).toBeGreaterThan(spread(at(bakeCube(n), 24, 12, 12)));
    const bright = lum(at(bakeCube(with_(n, { shadows: 100 })), 6, 6, 6));
    expect(bright).toBeGreaterThan(lum(at(bakeCube(n), 6, 6, 6)));
    const hard = at(bakeCube(with_(n, { contrast: 100 })), 26, 26, 26)[0];
    expect(hard).toBeGreaterThan(26 / 32);
  });

  it('matches the snapshot (catches unintended colour changes)', async () => {
    const probe = (c: Float32Array) =>
      [[0, 0, 0], [8, 8, 8], [16, 16, 16], [24, 24, 24], [32, 32, 32], [28, 12, 6], [6, 18, 28], [30, 30, 6]]
        .map(([r, g, b]) => at(c, r, g, b).map((v) => Math.round(v * 1e4) / 1e4));
    const snap: Record<string, number[][]> = {};
    for (const st of STOCKS) snap[`stock:${st.id}`] = probe(bakeCube(stockDefaults(st.id)));
    for (const p of PAPERS) snap[`paper:${p.id}`] = probe(bakeCube(with_(stockDefaults('portra_400'), { paperId: p.id })));
    for (const l of FILM_SIMS) snap[`sim:${l.id}`] = probe(bakeCube(filmSimSettings(l.id), await simTable(l.id)));
    expect(snap).toMatchSnapshot();
  }, 60_000);
});
