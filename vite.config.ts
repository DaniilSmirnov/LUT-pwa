/// <reference types="vitest/config" />
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { defineConfig, transformWithOxc, type Plugin, type ResolvedConfig } from 'vite';

async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else if (e.name !== '.DS_Store') out.push(p);
  }
  return out;
}

/**
 * Builds src/sw.ts into dist/sw.js (a classic script, like the original sw.js)
 * with the precache list of everything the build emits plus public/, and a
 * cache version that is a hash of all of it.
 */
function serviceWorker(): Plugin {
  let config: ResolvedConfig;
  return {
    name: 'service-worker',
    apply: 'build',
    enforce: 'post',
    configResolved(c) { config = c; },
    async generateBundle(_, bundle) {
      const hash = createHash('sha256');
      const files: string[] = [];
      for (const [name, item] of Object.entries(bundle)) {
        if (name.endsWith('.map')) continue;
        files.push(name);
        hash.update(name).update(item.type === 'chunk' ? item.code : item.source);
      }
      if (config.publicDir) {
        for (const p of await walk(config.publicDir)) {
          const name = relative(config.publicDir, p).split(sep).join('/');
          if (/(LICENSE[^/]*|VERSION)$/.test(name)) continue;    // shipped, but the app never fetches them
          files.push(name);
          hash.update(name).update(await readFile(p));
        }
      }
      files.sort();
      const src = await readFile(join(config.root, 'src/sw.ts'), 'utf8');
      const { code } = await transformWithOxc(src, 'sw.ts', { lang: 'ts' });
      const out = code
        .replace(/^export\s*\{\s*\};?\s*$/m, '')
        .replace('__PRECACHE__', JSON.stringify(files, null, 1))
        .replace('__VERSION__', JSON.stringify(hash.digest('hex').slice(0, 12)));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: out });
    },
  };
}

/**
 * The workers are classic scripts (they importScripts() vendor/libraw.js and
 * vendor/jpeg-encoder.js). Their only imports are types, but the TS transform
 * still leaves an `export {}`, which a classic script can't parse. The build
 * bundles them as IIFE; the dev server serves them as they are, so strip it there.
 */
function classicWorkersInDev(): Plugin {
  return {
    name: 'classic-workers-in-dev',
    apply: 'serve',
    enforce: 'post',
    transform(code, id) {
      if (!id.includes('type=classic')) return null;
      return { code: code.replace(/^export\s*\{\s*\};?\s*$/m, ''), map: null };
    },
  };
}

export default defineConfig({
  // Relative URLs: the app is served from https://<user>.github.io/LUT-pwa/.
  base: './',
  build: {
    target: 'es2022',          // top-level await in main.ts
    assetsInlineLimit: 0,      // keep every file a file, so the precache list is exact
    sourcemap: true,
  },
  worker: { format: 'iife' },  // classic workers: they importScripts() the vendor/ libraries
  plugins: [serviceWorker(), classicWorkersInDev()],
  test: {
    include: ['tests/unit/**/*.test.ts'],
  },
});
