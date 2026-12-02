import { expect, test } from '@playwright/test';

// The app runs only as an installed PWA (src/boot.ts, src/gate.ts). The other
// specs get through because Playwright sets navigator.webdriver.

let errors: string[];
test.beforeEach(({ page }) => {
  errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
});
test.afterEach(() => expect(errors).toEqual([]));

const asUser = () => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });

test('a browser tab gets the install screen, not the app', async ({ page }) => {
  await page.addInitScript(asUser);
  await page.goto('./');
  await expect(page.locator('#gate')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Установите «Плёнку»' })).toBeVisible();
  await expect(page.locator('#empty')).toBeHidden();
  await expect(page.locator('header.bar')).toBeHidden();
  expect(await page.evaluate(() => '__film' in window)).toBe(false);
});

test('installed (display-mode: standalone) runs the app', async ({ page }) => {
  await page.addInitScript(asUser);
  await page.addInitScript(() => {
    const mm = window.matchMedia.bind(window);
    window.matchMedia = (q: string) => (q.includes('display-mode: standalone')
      ? { ...mm(q), matches: true, media: q, addEventListener() {}, removeEventListener() {} } as unknown as MediaQueryList
      : mm(q));
  });
  await page.goto('./');
  await page.waitForFunction(() => '__film' in window);
  await expect(page.locator('#empty')).toBeVisible();
  await expect(page.locator('#gate')).toHaveCount(0);
});

test('Chromium: the install button opens the browser prompt', async ({ page }) => {
  await page.goto('./?gate');
  await expect(page.locator('#gate')).toBeVisible();
  await expect(page.locator('#gateInstall')).toBeHidden();
  await page.evaluate(() => {
    const e = new Event('beforeinstallprompt', { cancelable: true }) as Event & Record<string, unknown>;
    e.prompt = () => { (window as unknown as { prompted: boolean }).prompted = true; return Promise.resolve(); };
    e.userChoice = Promise.resolve({ outcome: 'accepted' });
    dispatchEvent(e);
  });
  await page.click('#gateInstall');
  expect(await page.evaluate(() => (window as unknown as { prompted?: boolean }).prompted)).toBe(true);
  await page.evaluate(() => dispatchEvent(new Event('appinstalled')));
  await expect(page.locator('#gateDone')).toBeVisible();
  await expect(page.locator('.gate-steps')).toBeHidden();
});

test.describe('iPhone Safari', () => {
  test.use({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
    viewport: { width: 390, height: 844 },
  });
  test('shows the Add to Home Screen steps', async ({ page }) => {
    await page.goto('./?gate');
    await expect(page.locator('.gate-steps')).toContainText('Поделиться');
    await expect(page.locator('.gate-steps')).toContainText('На экран „Домой“');
    await expect(page.locator('.gate-arrow')).toBeVisible();
    const box = await page.locator('.gate-card').boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(16);
    expect(box!.x + box!.width).toBeLessThanOrEqual(390 - 16);
  });
});
