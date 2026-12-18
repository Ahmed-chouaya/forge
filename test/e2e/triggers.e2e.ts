import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { commitAll, makeRepo, poll } from './repo.ts';

type Board = { running: boolean; completed: boolean; leadRuns: number; tasks: { title: string; status: string; outside?: string; acceptance: string[] }[]; events: { text: string }[] };
type Routine = { id: string; repo: string; on?: string; armed?: number; fired?: number[]; lastNote?: string };
const evidence = new URL('../../docs/designs/forge-company-c4/evidence/', import.meta.url).pathname;
const headers = { 'x-forge': '1' };

test('a failed main check wakes a finished team once and Sentry queues only new alerts', { timeout: 400_000 }, async ({ app, screen, request, browser }) => {
  const url = app.baseUrl + '/api';
  const token = 'tracker-only-' + Date.now();
  const repos: number[] = [];
  const routines = async () => (await (await request.get(url + '/schedules')).json()) as Routine[];
  const clean = async () => {
    for (const s of await routines()) {
      if (s.on && s.repo.includes('/forge-e2e-trigger-')) expect(await request.delete(url + '/schedules/' + s.id, { headers })).toBeOK();
    }
  };
  const team = async (lead: string, start: boolean) => {
    const repo = makeRepo('forge-e2e-trigger-' + lead + Date.now());
    if (start) {
      const file = join(repo, 'forge.json');
      writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), checks: [{ name: 'broken', command: 'test ! -f broken', format: 'exit' }] }));
      commitAll(repo);
    }
    const res = await request.post(url + '/repos', { json: { path: repo }, headers });
    expect(res).toBeOK();
    const { id } = await res.json() as { id: number };
    repos.push(id);
    const api = url + '/repos/' + id;
    const models = { lead: 'fake:' + lead, worker: 'fake:worker-ok', verifier: 'fake:verifier-pass', reviewer: '' };
    expect(await request.post(api + '/team', { json: { brief: 'Keep the project working and fix regressions.', models, start }, headers })).toBeOK();
    const board = async () => ((await (await request.get(api + '/team')).json()) as { team: Board }).team;
    const routine = async () => (await routines()).find((s) => s.repo === repo);
    return { repo, id, api, board, routine };
  };
  const shot = async (name: string) => {
    const path = await app.screenshot(name);
    copyFileSync(path, evidence + name + '.png');
  };
  const button = (name: string) => screen.getByRole('button', { name, exact: true });
  const setup = (title: string) => screen.getByRole('listitem').filter({ hasText: title }).getByRole('button', { name: 'Set up' }).click();
  const issues = [{ id: '4711', shortId: 'API-7', title: 'Old error', count: '12', status: 'unresolved' }];
  const server = createServer((req, res) => {
    if (req.headers.authorization !== 'Bearer ' + token || !req.url?.startsWith('/api/0/projects/acme/api/issues/?')) return res.writeHead(403).end();
    res.end(JSON.stringify(issues));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('missing tracker port');
  const tracker = 'http://127.0.0.1:' + address.port;
  mkdirSync(evidence, { recursive: true });
  try {
    await clean();
    await browser.setViewport({ width: 1280, height: 900 });
    const main = await team('lead-done', true);
    const before = await poll(main.board, (t) => t.completed, 45);
    expect(before.completed).toBe(true);
    await app.open('/#/r/' + main.id + '/automations');
    await setup('Blank automation');
    await screen.getByRole('dialog').getByLabel('Name').fill('Main check');
    await screen.getByRole('combobox', { name: 'When' }).selectOption('When something happens');
    await expect(screen.getByRole('combobox', { name: 'What happens' })).toBeVisible();
    await shot('automation');
    await button('Save automation').click();
    const armed = await poll(main.routine, (s) => Boolean(s?.armed), 30);
    expect(Boolean(armed?.armed)).toBe(true);
    writeFileSync(join(main.repo, 'broken'), 'broken');
    commitAll(main.repo);
    const fail = async () => { expect(await request.post(main.api + '/jobs', { json: { kind: 'check' }, headers })).toBeOK(); };
    await fail();
    const after = await poll(main.board, (t) => t.completed && t.tasks.length > 0 && t.leadRuns > before.leadRuns, 55);
    expect(after.completed).toBe(true);
    expect(after.running).toBe(false);
    const wake = after.events.findIndex((e) => e.text.includes('forge (trigger Main check) started the team'));
    expect(wake).toBeGreaterThan(-1);
    expect(after.events.slice(wake + 1).filter((e) => e.text.includes('the lead is planning')).length).toBe(1);
    expect(after.events.slice(wake + 1).some((e) => e.text.includes('team stopped'))).toBe(true);
    expect(after.tasks.length).toBe(1);
    expect(after.tasks[0]?.status).toBe('blocked');
    expect(after.tasks[0]?.title).toContain('Main fails check');
    expect(after.leadRuns).toBe(before.leadRuns + 1);
    await fail();
    const skipped = await poll(main.routine, (s) => Boolean(s?.lastNote?.includes('waits for you')), 35);
    expect(skipped?.lastNote).toContain('waits for you');
    expect(skipped?.fired?.length).toBe(1);
    const final = await main.board();
    expect(final.leadRuns).toBe(after.leadRuns);
    expect(final.tasks.length).toBe(1);
    expect(final.tasks[0]?.status).toBe("blocked");
    await app.open('/#/r/' + main.id + '/team');
    await expect(screen.getByRole('link', { name: /T1 Main fails check/ }).first()).toBeVisible();
    await shot('blocked');

    await app.startRecording({ name: 'tracker' });
    await app.open('/#/settings');
    await screen.getByLabel('Sentry address').fill(tracker);
    await screen.getByLabel('Auth token').fill(token);
    await button('Save tracker').click();
    await expect(screen.getByPlaceholder('saved; type to replace')).toBeVisible();
    expect(await browser.evaluate(() => document.querySelector<HTMLInputElement>('input[placeholder="saved; type to replace"]')?.value === '')).toBe(true);
    await shot('tracker');
    const errors = await team('lead-one-fix', false);
    await app.open('/#/r/' + errors.id + '/automations');
    await setup('Errors from the error tracker');
    await screen.getByLabel('Sentry project').fill('acme/api');
    await button('Save automation').click();
    const existing = await poll(errors.routine, (s) => Boolean(s?.armed), 30);
    expect(existing?.lastNote).toContain('armed: 1 current error');
    issues.push({ id: '4712', shortId: 'API-8', title: 'New error', count: '7', status: 'unresolved' });
    await button('Run now').click();
    const board = await poll(errors.board, (t) => t.tasks.length > 0, 30);
    expect(board.tasks[0]?.outside).toBe('error tracker API-8');
    expect(board.tasks[0]?.acceptance).toContain('A test reproduces each error-tracker error this task names, and passes after the fix.');
    expect(board.running).toBe(false);
    await button('Run now').click();
    await expect(screen.getByText('no new errors')).toBeVisible();
    expect((await errors.board()).tasks.length).toBe(1);
    await app.open('/#/r/' + errors.id + '/team');
    await expect(screen.getByRole('link', { name: /T1 Fix the new error/ }).first()).toBeVisible();
    await shot('fix');
    const video = (await app.stopRecording())[0];
    if (video && 'path' in video) copyFileSync(video.path, evidence + 'tracker.webm');
    for (const data of [await (await request.get(url + '/tracker')).json(), await routines(), board, readFileSync('.e2e/logs/app.log', 'utf8')]) {
      expect(JSON.stringify(data).includes(token)).toBe(false);
    }
  } finally {
    server.close();
    await request.put(url + '/tracker', { json: { url: tracker, token: '' }, headers });
    await clean();
    for (const id of repos.reverse()) {
      await request.put(url + '/repos/' + id + '/team', { json: { running: false }, headers });
      await request.delete(url + '/repos/' + id, { headers });
    }
  }
});
