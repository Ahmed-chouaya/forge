import { test } from '@e2e-dev/web';
import { expect } from 'e2e';

test('the app opens', async ({ app, screen, browser }) => {
  await app.open('/');
  await expect(screen.getByRole('main')).toBeVisible();
  expect(await browser.evaluate(async () => (await document.fonts.load('16px Silkscreen', 'Ł')).length)).toBeGreaterThan(0);
});

test('the desktop tray updates without scrolling the department list back', async ({ app, screen, browser }) => {
  await browser.setViewport({ width: 1024, height: 640 });
  await browser.addInitScript(() => { Object.defineProperty(window, '__FORGE_DESKTOP__', { value: true }); });
  let failed = false;
  await browser.route('**/api/repos', route => route.fulfill({ json: [] }));
  await browser.route('**/api/schedules', route => route.fulfill({
    json: failed ? [{ action: 'briefing', enabled: true, lastNote: 'failed: unavailable' }] : [],
  }));
  await app.open('/');
  const toggle = screen.getByRole('button', { name: 'Toggle sidebar' });
  await toggle.click();
  await screen.getByRole('main').getByRole('link', { name: /^Support and intake/ }).click();
  await expect(screen.getByRole('heading', { name: 'Support and intake' })).toBeVisible();
  await toggle.click();
  const scroll = () => browser.evaluate(() => document.querySelector('nav[aria-label="Departments"]')?.scrollTop ?? -1);
  await expect.poll(scroll).toBeGreaterThan(0);
  await expect.poll(() => browser.title()).toBe('Forge|0|count');
  await browser.evaluate(() => { document.querySelector('nav[aria-label="Departments"]')!.scrollTo(0, 0); return null; });
  failed = true;
  await expect.poll(() => browser.title(), { timeout: 22000 }).toBe('Forge|1|count');
  expect(await scroll()).toBe(0);
});
