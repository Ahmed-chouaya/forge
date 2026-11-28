import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { makeRepo } from './repo.ts';

type Board = { team?: { tasks: unknown[]; events: { text: string }[] } };

// The owner stops everything from the sidebar: a team that is started waits and plans nothing. Start again, and the
// lead plans.
test('stop everything holds every team until the owner starts again', async ({ app, screen, request }) => {
  const headers = { 'x-forge': '1' };
  await app.open('/');
  await screen.getByRole('button', { name: 'Stop everything' }).click();
  await screen.getByRole('checkbox', { name: 'Also stop the agents running now' }).check();
  await screen.getByRole('dialog').getByRole('button', { name: 'Stop everything' }).click();
  await expect(screen.getByRole('status').filter({ hasText: 'Stopped' })).toBeVisible({ timeout: 10_000 });

  const repo = makeRepo(`forge-e2e-stop-${Date.now()}`);
  const added = await request.post(`${app.baseUrl}/api/repos`, { json: { path: repo }, headers });
  expect(added).toBeOK();
  const { id } = (await added.json()) as { id: number };
  const models = { lead: 'fake:lead-one-task', worker: 'fake:worker-ok', verifier: 'fake:verifier-pass', reviewer: '' };
  expect(await request.post(`${app.baseUrl}/api/repos/${id}/team`, { json: { brief: 'Add a hello file to this repository, nothing else.', models, start: true }, headers })).toBeOK();
  const board = async () => (await (await request.get(`${app.baseUrl}/api/repos/${id}/team`)).json()) as Board;
  let b: Board = {};
  for (let i = 0; i < 30 && !b.team?.events.some((e) => e.text.includes('the owner stopped everything')); i++) {
    await new Promise((r) => setTimeout(r, 1000));
    b = await board();
  }
  expect(b.team?.events.some((e) => e.text.includes('the owner stopped everything'))).toBe(true);
  expect(b.team?.tasks.length).toBe(0);

  await screen.getByRole('button', { name: 'Start again' }).click();
  await screen.getByRole('dialog').getByRole('button', { name: 'Start again' }).click();
  await expect(screen.getByRole('button', { name: 'Stop everything' })).toBeVisible({ timeout: 10_000 });
  for (let i = 0; i < 30 && !b.team?.tasks.length; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    b = await board();
  }
  expect(b.team?.tasks.length).toBe(1);
});
