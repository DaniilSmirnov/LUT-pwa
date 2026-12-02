import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FILE_ACCEPT, RAW_EXTENSIONS, isRawName } from '../../src/raw-formats.ts';

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

describe('RAW formats', () => {
  it('recognises RAW names of every LibRaw-supported camera, in any case', () => {
    for (const name of [
      'DSC01234.ARW', 'IMG_0001.CR2', 'IMG_0001.cr3', 'CRW_0001.CRW', 'DSC_0001.NEF', 'DSCN0001.NRW',
      'DSCF0001.RAF', 'P1000001.RW2', 'P1000001.RAW', 'L1000001.DNG', 'L1000001.RWL', 'PA010001.ORF',
      'IMGP0001.PEF', 'SAM_0001.SRW', 'SDIM0001.X3F', 'B0000001.3FR', 'CF000001.IIQ', 'EPSN0001.ERF',
      'PICT0001.MRW', 'DSC00001.SR2', 'DSC00001.SRF', 'DCP_0001.KDC', 'DCP_0001.DCR', 'CF000001.MOS',
      'IMG.FFF', 'IMG.MEF', 'IMG.K25',
    ]) expect(isRawName(name), name).toBe(true);
  });

  it('leaves ordinary images and look-alike names alone', () => {
    for (const name of ['IMG_0001.JPG', 'IMG_0001.HEIC', 'x.png', 'x.webp', 'arw', 'notes.arw.txt', 'x.raw2', 'x.dngx'])
      expect(isRawName(name), name).toBe(false);
  });

  it('extensions are unique, lower-case and without dots', () => {
    expect(new Set(RAW_EXTENSIONS).size).toBe(RAW_EXTENSIONS.length);
    for (const e of RAW_EXTENSIONS) expect(e).toMatch(/^[0-9a-z]+$/);
    expect(RAW_EXTENSIONS.length).toBeGreaterThanOrEqual(40);
  });

  it('both file pickers in index.html offer exactly FILE_ACCEPT', () => {
    const accepts = [...read('index.html').matchAll(/<input id="file2?" type="file" accept="([^"]+)"/g)].map((m) => m[1]);
    expect(accepts).toEqual([FILE_ACCEPT, FILE_ACCEPT]);
  });

  it('the installed PWA opens every RAW extension from the OS', () => {
    const manifest = JSON.parse(read('public/manifest.webmanifest')) as { file_handlers: { accept: Record<string, string[]> }[] };
    const handled = new Set(manifest.file_handlers.flatMap((h) => Object.values(h.accept).flat()));
    for (const e of RAW_EXTENSIONS) expect(handled, e).toContain(`.${e}`);
  });

  it('«Поделиться → Плёнка» takes photos, every RAW, .cube and preset files', () => {
    const manifest = JSON.parse(read('public/manifest.webmanifest')) as {
      share_target: { action: string; method: string; enctype: string; params: { files: { name: string; accept: string[] }[] } };
    };
    const st = manifest.share_target;
    expect(st).toMatchObject({ action: './share-target', method: 'POST', enctype: 'multipart/form-data' });
    expect(st.params.files[0].name).toBe('files');                     // what sw.ts reads
    const accept = st.params.files[0].accept;
    for (const e of [...RAW_EXTENSIONS.map((x) => `.${x}`), 'image/*', '.heic', '.cube', '.json']) expect(accept, e).toContain(e);
  });
});
