import { expect, test, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { bayerDng, cameraJpeg, exifTag, jpegSize } from './fixtures.ts';

const JPEG = { name: 'DSC01234.JPG', mimeType: 'image/jpeg', buffer: cameraJpeg(1200, 800) };
const DNG = { name: 'DSC05678.DNG', mimeType: 'image/x-adobe-dng', buffer: bayerDng(320, 240) };
// iPhone-like HEIC: Display P3, EXIF, stored 96x64 + irot, shown 64x96 (tools/heic_fixture.py).
const HEIC = { name: 'IMG_0001.HEIC', mimeType: 'image/heic', buffer: await readFile(new URL('../fixtures/iphone.heic', import.meta.url)) };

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
  // The card is the only way in: no toolbar (and no second «open» button) yet.
  await expect(page.locator('#export')).toBeHidden();
  await expect(page.locator('#title')).toBeHidden();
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

  // A slider changes the picture and marks the row; «Оригинал» brings back the original.
  await page.click('.tabs [data-tab="light"]');
  const row = page.locator('.row', { hasText: 'Экспозиция' });
  await row.locator('input').fill('60');
  await expect(row).toHaveClass(/\bset\b/);
  await expect(row.locator('output')).toHaveText('60');
  await expect.poll(() => canvasHash(page)).not.toBe(chrome);
  await page.click('[data-key="none"]');
  await expect.poll(() => canvasHash(page)).toBe(original);
});

test('compare: the split shows the original on the left, «Сила» fades the film', async ({ page }) => {
  await open(page, JPEG);
  await page.waitForTimeout(300);
  const original = await canvasHash(page);
  // No film: no «Сила».
  await expect(page.locator('#amount')).toBeHidden();
  await page.click('[data-key="sim:velvia"]');
  await expect(page.locator('#amount')).toBeVisible();
  await expect(page.locator('#amount output')).toHaveText('100%');
  await expect.poll(() => canvasHash(page)).not.toBe(original);
  const velvia = await canvasHash(page);

  // Split view: half original, half film; dragging to the right edge shows the whole original.
  await page.click('#compare');
  await expect(page.locator('#compare')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#split')).toBeVisible();
  await expect.poll(() => canvasHash(page)).not.toBe(velvia);
  const box = (await page.locator('#view').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width + 20, box.y + box.height / 2, { steps: 5 });   // past the edge: clamps to 1
  await page.mouse.up();
  await expect(page.locator('#badge')).toBeHidden();             // no «hold» while splitting
  await expect.poll(() => canvasHash(page)).toBe(original);
  await page.click('#compare');
  await expect(page.locator('#split')).toBeHidden();
  await expect.poll(() => canvasHash(page)).toBe(velvia);

  // «Сила» 0 switches the film off.
  await page.locator('#amount input').fill('0');
  await expect(page.locator('#amount output')).toHaveText('0%');
  await expect.poll(() => canvasHash(page)).toBe(original);
});

test('grain and vignette stay put when the look changes', async ({ page }) => {
  await open(page, JPEG);
  await page.click('[data-key="sim:classic-chrome"]');
  await page.click('.tabs [data-tab="detail"]');
  const grain = page.locator('.row', { hasText: /^Зерно/ }).locator('input');
  const size = page.locator('.row', { hasText: 'Размер зерна' }).locator('input');
  const vignette = page.locator('.row', { hasText: 'Виньетка' }).locator('input');
  await expect(size).toHaveValue('50');
  await grain.fill('35');
  await size.fill('80');
  await vignette.fill('25');
  const before = await canvasHash(page);
  await page.click('[data-key="stock:gold_200"]');
  await expect(grain).toHaveValue('35');
  await expect(size).toHaveValue('80');
  await expect(vignette).toHaveValue('25');
  await expect.poll(() => canvasHash(page)).not.toBe(before);
  // Even «Оригинал» keeps them: they are effects of the photo, not of the look.
  await page.click('[data-key="none"]');
  await expect(grain).toHaveValue('35');
  await size.fill('20');
  await expect.poll(() => canvasHash(page)).not.toBe(before);
});

test('JPEG: export keeps the size and the camera EXIF', async ({ page }) => {
  await open(page, JPEG);
  await page.click('[data-key="stock:portra_400"]');
  await page.click('.tabs [data-tab="detail"]');
  await page.locator('.row', { hasText: /^Зерно/ }).locator('input').fill('40');
  const { name, bytes } = await exportFile(page);
  expect(name).toBe('DSC01234_kodak-portra-400.jpg');
  expect([bytes[0], bytes[1]]).toEqual([0xff, 0xd8]);
  expect(jpegSize(bytes)).toEqual([1200, 800]);
  expect(exifTag(bytes, 0x010f)).toBe('Sony');
  expect(exifTag(bytes, 0x0110)).toBe('ILCE-6400');
  expect(exifTag(bytes, 0x0112)).toBe(1);
  await expect(page.locator('#doneText')).toContainText('DSC01234_kodak-portra-400.jpg');
});

test('«Кадр»: aspect, quarter turn and straightening reach the export', async ({ page }) => {
  await open(page, JPEG);
  await page.click('.tabs [data-tab="crop"]');
  await expect(page.locator('#grid')).toBeVisible();
  // Landscape photo: 4:5 is offered as 5:4; tapping it again turns the frame.
  const chip = page.locator('[data-aspect="4:5"]');
  await expect(chip).toHaveText('5:4');
  await page.click('[data-aspect="1:1"]');
  await expect.poll(() => page.evaluate(() => { const v = document.getElementById('view') as HTMLCanvasElement; return v.width === v.height; })).toBe(true);
  let out = await exportFile(page);
  expect(jpegSize(out.bytes)).toEqual([800, 800]);

  await chip.click();
  await expect(chip).toHaveText('5:4');
  await chip.click();
  await expect(chip).toHaveText('4:5');
  out = await exportFile(page);
  expect(jpegSize(out.bytes)).toEqual([640, 800]);

  // A quarter turn of the whole photo: «Исходный» becomes portrait.
  await page.click('[data-aspect="orig"]');
  await page.click('#turn');
  out = await exportFile(page);
  expect(jpegSize(out.bytes)).toEqual([800, 1200]);
  // The top-left of the turned photo is the bottom-left of the original: dark (the scene darkens downwards).
  const tl = await jpegPatch(page, out.bytes, 0.05, 0.05);
  expect(Math.max(...tl)).toBeLessThan(90);

  // Straightening crops in, keeps the aspect; «Сбросить» brings the full frame back.
  await page.locator('.row', { hasText: 'Горизонт' }).locator('input').fill('100');
  await expect(page.locator('.row', { hasText: 'Горизонт' }).locator('output')).toHaveText('10°');
  out = await exportFile(page);
  const [w, h] = jpegSize(out.bytes);
  expect(w).toBeLessThan(800);
  expect(w / h).toBeCloseTo(800 / 1200, 2);
  await page.click('#cropReset');
  out = await exportFile(page);
  expect(jpegSize(out.bytes)).toEqual([1200, 800]);
  await page.click('.tabs [data-tab="film"]');
  await expect(page.locator('#grid')).toBeHidden();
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

test('RAW: other camera formats go to LibRaw too, by extension', async ({ page }) => {
  // The pickers offer them…
  for (const ext of ['.cr2', '.rw2', '.orf', '.pef', '.x3f', '.3fr', '.iiq', '.raw'])
    expect((await page.locator('#file').getAttribute('accept'))!.split(',')).toContain(ext);
  // …and a TIFF-based RAW under another camera's extension opens as RAW (LibRaw looks at the content).
  await open(page, { ...DNG, name: 'IMGP0042.PEF', mimeType: 'image/x-pentax-pef' });
  await expect(page.locator('#title')).toHaveText('IMGP0042.PEF · RAW');
});

/** Mean RGB of a 12x12 patch at (fx, fy) of a JPEG, decoded by the browser. */
const jpegPatch = (page: Page, bytes: Buffer, fx: number, fy: number) => page.evaluate(async ({ b64, fx, fy }) => {
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const bmp = await createImageBitmap(new Blob([bin], { type: 'image/jpeg' }));
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  const g = c.getContext('2d')!;
  g.drawImage(bmp, 0, 0);
  const d = g.getImageData(Math.round(bmp.width * fx) - 6, Math.round(bmp.height * fy) - 6, 12, 12).data;
  const sum = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += d[i + k];
  return sum.map((v) => Math.round(v / 144));
}, { b64: bytes.toString('base64'), fx, fy });

test('HEIC: opens without a native decoder (libheif), upright, in sRGB, with the EXIF', async ({ page }) => {
  // Chromium has no HEIC decoder, so this goes through the libheif worker.
  expect(await page.evaluate(async (b64) => {
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    return createImageBitmap(new Blob([bin], { type: 'image/heic' })).then(() => true, () => false);
  }, HEIC.buffer.toString('base64'))).toBe(false);

  await open(page, HEIC);
  await expect(page.locator('#title')).toHaveText('IMG_0001.HEIC');
  const { name, bytes } = await exportFile(page);
  expect(name).toBe('IMG_0001_edit.jpg');
  expect(jpegSize(bytes)).toEqual([64, 96]);              // irot applied: portrait
  expect(exifTag(bytes, 0x010f)).toBe('Apple');
  expect(exifTag(bytes, 0x0110)).toBe('iPhone 15 Pro');
  // Stored quadrants (P3) red/green/blue/grey, rotated 90° CW; P3 -> sRGB makes them more saturated.
  const near = (got: number[], want: number[]) => got.forEach((v, k) => expect(Math.abs(v - want[k])).toBeLessThanOrEqual(10));
  near(await jpegPatch(page, bytes, 0.25, 0.25), [51, 51, 212]);   // blue
  near(await jpegPatch(page, bytes, 0.75, 0.25), [222, 24, 41]);   // red
  near(await jpegPatch(page, bytes, 0.25, 0.75), [128, 128, 128]); // grey
  near(await jpegPatch(page, bytes, 0.75, 0.75), [0, 208, 0]);     // green
  await page.click('[data-key="sim:classic-chrome"]');
  const graded = await exportFile(page);
  expect(graded.name).toBe('IMG_0001_classic-chrome.jpg');
});

test('several photos: the strip switches between them and export offers «все фото»', async ({ page }) => {
  await page.setInputFiles('#file', [JPEG, { ...JPEG, name: 'second.jpg', buffer: cameraJpeg(600, 900) }]);
  await expect(page.locator('#strip button')).toHaveCount(2);
  await expect(page.locator('#title')).toHaveText('DSC01234.JPG');
  await page.locator('#strip button').nth(1).click();
  await expect(page.locator('#title')).toHaveText('second.jpg');
  await page.click('[data-key="sim:velvia"]');
  await page.click('#export');
  await expect(page.locator('#exportPick[open]')).toBeVisible();
  await expect(page.locator('#exportAll')).toHaveText('Все 2 фото');
  await page.click('#exportAll');
  await expect(page.locator('#done[open]')).toBeVisible({ timeout: 90_000 });
  await expect(page.locator('#doneTitle')).toHaveText('Готово: 2 фото');
  // One ZIP with both, each in its own size, the look applied to the whole series.
  await expect(page.locator('#download')).toHaveText('Скачать ZIP');
  const dl = page.waitForEvent('download');
  await page.click('#download');
  const d = await dl;
  expect(d.suggestedFilename()).toMatch(/^plenka-\d{8}-\d{4}\.zip$/);
  const zipBytes = await readFile((await d.path())!);
  const names = [...zipBytes.toString('latin1').matchAll(/PK\x01\x02[\s\S]{42}([^\x00]*?\.jpg)/g)].map((m) => m[1]);
  expect(names).toEqual(['DSC01234_velvia.jpg', 'second_velvia.jpg']);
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

/** A size-S .cube that swaps red and blue. */
function swapCube(size = 9): string {
  const lines = ['TITLE "Swap RB"', `LUT_3D_SIZE ${size}`];
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++)
    lines.push([b, g, r].map((v) => (v / (size - 1)).toFixed(5)).join(' '));
  return lines.join('\n');
}

async function sheetDownload(page: Page, button: string): Promise<{ name: string; text: string }> {
  const dl = page.waitForEvent('download');
  await page.click(button);
  const d = await dl;
  return { name: d.suggestedFilename(), text: await readFile((await d.path())!, 'utf8') };
}

test('.cube import, preset file and .cube export, delete', async ({ page }) => {
  await open(page, JPEG);
  await page.waitForTimeout(300);
  const original = await canvasHash(page);
  await page.setInputFiles('#importFile', { name: 'swap.cube', mimeType: 'application/octet-stream', buffer: Buffer.from(swapCube()) });
  await expect(page.locator('#toast')).toContainText('Swap RB');
  const tile = page.locator('#looks .look', { hasText: 'Swap RB' });
  await expect(tile).toHaveClass(/\bon\b/);                         // applied right away
  await expect(page.locator('#amount')).toBeVisible();               // «Сила» works for it too
  await expect.poll(() => canvasHash(page)).not.toBe(original);
  // The bright disc's surroundings: the top left of the scene is red-ish; after the swap it is blue-ish.
  const { bytes } = await exportFile(page);
  const [r, , b] = await jpegPatch(page, bytes, 0.02, 0.05);
  expect(b).toBeGreaterThan(r);
  expect(bytes.length).toBeGreaterThan(1000);

  // It survives a reload (the table is in IndexedDB).
  await page.reload();
  await page.waitForFunction(() => '__film' in window);
  await open(page, JPEG);
  await page.locator('#looks .look', { hasText: 'Swap RB' }).click();
  // Tapping the chosen own preset again opens its sheet.
  await page.locator('#looks .look', { hasText: 'Swap RB' }).click();
  await expect(page.locator('#presetSheet[open]')).toBeVisible();
  const preset = await sheetDownload(page, '#presetShare');
  expect(preset.name).toBe('Swap-RB.plenka.json');
  expect(JSON.parse(preset.text)).toMatchObject({ format: 'plenka-preset', name: 'Swap RB', settings: { base: { kind: 'lut' } }, lut: { size: 33 } });

  await page.locator('#looks .look', { hasText: 'Swap RB' }).click({ button: 'right' });
  const cube = await sheetDownload(page, '#presetCube');
  expect(cube.name).toBe('Swap-RB.cube');
  expect(cube.text).toContain('LUT_3D_SIZE 33');
  expect(cube.text.trim().split('\n').filter((l) => /^[\d.]+ /.test(l))).toHaveLength(33 ** 3);

  // Delete it, then bring it back from the shared preset file.
  await page.locator('#looks .look', { hasText: 'Swap RB' }).click({ button: 'right' });
  await page.click('#presetDelete');
  await expect(page.locator('#looks .look', { hasText: 'Swap RB' })).toHaveCount(0);
  await page.setInputFiles('#importFile', { name: preset.name, mimeType: 'application/json', buffer: Buffer.from(preset.text) });
  await expect(page.locator('#looks .look', { hasText: 'Swap RB' })).toHaveClass(/\bon\b/);

  // A broken file is refused with a message, nothing is added.
  await page.setInputFiles('#importFile', { name: 'bad.cube', mimeType: 'text/plain', buffer: Buffer.from('LUT_3D_SIZE 4\n0 0 0') });
  await expect(page.locator('#toast')).toContainText('bad.cube');
  await expect(page.locator('#looks .look', { hasText: 'bad' })).toHaveCount(0);
});

test('works offline once the service worker has cached the app', async ({ page, context }) => {
  const cached = await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    const keys = await caches.keys();
    return (await (await caches.open(keys[0])).keys()).map((r) => new URL(r.url).pathname);
  });
  expect(cached).toContain('/vendor/libraw.wasm');
  expect(cached).toContain('/vendor/libheif.wasm');
  expect(cached).toContain('/looks/looks.json');
  expect(cached.some((p) => /\/assets\/raw-worker-.*\.js$/.test(p))).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => '__film' in window);
  await open(page, DNG);                      // the RAW worker and LibRaw come from the cache
  await expect(page.locator('#title')).toHaveText('DSC05678.DNG · RAW');
  await context.setOffline(false);
});

test('«Поделиться → Плёнка»: files POSTed to the share target open in the app', async ({ page }) => {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller && '__film' in window);
  // What Android does: a multipart POST navigation to the manifest's share_target action.
  await page.evaluate(() => {
    const f = document.createElement('form');
    f.method = 'POST'; f.enctype = 'multipart/form-data'; f.action = 'share-target';
    f.innerHTML = '<input type="file" name="files" multiple>';
    f.id = 'shareForm';
    document.body.append(f);
  });
  await page.setInputFiles('#shareForm input', [JPEG, { ...JPEG, name: 'shared-2.jpg', buffer: cameraJpeg(400, 600) }]);
  const nav = page.waitForURL(/\/$/);
  await page.evaluate(() => (document.getElementById('shareForm') as HTMLFormElement).submit());
  await nav;
  await page.waitForFunction(() => '__film' in window);
  await expect(page.locator('#strip button')).toHaveCount(2);
  await expect(page.locator('#title')).toHaveText('DSC01234.JPG');
  expect(new URL(page.url()).search).toBe('');                         // ?shared is cleaned up
  expect(await page.evaluate(() => caches.has('share-target'))).toBe(false);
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
