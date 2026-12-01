import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { N, type Cube } from '../../src/engine.ts';

export const publicDir = fileURLToPath(new URL('../../public/', import.meta.url));

/** fetch() for engine.loadFilmSims/simTable: serves ./looks/* from public/. */
export async function fetchPublic(url: string | URL | Request): Promise<Response> {
  const path = String(url).replace(/^\.\//, '');
  return new Response(await readFile(publicDir + path));
}

/** The cube entry for grid indices (red fastest). */
export function at(cube: Cube, ri: number, gi: number, bi: number): [number, number, number] {
  const i = ((bi * N + gi) * N + ri) * 3;
  return [cube[i], cube[i + 1], cube[i + 2]];
}

export const lum = ([r, g, b]: [number, number, number]): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;
