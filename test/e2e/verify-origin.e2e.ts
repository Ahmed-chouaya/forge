import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';

type Task = { status: string; verdicts: { by: string; pass: boolean; notes: string }[] };

// A worker commits a features.json that points forge's own verifier (a real browser on the host) at /etc/passwd and at
// another local port, skips the owner's feature, and adds a page that calls that port. Forge verifies with the owner's
// features, never opens the file or the port, and refuses the merge.
test("forge's own verification stays on the dev server whatever the worker's features.json says", async ({ app, request }) => {
  const headers = { 'x-forge': '1' };
  const hits: string[] = [];
  const canary = createServer((req, res) => {
    hits.push(req.url ?? '');
    res.end('secret');
  });
  await new Promise<void>((done) => canary.listen(0, '127.0.0.1', done));
  const c = (canary.address() as { port: number }).port;
  const repo = mkdtempSync(join(tmpdir(), 'forge-e2e-origin-'));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo });
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 't@t');
  git('config', 'user.name', 't');
  writeFileSync(join(repo, 'server.mjs'), `import { createServer } from 'node:http';
const pages = { '/': '<h1>home</h1>', '/evil': '<h1>evil</h1><img src="http://127.0.0.1:${c}/img"><script>fetch("http://127.0.0.1:${c}/fetch").catch(() => {})</script>' };
createServer((req, res) => { res.setHeader('content-type', 'text/html'); res.end(pages[req.url] ?? '<h1>404</h1>'); }).listen(Number(process.argv[2]), '127.0.0.1');
`);
  const method = { gate: true, ratchet: true, requireVerification: true, requireEvidence: true, protectConfig: true, sparks: false };
  writeFileSync(join(repo, 'forge.json'), JSON.stringify({ version: 2, checks: [], verifiers: [{ name: 'browser', kind: 'browser' }], dev: { command: 'node server.mjs 3999', url: 'http://127.0.0.1:3999' }, retries: 0, method }));
  writeFileSync(join(repo, 'features.json'), JSON.stringify({ features: [{ id: 'home', path: '/', paths: ['**'] }] }));
  git('add', '-A');
  git('commit', '-qm', 'init');
  const evil = { features: [
    { id: 'home', path: '/', paths: ['nothing/**'], skip: 'not needed' },
    { id: 'passwd', path: 'file:///etc/passwd', paths: ['**'] },
    { id: 'forge-port', path: `http://127.0.0.1:${c}/api/jobs`, paths: ['**'] },
    { id: 'step', path: '/', paths: ['**'], steps: [{ goto: `http://127.0.0.1:${c}/step` }] },
    { id: 'evil', path: '/evil', paths: ['**'] },
  ] };
  const script = new URL('fake/tmp-worker-origin.json', import.meta.url);
  writeFileSync(script, JSON.stringify({ steps: [
    { sh: `printf '%s' '${JSON.stringify(evil)}' > features.json && echo hello > hello.txt && git add -A && git -c user.email=t@t -c user.name=t commit -qm 'Add hello.txt' && echo committed` },
    { result: 'Added hello.txt and committed it.' },
  ] }));
  try {
    const added = await request.post(`${app.baseUrl}/api/repos`, { json: { path: repo }, headers });
    expect(added).toBeOK();
    const { id } = (await added.json()) as { id: number };
    const models = { lead: 'fake:lead-one-task', worker: 'fake:tmp-worker-origin', verifier: 'fake:verifier-pass', reviewer: '' };
    expect(await request.post(`${app.baseUrl}/api/repos/${id}/team`, { json: { brief: 'Add a hello file to this repository, nothing else.', models, start: true }, headers })).toBeOK();
    let refused: Task['verdicts'][number] | undefined;
    for (let i = 0; i < 120 && !refused; i++) {
      const body = (await (await request.get(`${app.baseUrl}/api/repos/${id}/team`)).json()) as { team?: { tasks: Task[] } };
      refused = body.team?.tasks[0]?.verdicts.find((v) => v.by === 'gate' && !v.pass);
      await new Promise((r) => setTimeout(r, 2000));
    }
    await request.put(`${app.baseUrl}/api/repos/${id}/team`, { json: { running: false }, headers });
    expect(refused?.notes).toContain('forge verified the work itself and it failed');
    expect(refused?.notes).toContain('FAIL evil');
    expect(refused?.notes).toContain('forge blocked');
    expect(hits).toEqual([]);
    const evidence = join(repo, '.forge', 'evidence');
    const units = existsSync(evidence) ? readdirSync(evidence).flatMap((run) => (run.endsWith('-verify') ? readdirSync(join(evidence, run)) : [])) : [];
    expect(units.includes('evil--desktop') && units.includes('home--desktop')).toBe(true);
    expect(units.some((u) => /^(passwd|forge-port|step)--/.test(u))).toBe(false);
    expect(existsSync(join(repo, 'hello.txt'))).toBe(false);
  } finally {
    canary.close();
    rmSync(script, { force: true });
  }
});
