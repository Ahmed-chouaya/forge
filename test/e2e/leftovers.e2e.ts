import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { spawn } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';

// The test forge is no systemd service, so FORGE_TEST_LEFTOVERS (e2e.config.ts) names the processes it treats as its
// own cgroup's; the start-time check on Stop stays real.
const file = new URL('../../.e2e/leftovers.json', import.meta.url).pathname;
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test('App settings lists leftover processes and stops them only when the owner presses Stop', async ({ app, screen }) => {
  const sleepers = [spawn('sleep', ['600'], { detached: true, stdio: 'ignore' }), spawn('sleep', ['600'], { detached: true, stdio: 'ignore' })];
  const pids = sleepers.map((s) => s.pid!);
  writeFileSync(file, JSON.stringify(pids));
  try {
    await app.open('/#/settings');
    await expect(screen.getByText(/^2 leftover processes from earlier runs \(\d+ MB\)$/)).toBeVisible({ timeout: 15_000 });
    expect(pids.every(alive)).toBe(true);
    await screen.getByRole('button', { name: 'Stop them' }).click();
    await expect(screen.getByText(/leftover processes from earlier runs/)).toHaveCount(0, { timeout: 15_000 });
    for (let i = 0; i < 20 && pids.some(alive); i++) await new Promise((r) => setTimeout(r, 250));
    expect(pids.some(alive)).toBe(false);
  } finally {
    rmSync(file, { force: true });
    for (const s of sleepers) s.kill('SIGKILL');
  }
});
