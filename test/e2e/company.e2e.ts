import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { makeRepo, poll } from './repo.ts';

type Settings = Record<string, unknown>;
type Company = { departments: Record<string, unknown>[]; routines: Record<string, { id: string; name: string; lastNote: string | null; action: string }[]> };
type Board = { team: { tasks: { title: string }[]; chat: { by: string; text: string }[] } | null };

const evidence = new URL('../../docs/designs/forge-company-c1/evidence/', import.meta.url).pathname;
const home = new URL('../../.e2e/forge-home/', import.meta.url).pathname;

// Company C1 on the fake runtime: the chief creates a project inside its limits and is refused the never-ship list
// (CUJ 1), proposes a department the owner applies and adds a routine in it that messages a lead (CUJ 2), and writes
// the morning briefing in a turn that cannot act (CUJ 4). Headquarters and department pages are walked on the way (CUJ 5).
test('the chief of staff sets up work inside the owner limits and writes the briefing', { timeout: 600_000 }, async ({ app, screen, request, browser }) => {
  const headers = { 'x-forge': '1' };
  const stamp = Date.now();
  rmSync(join(home, 'app/company.json'), { force: true });
  // Routines of earlier runs would share the Docs page (forge's home persists between runs).
  const clearRoutines = async () => {
    for (const s of (await (await request.get(`${app.baseUrl}/api/schedules`)).json()) as { id: string; name: string }[]) {
      if (s.name === 'Docs check') await request.delete(`${app.baseUrl}/api/schedules/${s.id}`, { headers });
    }
  };
  await clearRoutines();
  const P = mkdtempSync(join(tmpdir(), 'forge-e2e-projects-'));
  const never = makeRepo('forge-e2e-sponsy', {}, P);
  const before = (await (await request.get(`${app.baseUrl}/api/settings`)).json()) as Settings;
  const settings = (more: Settings) => request.put(`${app.baseUrl}/api/settings`, { json: { ...before, ...more }, headers });
  // An empty never-ship list is named on App settings: the chief creates nothing until the owner fills it.
  expect(await settings({ neverShip: [] })).toBeOK();
  await app.open('/#/settings');
  await expect(screen.getByText(/Your never-ship list is empty/)).toBeVisible({ timeout: 10_000 });
  expect(await settings({ projectsFolder: P, neverShip: [never], chiefProjectsPerDay: 1 })).toBeOK();
  mkdirSync(evidence, { recursive: true });
  const script = (template: string, name: string, fill: Record<string, string>) => {
    let text = readFileSync(new URL(`fake/${template}.template`, import.meta.url), 'utf8');
    for (const [k, v] of Object.entries(fill)) text = text.replaceAll(k, v);
    writeFileSync(new URL(`fake/tmp-${name}.json`, import.meta.url), text);
    return `fake:tmp-${name}`;
  };
  const chat = async (text: string, model: string) => {
    const made = await request.post(`${app.baseUrl}/api/chats`, { json: { text, model }, headers });
    expect(made).toBeOK();
    const id = ((await made.json()) as { id: string }).id;
    await app.open(`/#/c/${encodeURIComponent(id)}`);
    return id;
  };
  try {
    await app.startRecording({ name: 'company' });
    // CUJ 2's project: registered by the owner, with a team whose lead answers routines with a docs task.
    const repoName = `forge-e2e-docs-${stamp}`;
    const repo = makeRepo(repoName, {}, P);
    const added = await request.post(`${app.baseUrl}/api/repos`, { json: { path: repo }, headers });
    expect(added).toBeOK();
    const { id: repoId } = (await added.json()) as { id: number };
    const models = { lead: 'fake:lead-docs', worker: 'fake:worker-ok', verifier: 'fake:verifier-pass', reviewer: '' };
    expect(await request.post(`${app.baseUrl}/api/repos/${repoId}/team`, { json: { brief: 'Keep this repository and its docs in good order.', models, start: false }, headers })).toBeOK();

    // CUJ 1: a new project from one message; the never-ship list and the 24-hour limit hold.
    const name = `forge-e2e-new-${stamp}`;
    await chat('Start a habit tracker project, for me only.', script('chief-project', `p1-${stamp}`, { NAME: name, NEVER: never }));
    await expect(screen.getByRole('region', { name: new RegExp(`Created the project ${name}`) })).toBeVisible({ timeout: 60_000 });
    await expect(screen.getByRole('link', { name: 'Open its settings' })).toBeVisible();
    const refusedNever = screen.getByRole('region', { name: /Register a repository/ }).filter({ hasText: 'Forge refused the chief of staff' });
    await expect(refusedNever.getByText(/never-ship list/).first()).toBeVisible();
    await expect(screen.getByRole("link", { name: new RegExp(`${name}$`) })).toBeVisible({ timeout: 15_000 });
    const repos = (await (await request.get(`${app.baseUrl}/api/repos`)).json()) as { id: number; name: string }[];
    const created = repos.find((r) => r.name === name)!;
    const planned = await poll(async () => (await (await request.get(`${app.baseUrl}/api/repos/${created.id}/team`)).json()) as Board, (b) => (b.team?.tasks.length ?? 0) > 0);
    expect(planned.team?.tasks.map((t) => t.title)).toContain('Add hello.txt');
    await chat('Start another project.', script('chief-project', `p2-${stamp}`, { NAME: `${name}-b`, NEVER: never }));
    await expect(screen.getByRole('region', { name: new RegExp(`Create the project ${name}-b`) }).getByText(/limit of 1 new projects in 24 hours/).first()).toBeVisible({ timeout: 60_000 });

    // CUJ 2: a custom department the owner applies, then a routine in it.
    const company = (await (await request.get(`${app.baseUrl}/api/company`)).json()) as Company;
    const docs = { id: 'docs', name: 'Docs', purpose: "Keep every project's docs current", enabled: true, repos: 'all', model: '', permission: 'plan' };
    const thread = await chat('I want someone to keep every project\'s docs current.', script('chief-department', `d-${stamp}`, { DEPTS: JSON.stringify([...company.departments, docs]) }));
    await expect(screen.getByRole('region', { name: /Change the departments/ })).toBeVisible({ timeout: 60_000 });
    await expect(screen.getByText('Add the department Docs: plan, all projects, default model').first()).toBeVisible();
    await screen.getByRole('button', { name: /^Apply:/ }).click();
    await screen.getByRole('dialog').getByRole('button', { name: 'Apply anyway' }).click();
    await expect(screen.getByText('Applied')).toBeVisible({ timeout: 15_000 });
    await expect(screen.getByRole('link', { name: /^Done Docs$/ })).toBeVisible({ timeout: 20_000 });
    expect(await request.put(`${app.baseUrl}/api/chats/${thread}`, { json: { model: script('chief-routine', `r-${stamp}`, { REPO: repoName }) }, headers })).toBeOK();
    expect(await request.post(`${app.baseUrl}/api/chats/${thread}/messages`, { json: { text: 'Add a weekly routine that checks the docs.' }, headers })).toBeOK();
    await expect(screen.getByRole('region', { name: new RegExp(`Added the routine Docs check in ${repoName}`) })).toBeVisible({ timeout: 60_000 });
    await expect(screen.getByRole('region', { name: new RegExp(`Add the routine Docs agent in ${repoName}`) }).filter({ hasText: 'Forge refused the chief of staff' })).toBeVisible();

    await app.open('/#/d/docs');
    await expect(screen.getByRole('heading', { name: 'Docs' })).toBeVisible();
    await screen.getByRole('button', { name: 'Run Docs check now' }).click();
    const board = async () => (await (await request.get(`${app.baseUrl}/api/repos/${repoId}/team`)).json()) as Board;
    const after = await poll(board, (b) => (b.team?.tasks ?? []).some((t) => t.title === 'Update the README'));
    expect(after.team?.chat.some((l) => l.by === 'chief-routine' && l.text.startsWith('Docs (routine Docs check):'))).toBe(true);
    expect(after.team?.tasks.map((t) => t.title)).toContain('Update the README');
    await screen.getByRole('switch', { name: 'Docs on' }).click();
    await expect(screen.getByText('Saved').first()).toBeVisible({ timeout: 10_000 });
    await screen.getByRole('button', { name: 'Run Docs check now' }).click();
    await expect(screen.getByText(/skipped: the department Docs is off/)).toBeVisible({ timeout: 15_000 });

    // CUJ 4: the briefing, on Office of the chief's model, in a turn that can only read.
    const now = (await (await request.get(`${app.baseUrl}/api/company`)).json()) as Company;
    const office = now.departments.map((d) => (d.id === 'office' ? { ...d, model: script('chief-briefing', `b-${stamp}`, { REPO: repoName }) } : d));
    expect(await request.put(`${app.baseUrl}/api/company`, { json: { departments: office }, headers })).toBeOK();
    await app.open('/#/d/office');
    await screen.getByRole('button', { name: 'Run the briefing now' }).click();
    await app.open('/#/');
    await expect(screen.getByRole('heading', { name: 'Headquarters' })).toBeVisible();
    await expect(screen.getByText('Briefing: nothing merged in the last 24 hours.')).toBeVisible({ timeout: 60_000 });
    await screen.getByRole('link', { name: 'Open the briefing chat' }).click();
    await expect(screen.getByText(/^This chat only reads\. Start a new chat to act\./)).toBeVisible();
    await expect(screen.getByRole('region', { name: new RegExp(`Ask the ${repoName} lead for a report`) }).filter({ hasText: 'Forge refused the chief of staff' }).last()).toBeVisible({ timeout: 60_000 });
    await expect(screen.getByText(/can only act in a reply to your own message/).last()).toBeVisible();

    const videos = await app.stopRecording();
    const video = videos[0];
    if (video && 'path' in video) copyFileSync(video.path, `${evidence}company.webm`);

    // CUJ 5 at three widths: no page scrolls sideways.
    for (const width of [1440, 1024, 390]) {
      await browser.setViewport({ width, height: 900 });
      for (const [page, path] of [['hq', '/#/'], ['docs', '/#/d/docs'], ['settings', '/#/settings']] as const) {
        await app.open(path);
        await expect(screen.getByRole('main')).toBeVisible();
        await new Promise((r) => setTimeout(r, 500));
        // The widest element past the right edge, named, when the page scrolls sideways.
        const wide = await browser.evaluate(() => {
          const root = document.documentElement;
          if (root.scrollWidth <= root.clientWidth) return '';
          const out = [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > root.clientWidth + 0.5).at(-1);
          return out ? `${out.tagName.toLowerCase()}.${String(out.className).slice(0, 80)} "${(out.textContent ?? '').slice(0, 40)}"` : 'unknown';
        });
        expect(wide ? `${page} scrolls sideways at ${width}: ${wide}` : 'fits').toBe('fits');
        if (page === 'docs') {
          // The skip reason reads in full on its own line, and the open department is in sight in the sidebar.
          const note = await browser.evaluate(() => {
            const el = [...document.querySelectorAll('main span')].filter((s) => s.textContent?.startsWith('skipped: the department Docs is off')).at(-1);
            const row = el?.closest('li');
            return el && row ? el.getBoundingClientRect().right <= row.getBoundingClientRect().right + 0.5 : false;
          });
          expect(note ? 'whole' : 'the skip reason is cut off').toBe('whole');
          if (width >= 768) {
            const seen = await browser.evaluate(() => {
              const nav = document.querySelector('nav[aria-label="Departments"]');
              const link = nav?.querySelector('[aria-current="page"]');
              if (!nav || !link) return false;
              const [n, l] = [nav.getBoundingClientRect(), link.getBoundingClientRect()];
              return l.top >= n.top - 0.5 && l.bottom <= n.bottom + 0.5;
            });
            expect(seen ? 'in sight' : 'the open department is hidden in the sidebar').toBe('in sight');
          }
        }
        if (width !== 1440 && page !== 'settings') copyFileSync(await app.screenshot(`${page}-${width}`), `${evidence}${page}-${width}.png`);
      }
    }
  } finally {
    // The projects of this test stop working, so later files get the machine (and the browser-check lock) back.
    const mine = ((await (await request.get(`${app.baseUrl}/api/repos`)).json()) as { id: number; root: string; team: unknown }[]).filter((r) => r.root.startsWith(P));
    for (const r of mine.filter((r) => r.team)) await request.put(`${app.baseUrl}/api/repos/${r.id}/team`, { json: { running: false }, headers });
    for (const j of (await (await request.get(`${app.baseUrl}/api/jobs`)).json()) as { id: string; repo: string; status: string }[]) {
      if (j.repo.startsWith(P) && j.status === 'running') await request.post(`${app.baseUrl}/api/jobs/${j.id}/cancel`, { headers });
    }
    await clearRoutines();
    await settings({});
    rmSync(join(home, 'app/company.json'), { force: true });
  }
});
