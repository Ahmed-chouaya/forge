import { execFileSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { brokenSetupRepo, fixedDev, poll, type SetupTask as Task } from './repo.ts';

const headers = { 'x-forge': '1' };

test('a broken setup holds the task without a try, and the task merges once the setup is fixed', { timeout: 600_000 }, async ({ app, screen, request }) => {
  const repo = brokenSetupRepo('forge-e2e-setup-hold');
  const added = await request.post(`${app.baseUrl}/api/repos`, { json: { path: repo }, headers });
  expect(added).toBeOK();
  const { id } = (await added.json()) as { id: number };

  // Day one: forge checks main once on registration and records the failed run.
  const runs = await poll(async () => (await (await request.get(`${app.baseUrl}/api/repos/${id}/runs`)).json()) as { kind: string; ok: boolean }[], (r) => r.some((x) => x.kind === 'verify'), 60);
  expect(runs.some((r) => r.kind === 'verify' && !r.ok)).toBe(true);

  const models = { lead: 'fake:lead-one-task', worker: 'fake:worker-ok', verifier: 'fake:verifier-setup', reviewer: '' };
  expect(await request.post(`${app.baseUrl}/api/repos/${id}/team`, { json: { brief: 'Add a hello file to this repository, nothing else.', models, start: true }, headers })).toBeOK();
  expect(await request.put(`${app.baseUrl}/api/repos/${id}/team`, { json: { maxAgents: 1 }, headers })).toBeOK();
  const tasks = async () => ((await (await request.get(`${app.baseUrl}/api/repos/${id}/team`)).json()) as { team?: { tasks: Task[] } }).team?.tasks ?? [];
  const byId = (list: Task[], tid: string) => list.find((t) => t.id === tid);

  // The verifier blames the setup; main fails home too: T1 is held, no try spent, and waits for T2.
  let list = await poll(tasks, (l) => Boolean(byId(l, 'T1')?.held?.length));
  expect(byId(list, 'T1')?.attempts, JSON.stringify(list)).toBe(0);
  expect(byId(list, 'T2')?.kind).toBe('plumbing');
  await app.open(`/#/r/${id}/team`);
  await expect(screen.getByRole('link', { name: /T1 Add hello.txt Waits for T2: main fails home too/ })).toHaveCount(1, { timeout: 30_000 });

  // T2 checks main first, still red; its agent (worker-ok here) commits a file instead of fixing dev, so its tries
  // are refused and it is stuck for the lead.
  list = await poll(tasks, (l) => byId(l, 'T2')?.status === 'blocked');
  expect(byId(list, 'T2')?.status).toBe('blocked');

  // The owner fixes dev in Settings: forge commits its own write, so the checkout stays clean.
  const config = (await (await request.get(`${app.baseUrl}/api/repos/${id}/config`)).json()) as Record<string, unknown>;
  expect(await request.put(`${app.baseUrl}/api/repos/${id}/config`, { json: { ...config, dev: fixedDev }, headers })).toBeOK();
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  expect(git('log', '-1', '--format=%an', '--', 'forge.json')).toBe('forge');
  expect(git('status', '--porcelain', '--untracked-files=no')).toBe('');

  // Cancelling the stuck setup-fix task releases T1: verified again (not rebuilt), and merged with no try spent.
  expect(await request.post(`${app.baseUrl}/api/repos/${id}/team/tasks/T2`, { json: { action: 'cancel' }, headers })).toBeOK();
  list = await poll(tasks, (l) => ['done', 'blocked'].includes(byId(l, 'T1')?.status ?? ''));
  await request.put(`${app.baseUrl}/api/repos/${id}/team`, { json: { running: false }, headers });
  const t1 = byId(list, 'T1');
  expect(t1?.status, JSON.stringify(t1?.verdicts)).toBe('done');
  expect(t1?.attempts).toBe(0);
  expect(existsSync(join(repo, 'hello.txt'))).toBe(true);
  rmSync(repo, { recursive: true, force: true });
});
