// End-to-end check in headless Chromium: open a JPEG, pick looks, export.
// usage: npm run build && node tools/smoke.mjs <photo.jpg> [out-dir]
// Serves the built app (dist/) on a random port; needs `playwright` installed.
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { extname, join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';

const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require(join(execSync('npm root -g').toString().trim(), 'playwright')); }
const { chromium } = pw;

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const [photo, outDir = '/tmp/plenka-smoke'] = process.argv.slice(2);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.wasm': 'application/wasm' };
const server = createServer(async (req, res) => {
  const p = join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
  try { res.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' }); res.end(await readFile(p)); }
  catch { res.writeHead(404); res.end(); }
}).listen(0);
const url = `http://localhost:${server.address().port}/`;
await mkdir(outDir, { recursive: true });

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 860 }, acceptDownloads: true });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto(url);
await page.waitForFunction(() => window.__film);
await page.setInputFiles('#file', photo);
await page.waitForSelector('#view:not([hidden])');
await page.waitForTimeout(500);
await page.screenshot({ path: join(outDir, 'original.png') });
for (const key of ['sim:classic-chrome', 'stock:portra_400', 'sim:acros', 'sim:kodachrome-64', 'sim:polaroid-600']) {
  await page.click(`[data-key="${key}"]`);
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(outDir, `${key.replace(':', '-')}.png`) });
}
await page.click('[data-key="stock:cinestill_800t"]');
await page.click('.tabs [data-tab="film"]');
await page.locator('.row', { hasText: 'Зерно' }).locator('input').fill('60');
await page.click('.tabs [data-tab="detail"]');
await page.locator('.row', { hasText: 'Виньетка' }).locator('input').fill('50');
await page.waitForTimeout(2500);            // let the look thumbnails finish
await page.screenshot({ path: join(outDir, 'cinestill-grain.png') });
const t0 = Date.now();
await page.click('#export');
await page.waitForSelector('#done[open]', { timeout: 180000 });
const dl = page.waitForEvent('download');
await page.click('#download');
const d = await dl;
const out = join(outDir, d.suggestedFilename());
await d.saveAs(out);
console.log('exported', out, `${Date.now() - t0} ms`);
console.log(errors.length ? `ERRORS:\n${errors.join('\n')}` : 'no page errors');
await browser.close();
server.close();
process.exit(errors.length ? 1 : 0);
