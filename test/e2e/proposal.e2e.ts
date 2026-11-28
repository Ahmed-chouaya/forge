import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { makeRepo } from './repo.ts';

// An owner-only change becomes a proposal card: Apply writes it, a proposal the owner overtook in Settings shows as
// stale at once (no Apply), and Decline closes one.
test('the orchestrator proposes, the owner applies, declines, or finds it stale', async ({ app, screen, request }) => {
  const headers = { 'x-forge': '1' };
  const repo = makeRepo('forge-e2e-proposal');
  const added = await request.post(`${app.baseUrl}/api/repos`, { json: { path: repo }, headers });
  expect(added).toBeOK();
  const { id } = (await added.json()) as { id: number };
  const config = () => JSON.parse(readFileSync(join(repo, 'forge.json'), 'utf8')) as { checks: { name: string }[] };
  const ask = async () => {
    const made = await request.post(`${app.baseUrl}/api/chats`, { json: { text: 'Add a lint check to forge-e2e-proposal.', model: 'fake:orch-propose' }, headers });
    expect(made).toBeOK();
    const chat = ((await made.json()) as { id: string }).id;
    await app.open(`/#/c/${encodeURIComponent(chat)}`);
    await expect(screen.getByRole('region', { name: /Change the checks of forge-e2e-proposal/ }).last()).toBeVisible({ timeout: 60_000 });
  };

  await ask();
  await screen.getByRole('button', { name: /^Apply:/ }).click();
  await expect(screen.getByText('Applied')).toBeVisible({ timeout: 15_000 });
  expect(config().checks.map((c) => c.name)).toEqual(['lint']);

  await ask();
  const changed = { ...config(), checks: [{ name: 'tests', command: 'true', format: 'exit' }] };
  expect(await request.put(`${app.baseUrl}/api/repos/${id}/config`, { json: changed, headers })).toBeOK();
  // Stale as soon as the settings change, before anyone presses Apply, with the value now next to the proposed one.
  await expect(screen.getByText('Stale')).toBeVisible({ timeout: 15_000 });
  await expect(screen.getByRole('button', { name: /^Apply/ })).toHaveCount(0);
  await screen.getByText('Show the exact change').click();
  await expect(screen.getByText(/"name": "tests"/)).toBeVisible();
  expect(config().checks.map((c) => c.name)).toEqual(['tests']);

  await ask();
  await screen.getByRole('button', { name: /^Decline:/ }).click();
  await expect(screen.getByText('Declined')).toBeVisible({ timeout: 15_000 });
  expect(config().checks.map((c) => c.name)).toEqual(['tests']);
});
