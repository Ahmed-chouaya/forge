import { readFileSync } from "node:fs";
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';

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
