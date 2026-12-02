import { expect, test, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { bayerDng, cameraJpeg, exifTag, jpegSize } from './fixtures.ts';

const JPEG = { name: 'DSC01234.JPG', mimeType: 'image/jpeg', buffer: cameraJpeg(1200, 800) };
const DNG = { name: 'DSC05678.DNG', mimeType: 'image/x-adobe-dng', buffer: bayerDng(320, 240) };

/** Errors the page logs; every test ends by checking there were none. */
let errors: string[];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('./');
  await page.waitForFunction(() => '__film' in window);
});
test.afterEach(() => expect(errors).toEqual([]));

async function open(page: Page, file: typeof JPEG): Promise<void> {
  await page.setInputFiles('#file', file);
  await expect(page.locator('#view')).toBeVisible();
}

/** Hash of what the preview canvas shows. */
const canvasHash = (page: Page) => page.evaluate(async () => {
  const url = (document.getElementById('view') as HTMLCanvasElement).toDataURL('image/png');
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
});

async function exportFile(page: Page): Promise<{ name: string; bytes: Buffer }> {
  await page.click('#export');
  await expect(page.locator('#done[open]')).toBeVisible({ timeout: 90_000 });
  const dl = page.waitForEvent('download');
  await page.click('#download');
  const d = await dl;
  return { name: d.suggestedFilename(), bytes: await readFile((await d.path())!) };
}

test('starts with the empty state and the full look catalogue', async ({ page }) => {
  await expect(page.locator('#empty')).toBeVisible();
  await expect(page.locator('#export')).toBeDisabled();
  const looks = JSON.parse(await (await page.request.get('looks/looks.json')).text()) as unknown[];
  // Оригинал + every Film Sim + 9 SpektraFilm stocks (Neutral is not listed)
  await expect(page.locator('#looks .look')).toHaveCount(1 + looks.length + 9);
});

test('JPEG: looks change the picture, holding shows the original', async ({ page }) => {
  await open(page, JPEG);
  await expect(page.locator('#title')).toHaveText('DSC01234.JPG');
  await expect(page.locator('#panel')).toBeVisible();
  await page.waitForTimeout(300);
  const original = await canvasHash(page);

  await page.click('[data-key="sim:classic-chrome"]');
  await expect(page.locator('[data-key="sim:classic-chrome"]')).toHaveClass(/\bon\b/);
  await expect.poll(() => canvasHash(page)).not.toBe(original);
  const chrome = await canvasHash(page);

  // Press and hold: the original comes back, with the badge.
  const box = (await page.locator('#view').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(page.locator('#badge')).toBeVisible();
  await expect.poll(() => canvasHash(page)).toBe(original);
  await page.mouse.up();
  await expect(page.locator('#badge')).toBeHidden();
  await expect.poll(() => canvasHash(page)).toBe(chrome);

  // A slider changes the picture and marks the row; reset brings back the original.
  await page.click('.tabs [data-tab="light"]');
  const row = page.locator('.row', { hasText: 'Экспозиция' });
  await row.locator('input').fill('60');
  await expect(row).toHaveClass(/\bset\b/);
  await expect(row.locator('output')).toHaveText('60');
  await expect.poll(() => canvasHash(page)).not.toBe(chrome);
  await page.click('#reset');
  await expect.poll(() => canvasHash(page)).toBe(original);
});

test('JPEG: export keeps the size and the camera EXIF', async ({ page }) => {
  await open(page, JPEG);
  await page.click('[data-key="stock:portra_400"]');
  await page.locator('.row', { hasText: 'Зерно' }).locator('input').fill('40');
  const { name, bytes } = await exportFile(page);
  expect(name).toBe('DSC01234_kodak-portra-400.jpg');
  expect([bytes[0], bytes[1]]).toEqual([0xff, 0xd8]);
  expect(jpegSize(bytes)).toEqual([1200, 800]);
  expect(exifTag(bytes, 0x010f)).toBe('Sony');
  expect(exifTag(bytes, 0x0110)).toBe('ILCE-6400');
  expect(exifTag(bytes, 0x0112)).toBe(1);
  await expect(page.locator('#doneText')).toContainText('DSC01234_kodak-portra-400.jpg');
});

test('RAW: LibRaw opens a DNG, export is full size with EXIF from the RAW', async ({ page }) => {
  await open(page, DNG);
  await expect(page.locator('#title')).toHaveText('DSC05678.DNG · RAW');
  const raw = await canvasHash(page);
  await page.click('[data-key="sim:acros"]');
  await expect.poll(() => canvasHash(page)).not.toBe(raw);
  const { name, bytes } = await exportFile(page);
  expect(name).toBe('DSC05678_acros.jpg');
  expect(jpegSize(bytes)).toEqual([320, 240]);
  expect(exifTag(bytes, 0x010f)).toBe('Plenka');
  expect(exifTag(bytes, 0x0131)).toBe('Plenka PWA');
});

test('several photos: the strip switches between them and «Экспорт всех» exports each', async ({ page }) => {
  await page.setInputFiles('#file', [JPEG, { ...JPEG, name: 'second.jpg', buffer: cameraJpeg(600, 900) }]);
  await expect(page.locator('#strip button')).toHaveCount(2);
  await expect(page.locator('#title')).toHaveText('DSC01234.JPG');
  await page.locator('#strip button').nth(1).click();
  await expect(page.locator('#title')).toHaveText('second.jpg');
  await page.click('[data-key="sim:velvia"]');
  await page.click('#exportAll');
  await expect(page.locator('#done[open]')).toBeVisible({ timeout: 90_000 });
  await expect(page.locator('#doneTitle')).toHaveText('Готово: 2 фото');
});

test('a saved preset survives a reload', async ({ page }) => {
  await open(page, JPEG);
  await page.click('[data-key="stock:gold_200"]');
  page.once('dialog', (d) => d.accept('Тёплый тест'));
  await page.click('#save');
  await expect(page.locator('#toast')).toContainText('Тёплый тест');
  await page.reload();
  await page.waitForFunction(() => '__film' in window);
  await expect(page.locator('#looks .look', { hasText: 'Тёплый тест' })).toHaveCount(1);
});

test('works offline once the service worker has cached the app', async ({ page, context }) => {
  const cached = await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    const keys = await caches.keys();
    return (await (await caches.open(keys[0])).keys()).map((r) => new URL(r.url).pathname);
  });
  expect(cached).toContain('/vendor/libraw.wasm');
  expect(cached).toContain('/looks/looks.json');
  expect(cached.some((p) => /\/assets\/raw-worker-.*\.js$/.test(p))).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => '__film' in window);
  await open(page, DNG);                      // the RAW worker and LibRaw come from the cache
  await expect(page.locator('#title')).toHaveText('DSC05678.DNG · RAW');
  await context.setOffline(false);
});

test('a new version takes over and reloads an idle page', async ({ page }) => {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.reload();                      // now the page starts out controlled, like an installed app
  await page.waitForFunction(() => '__film' in window);
  const before = await page.evaluate(() => caches.keys());
  // "Deploy" a new version: same files, different cache version.
  const path = new URL('../../dist/sw.js', import.meta.url);
  const original = await readFile(path, 'utf8');
  await writeFile(path, original.replace(/plenka-\$\{"([0-9a-f]+)"\}/, 'plenka-${"$1-next"}'));
  try {
    const reloaded = page.waitForEvent('framenavigated');
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())!.update());
    await reloaded;
    await page.waitForFunction(() => '__film' in window);
    await expect.poll(() => page.evaluate(() => caches.keys())).toEqual([`${before[0]}-next`]);
  } finally {
    await writeFile(path, original);
  }
});
