import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const dist = new URL('../web/dist/', import.meta.url);
const files = new Set(readdirSync(dist, { recursive: true }).map(name => name.replaceAll('\\', '/')));
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== 'http://forge.test') return route.abort();
    if (url.pathname === '/api/company') return route.fulfill({ json: { departments: [] } });
    if (url.pathname === '/api/stop-all') return route.fulfill({ json: { stopped: false } });
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: [] });
    const name = url.pathname.slice(1) || 'index.html';
    if (!files.has(name)) return route.abort();
    return route.fulfill({ path: fileURLToPath(new URL(name, dist)) });
  });
  await page.goto('http://forge.test/');
  await page.getByRole('heading', { name: 'Headquarters' }).waitFor();
  await page.getByRole('link', { name: 'Design system' }).click();
  await page.getByText('The design system for Forge.').waitFor();
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
