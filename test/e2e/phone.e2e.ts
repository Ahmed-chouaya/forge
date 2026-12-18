import { copyFileSync, mkdirSync } from 'node:fs';
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { makeRepo, poll } from './repo.ts';

const evidence = new URL('../../docs/designs/forge-company-c5/evidence/', import.meta.url).pathname;
const headers = { 'x-forge': '1' };
const model = 'fake:phone-reply';
type Board = { team: { decisions: { answer?: string; thread: { text: string }[] }[] } };

test('phone at 390 px reads the briefing and chat, answers once from Needs you', { timeout: 280_000 }, async ({ app, screen, request, browser }) => {
  mkdirSync(evidence, { recursive: true });
  const api = app.baseUrl + '/api';
  const path = makeRepo('forge-e2e-phone-' + Date.now());
  const added = await request.post(api + '/repos', { json: { path }, headers });
  expect(added).toBeOK();
  const team = api + '/repos/' + ((await added.json()) as { id: number }).id + '/team';
  const board = async () => ((await (await request.get(team)).json()) as Board).team;
  const { departments } = await (await request.get(api + '/company')).json() as { departments: Record<string, unknown>[] };
  const shot = async (page: string) => {
    expect(await browser.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && window.innerWidth === 390)).toBe(true);
    copyFileSync(await app.screenshot(page), evidence + page + '.png');
  };
  try {
    const models = { lead: 'fake:lead-phone', worker: 'fake:worker-ok', verifier: 'fake:verifier-pass', reviewer: '' };
    expect(await request.post(team, { json: { brief: 'Choose a provider before implementing checkout.', models, start: true }, headers })).toBeOK();
    await poll(board, b => b.decisions.length > 0);
    expect(await request.put(team, { json: { running: false }, headers })).toBeOK();
    const office = departments.map(d => d.id === 'office' ? { ...d, model } : d);
    expect(await request.put(api + '/company', { json: { departments: office }, headers })).toBeOK();
    await browser.setViewport({ width: 390, height: 844 });
    await app.open('/#/d/office');
    await screen.getByRole('button', { name: 'Run the briefing now' }).click();
    await app.startRecording({ name: 'phone' });
    await app.open('/#/');
    await expect(screen.getByRole('heading', { name: 'Headquarters' })).toBeVisible();
    const reply = 'The checkout brief is ready to review.';
    await expect(screen.getByText(reply).first()).toBeVisible({ timeout: 60_000 });
    await shot('headquarters');
    await screen.getByRole('link', { name: 'Open the briefing chat' }).click();
    await expect(screen.getByText(/^This chat only reads/)).toBeVisible();
    await expect(screen.getByText(reply).last()).toBeVisible();
    await shot('briefing');
    const made = await request.post(api + '/chats', { json: { text: 'What is ready for review?', model }, headers });
    expect(made).toBeOK();
    await app.open('/#/c/' + encodeURIComponent(((await made.json()) as { id: string }).id));
    await expect(screen.getByText('What is ready for review?').last()).toBeVisible();
    await expect(screen.getByText(reply).last()).toBeVisible({ timeout: 60_000 });
    await shot('chat');
    await app.open('/#/inbox');
    const option = screen.getByRole('button', { name: 'Stripe', exact: true });
    await expect(option).toBeVisible({ timeout: 30_000 });
    await expect(screen.getByRole('button', { name: /Keep the current provider/ })).toBeVisible();
    expect(await browser.evaluate(() => {
      const option = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('international launch'));
      option?.closest('li')?.scrollIntoView({ block: 'center' });
      return !!option && option.scrollHeight <= option.clientHeight && option.scrollWidth <= option.clientWidth;
    })).toBe(true);
    await shot('inbox');
    await option.click();
    await poll(board, b => b.decisions[0]?.answer === 'Stripe');
    const late = await request.post(team + '/decisions/D1', { json: { answer: 'Adyen' }, headers });
    expect(late.status).toBe(400);
    expect((await board()).decisions[0]?.answer).toBe('Stripe');
    await expect(option).not.toBeVisible();
    const choices = ['Today', 'Tomorrow'];
    const results = await Promise.all(choices.map(answer => request.post(team + '/decisions/D2', { json: { answer }, headers })));
    expect(results.map(r => r.status).sort().join(',')).toBe('200,400');
    const winner = choices[results.findIndex(r => r.status === 200)];
    const decision = (await board()).decisions[1]!;
    expect(decision.answer).toBe(winner);
    expect(decision.thread.map(m => m.text).join(',')).toBe(winner);
    await expect(screen.getByRole('button', { name: 'Today', exact: true })).not.toBeVisible({ timeout: 12_000 });
    const video = (await app.stopRecording())[0];
    if (video && 'path' in video) copyFileSync(video.path, evidence + 'phone.webm');
  } finally {
    await request.put(team, { json: { running: false }, headers });
    expect(await request.put(api + '/company', { json: { departments }, headers })).toBeOK();
    expect(await request.delete(team.slice(0, -'/team'.length), { headers })).toBeOK();
  }
});
