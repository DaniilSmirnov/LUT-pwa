import { describe, expect, it } from 'vitest';
import { N, bakeCube, neutralSettings, stockDefaults, type Settings } from '../../src/engine.ts';
import { parseCube, formatCube, encodePreset, decodePreset, packTable, unpackTable, fileStem } from '../../src/cube.ts';

/** A size-S .cube of f(r, g, b). */
function cubeText(size: number, f: (r: number, g: number, b: number) => number[], head = ''): string {
  const lines = [head, '# comment', `LUT_3D_SIZE ${size}`];
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) {
    lines.push(f(r / (size - 1), g / (size - 1), b / (size - 1)).map((v) => v.toFixed(6)).join(' '));
  }
  return lines.join('\r\n');
}
const node = (t: Float32Array, ri: number, gi: number, bi: number) => [...t.subarray(((bi * N + gi) * N + ri) * 3, ((bi * N + gi) * N + ri) * 3 + 3)];

describe('.cube', () => {
  it('an identity cube of any size resamples to the identity', () => {
    for (const size of [2, 17, 64]) {
      const { table, title } = parseCube(cubeText(size, (r, g, b) => [r, g, b], 'TITLE "Ident"'));
      expect(title).toBe('Ident');
      for (const [ri, gi, bi] of [[0, 0, 0], [32, 0, 16], [5, 20, 31], [32, 32, 32]]) {
        node(table, ri, gi, bi).forEach((v, c) => expect(v).toBeCloseTo([ri, gi, bi][c] / 32, 5));
      }
    }
  });

  it('keeps the channel order (red fastest) and applies DOMAIN_MIN/MAX', () => {
    const { table } = parseCube(cubeText(9, (r, g, b) => [b, r, g]));
    node(table, 32, 0, 0).forEach((v, c) => expect(v).toBeCloseTo([0, 1, 0][c], 5));
    const dom = parseCube('DOMAIN_MIN 0 0 0\nDOMAIN_MAX 2 2 2\n' + cubeText(2, (r, g, b) => [r, g, b]));
    expect(node(dom.table, 32, 32, 32)[0]).toBeCloseTo(0.5, 5);   // input 1 is the middle of 0..2
  });

  it('rejects what it cannot read, in Russian', () => {
    expect(() => parseCube('LUT_1D_SIZE 1024\n0 0 0')).toThrow(/одномерный/);
    expect(() => parseCube('0 0 0')).toThrow(/LUT_3D_SIZE/);
    expect(() => parseCube('LUT_3D_SIZE 2\n0 0 0')).toThrow(/ожидалось 8/);
    expect(() => parseCube('LUT_3D_SIZE 2\nfoo bar baz')).toThrow(/непонятная/);
  });

  it('a baked look survives .cube out and back in', () => {
    const t = bakeCube(stockDefaults('gold_200'));
    const back = parseCube(formatCube('Gold "200"', t));
    expect(back.title).toBe("Gold '200'");
    let worst = 0;
    for (let i = 0; i < t.length; i++) worst = Math.max(worst, Math.abs(Math.min(1, t[i]) - back.table[i]));
    expect(worst).toBeLessThan(1e-5);
  });
});

describe('preset file', () => {
  it('round-trips settings, and the LUT it is built on', () => {
    const s: Settings = { ...stockDefaults('portra_400'), warmth: 12, grain: 20 };
    const p = decodePreset(encodePreset({ name: 'Тёплый', settings: s }));
    expect(p).toEqual({ name: 'Тёплый', settings: s });

    const table = parseCube(cubeText(5, (r, g, b) => [r * 0.9, g, Math.sqrt(b)])).table;
    const ls = { ...neutralSettings(), base: { kind: 'lut' as const, id: 'x1' } };
    const q = decodePreset(encodePreset({ name: 'Мой LUT', settings: ls, lut: { name: 'Мой LUT', table } }));
    expect(q.settings.base.kind).toBe('lut');
    let worst = 0;
    for (let i = 0; i < table.length; i++) worst = Math.max(worst, Math.abs(table[i] - q.lut!.table[i]));
    expect(worst).toBeLessThan(1 / 65535);
  });

  it('fills sliders an older file lacks and refuses foreign JSON', () => {
    const old = JSON.stringify({ format: 'plenka-preset', version: 1, name: 'Old', settings: { base: { kind: 'sim', id: 'acros' }, grain: 10 } });
    expect(decodePreset(old).settings).toEqual({ ...neutralSettings(), base: { kind: 'sim', id: 'acros' }, grain: 10 });
    expect(() => decodePreset('{"a":1}')).toThrow(/не файл пресета/);
    expect(() => decodePreset('nope')).toThrow(/не файл пресета/);
    const noLut = JSON.stringify({ format: 'plenka-preset', name: 'x', settings: { base: { kind: 'lut', id: 'q' } } });
    expect(() => decodePreset(noLut)).toThrow(/нет его LUT/);
  });

  it('table packing and file names', () => {
    const t = new Float32Array(N * N * N * 3).map((_, i) => (i % 7) / 6);
    expect(unpackTable(packTable(t))[6]).toBe(1);
    expect(() => unpackTable('AAAA')).toThrow();
    expect(fileStem(' Мой / пресет: 1 ')).toBe('Мой-пресет-1');
    expect(fileStem('???')).toBe('preset');
  });
});
