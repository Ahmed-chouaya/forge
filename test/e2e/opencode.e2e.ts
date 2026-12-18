import { copyFileSync, mkdirSync } from 'node:fs';
import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';

describe('OpenCode', () => {
  test('the free model answers a chat in an isolated home', async ({ app, screen }) => {
    const evidence = new URL('../../docs/designs/forge-opencode/evidence/', import.meta.url).pathname;
    const record = process.env.FORGE_E2E_EVIDENCE === '1';
    if (record) {
      mkdirSync(evidence, { recursive: true });
      await app.startRecording({ name: 'opencode' });
    }
    await app.open('/#/chat');
    await screen.getByRole('button', { name: 'Model: Default model' }).click();
    await screen.getByRole('option', { name: 'opencode/fixture-free free' }).click();
    await screen.getByRole('textbox', { name: 'Message the Chief of staff' }).fill('Say hello.');
    await screen.getByRole('button', { name: 'Send' }).click();
    await expect(screen.getByText('OpenCode answered in an isolated home.')).toBeVisible({ timeout: 60_000 });
    await expect(screen.getByRole('button', { name: 'Model: OpenCode opencode/fixture-free' })).toBeVisible();
    if (record) {
      copyFileSync(await app.screenshot('opencode-chat'), evidence + 'chat.png');
      const video = (await app.stopRecording())[0];
      if (video && 'path' in video) copyFileSync(video.path, evidence + 'chat.webm');
    }
  });

  test('a connected model imports its own synthetic key before answering', async ({ app, screen, request }) => {
    const made = await request.post(app.baseUrl + '/api/chats', {
      json: { text: 'Try the connected model.', model: 'opencode:opencode-go/fixture' }, headers: { 'x-forge': '1' },
    });
    const chat = (await made.json()) as { id: string };
    await app.open('/#/c/' + chat.id);
    await expect(screen.getByText('OpenCode answered in an isolated home.')).toBeVisible({ timeout: 60_000 });
    await expect(screen.getByRole('button', { name: 'Model: OpenCode opencode-go/fixture' })).toBeVisible();
  });
});
