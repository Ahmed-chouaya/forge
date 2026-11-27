import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';

// A small git repository with a forge setup, added to the throwaway forge.
function makeRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'forge-e2e-sparks-'));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir });
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 't@t');
  git('config', 'user.name', 't');
  writeFileSync(join(dir, 'forge.json'), JSON.stringify({ version: 2, checks: [], verifiers: [], method: { gate: true, ratchet: true, requireVerification: true, requireEvidence: true, protectConfig: true, sparks: true } }));
  writeFileSync(join(dir, 'features.json'), JSON.stringify({ features: [] }));
  git('add', '-A');
  git('commit', '-qm', 'init');
  return dir;
}

test('Sparks: a reviewer model per team and a method switch per repository', async ({ app, screen, request }) => {
  const added = await request.post(`${app.baseUrl}/api/repos`, { json: { path: makeRepo() }, headers: { 'x-forge': '1' } });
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
