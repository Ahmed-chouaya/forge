import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';

describe('new project on a phone', () => {
  beforeEach(async ({ app, browser, screen }) => {
    await browser.setViewport({ width: 390, height: 844 });
    await app.open('/');
    await screen.getByRole('button', { name: 'Menu' }).click();
    await screen.getByRole('button', { name: 'New project' }).click();
    await screen.getByLabel('Name', { exact: true }).fill('  My  AI Organizer  ');
  });

  test('previews the repository name without rewriting the input', async ({ screen }) => {
    await screen.getByLabel('Brief', { exact: true }).fill('Organize tasks and reminders in one place.');

    await expect(screen.getByRole('button', { name: 'Create project' })).toBeEnabled();
    await expect(screen.getByLabel('Name', { exact: true })).toHaveValue('  My  AI Organizer  ');
    await expect(screen.getByText('Repository name: My-AI-Organizer')).toBeVisible();
  });

  test('explains what is missing beside Create project', async ({ screen }) => {
    const create = screen.getByRole('button', { name: 'Create project' });
    await screen.getByLabel('Brief', { exact: true }).fill('Too short');
    await expect(create).toBeDisabled();
    await expect(screen.getByRole('status')).toContainText('at least 20 characters');

    await screen.getByLabel('Brief', { exact: true }).fill('Organize tasks and reminders in one place.');
    const name = screen.getByLabel('Name', { exact: true });
    for (const invalid of ['   ', '-Invalid', 'a/b', 'a'.repeat(61)]) {
      await name.fill(invalid);
      await expect(create).toBeDisabled();
      await expect(screen.getByRole('status')).toBeVisible();
    }
    await name.fill('a'.repeat(60));
    await expect(create).toBeEnabled();
  });

  test('creates a Git repository with hyphens in place of spaces', async ({ app, screen, request }) => {
    const parent = mkdtempSync(join(tmpdir(), 'forge-name-'));
    const root = join(parent, 'My-AI-Organizer');
    try {
      await screen.getByLabel('In folder').fill(parent);
      await screen.getByLabel('Brief', { exact: true }).fill('Organize tasks and reminders in one place.');
      await screen.getByRole('switch', { name: /Start the team/ }).click();
      await screen.getByRole('button', { name: 'Create project' }).click();

      await expect(screen.getByRole('dialog')).toBeHidden({ timeout: 30_000 });
      expect(existsSync(join(root, '.git'))).toBe(true);
    } finally {
      const repos = await (await request.get(app.baseUrl + '/api/repos')).json() as { id: number; root: string }[];
      const created = repos.find(repo => repo.root === root);
      if (created) await request.delete(app.baseUrl + '/api/repos/' + created.id, { headers: { 'x-forge': '1' } });
      rmSync(parent, { recursive: true, force: true });
    }
  });
});
