import { test } from '@e2e-dev/web';
import { expect } from 'e2e';

// A message written while the orchestrator is still answering used to be dropped: the reply landed after it and the
// loop only answered when the last message was the owner's. Each owner message must get its own turn.
test('a message sent while the orchestrator replies is answered too', async ({ app, screen, request }) => {
  const headers = { 'x-forge': '1' };
  const made = await request.post(`${app.baseUrl}/api/chats`, { json: { text: 'First question', model: 'fake:reply-slow' }, headers });
  expect(made).toBeOK();
  const { id } = (await made.json()) as { id: string };

  // The scripted reply takes about 3 seconds; write again while it runs.
  await app.open(`/#/c/${encodeURIComponent(id)}`);
  await expect(screen.getByRole('status')).toContainText('Looking at it.', { timeout: 30_000 });
  expect(await request.post(`${app.baseUrl}/api/chats/${encodeURIComponent(id)}/messages`, { json: { text: 'Second question' }, headers })).toBeOK();

  await expect(screen.getByText('Here is my answer.')).toHaveCount(2, { timeout: 60_000 });
  await expect(screen.getByRole('status')).toHaveCount(0, { timeout: 30_000 });
});
