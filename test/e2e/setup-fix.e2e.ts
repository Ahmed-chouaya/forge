import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { brokenSetupRepo, poll, type SetupTask as Task } from './repo.ts';

const headers = { 'x-forge': '1' };

// The setup-fix agent changes only dev, the verifier reviews it, forge proves it on main and commits it as forge; the
// held task is then verified again and merges without spending a try.
test('forge fixes its own setup and the held task merges with no try spent', { timeout: 600_000 }, async ({ app, screen, request }) => {
  const repo = brokenSetupRepo('forge-e2e-setup-fix');
  const added = await request.post(`${app.baseUrl}/api/repos`, { json: { path: repo }, headers });
  expect(added).toBeOK();
  const { id } = (await added.json()) as { id: number };
  await poll(async () => (await (await request.get(`${app.baseUrl}/api/repos/${id}/runs`)).json()) as { kind: string }[], (r) => r.some((x) => x.kind === 'verify'), 60);
  const models = { lead: 'fake:lead-one-task', worker: 'fake:worker-plumbing', verifier: 'fake:verifier-setup', reviewer: '' };
  expect(await request.post(`${app.baseUrl}/api/repos/${id}/team`, { json: { brief: 'Add a hello file to this repository, nothing else.', models, start: true }, headers })).toBeOK();
  expect(await request.put(`${app.baseUrl}/api/repos/${id}/team`, { json: { maxAgents: 1 }, headers })).toBeOK();
  type Team = { tasks: Task[]; events: { text: string }[]; jobs: Record<string, { kind: string }> };
  const team = async () => ((await (await request.get(`${app.baseUrl}/api/repos/${id}/team`)).json()) as { team?: Team }).team;
  const t1 = (t?: Team) => t?.tasks.find((x) => x.id === 'T1');

  const held = await poll(team, (t) => Boolean(t1(t)?.held?.length) || t1(t)?.status === 'done');
  expect(held?.tasks.some((t) => t.verdicts.some((v) => v.by === 'main' && !v.pass)), JSON.stringify(held?.tasks)).toBe(true);
  const done = await poll(team, (t) => ['done', 'blocked'].includes(t1(t)?.status ?? ''));
  await request.put(`${app.baseUrl}/api/repos/${id}/team`, { json: { running: false }, headers });
  expect(t1(done)?.status, JSON.stringify(done?.tasks)).toBe('done');
  expect(t1(done)?.attempts).toBe(0);
  const fix = done?.tasks.find((t) => t.kind === 'plumbing' && t.status === 'done');
  expect(fix, JSON.stringify(done?.tasks)).toBeTruthy();
  expect(Object.values(done?.jobs ?? {}).some((j) => j.kind === 'plumbing')).toBe(true);
  expect(done?.events.some((e) => e.text.startsWith(`Forge fixed its setup (${fix?.id})`))).toBe(true);

  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  expect(git('log', '-1', '--format=%an', '--', 'forge.json')).toBe('forge');
  expect(git('status', '--porcelain', '--untracked-files=no')).toBe('');
  expect(JSON.parse(readFileSync(join(repo, 'forge.json'), 'utf8')).dev.command).toBe('node server.mjs {port:dev}');
  expect(existsSync(join(repo, 'hello.txt'))).toBe(true);

  await app.open(`/#/r/${id}/team`);
  await screen.getByRole('link', { name: /Done tasks: show them/ }).click();
  await expect(screen.getByRole('link', { name: new RegExp(`${fix?.id} Fix forge's setup: main fails home`) })).toHaveCount(1, { timeout: 30_000 });
  rmSync(repo, { recursive: true, force: true });
});
