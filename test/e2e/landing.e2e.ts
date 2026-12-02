import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { commitAll, fakeGh, githubRepo, githubRoot, makeRepo, poll } from './repo.ts';

type Task = { id: string; status: string; pr?: number | null; note?: string | null; workerJob: string | null; jobs: string[]; baseRounds?: number; verdicts: { by: string; pass: boolean; notes: string }[] };
type Board = { team?: { tasks: Task[] } };

const evidence = new URL('../../docs/designs/forge-company-c2b/evidence/', import.meta.url).pathname;
// The committed evidence is rewritten only when asked: FORGE_E2E_EVIDENCE=1 npx e2e run test/e2e/landing.e2e.ts
const keep = (from: string, name: string) => { if (process.env.FORGE_E2E_EVIDENCE === '1') copyFileSync(from, `${evidence}${name}`); };
const headers = { 'x-forge': '1' };

// Company C2b on the fake runtime and a stand-in for GitHub: the owner sets a project to Land on main (CUJ 1); a
// failed CI check is rerun once, then the task goes back to its worker (CUJ 4); GitHub's main moves and forge combines
// the task itself (CUJ 3/5); green CI lands it on main (CUJ 2); a protected main refuses Land on main.
test('a project lands verified work on main after CI: rerun, back to the worker, forge update, landing, protection', { timeout: 600_000 }, async ({ app, screen, request, browser }) => {
  const name = `forge-e2e-landing-${Date.now()}`;
  const slug = `forge-e2e/${name}`;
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
  const t1 = (b: Board['team']) => b?.tasks.find((t) => t.id === 'T1');
  const job = async (jid: string) => (await (await request.get(`${app.baseUrl}/api/jobs/${jid}`)).json()) as { branch: string; verifiedSha: string };
  const calls = () => readFileSync(join(githubRoot, 'calls.log'), 'utf8').split('\n').filter((l) => l.startsWith(`${slug} `));
  mkdirSync(evidence, { recursive: true });
  const collab = mkdtempSync(join(tmpdir(), 'forge-e2e-collab-'));
  try {
    await app.startRecording({ name: 'landing' });
    // CUJ 1: required check `ci`, then Land on main; the dialog names the repository and the CI rule.
    await app.open(`/#/r/${id}/release`);
    const level = screen.getByRole('combobox', { name: 'Level' });
    await expect(level).toHaveValue('local', { timeout: 15_000 });
    await screen.getByRole('textbox', { name: 'Required checks' }).fill('ci');
    await level.selectOption('Land on main: land verified work on main after CI');
    await expect(screen.getByText(`github.com/${slug}, base main. Forge lands a task when CI check ci is green on its exact commit.`)).toBeVisible({ timeout: 30_000 });
    await screen.getByRole('dialog').getByRole('button', { name: 'Land on main' }).click();
    await expect(screen.getByRole('cell', { name: 'set to Land on main' })).toBeVisible({ timeout: 15_000 });
    const mainBefore = onGithub('main');

    // CUJ 2 starts: T1 becomes PR #1 and waits for CI; nothing lands yet.
    const models = { lead: 'fake:lead-landing', worker: 'fake:worker-landing', verifier: 'fake:verifier-pass', reviewer: '' };
    expect(await request.post(`${app.baseUrl}/api/repos/${id}/team`, { json: { brief: 'Add a hello file, nothing else.', models, start: true }, headers })).toBeOK();
    const waiting = await poll(board, (b) => t1(b)?.note === 'Pull request #1: waiting for CI', 120);
    expect(t1(waiting)?.note, JSON.stringify(waiting?.tasks)).toBe('Pull request #1: waiting for CI');
    expect(onGithub('main')).toBe(mainBefore);
    const first = await job(t1(waiting)!.workerJob!);

    // CUJ 4: the Actions check fails; forge reruns it once; it fails again; T1 goes back to its worker with the log.
    fakeGh('log', 'set', slug, '41', 'Error: expected hello');
    fakeGh('checks', 'set', slug, first.verifiedSha, 'ci', 'completed', 'failure', '41');
    await poll(async () => calls().some((l) => l.includes('run rerun 41 --failed')), (x) => x, 30);
    expect(calls().some((l) => l.includes('run rerun 41 --failed'))).toBe(true);
    const rerun = JSON.parse(fakeGh('checks', 'list', slug, first.verifiedSha)) as { id: number; status: string }[];
    expect(rerun.map((c) => [c.status, c.id > 1])).toEqual([['queued', true]]);
    fakeGh('checks', 'set', slug, first.verifiedSha, 'ci', 'completed', 'failure', '41');
    const back = await poll(board, (b) => Boolean(t1(b)?.verdicts.some((v) => v.by === 'ci')), 60);
    const ci = t1(back)!.verdicts.find((v) => v.by === 'ci')!;
    expect(ci.notes).toContain('CI failed on GitHub (pull request #1)');
    expect(ci.notes).toContain('Error: expected hello');
    const firstJob = t1(waiting)!.workerJob;
    const again = await poll(board, (b) => t1(b)?.note === 'Pull request #1: waiting for CI' && t1(b)?.workerJob !== firstJob, 120);
    const second = await job(t1(again)!.workerJob!);
    expect(second.verifiedSha).not.toBe(first.verifiedSha);
    expect(onGithub(first.branch)).toBe(second.verifiedSha);
    expect(calls().filter((l) => l.includes(' pr create ')).length).toBe(1);

    // CUJ 5/3: a collaborator pushes to GitHub's main while CI runs; forge combines T1 itself, no agent runs again.
    const jobsBefore = t1(again)!.jobs.length;
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.email=c@c', '-c', 'user.name=collaborator', ...args], { cwd: collab, encoding: 'utf8' });
    git('clone', '-q', bare, '.');
    writeFileSync(join(collab, 'notes.md'), 'notes\n');
    git('add', 'notes.md');
    git('commit', '-qm', 'Add notes');
    git('push', '-q', 'origin', 'HEAD:main');
    const collabMain = git('rev-parse', 'HEAD').trim();
    const moved = await poll(async () => { const b = await board(); return { b, j: await job(t1(b)!.workerJob!) }; }, ({ b, j }) => j.verifiedSha !== second.verifiedSha && t1(b)?.note === 'Pull request #1: waiting for CI', 60);
    const merged = moved.j.verifiedSha;
    expect(execFileSync('git', ['rev-list', '--parents', '-n', '1', merged], { cwd: repo, encoding: 'utf8' }).trim()).toBe(`${merged} ${second.verifiedSha} ${collabMain}`);
    expect(t1(moved.b)?.baseRounds).toBe(1);
    expect(t1(moved.b)?.jobs.length).toBe(jobsBefore);
    expect(onGithub(first.branch)).toBe(merged);

    // CUJ 2: green CI on the exact commit lands it: GitHub's main is that commit; local main follows.
    fakeGh('checks', 'set', slug, merged, 'ci', 'completed', 'success');
    const landed = await poll(board, (b) => t1(b)?.status === 'done', 30);
    expect(t1(landed)?.note, JSON.stringify(landed?.tasks)).toBe('Landed on main: pull request #1');
    expect(onGithub('main')).toBe(merged);
    await poll(async () => existsSync(join(repo, 'notes.md')) && existsSync(join(repo, 'hello.txt')), (x) => x, 30);
    expect([existsSync(join(repo, 'hello.txt')), existsSync(join(repo, 'notes.md'))]).toEqual([true, true]);
    expect(calls().some((l) => l.includes('--force'))).toBe(false);
    await app.open(`/#/r/${id}/team`);
    await screen.getByRole('link', { name: /Done tasks: show them/ }).click();
    await expect(screen.getByRole('link', { name: /T1 Add hello\.txt/ }).first()).toBeVisible({ timeout: 15_000 });
    keep(await app.screenshot('board-landed'), 'board-landed.png');

    // A protected main: back to Pull request, and Land on main is refused with only Close.
    fakeGh('protect', slug, 'main', 'classic');
    await app.open(`/#/r/${id}/release`);
    await screen.getByRole('combobox', { name: 'Level' }).selectOption('Pull request: push verified work and open a pull request');
    await expect(screen.getByRole('cell', { name: 'set to Pull request' })).toBeVisible({ timeout: 15_000 });
    await screen.getByRole('combobox', { name: 'Level' }).selectOption('Land on main: land verified work on main after CI');
    const dialog = screen.getByRole('dialog');
    await expect(dialog.getByText('GitHub protects main (branch protection): forge never lands on a protected branch. Keep the project at Pull request')).toBeVisible({ timeout: 30_000 });
    await expect(dialog.getByRole('button', { name: 'Land on main' })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Close' }).last().click();
    for (const width of [1440, 1024, 390]) {
      await browser.setViewport({ width, height: 900 });
      await app.open(`/#/r/${id}/release`);
      await expect(screen.getByRole('textbox', { name: 'Required checks' })).toBeVisible({ timeout: 15_000 });
      const wide = await browser.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
      expect(wide ? `release scrolls sideways at ${width}` : 'fits').toBe('fits');
      keep(await app.screenshot(`release-${width}`), `release-${width}.png`);
    }
    await browser.setViewport({ width: 1440, height: 900 });
    const videos = await app.stopRecording();
    const video = videos[0];
    if (video && 'path' in video) keep(video.path, 'landing.webm');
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
