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

      await app.screenshot(`gallery-${width}`);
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
    const filter = screen.getByRole('combobox', { name: 'Filter model' });
    await expect(filter).toBeFocused();
    const previous = await filter.getAttribute('aria-activedescendant');
    await filter.press('ArrowDown');
    expect(await filter.getAttribute('aria-activedescendant')).not.toBe(previous);
    expect(await browser.evaluate(() => {
      const active = document.querySelector('[aria-activedescendant]')!.getAttribute('aria-activedescendant')!;
      return getComputedStyle(document.getElementById(active)!).outlineStyle;
    })).toBe('solid');
    const open = (await axe((src) => browser.evaluate(src))).filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(open).toEqual([]);
    await filter.press('Escape');
    await expect(picker).toBeFocused();
  });

  test('action cards with the same title get distinct region names', async ({ app, screen }) => {
    await app.open('/#/pyre');
    await expect(screen.getByRole('region', { name: 'Added to the Systms backlog, B14 Offline capture with sync later, Not planned' })).toBeVisible({ timeout: 30_000 });
    await expect(screen.getByRole('region', { name: 'Research done for Systms, B14 Offline capture with sync later, Researched' })).toBeVisible();
  });

  test('live fire stays inside progress, pauses with Motion and stops at both endpoints', async ({ app, screen, browser }) => {
    await browser.setViewport({ width: 1440, height: 900 });
    await browser.emulateMedia({ reducedMotion: 'no-preference' });
    await app.open('/#/pyre');
    const bar = screen.getByRole('progressbar', { name: 'Verifying changes' });
    await expect(bar).toHaveAttribute('aria-valuenow', '68');
    const fire = () => browser.evaluate(() => {
      const track = document.querySelector('[role="progressbar"]')!;
      const canvas = track.querySelector('canvas')!;
      const clip = canvas.parentElement!;
      return {
        image: canvas.toDataURL(),
        clipped: getComputedStyle(clip).overflow === 'hidden',
        height: canvas.clientHeight,
        percent: Math.round(100 * clip.clientWidth / track.clientWidth),
      };
    });
    const first = await fire();
    expect(first).toMatchObject({ clipped: true, height: 15, percent: 68 });
    await expect.poll(async () => (await fire()).image !== first.image).toBe(true);
    await screen.getByRole('button', { name: 'Start run' }).click();
    await expect.poll(() => browser.evaluate(() => document.querySelectorAll('.animate-spark').length)).toBe(0);
    await screen.getByRole('button', { name: 'Reset', exact: true }).click();
    await screen.getByRole('switch', { name: 'Motion' }).click();
    await expect(screen.getByRole('switch', { name: 'Motion' })).toHaveAttribute('aria-checked', 'false');
    const still = await fire();
    await screen.getByRole('button', { name: 'Next glyph' }).click();
    await expect(screen.getByRole('region', { name: 'Agent glyphs' }).getByRole('image', { name: 'Reading' })).toBeVisible();
    expect((await fire()).image === still.image).toBe(true);
    await screen.getByRole('button', { name: 'Start run' }).click();
    await expect(screen.getByRole('progressbar', { name: 'Checks passed' })).toHaveAttribute('aria-valuenow', '100');
    await expect(screen.getByRole('region', { name: 'Agent glyphs' }).getByRole('image', { name: 'Done' })).toBeVisible();
    for (let i = 0; i < 2; i++) await screen.getByRole('button', { name: 'More', exact: true }).click();
    for (let i = 0; i < 5; i++) await screen.getByRole('button', { name: 'Less', exact: true }).click();
    await expect(screen.getByRole('progressbar', { name: 'Research' })).toHaveAttribute('aria-valuenow', '0');
    expect(await browser.evaluate(() => document.querySelectorAll('[role="progressbar"] canvas').length)).toBe(0);
  });

  test('effort and fractional levels are keyboard accessible and independent', async ({ app, screen }) => {
    await app.open('/#/pyre');
    const effort = screen.getByRole('slider', { name: 'Verifier effort' });
    await effort.press('End');
    await expect(effort).toHaveAttribute('aria-valuetext', 'Galaxy');
    await app.screenshot('galaxy');
    await effort.press('Home');
    await expect(effort).toHaveAttribute('aria-valuetext', 'Low');
    const stall = screen.getByRole('slider', { name: 'Stop a silent agent' });
    await expect(stall).toHaveAttribute('aria-valuenow', '3.4');
    await stall.press('ArrowRight');
    await expect(stall).toHaveAttribute('aria-valuenow', '4');
    await expect(effort).toHaveAttribute('aria-valuetext', 'Low');
  });

  test('Motion follows system changes and keeps the tab choice across screens and dialogs', async ({ app, screen, browser }) => {
    await browser.setViewport({ width: 1440, height: 900 });
    await browser.emulateMedia({ reducedMotion: 'no-preference' });
    await app.open('/');
    await expect(screen.getByRole('heading', { name: 'Headquarters' })).toBeVisible();
    await app.screenshot('headquarters');
    await screen.getByRole('link', { name: 'New chat', exact: true }).click();
    await expect(screen.getByRole('heading', { name: 'What are we building?' })).toBeVisible();
    const motion = screen.getByRole('switch', { name: 'Motion' });
    await expect(motion).toHaveAttribute('aria-checked', 'true');
    await expect(screen.getByRole('button', { name: 'Send' })).toBeInViewport();
    await app.screenshot('new-chat');
    await browser.emulateMedia({ reducedMotion: 'reduce' });
    await expect(motion).toBeDisabled();
    await expect(motion).toHaveAttribute('aria-checked', 'false');
    await browser.emulateMedia({ reducedMotion: 'no-preference' });
    await expect(motion).toHaveAttribute('aria-checked', 'true');
    await motion.click();
    await screen.getByRole('link', { name: 'App settings' }).click();
    await expect(screen.getByRole('combobox', { name: 'Permissions' })).toBeVisible();
    await expect(motion).toHaveAttribute('aria-checked', 'false');
    await app.screenshot('app-settings');
    await screen.getByRole('button', { name: 'New project' }).click();
    await expect(screen.getByRole('dialog')).toBeVisible();
    expect(await browser.evaluate(() => getComputedStyle(document.querySelector('dialog[open] button')!).transitionDuration)).toBe('0s');
    await screen.getByRole('button', { name: 'Close', exact: true }).click();
    await browser.emulateMedia({ reducedMotion: 'reduce' });
    await expect(motion).toBeDisabled();
    await browser.emulateMedia({ reducedMotion: 'no-preference' });
    await expect(motion).toBeEnabled();
    await expect(motion).toHaveAttribute('aria-checked', 'false');
    await motion.click();
    await expect(motion).toHaveAttribute('aria-checked', 'true');
  });
});
