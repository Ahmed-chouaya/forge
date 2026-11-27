import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';

type Task = { status: string; verdicts: { by: string; pass: boolean; notes: string }[] };

// The worker breaks a check and the verifier passes it anyway: forge runs the checks itself on the exact commit,
// in its own checkout, and refuses to merge.
test('forge verifies a task itself and refuses work a lenient verifier passed', async ({ app, screen, request }) => {
  const headers = { 'x-forge': '1' };
  const repo = mkdtempSync(join(tmpdir(), 'forge-e2e-trusted-'));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo });
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 't@t');
  git('config', 'user.name', 't');
  writeFileSync(join(repo, 'README.md'), 'original\n');
  writeFileSync(join(repo, 'forge.json'), JSON.stringify({ version: 2, checks: [{ name: 'no-bad-file', command: 'test ! -f bad.txt', format: 'exit' }], verifiers: [], method: { gate: true, ratchet: true, requireVerification: true, requireEvidence: true, protectConfig: true, sparks: false } }));
  writeFileSync(join(repo, 'features.json'), JSON.stringify({ features: [] }));
  git('add', '-A');
  git('commit', '-qm', 'init');
  const added = await request.post(`${app.baseUrl}/api/repos`, { json: { path: repo }, headers });
  expect(added).toBeOK();
  const { id } = (await added.json()) as { id: number };
  const models = { lead: 'fake:lead-one-task', worker: 'fake:worker-bad', verifier: 'fake:verifier-pass', reviewer: '' };
  expect(await request.post(`${app.baseUrl}/api/repos/${id}/team`, { json: { brief: 'Add a hello file to this repository, nothing else.', models, start: true }, headers })).toBeOK();

  let refused: Task['verdicts'][number] | undefined;
  for (let i = 0; i < 90 && !refused; i++) {
    const body = (await (await request.get(`${app.baseUrl}/api/repos/${id}/team`)).json()) as { team?: { tasks: Task[] } };
    refused = body.team?.tasks[0]?.verdicts.find((v) => v.by === 'gate' && !v.pass);
    await new Promise((r) => setTimeout(r, 2000));
  }
  expect(refused?.notes).toContain('forge checked the work independently');
  expect(refused?.notes).toContain('no-bad-file');
  expect(existsSync(join(repo, 'bad.txt'))).toBe(false);
  expect(existsSync(join(repo, 'hello.txt'))).toBe(false);
  // The refusal sent the task back to its worker for another try.
  await request.put(`${app.baseUrl}/api/repos/${id}/team`, { json: { running: false }, headers });
  await app.open(`/#/r/${id}/team`);
  await expect(screen.getByRole('link', { name: /try [23] of 3 Add hello.txt/ })).toHaveCount(1, { timeout: 30_000 });
});
