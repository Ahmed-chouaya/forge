import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { makeRepo } from './repo.ts';

const SPARKS = { version: 2, checks: [], verifiers: [], method: { gate: true, ratchet: true, requireVerification: true, requireEvidence: true, protectConfig: true, sparks: true } };

test('Sparks: a reviewer model per team and a method switch per repository', async ({ app, screen, request }) => {
  const added = await request.post(`${app.baseUrl}/api/repos`, { json: { path: makeRepo(`forge-e2e-sparks-${Date.now()}`, { 'forge.json': JSON.stringify(SPARKS) }) }, headers: { 'x-forge': '1' } });
  expect(added).toBeOK();
  const { id } = (await added.json()) as { id: number };

  await app.open(`/#/r/${id}/team`);
  await expect(screen.getByText('Sparks and Judge')).toBeVisible();

  await app.open(`/#/r/${id}/settings`);
  await expect(screen.getByText("Fresh reviewers check each team task's diff before it merges; a Judge confirms what they find.")).toBeVisible();
  await screen.getByRole('switch', { name: 'Spark review' }).click();
  await expect(screen.getByRole('heading', { name: 'Loosen the method?' })).toBeVisible();
  await expect(screen.getByText('Turn off the spark review for', { exact: false })).toBeVisible();
});
