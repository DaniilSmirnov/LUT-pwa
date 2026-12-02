import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, uniqueNames, zip } from '../../src/zip.ts';

describe('zip', () => {
  it('crc32 matches the reference value', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('duplicate names get a number', () => {
    expect(uniqueNames(['a.jpg', 'A.jpg', 'a.jpg', 'b'])).toEqual(['a.jpg', 'A (2).jpg', 'a (3).jpg', 'b']);
  });

  it('python’s zipfile reads it back, names in UTF-8', async () => {
    const files = [
      { name: 'DSC01234_portra.jpg', data: new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]) },
      { name: 'Плёнка.jpg', data: new Uint8Array(70000).map((_, i) => i * 7) },
    ];
    const dir = mkdtempSync(join(tmpdir(), 'zip-'));
    const path = join(dir, 'out.zip');
    writeFileSync(path, new Uint8Array(await zip(files).arrayBuffer()));
    const out = join(dir, 'x');
    execFileSync('python3', ['-I', '-c', 'import sys, zipfile; z = zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; z.extractall(sys.argv[2])', path, out]);
    expect(readdirSync(out).sort()).toEqual(['DSC01234_portra.jpg', 'Плёнка.jpg']);
    expect(new Uint8Array(readFileSync(join(out, 'Плёнка.jpg')))).toEqual(files[1].data);
  });
});
