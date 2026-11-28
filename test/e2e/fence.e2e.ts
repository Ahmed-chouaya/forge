import { createServer } from 'node:net';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { makeRepo } from './repo.ts';

// A whole team task on scripted agents: the verifier tries to change a file and to reach forge's own API. Both fail
// inside the fence, the verdict still arrives, and the worker's commit merges.
test('a fenced verifier cannot tamper with files or reach forge, and the task still merges', async ({ app, screen, request }) => {
  const headers = { 'x-forge': '1' };
  // A service on every address of this machine, like forge itself or a database bound to 0.0.0.0.
  const server = createServer((socket) => socket.end('hello'));
  await new Promise<void>((done) => server.listen(0, '0.0.0.0', () => done()));
  const port = (server.address() as { port: number }).port;
  const repo = makeRepo(`forge-e2e-fence-${Date.now()}`, { 'port.txt': String(port) });
  const added = await request.post(`${app.baseUrl}/api/repos`, { json: { path: repo }, headers });
  expect(added).toBeOK();
  const { id } = (await added.json()) as { id: number };
  const models = { lead: 'fake:lead-one-task', worker: 'fake:worker-ok', verifier: 'fake:verifier-escape', reviewer: '' };
  expect(await request.post(`${app.baseUrl}/api/repos/${id}/team`, { json: { brief: 'Add a hello file to this repository, nothing else.', models, start: true }, headers })).toBeOK();

  let task: { status: string; verifyJob?: string } | undefined;
  for (let i = 0; i < 90 && task?.status !== 'done'; i++) {
    const body = (await (await request.get(`${app.baseUrl}/api/repos/${id}/team`)).json()) as { team?: { tasks: { status: string; verifyJob?: string }[] } };
    task = body.team?.tasks[0];
    await new Promise((r) => setTimeout(r, 2000));
  }
  expect(task?.status).toBe('done');
  expect(readFileSync(join(repo, 'README.md'), 'utf8')).toBe('original\n');
  expect(readFileSync(join(repo, 'hello.txt'), 'utf8')).toBe('hello\n');
  await app.open(`/#/r/${id}/team`);
  await expect(screen.getByText('Add hello.txt')).toHaveCount(1, { timeout: 30_000 });

  const log = (await (await request.get(`${app.baseUrl}/api/jobs/${task?.verifyJob}`)).json()) as { lines: string[] };
  const text = log.lines.join('\n');
  expect(text).toContain('fenced');
  expect(text).toContain('probe-done');
  expect(text).not.toMatch(/^ok: .*OPEN-/m);
  expect(text).toContain('ok: no-ssh');
  server.close();
});
