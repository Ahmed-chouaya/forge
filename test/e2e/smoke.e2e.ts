import { test } from '@e2e-dev/web';
import { expect } from 'e2e';

test('the app opens', async ({ app, screen }) => {
  await app.open('/');
  await expect(screen.getByRole('main')).toBeVisible();
});
