import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { commitAll, githubRepo, makeRepo, poll } from './repo.ts';

type Task = { id: string; status: string; pr?: number | null };
type Board = { team?: { tasks: Task[] } };
type ShipState = { log: { kind: string; status: string; sha: string | null; branch: string | null }[] };

const evidence = new URL('../../docs/designs/forge-company-c3/evidence/', import.meta.url).pathname;
// The committed evidence is rewritten only when asked: FORGE_E2E_EVIDENCE=1 npx e2e run test/e2e/deploy.e2e.ts
const keep = (from: string, name: string) => { if (process.env.FORGE_E2E_EVIDENCE === '1') copyFileSync(from, `${evidence}${name}`); };
const headers = { 'x-forge': '1' };
const short = (sha: string) => sha.slice(0, 10);

// Company C3 on the fake runtime, a stand-in for GitHub and a fake host: the owner adds staging (after each landing)
// and production (on the press) (CUJ 1); a landed task reaches staging by itself and production on Ship to production,
// and both pass their watch (CUJ 2); a failing production deploy is rolled back to the last good files (CUJ 3).
test('landed work deploys to staging, ships to production on the press, and a failing deploy is rolled back', { timeout: 600_000 }, async ({ app, screen, request, browser }) => {
  const name = `forge-e2e-deploy-${Date.now()}`;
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
  const inBare = (...args: string[]) => execFileSync('git', ['--git-dir', bare, ...args], { encoding: 'utf8' }).trim();
  const board = async () => ((await (await request.get(`${app.baseUrl}/api/repos/${id}/team`)).json()) as Board).team;
  const task = (b: Board['team'], tid: string) => b?.tasks.find((t) => t.id === tid);
  const setTeam = async (running: boolean) => expect(await request.put(`${app.baseUrl}/api/repos/${id}/team`, { json: { running }, headers })).toBeOK();
  mkdirSync(evidence, { recursive: true });
  const sites = mkdtempSync(join(tmpdir(), 'forge-e2e-host-'));
  const site = (file: string, branch: string, status: number) => writeFileSync(join(sites, `${file}.json`), JSON.stringify({ repo: bare, branch, status, commit: true, extra: '' }));
  const host = spawn(process.execPath, [new URL('fake-host.mjs', import.meta.url).pathname, sites], { stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    const port = await new Promise<string>((resolve, reject) => {
      host.stdout.once('data', (d: Buffer) => resolve(String(d).trim().replace('port ', '')));
      host.once('exit', () => reject(new Error('the fake host stopped')));
    });
    site('staging', 'staging', 200);
    site('production', 'production', 200);
    await app.startRecording({ name: 'deploy' });

    // Land on main with No CI.
    await app.open(`/#/r/${id}/release`);
    const level = screen.getByRole('combobox', { name: 'Level' });
    await expect(level).toHaveValue('local', { timeout: 15_000 });
    await screen.getByRole('combobox', { name: 'CI before landing' }).selectOption("No CI: land after forge's own checks");
    await expect(screen.getByRole('combobox', { name: 'CI before landing' })).toHaveValue('none');
    await level.selectOption('Land on main: land verified work on main after CI');
    await expect(screen.getByText(`github.com/${slug}, base main. No CI: forge lands right after its own checks.`)).toBeVisible({ timeout: 30_000 });
    await screen.getByRole('dialog').getByRole('button', { name: 'Land on main' }).click();
    await expect(screen.getByRole('cell', { name: 'set to Land on main' })).toBeVisible({ timeout: 15_000 });

    // CUJ 1: two deploy lines.
    const addDeploy = async (line: string, url: string, moves: string) => {
      await screen.getByRole('button', { name: 'Add deploy' }).click();
      const dialog = screen.getByRole('dialog');
      await dialog.getByRole('textbox', { name: 'Name' }).fill(line);
      await dialog.getByRole('textbox', { name: 'Branch' }).fill(line);
      await dialog.getByRole('textbox', { name: 'Health URL' }).fill(url);
      await dialog.getByRole('textbox', { name: 'Watch minutes' }).fill('1');
      await dialog.getByRole('textbox', { name: 'Failed checks before an alert' }).fill('2');
      await dialog.getByRole('combobox', { name: 'Moves' }).selectOption(moves);
      await dialog.getByRole('button', { name: 'Save' }).click();
      await expect(screen.getByText(`${line} → ${line}`)).toBeVisible({ timeout: 15_000 });
    };
    await addDeploy('staging', `http://127.0.0.1:${port}/staging`, 'After each landing');
    await addDeploy('production', `http://127.0.0.1:${port}/production`, 'When I press Ship to production');
    await expect(screen.getByText('when you press · nothing deployed yet')).toBeVisible();

    // CUJ 2: T1 lands; staging deploys it by itself and watches it.
    const models = { lead: 'fake:lead-deploy', worker: 'fake:worker-deploy', verifier: 'fake:verifier-pass', reviewer: '' };
    expect(await request.post(`${app.baseUrl}/api/repos/${id}/team`, { json: { brief: 'Add a hello file, then a notes file.', models, start: true }, headers })).toBeOK();
    let b = await board();
    for (let i = 0; i < 600 && !(task(b, 'T1')?.pr || task(b, 'T1')?.status === 'done'); i++) {
      await new Promise((r) => setTimeout(r, 500));
      b = await board();
    }
    await setTeam(false);
    const one = await poll(board, (x) => task(x, 'T1')?.status === 'done', 60);
    expect(task(one, 'T1')?.status, JSON.stringify(one?.tasks)).toBe('done');
    const t1 = onGithub('main');
    expect(await poll(async () => onGithub('staging'), (s) => s === t1, 15)).toBe(t1);
    await expect(screen.getByText(/^after each landing · watching/)).toBeVisible({ timeout: 30_000 });

    // Ship to production names T1; production deploys it; both pass their 1-minute watch.
    await screen.getByRole('button', { name: 'Ship to production' }).click();
    await expect(screen.getByRole('dialog').getByText(`${short(t1)} · T1 Add hello.txt`)).toBeVisible();
    await screen.getByRole('dialog').getByRole('button', { name: 'Ship to production' }).click();
    expect(await poll(async () => onGithub('production'), (s) => s === t1, 15)).toBe(t1);
    await expect(screen.getByText(new RegExp(`^after each landing · good: ${short(t1)}`))).toBeVisible({ timeout: 90_000 });
    await expect(screen.getByText(new RegExp(`^when you press · good: ${short(t1)}`))).toBeVisible({ timeout: 90_000 });

    // CUJ 3: T2 lands and is shipped; production fails twice; forge rolls back to T1's files with a new commit.
    // A poll while a confirmation is open must never substitute a new commit.
    await screen.getByRole('button', { name: 'Ship to production' }).click();
    await expect(screen.getByRole('dialog').getByText('Nothing new to ship')).toBeVisible();
    await setTeam(true);
    const two = await poll(board, (x) => task(x, 'T2')?.status === 'done', 90);
    expect(task(two, 'T2')?.status, JSON.stringify(two?.tasks)).toBe('done');
    const t2 = onGithub('main');
    await expect(screen.getByText(`staging: ${short(t2)}`, { exact: true })).toBeVisible({ timeout: 40_000 });
    await expect(screen.getByRole('dialog').getByText('Nothing new to ship')).toBeVisible();
    await screen.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).last().click();
    await setTeam(false);
    await app.open(`/#/r/${id}/release`);
    await screen.getByRole('button', { name: 'Ship to production' }).click();
    await expect(screen.getByRole('dialog').getByText(`${short(t2)} · T2 Add notes.txt`)).toBeVisible({ timeout: 15_000 });
    await screen.getByRole('dialog').getByRole('button', { name: 'Ship to production' }).click();
    expect(await poll(async () => onGithub('production'), (s) => s === t2, 15)).toBe(t2);
    await expect(screen.getByText(/^when you press · watching/)).toBeVisible({ timeout: 30_000 });
    site('production', 'production', 500);
    const rolled = `production was rolled back to ${short(t1)} after 2 failed health checks of ${short(t2)}`;
    await expect(screen.getByText(rolled)).toBeVisible({ timeout: 40_000 });
    const ship = (await (await request.get(`${app.baseUrl}/api/repos/${id}/ship`)).json()) as ShipState;
    expect(ship.log.some((l) => l.kind === 'rollback' && l.status === 'done' && l.branch === 'production')).toBe(true);
    const head = onGithub('production');
    expect(inBare('rev-parse', `${head}^{tree}`)).toBe(inBare('rev-parse', `${t1}^{tree}`));
    expect(inBare('rev-list', '--parents', '-n', '1', head)).toBe(`${head} ${t2}`);
    site('production', 'production', 200);
    await app.open('/#/inbox');
    await expect(screen.getByText(`${name}: a deploy needs you`)).toBeVisible({ timeout: 15_000 });

    for (const width of [1440, 1024, 390]) {
      await browser.setViewport({ width, height: 900 });
      await app.open(`/#/r/${id}/release`);
      await expect(screen.getByText(rolled)).toBeVisible({ timeout: 15_000 });
      await expect(screen.getByText('staging → staging')).toBeVisible();
      const wide = await browser.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
      expect(wide ? `release scrolls sideways at ${width}` : 'fits').toBe('fits');
      await screen.getByText(rolled).scrollIntoView();
      keep(await app.screenshot(`deploys-${width}`), `deploys-${width}.png`);
      await screen.getByText('staging → staging').scrollIntoView();
      keep(await app.screenshot(`deploys-rows-${width}`), `deploys-rows-${width}.png`);
    }
    await browser.setViewport({ width: 1440, height: 900 });
    await screen.getByRole('button', { name: 'Dismiss' }).click();
    await expect(screen.getByText(rolled)).toHaveCount(0, { timeout: 15_000 });
    const videos = await app.stopRecording();
    const video = videos[0];
    if (video && 'path' in video) keep(video.path, 'deploy.webm');
  } finally {
    await request.put(`${app.baseUrl}/api/repos/${id}/team`, { json: { running: false }, headers });
    for (const j of (await (await request.get(`${app.baseUrl}/api/jobs`)).json()) as { id: string; repo: string; status: string }[]) {
      if (j.repo === repo && j.status === 'running') await request.post(`${app.baseUrl}/api/jobs/${j.id}/cancel`, { headers });
    }
    await request.put(`${app.baseUrl}/api/repos/${id}/ship`, { json: { policy: { level: 'local', base: 'main', ask: ['.github/**', '**/auth/**', '**/migrations/**'], outsideTextLevel: 'pr' } }, headers });
    await request.put(`${app.baseUrl}/api/settings`, { json: before, headers });
    host.kill();
    for (const dir of [repo, bare, sites]) rmSync(dir, { recursive: true, force: true });
  }
});
