import { readFileSync } from "node:fs";
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { makeRepo } from './repo.ts';

test('phone setup accepts only the private Forge origin', async ({ app, screen, browser }) => {
  await browser.setViewport({ width: 390, height: 844 });
  const body = readFileSync(new URL('../../web/dist/mobile.html', import.meta.url), 'utf8');
  await browser.route('**/mobile.html', route => route.fulfill({ contentType: 'text/html', body }));
  await browser.addInitScript("Object.defineProperty(navigator, 'mediaDevices', {value: {getUserMedia: async () => {throw Error('Denied')}}})");
  await app.open('/mobile.html');
  await screen.getByRole('button', { name: 'Scan QR code' }).click();
  await expect(screen.getByText(/Camera unavailable/)).toBeVisible();
  const address = screen.getByLabel('Private link');
  const connect = screen.getByRole('button', { name: 'Connect', exact: true });
  for (const invalid of ['http://localhost:4545', 'https://a.b.ts.net:8443@evil.org', 'https://a.b.ts.net:8443/token', 'https://a.b.ts.net',
    'https://a.b.ts.net:8443/#pair=bad', 'https://a.b.ts.net:8443/?x=1#pair=' + 'a'.repeat(64),
    'https://a.b.ts.net:8443/#pair=' + 'a'.repeat(64) + '&other']) {
    await address.fill(invalid);
    await connect.click();
    await expect(screen.getByText(/Use the full HTTPS link/)).toBeVisible();
  }
  await browser.route('https://a.b.ts.net:8443/**', route => route.fulfill({ contentType: 'text/html', body: '<main>Private host</main>' }));
  await address.fill('https://a.b.ts.net:8443/');
  await connect.click();
  await expect(screen.getByText('Private host')).toBeVisible();
});

function scrollPosition() {
  return new Promise<number>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(window.scrollY))));
}

describe('Navigation scrolling', () => {
  test('the phone menu scrolls independently through its last link', async ({ app, screen, browser }) => {
    await browser.setViewport({ width: 390, height: 640 });
    await app.open('/#/settings');
    await screen.getByRole('button', { name: 'Menu', exact: true }).click();
    await screen.getByRole('navigation', { name: 'Departments' }).getByRole('link', { name: /Support and intake$/ }).waitFor();
    const last = screen.getByRole('link', { name: 'Design system' });
    await browser.mouse.move(110, 503);
    await browser.mouse.wheel(0, 3000);
    await expect.poll(() => browser.evaluate(() => document.getElementById('pyre-sidebar')!.scrollTop)).toBeGreaterThan(0);
    await expect(last).toBeInViewport({ ratio: 1 });
    await browser.mouse.move(150, 535);
    await browser.mouse.wheel(0, 460);
    const offset = await browser.evaluate(scrollPosition);
    const nested = await browser.evaluate(() => [...document.querySelectorAll('#pyre-sidebar nav')].filter(n => n.scrollHeight > n.clientHeight + 1).length);
    await app.screenshot('phone-menu-end');
    const close = screen.getByRole('button', { name: 'Close', exact: true });
    const headerTop = await browser.evaluate(() => document.querySelector('header')!.getBoundingClientRect().top);
    await close.click();
    await browser.mouse.wheel(0, 460);
    await expect.poll(() => browser.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    expect(offset).toBe(0);
    expect(headerTop).toBe(0);
    expect(nested).toBe(0);
  });

  test('scrolling the backdrop keeps the page under a dialog still', async ({ app, screen, browser }) => {
    await browser.setViewport({ width: 1440, height: 900 });
    await app.open('/#/settings');
    await screen.getByRole('button', { name: 'New project', exact: true }).click();
    await browser.mouse.move(41, 320);
    await browser.mouse.wheel(0, 450);
    const offset = await browser.evaluate(scrollPosition);
    await app.screenshot('desktop-project-dialog');
    await browser.keyboard.press('Escape');
    await browser.mouse.move(510, 330);
    await browser.mouse.wheel(0, 450);
    await expect.poll(() => browser.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    expect(offset).toBe(0);
  });

  test('a direct repository link reveals its active tab on narrow screens', async ({ app, browser, request, screen }) => {
    const added = await request.post(app.baseUrl + '/api/repos', { json: { path: makeRepo('forge-tabs-' + Date.now()) }, headers: { 'x-forge': '1' } });
    const { id } = await added.json() as { id: number };
    await browser.setViewport({ width: 320, height: 640 });
    await app.open('/#/r/' + id + '/settings');
    const tabs = screen.getByRole('navigation', { name: 'Repository' });
    await tabs.waitFor();
    const clipped = () => browser.evaluate(() => {
      const strip = document.querySelector('nav[aria-label="Repository"]')!;
      const box = strip.getBoundingClientRect();
      const active = strip.querySelector('[aria-current="page"]')!.getBoundingClientRect();
      return Math.max(box.left - active.left, active.right - box.right);
    });
    await expect.poll(clipped).toBeLessThan(1);
    await app.screenshot('phone-repository-settings');
    await browser.setViewport({ width: 1280, height: 850 });
    await expect.poll(clipped).toBeLessThan(1);
    await browser.setViewport({ width: 768, height: 820 });
    await expect.poll(clipped).toBeLessThan(1);
  });

  test('the phone menu closes on navigation through the Forge header', async ({ app, screen, browser }) => {
    await browser.setViewport({ width: 390, height: 640 });
    await app.open('/#/settings');
    await screen.getByRole('button', { name: 'Menu', exact: true }).click();
    await screen.getByRole('banner').getByRole('link', { name: 'Forge', exact: true }).click();
    await expect(screen.getByRole('heading', { name: 'Headquarters' })).toBeVisible();
    await expect(screen.getByRole('button', { name: 'Menu', exact: true })).toBeVisible();
    await app.screenshot('phone-brand-navigation');
    await screen.getByRole('button', { name: 'Menu', exact: true }).click();
    await screen.getByRole('banner').getByRole('link', { name: 'Forge', exact: true }).click();
    await expect(screen.getByRole('heading', { name: 'Headquarters' })).toBeVisible();
  });
});
