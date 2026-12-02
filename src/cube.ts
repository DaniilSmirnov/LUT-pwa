// .cube files (Adobe / Resolve 3D LUTs) in and out, and the app's own preset
// file. A .cube is resampled to the app's 33^3 grid on import; on export a
// preset's colour (everything but the spatial effects) is baked into one.

import { N, normalizeSettings, type Cube, type Settings } from './engine.ts';

export interface ParsedCube {
  title: string;
  /** N^3 RGB, red fastest, input and output 0..1. */
  table: Cube;
}

/** Parses a 3D .cube and resamples it to N^3. Throws a readable error on anything else. */
export function parseCube(text: string): ParsedCube {
  let size = 0, title = '';
  let min = [0, 0, 0], max = [1, 1, 1];
  const values: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) continue;
    const m = /^([A-Z_0-9]+)\s*(.*)$/.exec(line);
    if (m && !/^[-+.\d]/.test(line)) {
      const [, key, rest] = m;
      if (key === 'TITLE') title = rest.replace(/^"|"$/g, '').trim();
      else if (key === 'LUT_3D_SIZE') size = parseInt(rest, 10);
      else if (key === 'LUT_1D_SIZE') throw new Error('это одномерный LUT, нужен 3D');
      else if (key === 'DOMAIN_MIN') min = rest.split(/\s+/).map(Number);
      else if (key === 'DOMAIN_MAX') max = rest.split(/\s+/).map(Number);
      continue;                                          // LUT_3D_INPUT_RANGE and other keys: ignored
    }
    const v = line.split(/\s+/).map(Number);
    if (v.length !== 3 || v.some((x) => !Number.isFinite(x))) throw new Error(`непонятная строка: ${line.slice(0, 40)}`);
    values.push(v[0], v[1], v[2]);
  }
  if (!size) throw new Error('нет LUT_3D_SIZE');
  if (size < 2 || size > 256) throw new Error(`размер ${size} не поддерживается`);
  if (values.length !== size ** 3 * 3) throw new Error(`ожидалось ${size ** 3} точек, найдено ${values.length / 3}`);
  if (min.length !== 3 || max.length !== 3 || [0, 1, 2].some((c) => !(max[c] > min[c]))) throw new Error('неверный DOMAIN_MIN/MAX');

  const src = Float32Array.from(values);
  const table = new Float32Array(N * N * N * 3);
  const s1 = size - 1;
  const ax = (v: number, c: number): [number, number, number] => {
    const x = Math.min(Math.max((v - min[c]) / (max[c] - min[c]), 0), 1) * s1;
    const i = Math.min(Math.floor(x), s1 - 1);
    return [i, i + 1, x - i];
  };
  const at = (r: number, g: number, b: number, c: number): number => src[((b * size + g) * size + r) * 3 + c];
  for (let bi = 0; bi < N; bi++) {
    for (let gi = 0; gi < N; gi++) {
      for (let ri = 0; ri < N; ri++) {
        const [r0, r1, fr] = ax(ri / (N - 1), 0), [g0, g1, fg] = ax(gi / (N - 1), 1), [b0, b1, fb] = ax(bi / (N - 1), 2);
        const o = ((bi * N + gi) * N + ri) * 3;
        for (let c = 0; c < 3; c++) {
          const c00 = at(r0, g0, b0, c) * (1 - fr) + at(r1, g0, b0, c) * fr;
          const c10 = at(r0, g1, b0, c) * (1 - fr) + at(r1, g1, b0, c) * fr;
          const c01 = at(r0, g0, b1, c) * (1 - fr) + at(r1, g0, b1, c) * fr;
          const c11 = at(r0, g1, b1, c) * (1 - fr) + at(r1, g1, b1, c) * fr;
          table[o + c] = Math.min(Math.max((c00 * (1 - fg) + c10 * fg) * (1 - fb) + (c01 * (1 - fg) + c11 * fg) * fb, 0), 1);
        }
      }
    }
  }
  return { title, table };
}

/** An N^3 table as .cube text. */
export function formatCube(title: string, table: Cube): string {
  const lines = [`TITLE "${title.replace(/"/g, "'")}"`, '# Плёнка, https://daniilsmirnov.github.io/LUT-pwa/', `LUT_3D_SIZE ${N}`, 'DOMAIN_MIN 0 0 0', 'DOMAIN_MAX 1 1 1'];
  for (let i = 0; i < table.length; i += 3) {
    lines.push(`${table[i].toFixed(6)} ${table[i + 1].toFixed(6)} ${table[i + 2].toFixed(6)}`);
  }
  return lines.join('\n') + '\n';
}

// ---- the app's preset file ----

export interface PresetFile {
  name: string;
  settings: Settings;
  /** The imported LUT a preset is built on (settings.base.kind === 'lut'). */
  lut?: { name: string; table: Cube };
}

const FORMAT = 'plenka-preset';

const toB64 = (u: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromB64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Table -> uint16 little-endian -> base64 (as the bundled looks/*.lut). */
export function packTable(t: Cube): string {
  const u = new Uint16Array(t.length);
  for (let i = 0; i < t.length; i++) u[i] = Math.round(Math.min(Math.max(t[i], 0), 1) * 65535);
  return toB64(new Uint8Array(u.buffer));
}
export function unpackTable(s: string): Cube {
  const b = fromB64(s);
  if (b.length !== N * N * N * 3 * 2) throw new Error('повреждённая таблица');
  const u = new Uint16Array(b.buffer, b.byteOffset, b.length / 2);
  const t = new Float32Array(u.length);
  for (let i = 0; i < u.length; i++) t[i] = u[i] / 65535;
  return t;
}

export function encodePreset(p: PresetFile): string {
  return JSON.stringify({
    format: FORMAT, version: 1, name: p.name, settings: p.settings,
    ...(p.lut ? { lut: { name: p.lut.name, size: N, data: packTable(p.lut.table) } } : {}),
  }, null, 1);
}

export function decodePreset(text: string): PresetFile {
  let j: { format?: string; name?: unknown; settings?: Partial<Settings>; lut?: { name?: unknown; size?: number; data?: unknown } };
  try { j = JSON.parse(text); } catch { throw new Error('это не файл пресета'); }
  if (j?.format !== FORMAT || typeof j.settings !== 'object') throw new Error('это не файл пресета «Плёнки»');
  const settings = normalizeSettings(j.settings);
  const name = String(j.name || 'Пресет').slice(0, 60);
  if (settings.base.kind === 'lut') {
    if (!j.lut || j.lut.size !== N || typeof j.lut.data !== 'string') throw new Error('в пресете нет его LUT');
    return { name, settings, lut: { name: String(j.lut.name || name).slice(0, 60), table: unpackTable(j.lut.data) } };
  }
  return { name, settings };
}

/** A file name from a preset name. */
export const fileStem = (name: string): string => name.trim().replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '') || 'preset';
