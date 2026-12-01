import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { makeRepo } from './repo.ts';

type Res = { status: number; json<T = unknown>(): Promise<T> };
type Request = { get(url: string): Promise<Res>; post(url: string, o: { json: unknown; headers: Record<string, string> }): Promise<Res> };
type Card = { kind: string; id?: string; state?: string };
type Chat = { busy: boolean; messages: { by: string; cards: Card[] }[] };
type Team = { team?: { chat: { by: string }[] } };
type Find = { sel: string; has: string[]; up?: number };
type Violation = { id: string; impact: string; help: string; nodes: string[]; inNew: boolean };

const evidence = new URL('../../docs/designs/forge-control/evidence/ui/', import.meta.url).pathname;
const axeSource = { path: createRequire(import.meta.url).resolve('axe-core/axe.min.js') };
const headers = { 'x-forge': '1' };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until<T>(read: () => Promise<T>, done: (v: T) => boolean, what: string): Promise<T> {
  for (let i = 0; i < 90; i++) {
    const v = await read();
    if (done(v)) return v;
    await wait(1000);
  }
  throw new Error(`timed out waiting for ${what}`);
}

// One project with a team, a lead chat holding an orchestrator message and a helper result, and an orchestrator chat
// holding an action card, a helper card and message, proposals in every state (applied, stale after Apply refused it,
// declined, open, an open one that loosens the rules, and an open one already stale when the page loads), and the reply
// of the turn the helper's result started (its calls refused, identical refusals collapsed).
let made: Promise<{ chat: string; repo: number }> | undefined;
function arrange(request: Request, base: string) {
  made ??= (async () => {
    const name = `forge-e2e-ui-${Date.now()}`;
    for (const who of ['orch', 'lead']) {
      writeFileSync(new URL(`fake/tmp-${who}-${name}.json`, import.meta.url), readFileSync(new URL(`fake/${who}-ui.template`, import.meta.url), 'utf8').replaceAll('REPO', name));
    }
    const added = await request.post(`${base}/api/repos`, { json: { path: makeRepo(name) }, headers });
    expect(added.status).toBe(200);
    const repo = ((await added.json()) as { id: number }).id;
    const models = { lead: `fake:tmp-lead-${name}`, worker: 'fake:worker-ok', verifier: 'fake:verifier-pass', reviewer: '' };
    expect((await request.post(`${base}/api/repos/${repo}/team`, { json: { brief: 'Add a hello file to this repository, nothing else.', models, start: false }, headers })).status).toBe(200);
    const team = async () => ((await (await request.get(`${base}/api/repos/${repo}/team`)).json()) as Team).team?.chat ?? [];
    expect((await request.post(`${base}/api/repos/${repo}/team/chat`, { json: { text: 'Ask a helper what the README says.' }, headers })).status).toBe(200);
    await until(team, (c) => c.some((m) => m.by === 'delegate') && c.at(-1)?.by === 'lead', 'the lead helper');

    const started = await request.post(`${base}/api/chats`, { json: { text: 'Get the hello project moving and tighten its checks.', model: `fake:tmp-orch-${name}` }, headers });
    expect(started.status).toBe(200);
    const chat = ((await started.json()) as { id: string }).id;
    const read = async () => (await (await request.get(`${base}/api/chats/${encodeURIComponent(chat)}`)).json()) as Chat;
    // After the helper, a second turn the owner did not start runs the same script: wait for it, then use the first six proposals.
    const c = await until(read, (t) => !t.busy && t.messages.filter((m) => m.by === 'orchestrator').length >= 2, 'the turn after the helper');
    const proposals = c.messages.flatMap((m) => m.cards).filter((k) => k.kind === 'proposal').slice(0, 6);
    expect(proposals.length).toBe(6);
    const decide = (card: Card | undefined, decision: string) => request.post(`${base}/api/proposals/${encodeURIComponent(card!.id!)}`, { json: { decision }, headers });
    expect((await decide(proposals[0], 'apply')).status).toBe(200);
    expect((await decide(proposals[1], 'apply')).status).toBe(409);
    expect((await decide(proposals[2], 'decline')).status).toBe(200);
    expect((await read()).messages.flatMap((m) => m.cards).filter((k) => k.kind === 'proposal').slice(0, 6).map((k) => k.state ?? 'open')).toEqual(['applied', 'stale', 'declined', 'open', 'open', 'open']);
    await until(team, (t) => t.some((m) => m.by === 'orchestrator') && t.at(-1)?.by === 'lead', 'the lead to answer the orchestrator');
    for (const who of ['orch', 'lead']) rmSync(new URL(`fake/tmp-${who}-${name}.json`, import.meta.url));
    return { chat, repo };
  })();
  return made;
}

// Scrolls the element into view and lists what is cut off, sticks out, scrolls sideways or cannot be clicked.
function measure({ sel, has, up }: Find): string[] {
  let el = [...document.querySelectorAll<HTMLElement>(sel)].filter((e) => has.every((h) => e.textContent?.includes(h))).at(-1);
  if (!el) return [`no ${sel} with ${has.join(', ')}`];
  for (let i = 0; i < (up ?? 0); i++) el = el.parentElement!;
  document.querySelectorAll('[data-ui-check]').forEach((e) => e.removeAttribute('data-ui-check'));
  el.setAttribute('data-ui-check', '');
  el.scrollIntoView({ block: 'center' });
  const problems: string[] = [];
  const r = el.getBoundingClientRect();
  const name = (d: Element) => `${d.tagName.toLowerCase()} "${(d.textContent ?? '').trim().slice(0, 40)}"`;
  const wide = [...document.body.querySelectorAll('*')].filter((d) => d.getBoundingClientRect().right > innerWidth + 0.5 && d.parentElement!.getBoundingClientRect().right <= innerWidth + 0.5 && getComputedStyle(d.parentElement!).overflowX === 'visible');
  for (const d of wide) problems.push(`${el.contains(d) ? '' : 'elsewhere: '}${name(d)} makes the page scroll sideways (${Math.round(d.getBoundingClientRect().right)} > ${innerWidth})`);
  if (r.left < -0.5 || r.right > innerWidth + 0.5) problems.push(`${name(el)} is outside the viewport (${Math.round(r.left)}..${Math.round(r.right)} of ${innerWidth})`);
  let box = el.parentElement;
  while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
  // A modal dialog sits in the top layer, whatever box its element is in.
  if (box && el.tagName !== 'DIALOG') {
    const b = box.getBoundingClientRect();
    if (r.left < b.left - 0.5 || r.right > b.right + 0.5) problems.push(`${name(el)} sticks out of its scroll box`);
    if (r.height <= b.height && (r.top < b.top - 0.5 || r.bottom > b.bottom + 0.5)) problems.push(`${name(el)} is cut by its scroll box`);
  }
  for (const d of [el, ...el.querySelectorAll('*')]) {
    const s = getComputedStyle(d);
    if (d.scrollWidth > d.clientWidth + 1 && s.overflowX !== 'visible' && d.tagName !== 'CANVAS') problems.push(`${name(d)} scrolls or clips sideways (${d.scrollWidth} > ${d.clientWidth})`);
    const dr = d.getBoundingClientRect();
    if (dr.width > 0 && s.position !== 'absolute' && (dr.right > r.right + 1 || dr.left < r.left - 1)) problems.push(`${name(d)} sticks out of ${name(el)}`);
  }
  for (const b of el.querySelectorAll('button, a')) {
    b.scrollIntoView({ block: 'nearest' });
    const br = b.getBoundingClientRect();
    const hit = document.elementFromPoint(br.left + br.width / 2, br.top + br.height / 2);
    if (br.width < 1 || br.height < 1 || !hit || !(hit === b || b.contains(hit))) problems.push(`${name(b)} is hidden or covered`);
    else if (br.right > innerWidth + 0.5 || br.left < -0.5) problems.push(`${name(b)} is outside the viewport`);
  }
  el.scrollIntoView({ block: 'center' });
  return problems;
}

// Every Send button on the page is whole and clickable: nothing covers it and it does not stick out of its composer.
function sendFits(): string[] {
  return [...document.querySelectorAll('button')].filter((b) => b.textContent?.trim() === 'Send').flatMap((b) => {
    b.scrollIntoView({ block: 'nearest' });
    const r = b.getBoundingClientRect();
    let box = b.parentElement!;
    while (!box.querySelector('textarea')) box = box.parentElement!;
    const c = box.getBoundingClientRect();
    // A disabled button has pointer-events: none, which elementFromPoint would look through.
    b.style.pointerEvents = 'auto';
    const hit = document.elementFromPoint(r.right - 2, r.top + r.height / 2);
    b.style.pointerEvents = '';
    return [
      ...(r.right > c.right + 0.5 || r.right > innerWidth ? [`Send sticks out (${Math.round(r.right)} > ${Math.round(c.right)})`] : []),
      ...(!hit || !b.contains(hit) ? ['Send is covered at its right edge'] : []),
    ];
  });
}

async function axe(run: (src: string) => Promise<unknown>): Promise<Violation[]> {
  return (await run(`(async () => {
    const r = await window.axe.run(document, { resultTypes: ['violations'], elementRef: true });
    const mine = document.querySelector('[data-ui-check]');
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map((n) => n.target.join(' ')), inNew: v.nodes.some((n) => mine && mine.contains(n.element)) }));
  })()`)) as Violation[];
}

describe('the new forge-control UI fits and is accessible', { video: 'off' }, () => {
  for (const [width, height] of [[1440, 900], [1024, 768], [390, 844]] as const) {
    test(`at ${width} px every new piece fits, can be clicked and has no serious axe violations`, async ({ app, screen, browser, request }) => {
      const { chat, repo } = await arrange(request, app.baseUrl);
      mkdirSync(evidence, { recursive: true });
      await browser.setViewport({ width, height });
      await browser.addInitScript(axeSource);
      const report: Record<string, { problems: string[]; violations: Violation[] }> = {};
      const check = async (state: string, find: Find) => {
        const problems = (await browser.evaluate(measure, find)) as string[];
        copyFileSync(await app.screenshot(`${state}-${width}`), `${evidence}${state}-${width}.png`);
        report[state] = { problems, violations: await axe((src) => browser.evaluate(src)) };
      };
      await app.startRecording({ name: `new-ui-${width}` });

      await app.open(`/#/c/${encodeURIComponent(chat)}`);
      await expect(screen.getByText('Stale').first()).toBeVisible({ timeout: 30_000 });
      await check('chat-action-card', { sel: 'section', has: ['The chief of staff did'] });
      await check('proposal-open', { sel: 'section', has: ['Proposed change', 'Waiting for you'] });
      await check('proposal-applied', { sel: 'section', has: ['Proposed change', 'Applied'] });
      await check('proposal-declined', { sel: 'section', has: ['Proposed change', 'Declined'] });
      // Stored stale (Apply refused it) and stale when the page loaded (Apply not pressed): both say what changed since.
      await check('proposal-stale', { sel: 'section', has: ['Proposed change', 'Apply refused it', 'Since then'] });
      await check('proposal-stale-on-load', { sel: 'section', has: ['Proposed change', 'so Apply would refuse it', 'Since then: Add a check named lint'] });
      await expect(screen.getByText(/would refuse it/)).toHaveCount(1);
      // Only an open proposal keeps the spark edge on its "+" box.
      const sparkEdges = await browser.evaluate(() => [...document.querySelectorAll('section')].filter((s) => s.textContent?.includes('Proposed change') && /Applied|Declined|Stale/.test(s.textContent)).map((s) => s.querySelectorAll('pre[class*="border-spark"]').length));
      expect(sparkEdges).toEqual([0, 0, 0, 0]);
      // A decided proposal (here one Apply found stale) offers no buttons.
      await expect(screen.getByRole('region', { name: /, Stale, Add a check named tests/ }).getByRole('button', { name: /^Decline:/ })).toHaveCount(0);
      await check('helper-card', { sel: 'section', has: ['Read-only helper in'] });
      await check('helper-message', { sel: 'span', has: ['Helper (read-only)'], up: 1 });
      // The helper's message does not repeat the heading its card shows.
      await expect(screen.getByText(/Helper: README \(done\):/)).toHaveCount(0);
      // Proposals read in plain words; the raw JSON waits behind "Show the exact change".
      await expect(screen.getByText(/Add a verifier named format that runs/).first()).toBeVisible();
      await expect(screen.getByRole('button', { name: /^Apply: Change the verifiers of/ })).toHaveCount(1);
      // The reply of the turn the helper started says so, and its refusals come before its words.
      await check('helper-turn', { sel: 'div', has: ['Started when the helpers finished', 'Forge refused'], up: 0 });
      const order = await browser.evaluate(() => {
        const turn = [...document.querySelectorAll('div')].filter((d) => d.textContent?.startsWith('Chief of staff') && d.textContent.includes('Started when the helpers finished')).at(-1);
        const text = turn?.textContent ?? '';
        return { refused: text.indexOf('Forge refused'), words: text.indexOf('I messaged the lead') };
      });
      expect(order.refused > 0 && order.refused < order.words).toBe(true);
      await expect(screen.getByText('Not done: the chief of staff can only act in a reply to your own message. Ask it again.').first()).toBeVisible();
      await expect(screen.getByRole('region', { name: /Start a read-only helper in forge-e2e-ui-/ }).first()).toBeVisible();
      // The six refused proposals of that turn (same call, same reason) are one card with a count.
      await expect(screen.getByRole('region', { name: /Propose a change to the config of forge-e2e-ui-.*Refused 5 times/ })).toHaveCount(1);
      // Apply on a proposal that turns a rule off asks first.
      await screen.getByRole('button', { name: /^Apply: Change the ratchet of/ }).click();
      await expect(screen.getByRole('dialog').getByText('Turn off the ratchet')).toBeVisible();
      await check('proposal-loosen-dialog', { sel: 'dialog[open]', has: [] });
      await screen.getByRole('dialog').getByRole('button', { name: 'Keep the rules' }).click();
      await expect(screen.getByRole('dialog')).toHaveCount(0);
      expect(await browser.evaluate(sendFits)).toEqual([]);

      await app.open(`/#/r/${repo}/team`);
      await expect(screen.getByText(/^Chief of staff, /)).toBeVisible({ timeout: 30_000 });
      await check('lead-chat-orchestrator', { sel: 'span', has: ['Chief of staff, '], up: 1 });
      await check('lead-chat-helper', { sel: 'span', has: ['Helper (read-only), '], up: 1 });
      // Orchestrator and helper messages carry a glyph like the main chat, and the scroll box is keyboard-reachable.
      const glyphs = await browser.evaluate(() => [...document.querySelectorAll('span')].filter((s) => /^(Chief of staff|Helper \(read-only\)), /.test(s.textContent ?? '')).map((s) => s.querySelector('[role=img]') !== null));
      expect(glyphs.length > 0 && glyphs.every(Boolean)).toBe(true);
      expect(report['lead-chat-orchestrator']!.violations.map((v) => v.id)).not.toContain('scrollable-region-focusable');
      // Parity with the main chat: the helper result has its card and log link, the orchestrator line links to its chat.
      await expect(screen.getByRole('region', { name: /Read-only helper in .*Helper: README/ }).first()).toBeVisible();
      await expect(screen.getByRole('link', { name: /^From the chat: Get the hello project/ }).first()).toBeVisible();
      expect(await browser.evaluate(sendFits)).toEqual([]);

      const menu = async () => { if (width < 768) await screen.getByRole('button', { name: 'Menu' }).click(); };
      await app.open('/');
      await menu();
      await check('stop-button', { sel: 'button', has: ['Stop everything'], up: 2 });
      await screen.getByRole('button', { name: 'Stop everything' }).click();
      await expect(screen.getByRole('dialog')).toBeVisible();
      await check('stop-dialog', { sel: 'dialog[open]', has: [] });
      await screen.getByRole('checkbox', { name: 'Also stop the agents running now' }).check();
      await screen.getByRole('dialog').getByRole('button', { name: 'Stop everything' }).click();
      if (width < 768) await screen.getByRole('button', { name: 'Close' }).click();
      // The stopped state is a Banner at the top of every page (menu closed on a phone) with Start again as its action,
      // and it says how many agents the stop cancelled.
      await expect(screen.getByRole('status').filter({ hasText: 'Stopped' }).getByRole('button', { name: 'Start again' })).toBeVisible({ timeout: 10_000 });
      await expect(screen.getByRole('status').filter({ hasText: /The stop cancelled \d+ agents?\.|No agent was running\./ })).toBeVisible();
      await check('stopped', { sel: '[role=status]', has: ['Stopped'], up: 1 });
      // A chat thread fits under the banner: the composer is whole in the viewport and the page itself never scrolls.
      await app.open(`/#/c/${encodeURIComponent(chat)}`);
      await expect(screen.getByRole('status').filter({ hasText: 'Stopped' })).toBeVisible({ timeout: 10_000 });
      await expect(screen.getByText('Stale').first()).toBeVisible({ timeout: 30_000 });
      const fit = await browser.evaluate(() => {
        let composer = document.querySelector('textarea')!.parentElement!;
        while (![...composer.querySelectorAll('button')].some((x) => x.textContent?.trim() === 'Send')) composer = composer.parentElement!;
        const box = composer.getBoundingClientRect();
        const page = document.scrollingElement!;
        // On a wide screen the thread sits right of the sidebar, never under or beside it in the wrong column.
        const sidebar = document.getElementById('pyre-sidebar')!.getBoundingClientRect();
        const besideSidebar = innerWidth < 768 || box.left >= sidebar.right;
        return { top: Math.round(box.top), bottom: Math.round(box.bottom), viewport: innerHeight, pageScrolls: page.scrollHeight > page.clientHeight + 1, besideSidebar };
      });
      expect(fit.top >= 0 && fit.bottom <= fit.viewport && !fit.pageScrolls && fit.besideSidebar ? 'fits' : JSON.stringify(fit)).toBe('fits');
      await check('stopped-chat', { sel: '[role=status]', has: ['Stopped'], up: 1 });
      expect(await browser.evaluate(sendFits)).toEqual([]);
      await app.open(`/#/r/${repo}/team`);
      await expect(screen.getByRole('status').filter({ hasText: 'Stopped' })).toBeVisible({ timeout: 10_000 });
      await expect(screen.getByText('Workers wait: everything is stopped.')).toBeVisible();
      await check('stopped-team', { sel: '[role=status]', has: ['Stopped'], up: 1 });
      // Start again restarts every automation and merge, so it asks first.
      await screen.getByRole('button', { name: 'Start again' }).click();
      await expect(screen.getByRole('dialog').getByText(/automations/)).toBeVisible();
      await check('start-again-dialog', { sel: 'dialog[open]', has: [] });
      await screen.getByRole('dialog').getByRole('button', { name: 'Start again' }).click();
      await expect(screen.getByRole('status').filter({ hasText: 'Stopped' })).toHaveCount(0, { timeout: 10_000 });
      await menu();
      await expect(screen.getByRole('button', { name: 'Stop everything' })).toBeVisible({ timeout: 10_000 });

      const videos = await app.stopRecording();
      const video = videos[0];
      if (video && "path" in video) copyFileSync(video.path, `${evidence}walkthrough-${width}.webm`);
      writeFileSync(`${evidence}report-${width}.json`, JSON.stringify(report, null, 2));
      const fails = Object.fromEntries(Object.entries(report).map(([s, r]) => [s, [...r.problems.filter((p) => !p.startsWith('elsewhere: ')), ...r.violations.filter((v) => v.inNew && (v.impact === 'serious' || v.impact === 'critical')).map((v) => `axe ${v.impact} ${v.id}: ${v.help} (${v.nodes.join(', ')})`)]]).filter(([, p]) => p.length));
      expect(fails).toEqual({});
    });
  }
});
