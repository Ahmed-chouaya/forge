import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { commitAll, fakeGh, githubRepo, githubRoot, makeRepo, poll } from './repo.ts';

type Task = { id: string; status: string; pr?: number | null; note?: string | null; workerJob: string | null };
type Board = { team?: { tasks: Task[]; running: boolean } };

const evidence = new URL('../../docs/designs/forge-company-c2a/evidence/', import.meta.url).pathname;
// The committed evidence is rewritten only when asked: FORGE_E2E_EVIDENCE=1 npx e2e run test/e2e/release.e2e.ts
const keep = (from: string, name: string) => { if (process.env.FORGE_E2E_EVIDENCE === '1') copyFileSync(from, `${evidence}${name}`); };
const headers = { 'x-forge': '1' };

// Company C2a on the fake runtime and a stand-in for GitHub (a bare repository and the fake gh): the owner sets a
// project to Pull request (CUJ 1); a task becomes a PR and lands when someone merges it on GitHub (CUJ 2); a workflow
// change waits for Ship it (CUJ 3); a settings change on GitHub waits for Accept (CUJ 4).
test('a project ships by pull request: PRs open, land when merged, and workflow or settings changes wait for the owner', { timeout: 600_000 }, async ({ app, screen, request, browser }) => {
  const stamp = Date.now();
  const name = `forge-e2e-release-${stamp}`;
  const before = (await (await request.get(`${app.baseUrl}/api/settings`)).json()) as Record<string, unknown>;
  expect(await request.put(`${app.baseUrl}/api/settings`, { json: { ...before, neverShip: ['/nowhere/never'] }, headers })).toBeOK();
  const repo = makeRepo(name);
  const added = await request.post(`${app.baseUrl}/api/repos`, { json: { path: repo }, headers });
  expect(added).toBeOK();
  const { id, job: init } = (await added.json()) as { id: number; job: string | null };
  if (init) await poll(async () => ((await (await request.get(`${app.baseUrl}/api/jobs/${init}`)).json()) as { status: string }).status, (s) => s !== 'running', 60);
  commitAll(repo);
  const bare = githubRepo(name, repo);
  const onGithub = (branch: string) => execFileSync('git', ['ls-remote', bare, `refs/heads/${branch}`], { encoding: 'utf8' }).split(/\s/)[0] ?? '';
  const board = async () => ((await (await request.get(`${app.baseUrl}/api/repos/${id}/team`)).json()) as Board).team;
  const task = (b: Board['team'], tid: string) => b?.tasks.find((t) => t.id === tid);
  const job = async (jid: string) => (await (await request.get(`${app.baseUrl}/api/jobs/${jid}`)).json()) as { branch: string; verifiedSha: string };
  mkdirSync(evidence, { recursive: true });
  const collab = mkdtempSync(join(tmpdir(), 'forge-e2e-collab-'));
  try {
    await app.startRecording({ name: 'release' });
    // CUJ 1: Local by default; the raise check names the repository; the log records it.
    await app.open(`/#/r/${id}/release`);
    const level = screen.getByRole('combobox', { name: 'Level' });
    await expect(level).toHaveValue('local', { timeout: 15_000 });
    await level.selectOption('Pull request: push verified work and open a pull request');
    await expect(screen.getByText(`github.com/forge-e2e/${name}, base main.`)).toBeVisible({ timeout: 30_000 });
    await screen.getByRole('button', { name: 'Ship by pull request' }).click();
    await expect(screen.getByRole('cell', { name: 'set to Pull request' })).toBeVisible({ timeout: 15_000 });

    // CUJ 2: T1 becomes PR #1 with exactly its verified commit; T2 waits; the lead is not called again.
    const models = { lead: 'fake:lead-release', worker: 'fake:worker-release', verifier: 'fake:verifier-pass', reviewer: '' };
    expect(await request.post(`${app.baseUrl}/api/repos/${id}/team`, { json: { brief: 'Add a hello file, then a CI workflow, nothing else.', models, start: true }, headers })).toBeOK();
    const opened = await poll(board, (b) => task(b, 'T1')?.pr === 1, 90);
    expect(task(opened, 'T1')?.note, JSON.stringify(opened?.tasks)).toBe('Pull request #1 open');
    const t1 = await job(task(opened, 'T1')!.workerJob!);
    expect(onGithub(t1.branch)).toBe(t1.verifiedSha);
    const calls = readFileSync(join(githubRoot, 'calls.log'), 'utf8').split('\n').filter((l) => l.startsWith(`forge-e2e/${name} `));
    expect(calls.filter((l) => l.includes(' pr create ')).length).toBe(1);
    expect(calls.some((l) => l.includes('--force'))).toBe(false);
    await expect(screen.getByText(/T1 Add hello\.txt · #1/)).toBeVisible({ timeout: 15_000 });
    expect(task(opened, 'T2')?.status).toBe('todo');
    await new Promise((r) => setTimeout(r, 30_000));
    const later = await board();
    expect([later?.tasks.length, later?.running]).toEqual([2, true]);

    // Someone squash-merges PR #1 on GitHub: T1 lands, local main follows, T2 starts.
    fakeGh('pr', 'merge', '1', '--repo', `forge-e2e/${name}`, '--squash');
    const landed = await poll(board, (b) => task(b, 'T1')?.status === 'done', 30);
    expect(task(landed, 'T1')?.status, JSON.stringify(landed?.tasks)).toBe('done');
    expect(existsSync(join(repo, 'hello.txt'))).toBe(true);

    // CUJ 3: T2 adds a workflow: it waits for Ship it, nothing pushed; the owner ships it from its run.
    const asked = await poll(board, (b) => Boolean(task(b, 'T2')?.note?.startsWith('waits for your Ship it')), 90);
    const t2 = task(asked, 'T2')!;
    expect(t2.note, JSON.stringify(asked?.tasks)).toBe('waits for your Ship it: touches .github/workflows/ci.yml');
    const t2job = await job(t2.workerJob!);
    expect(onGithub(t2job.branch)).toBe('');
    await app.open(`/#/r/${id}/runs/${t2.workerJob}`);
    await screen.getByRole('button', { name: 'Ship it' }).click();
    const shipped = await poll(board, (b) => task(b, 'T2')?.pr === 2, 30);
    expect(task(shipped, 'T2')?.note).toBe('Pull request #2 open');

    // CUJ 4: forge.json changes on GitHub: not accepted until the owner presses Accept.
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.email=c@c', '-c', 'user.name=collaborator', ...args], { cwd: collab, encoding: 'utf8' });
    git('clone', '-q', bare, '.');
    const cfg = JSON.parse(readFileSync(join(collab, 'forge.json'), 'utf8'));
    writeFileSync(join(collab, 'forge.json'), JSON.stringify({ ...cfg, retries: 2 }));
    git('commit', '-qam', 'Retry checks twice');
    git('push', '-q', 'origin', 'HEAD:main');
    await app.open(`/#/r/${id}/release`);
    await expect(screen.getByText(/GitHub's main changed forge\.json/)).toBeVisible({ timeout: 60_000 });
    await expect(screen.getByText(/T2 Add the CI workflow · #2/)).toBeVisible();
    for (const width of [1440, 1024, 390]) {
      await browser.setViewport({ width, height: 900 });
      await app.open(`/#/r/${id}/release`);
      await expect(screen.getByText(/GitHub's main changed forge\.json/)).toBeVisible({ timeout: 15_000 });
      const wide = await browser.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
      expect(wide ? `release scrolls sideways at ${width}` : 'fits').toBe('fits');
      keep(await app.screenshot(`release-${width}`), `release-${width}.png`);
    }
    await browser.setViewport({ width: 1440, height: 900 });
    await app.open(`/#/r/${id}/team`);
    await expect(screen.getByRole('link', { name: /T2 PR #2 Add the CI workflow Pull request #2 open/ }).first()).toBeVisible({ timeout: 15_000 });
    keep(await app.screenshot('board-pr'), 'board-pr.png');
    await app.open(`/#/r/${id}/release`);
    await screen.getByRole('button', { name: "Accept GitHub's version" }).click();
    await expect(screen.getByRole('dialog').getByText(/GitHub's version becomes forge's base|keeps your forge\.json/)).toBeVisible();
    await screen.getByRole('dialog').getByRole('button', { name: "Accept GitHub's version" }).click();
    await expect(screen.getByText(/GitHub's main changed forge\.json/)).toHaveCount(0, { timeout: 15_000 });
    await expect(screen.getByRole('cell', { name: /the owner accepted GitHub's main/ })).toBeVisible();
    const videos = await app.stopRecording();
    const video = videos[0];
    if (video && 'path' in video) keep(video.path, 'release.webm');
  } finally {
    await request.put(`${app.baseUrl}/api/repos/${id}/team`, { json: { running: false }, headers });
    for (const j of (await (await request.get(`${app.baseUrl}/api/jobs`)).json()) as { id: string; repo: string; status: string }[]) {
      if (j.repo === repo && j.status === 'running') await request.post(`${app.baseUrl}/api/jobs/${j.id}/cancel`, { headers });
    }
    await request.put(`${app.baseUrl}/api/repos/${id}/ship`, { json: { policy: { level: 'local', base: 'main', ask: ['.github/**', '**/auth/**', '**/migrations/**'], outsideTextLevel: 'pr' } }, headers });
    await request.put(`${app.baseUrl}/api/settings`, { json: before, headers });
    for (const dir of [repo, bare, collab]) rmSync(dir, { recursive: true, force: true });
  }
});
