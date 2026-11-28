import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { makeRepo } from './repo.ts';

type Job = { id: string; kind: string; thread?: string; status: string };

// The orchestrator starts read-only helpers: three run at once and a fourth is refused; each result comes back to the
// chat, and once all are done exactly one more turn starts. That turn was not started by the owner, so it can neither
// write nor delegate.
test('helpers report back and their turn cannot act', async ({ app, screen, request }) => {
  const headers = { 'x-forge': '1' };
  const name = `forge-e2e-deleg-${Date.now()}`;
  const script = new URL(`fake/tmp-${name}.json`, import.meta.url);
  writeFileSync(script, readFileSync(new URL('fake/orch-delegate.template', import.meta.url), 'utf8').replaceAll('REPO', name));
  const repo = makeRepo(name);
  const added = await request.post(`${app.baseUrl}/api/repos`, { json: { path: repo }, headers });
  expect(added).toBeOK();
  const { id } = (await added.json()) as { id: number };

  const made = await request.post(`${app.baseUrl}/api/chats`, { json: { text: 'Ask some helpers about this project.', model: `fake:tmp-${name}` }, headers });
  expect(made).toBeOK();
  const chat = ((await made.json()) as { id: string }).id;
  await app.open(`/#/c/${encodeURIComponent(chat)}`);
  // A helper shows while it runs, and keeps the chat busy.
  await expect(screen.getByRole('region', { name: /Read-only helper in .*Helper: settings, Running/ })).toBeVisible({ timeout: 60_000 });
  await expect(screen.getByRole('status').filter({ hasText: /helpers? running/ })).toBeVisible();
  await expect(screen.getByText(/Child one: the README says original/)).toBeVisible({ timeout: 60_000 });
  await expect(screen.getByText(/Child two: there is no hello file/)).toBeVisible({ timeout: 60_000 });
  await expect(screen.getByText(/Child three: forge.json has no checks/)).toBeVisible({ timeout: 60_000 });

  const turns = async () => ((await (await request.get(`${app.baseUrl}/api/jobs`)).json()) as Job[]).filter((j) => j.kind === 'orchestrator' && j.thread === chat);
  let list: Job[] = [];
  for (let i = 0; i < 30 && !(list.length === 2 && list.every((j) => j.status !== 'running')); i++) {
    await new Promise((r) => setTimeout(r, 1000));
    list = await turns();
  }
  await new Promise((r) => setTimeout(r, 5000));
  expect((await turns()).length).toBe(2);
  const log = async (job: string) => ((await (await request.get(`${app.baseUrl}/api/jobs/${job}`)).json()) as { lines: string[] }).lines.join('\n');
  const [second, first] = list;
  expect(await log(first!.id)).toContain('3 delegates already running');
  const later = await log(second!.id);
  expect(later).toContain('delegating needs a turn the owner started');
  expect(later).toContain('writes need a turn the owner started');
  const backlog = (await (await request.get(`${app.baseUrl}/api/repos/${id}/backlog`)).json()) as { items: { title: string }[] };
  expect(backlog.items.filter((i) => i.title === 'From the chat').length).toBe(1);
  rmSync(script);
});
