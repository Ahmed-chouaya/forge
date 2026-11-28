import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';

const evidence = new URL('../../docs/designs/forge-control/evidence/pyre/', import.meta.url).pathname;
const phase = process.env.PYRE_PHASE ?? 'after';
const axeSource = { path: createRequire(import.meta.url).resolve('axe-core/axe.min.js') };

function sendProblems(): string[] {
  const problems: string[] = [];
  if (document.documentElement.scrollWidth > innerWidth) problems.push(`page scrolls sideways (${document.documentElement.scrollWidth} > ${innerWidth})`);
  const sends = [...document.querySelectorAll('button')].filter((b) => b.textContent?.trim() === 'Send');
  if (!sends.length) problems.push('no Send button');
  for (const b of sends) {
    let box = b.parentElement;
    while (box && !box.querySelector('textarea')) box = box.parentElement;
    const where = box?.querySelector('textarea')?.getAttribute('aria-label') ?? '?';
    b.scrollIntoView({ block: 'center' });
    const r = b.getBoundingClientRect();
    const c = box!.getBoundingClientRect();
    if (r.right > c.right - 1 || r.left < c.left) problems.push(`${where}: Send sticks out of the composer (${Math.round(r.right)} > ${Math.round(c.right)})`);
    if (r.right > innerWidth || r.left < 0) problems.push(`${where}: Send is outside the viewport`);
    b.style.pointerEvents = 'auto';
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    b.style.pointerEvents = '';
    if (!hit || !(hit === b || b.contains(hit))) problems.push(`${where}: Send is covered`);
    for (const d of box!.querySelectorAll<HTMLElement>('button, label')) {
      const dr = d.getBoundingClientRect();
      if (dr.right > c.right || dr.left < c.left) problems.push(`${where}: ${d.textContent?.trim().slice(0, 30)} sticks out of the composer`);
    }
  }
  return problems;
}

async function axe(run: (src: string) => Promise<unknown>) {
  return (await run(`(async () => {
    const r = await window.axe.run(document, { resultTypes: ['violations'] });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.map((n) => n.target.join(' ')) }));
  })()`)) as { id: string; impact: string; nodes: string[] }[];
}

describe('Pyre parts fit any width and are accessible', { video: 'off' }, () => {
  for (const [width, height] of [[390, 844], [1024, 768], [1440, 900]] as const) {
    test(`gallery at ${width} px: Send stays whole, no sideways scroll, no serious axe violations or duplicate regions`, async ({ app, screen, browser }) => {
      mkdirSync(evidence, { recursive: true });
      await browser.setViewport({ width, height });
      await browser.addInitScript(axeSource);
      await app.open('/#/pyre');
      await expect(screen.getByRole('textbox', { name: 'Message box in a narrow panel' })).toBeVisible({ timeout: 30_000 });

      const problems = (await browser.evaluate(sendProblems)) as string[];
      for (const [shot, sel] of [['composer', 'Message box with files'], ['narrow-composer', 'Message box in a narrow panel']]) {
        await browser.evaluate((s: string) => { document.querySelector(`textarea[aria-label="${s}"]`)!.scrollIntoView({ block: "center" }); return null; }, sel);
        copyFileSync(await app.screenshot(`${shot}-${width}`), `${evidence}${phase}-${shot}-${width}.png`);
      }
      const violations = await axe((src) => browser.evaluate(src));
      const bad = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical' || v.id === 'landmark-unique' || v.id === 'region');
      expect({ problems, axe: bad }).toEqual({ problems: [], axe: [] });
    });
  }

  test('the model picker names itself with its visible text and opens from the keyboard', async ({ app, screen, browser }) => {
    await browser.addInitScript(axeSource);
    await app.open('/#/pyre');
    const picker = screen.getByRole('button', { name: 'Model: OpenCode qwen3-coder-480b-a35b-instruct' });
    await expect(picker).toBeVisible({ timeout: 30_000 });
    await picker.focus();
    await picker.press('Enter');
    await expect(screen.getByRole('combobox', { name: 'Filter model' })).toBeFocused();
    const open = (await axe((src) => browser.evaluate(src))).filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(open).toEqual([]);
    await screen.getByRole('combobox', { name: 'Filter model' }).press('Escape');
    await expect(picker).toBeFocused();
  });

  test('action cards with the same title get distinct region names', async ({ app, screen }) => {
    await app.open('/#/pyre');
    await expect(screen.getByRole('region', { name: 'Added to the Systms backlog, B14 Offline capture with sync later, Not planned' })).toBeVisible({ timeout: 30_000 });
    await expect(screen.getByRole('region', { name: 'Research done for Systms, B14 Offline capture with sync later, Researched' })).toBeVisible();
  });
});
