import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { makeRepo } from './repo.ts';

type Board = { team?: { tasks: { id: string; status: string; orchestratorRetries?: number }[] } };

// The orchestrator acts through forge's own API: it reads a board, retries a cancelled task and cancels it again.
// Retrying it a second time (once per task is the limit), owner-only routes and numeric repository ids are refused,
// with the reason in its transcript.
test('the orchestrator acts through the API within its allowlist', async ({ app, screen, request }) => {
  const headers = { 'x-forge': '1' };
  // A new repository name each run (the test forge keeps its state between runs), written into the scripted agent.
  const name = `forge-e2e-orch-${Date.now()}`;
  const script = new URL(`fake/tmp-${name}.json`, import.meta.url);
  writeFileSync(script, readFileSync(new URL('fake/orch-retry.template', import.meta.url), 'utf8').replaceAll('REPO', name));
  const repo = makeRepo(name);
  const added = await request.post(`${app.baseUrl}/api/repos`, { json: { path: repo }, headers });
  expect(added).toBeOK();
  const { id } = (await added.json()) as { id: number };
  const models = { lead: 'fake:lead-one-task', worker: 'fake:worker-fail', verifier: 'fake:verifier-pass', reviewer: '' };
  expect(await request.post(`${app.baseUrl}/api/repos/${id}/team`, { json: { brief: 'Add a hello file to this repository, nothing else.', models, start: true }, headers })).toBeOK();
  let board: Board = {};
  for (let i = 0; i < 60 && !board.team?.tasks.length; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    board = (await (await request.get(`${app.baseUrl}/api/repos/${id}/team`)).json()) as Board;
  }
  expect(await request.put(`${app.baseUrl}/api/repos/${id}/team`, { json: { running: false }, headers })).toBeOK();
  // The worker's run fails; the paused team leaves the task waiting, and the owner cancels it.
  for (let i = 0; i < 60 && board.team?.tasks[0]?.status !== 'todo'; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    board = (await (await request.get(`${app.baseUrl}/api/repos/${id}/team`)).json()) as Board;
  }
  expect(await request.post(`${app.baseUrl}/api/repos/${id}/team/tasks/T1`, { json: { action: 'cancel' }, headers })).toBeOK();

  const made = await request.post(`${app.baseUrl}/api/chats`, { json: { text: 'Retry the hello task.', model: `fake:tmp-${name}` }, headers });
  expect(made).toBeOK();
  const chat = ((await made.json()) as { id: string }).id;
  await app.open(`/#/c/${encodeURIComponent(chat)}`);
  await expect(screen.getByText('I retried T1. Changing App settings is yours to do.')).toBeVisible({ timeout: 60_000 });
  // Cards say what happened in plain words; the raw call stays on the card as secondary text.
  await expect(screen.getByRole('region', { name: new RegExp(`, Retried T1 in ${name},`) })).toContainText(`POST /api/repos/${name}/team/tasks/T1 retry`);
  await expect(screen.getByRole('region', { name: new RegExp(`, Cancelled T1 in ${name},`) })).toHaveCount(1);
  // Forge itself shows every refused call, with the reason, whatever the orchestrator says about it.
  const refused = (title: string) => screen.getByRole('region', { name: new RegExp(`, ${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')},`) }).filter({ hasText: 'Forge refused the chief of staff' });
  await expect(refused(`Retry T1 in ${name}`)).toContainText('already retried T1 once');
  await expect(refused('Change the App settings')).toContainText('owner-only');
  await expect(refused('Start the repository 0 team')).toContainText('folder name');
  await expect(refused('Change the App settings')).toContainText('PUT /api/settings');

  board = (await (await request.get(`${app.baseUrl}/api/repos/${id}/team`)).json()) as Board;
  expect(board.team?.tasks[0]?.status).toBe('cancelled');
  const settings = (await (await request.get(`${app.baseUrl}/api/settings`)).json()) as { allowUnfenced?: boolean };
  expect(settings.allowUnfenced ?? false).toBe(false);
  const jobs = (await (await request.get(`${app.baseUrl}/api/jobs`)).json()) as { id: string; kind: string; thread?: string }[];
  const turn = jobs.find((j) => j.kind === 'orchestrator' && j.thread === chat);
  const log = ((await (await request.get(`${app.baseUrl}/api/jobs/${turn?.id}`)).json()) as { lines: string[] }).lines.join('\n');
  expect(log).toContain('already retried T1 once');
  expect(log).toContain('owner-only');
  expect(log).toContain('folder name');
  rmSync(script);
});
