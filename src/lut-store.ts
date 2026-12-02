// Imported LUTs live in IndexedDB (a 33^3 table is ~430 KB as floats: too big
// for localStorage next to the presets). Each is kept as uint16, like looks/*.lut.

import { N, USER_LUTS, type Cube } from './engine.ts';

const DB = 'plenka';
const STORE = 'luts';

interface Row { id: string; name: string; data: Uint16Array }

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(STORE, { keyPath: 'id' }); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error('IndexedDB недоступна'));
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = d.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(req.result);
      t.onerror = t.onabort = () => reject(t.error ?? new Error('IndexedDB: ошибка записи'));
    });
  } finally {
    d.close();
  }
}

/** Reads every stored LUT into USER_LUTS. Missing IndexedDB (private mode) just means none. */
export async function loadUserLuts(): Promise<void> {
  let rows: Row[] = [];
  try { rows = await tx('readonly', (s) => s.getAll() as IDBRequest<Row[]>); } catch (e) { console.warn('LUTs', e); }
  USER_LUTS.clear();
  for (const r of rows) {
    if (r.data.length !== N * N * N * 3) continue;
    const t = new Float32Array(r.data.length);
    for (let i = 0; i < t.length; i++) t[i] = r.data[i] / 65535;
    USER_LUTS.set(r.id, { name: r.name, table: t });
  }
}

export async function addUserLut(name: string, table: Cube): Promise<string> {
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const data = new Uint16Array(table.length);
  for (let i = 0; i < table.length; i++) data[i] = Math.round(Math.min(Math.max(table[i], 0), 1) * 65535);
  await tx('readwrite', (s) => s.put({ id, name, data } satisfies Row));
  USER_LUTS.set(id, { name, table: Float32Array.from(data, (v) => v / 65535) });
  return id;
}

export async function deleteUserLut(id: string): Promise<void> {
  USER_LUTS.delete(id);
  try { await tx('readwrite', (s) => s.delete(id)); } catch (e) { console.warn('LUTs', e); }
}
