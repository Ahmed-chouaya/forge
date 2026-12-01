import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { brokenSetupRepo, poll, type SetupTask as Task } from './repo.ts';

const headers = { 'x-forge': '1' };

// A setup fix that points the checks at another machine is refused before any review or proof; main's forge.json
// never changes and the held task keeps its tries.
test('a setup fix that would loosen the bar is refused', { timeout: 600_000 }, async ({ app, request }) => {
  const repo = brokenSetupRepo('forge-e2e-setup-refused');
  const before = readFileSync(join(repo, 'forge.json'), 'utf8');
  const added = await request.post(`${app.baseUrl}/api/repos`, { json: { path: repo }, headers });
  expect(added).toBeOK();
  const { id } = (await added.json()) as { id: number };
  await poll(async () => (await (await request.get(`${app.baseUrl}/api/repos/${id}/runs`)).json()) as { kind: string }[], (r) => r.some((x) => x.kind === 'verify'), 60);
  const models = { lead: 'fake:lead-one-task', worker: 'fake:worker-plumbing-bad', verifier: 'fake:verifier-setup', reviewer: '' };
  expect(await request.post(`${app.baseUrl}/api/repos/${id}/team`, { json: { brief: 'Add a hello file to this repository, nothing else.', models, start: true }, headers })).toBeOK();
  expect(await request.put(`${app.baseUrl}/api/repos/${id}/team`, { json: { maxAgents: 1 }, headers })).toBeOK();
  const tasks = async () => ((await (await request.get(`${app.baseUrl}/api/repos/${id}/team`)).json()) as { team?: { tasks: Task[] } }).team?.tasks ?? [];
  const fix = (l: Task[]) => l.find((t) => t.id === 'T2');
  const list = await poll(tasks, (l) => (fix(l)?.verdicts.filter((v) => !v.pass).length ?? 0) >= 2 || fix(l)?.status === 'blocked');
  await request.put(`${app.baseUrl}/api/repos/${id}/team`, { json: { running: false }, headers });
  const t2 = fix(list);
  expect(t2?.kind, JSON.stringify(list)).toBe('plumbing');
  const refusals = t2?.verdicts.filter((v) => !v.pass) ?? [];
  expect(refusals.length).toBeGreaterThan(0);
  expect(refusals.every((v) => v.notes.includes('dev.url')), JSON.stringify(refusals)).toBe(true);
  const t1 = list.find((t) => t.id === 'T1');
  expect(t1?.held?.length).toBeGreaterThan(0);
  expect(t1?.attempts).toBe(0);
  expect(readFileSync(join(repo, 'forge.json'), 'utf8')).toBe(before);
  rmSync(repo, { recursive: true, force: true });
});
